import { randomBytes, randomUUID } from 'node:crypto';
import type { App, DestinationKind } from './context.ts';
import type { Db } from './db.ts';
import type { LockColumns, Target } from './destinations/types.ts';
import type { FormsgMode } from './formsg.ts';
import { withLock } from './locks.ts';

/** A problem with what someone typed. Safe to show. */
export class InputError extends Error {}

export type Form = {
	id: string;
	name: string;
	formsgId: string;
	mode: FormsgMode;
	hookToken: string;
	enabled: boolean;
	archivedAt: number | null;
	destination: DestinationKind;
	target: Target;
	targetLabel: string;
	createdBy: string;
	createdAt: number;
};

type Row = Record<string, unknown>;
const toForm = (r: Row): Form => ({
	id: String(r.id),
	name: String(r.name),
	formsgId: String(r.formsg_id),
	mode: r.mode as FormsgMode,
	hookToken: String(r.hook_token),
	enabled: Number(r.enabled) === 1,
	archivedAt: r.archived_at === null ? null : Number(r.archived_at),
	destination: r.destination as DestinationKind,
	target: { id: String(r.target_id), optionId: String(r.target_option) },
	targetLabel: String(r.target_label),
	createdBy: String(r.created_by),
	createdAt: Number(r.created_at)
});

const newToken = () => randomBytes(24).toString('base64url');
export const hookUrl = (app: Pick<App, 'url'>, form: Pick<Form, 'hookToken'>) =>
	`${app.url}/hook/${form.hookToken}`;

/** Locks by destination, because two forms can share one tab. */
export const columnLock =
	(db: Db, target: Target): LockColumns =>
	(fn) =>
		withLock(db, `columns:${target.id}:${target.optionId}`, fn);

function checkSecretKey(text: string): string {
	const key = text.trim();
	if (!/^[A-Za-z0-9+/]{43}=$/.test(key)) {
		throw new InputError(
			'That does not look like a FormSG secret key. Paste the whole contents of the file FormSG gave you.'
		);
	}
	return key;
}

const insertKey = (app: App, formId: string, key: string, by: string) => ({
	sql: `INSERT INTO form_keys (id, form_id, sealed, is_current, added_by, created_at)
		VALUES (?, ?, ?, 1, ?, ?)`,
	args: [randomUUID(), formId, app.vault.seal(key, `form:${formId}`), by, Date.now()]
});

