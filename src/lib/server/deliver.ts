import { randomUUID } from 'node:crypto';
import type { App } from './context.ts';
import type { Db } from './db.ts';
import { DestinationError } from './destinations/http.ts';
import { DecryptError, readSubmission, RejectedError, verifyWebhook } from './formsg.ts';
import { columnLock, currentKey, getForm, getFormByToken, hookUrl, type Form } from './forms.ts';
import { BusyError, withLock } from './locks.ts';

const KEEP_FAILED_MS = 30 * 24 * 60 * 60 * 1000;

/** pending: being saved. skipped: a later workflow step was already saved. */
export type DeliveryStatus = 'pending' | 'saved' | 'failed' | 'skipped' | 'expired';
export type Outcome = { ok: boolean; reason: string | null };

export async function receive(
	app: App,
	token: string,
	header: string | null,
	rawBody: string
): Promise<{ status: number; message: string }> {
	const form = await getFormByToken(app.db, token);
	if (!form) return { status: 404, message: 'Unknown webhook address.' };

	let submission: { submissionId: string; step: number };
	try {
		submission = verifyWebhook({
			header,
			uri: hookUrl(app, form),
			rawBody,
			formsgId: form.formsgId,
			mode: form.mode
		});
	} catch (error) {
		if (error instanceof RejectedError) {
			// Usually a setup mistake, and nothing is stored, so leave a trace.
			console.warn(`Refused a webhook for form ${form.id}: ${error.message}`);
			return { status: 401, message: error.message };
		}
		throw error;
	}
	if (!form.enabled || form.archivedAt) {
		return { status: 409, message: 'This form is switched off.' };
	}

	const now = Date.now();
	// A finished delivery keeps its status and gains no payload.
	const { rows } = await app.db.execute({
		sql: `INSERT INTO deliveries (id, form_id, submission_id, step, status, payload, created_at, updated_at)
			VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)
			ON CONFLICT (form_id, submission_id, step) DO UPDATE SET
				payload = CASE WHEN status IN ('saved', 'skipped') THEN NULL ELSE excluded.payload END,
				status = CASE WHEN status = 'expired' THEN 'pending' ELSE status END
			RETURNING id, status`,
		args: [randomUUID(), form.id, submission.submissionId, submission.step, rawBody, now, now]
	});
	const outcome = await save(app, form, String(rows[0].id));
	return outcome.ok
		? { status: 200, message: 'Saved.' }
		: { status: 502, message: outcome.reason ?? 'Could not save.' };
}

export async function retryDelivery(app: App, formId: string, deliveryId: string): Promise<Outcome> {
	const form = await getForm(app.db, formId);
	if (!form) return { ok: false, reason: 'This form no longer exists.' };
	return save(app, form, deliveryId);
}

/** Saves one stored submission. Safe to call again for the same one. */
async function save(app: App, form: Form, deliveryId: string): Promise<Outcome> {
	try {
		const { rows } = await app.db.execute({
			sql: 'SELECT submission_id FROM deliveries WHERE id = ? AND form_id = ?',
			args: [deliveryId, form.id]
		});
		if (!rows[0]) return { ok: false, reason: 'This submission is no longer stored.' };
		const submissionId = String(rows[0].submission_id);
		return await withLock(app.db, `submission:${form.id}:${submissionId}`, () =>
			saveLocked(app, form, deliveryId, submissionId)
		);
	} catch (error) {
		const reason = explain(error);
		await app.db.execute({
			sql: `UPDATE deliveries SET status = 'failed', reason = ?, updated_at = ?
				WHERE id = ? AND status IN ('pending', 'failed')`,
			args: [reason, Date.now(), deliveryId]
		});
		return { ok: false, reason };
	}
}