export async function createForm(
	app: App,
	input: {
		name: string;
		formLink: string;
		secretKey: string;
		mode: string;
		destination: string;
		targetId: string;
		optionId: string;
		targetLabel: string;
	},
	by: string
): Promise<string> {
	const name = input.name.trim();
	if (!name) throw new InputError('Give this form a name.');
	const formsgId = /(?:^|\/)([0-9a-f]{24})(?:$|[/?#])/i.exec(input.formLink.trim())?.[1];
	if (!formsgId) throw new InputError('Paste the full FormSG link. It ends with a 24-character ID.');
	const key = checkSecretKey(input.secretKey);
	if (input.mode !== 'production' && input.mode !== 'development') {
		throw new InputError('Choose which FormSG this form is on.');
	}
	if (input.destination !== 'sheets' && input.destination !== 'notion') {
		throw new InputError('Choose where to save submissions.');
	}
	if (!input.targetId || !input.optionId) {
		throw new InputError('Check the sheet or database link, then choose where to save.');
	}

	const id = randomUUID();
	const target = { id: input.targetId, optionId: input.optionId };
	await app.destinations[input.destination].prepare({
		formId: id,
		target,
		lockColumns: columnLock(app.db, target)
	});
	await app.db.batch(
		[
			{
				sql: `INSERT INTO forms (id, name, formsg_id, mode, hook_token, destination, target_id,
					target_option, target_label, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				args: [
					id,
					name,
					formsgId.toLowerCase(),
					input.mode,
					newToken(),
					input.destination,
					target.id,
					target.optionId,
					input.targetLabel || 'Destination',
					by,
					Date.now()
				]
			},
			insertKey(app, id, key, by)
		],
		'write'
	);
	return id;
}

export async function listForms(db: Db) {
	const { rows } = await db.execute(`
		SELECT f.*,
			(SELECT MAX(updated_at) FROM deliveries d WHERE d.form_id = f.id AND d.status = 'saved') AS last_saved,
			(SELECT COUNT(*) FROM deliveries d WHERE d.form_id = f.id AND d.status = 'failed') AS failed
		FROM forms f ORDER BY f.archived_at IS NOT NULL, f.created_at DESC`);
	return rows.map((r) => ({
		...toForm(r),
		lastSaved: r.last_saved === null ? null : Number(r.last_saved),
		failed: Number(r.failed)
	}));
}

export async function getForm(db: Db, id: string): Promise<Form | null> {
	const { rows } = await db.execute({ sql: 'SELECT * FROM forms WHERE id = ?', args: [id] });
	return rows[0] ? toForm(rows[0]) : null;
}

export async function getFormByToken(db: Db, token: string): Promise<Form | null> {
	const { rows } = await db.execute({
		sql: 'SELECT * FROM forms WHERE hook_token = ?',
		args: [token]
	});
	return rows[0] ? toForm(rows[0]) : null;
}

export async function setEnabled(db: Db, id: string, enabled: boolean) {
	await db.execute({
		sql: 'UPDATE forms SET enabled = ? WHERE id = ?',
		args: [enabled ? 1 : 0, id]
	});
}

export async function setArchived(db: Db, id: string, archived: boolean) {
	await db.execute({
		sql: 'UPDATE forms SET archived_at = ? WHERE id = ?',
		args: [archived ? Date.now() : null, id]
	});
}

export async function renewHook(db: Db, id: string) {
	await db.execute({ sql: 'UPDATE forms SET hook_token = ? WHERE id = ?', args: [newToken(), id] });
}

export async function replaceKey(app: App, id: string, text: string, by: string) {
	const key = checkSecretKey(text);
	await app.db.batch(
		[
			{ sql: 'UPDATE form_keys SET is_current = 0 WHERE form_id = ?', args: [id] },
			insertKey(app, id, key, by)
		],
		'write'
	);
}

export async function listKeys(db: Db, formId: string) {
	const { rows } = await db.execute({
		sql: `SELECT id, is_current, added_by, created_at FROM form_keys
			WHERE form_id = ? ORDER BY is_current DESC, created_at DESC`,
		args: [formId]
	});
	return rows.map((r) => ({
		id: String(r.id),
		current: Number(r.is_current) === 1,
		addedBy: String(r.added_by),
		createdAt: Number(r.created_at)
	}));
}

/** For the app's own use. Does not count as a reveal. */
export async function currentKey(app: App, formId: string): Promise<string> {
	const { rows } = await app.db.execute({
		sql: 'SELECT sealed FROM form_keys WHERE form_id = ? AND is_current = 1',
		args: [formId]
	});
	return app.vault.open(String(rows[0].sealed), `form:${formId}`);
}

/** Shows a key to a person, and records that first. */
export async function revealKey(app: App, formId: string, keyId: string, by: string) {
	const { rows } = await app.db.execute({
		sql: 'SELECT sealed FROM form_keys WHERE id = ? AND form_id = ?',
		args: [keyId, formId]
	});
	if (!rows[0]) throw new InputError('That key no longer exists.');
	await app.db.execute({
		sql: `INSERT INTO key_reveals (id, form_id, key_id, member_email, created_at)
			VALUES (?, ?, ?, ?, ?)`,
		args: [randomUUID(), formId, keyId, by, Date.now()]
	});
	return app.vault.open(String(rows[0].sealed), `form:${formId}`);
}

export async function listReveals(db: Db, formId: string) {
	const { rows } = await db.execute({
		sql: `SELECT member_email, created_at FROM key_reveals
			WHERE form_id = ? ORDER BY created_at DESC LIMIT 20`,
		args: [formId]
	});
	return rows.map((r) => ({ by: String(r.member_email), at: Number(r.created_at) }));
}