async function saveLocked(
	app: App,
	form: Form,
	deliveryId: string,
	submissionId: string
): Promise<Outcome> {
	const [deliveries, earlier] = await app.db.batch(
		[
			{
				sql: `SELECT id, step, status, payload, attempts FROM deliveries
					WHERE form_id = ? AND submission_id = ?`,
				args: [form.id, submissionId]
			},
			{
				sql: 'SELECT saved_step, ref FROM submissions WHERE form_id = ? AND submission_id = ?',
				args: [form.id, submissionId]
			}
		],
		'read'
	);
	const delivery = deliveries.rows.find((r) => r.id === deliveryId);
	if (!delivery) return { ok: false, reason: 'This submission is no longer stored.' };
	if (delivery.status === 'saved' || delivery.status === 'skipped') return { ok: true, reason: null };
	if (delivery.payload === null) {
		return { ok: false, reason: 'This submission was deleted after 30 days.' };
	}

	const step = Number(delivery.step);
	const saved = earlier.rows[0];
	if (saved && Number(saved.saved_step) > step) {
		await app.db.execute({
			sql: `UPDATE deliveries SET status = 'skipped', payload = NULL, reason = NULL, updated_at = ?
				WHERE id = ?`,
			args: [Date.now(), deliveryId]
		});
		return { ok: true, reason: null };
	}

	// Count the attempt before making it: if we die halfway, the next one knows to look first.
	await app.db.execute({
		sql: `UPDATE deliveries SET status = 'pending', attempts = attempts + 1, updated_at = ? WHERE id = ?`,
		args: [Date.now(), deliveryId]
	});
	const columns = readSubmission(String(delivery.payload), await currentKey(app, form.id), form.mode);
	const ref = await app.destinations[form.destination].write({
		formId: form.id,
		target: form.target,
		responseId: submissionId,
		columns,
		ref: saved?.ref ? String(saved.ref) : null,
		mayExist: Boolean(saved) || deliveries.rows.some((r) => Number(r.attempts) > 0),
		lockColumns: columnLock(app.db, form.target)
	});
	await app.db.batch(
		[
			{
				sql: `INSERT INTO submissions (form_id, submission_id, saved_step, ref) VALUES (?, ?, ?, ?)
					ON CONFLICT (form_id, submission_id) DO UPDATE SET
						saved_step = excluded.saved_step, ref = excluded.ref`,
				args: [form.id, submissionId, step, ref]
			},
			{
				sql: `UPDATE deliveries SET status = 'saved', payload = NULL, reason = NULL, updated_at = ?
					WHERE id = ?`,
				args: [Date.now(), deliveryId]
			}
		],
		'write'
	);
	return { ok: true, reason: null };
}

function explain(error: unknown): string {
	if (error instanceof DecryptError) {
		return 'The secret key does not open this submission. Replace the key, then retry.';
	}
	if (error instanceof DestinationError || error instanceof BusyError) return error.message;
	// Messages can quote the data being handled, so log only where it happened.
	const { name = 'Error', stack = '' } = (error ?? {}) as Error;
	console.error('Unexpected error while saving:', name, stack.split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 5).join('\n'));
	return 'Something went wrong inside the app.';
}

export async function purgeExpired(db: Db, now = Date.now()) {
	await db.execute({
		sql: `UPDATE deliveries SET status = 'expired', payload = NULL
			WHERE status IN ('pending', 'failed') AND created_at < ?`,
		args: [now - KEEP_FAILED_MS]
	});
}

export async function listDeliveries(db: Db, formId: string) {
	const { rows } = await db.execute({
		sql: `SELECT id, submission_id, step, status, reason, attempts, created_at, updated_at
			FROM deliveries WHERE form_id = ? ORDER BY status = 'failed' DESC, created_at DESC LIMIT 50`,
		args: [formId]
	});
	return rows.map((r) => ({
		id: String(r.id),
		submissionId: String(r.submission_id),
		step: Number(r.step),
		status: r.status as DeliveryStatus,
		reason: r.reason === null ? null : String(r.reason),
		attempts: Number(r.attempts),
		createdAt: Number(r.created_at),
		updatedAt: Number(r.updated_at)
	}));
}
