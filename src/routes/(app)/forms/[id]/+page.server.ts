import { error, fail } from '@sveltejs/kit';
import { getApp } from '#lib/server/app.ts';
import { listDeliveries, retryDelivery } from '#lib/server/deliver.ts';
import {
	getForm,
	hookUrl,
	InputError,
	listKeys,
	listReveals,
	renewHook,
	replaceKey,
	revealKey,
	setArchived,
	setEnabled
} from '#lib/server/forms.ts';
import type { Actions, PageServerLoad } from './$types';

/** Leaves room for one slow save within Netlify's 60-second limit. */
const RETRY_ALL_MS = 25_000;

export const load: PageServerLoad = async ({ params, url }) => {
	const app = await getApp();
	const form = await getForm(app.db, params.id);
	if (!form) error(404, 'Not found');
	const [deliveries, keys, reveals] = await Promise.all([
		listDeliveries(app.db, form.id),
		listKeys(app.db, form.id),
		listReveals(app.db, form.id)
	]);
	return {
		form: {
			id: form.id,
			name: form.name,
			mode: form.mode,
			enabled: form.enabled,
			archived: form.archivedAt !== null,
			destination: form.destination,
			targetLabel: form.targetLabel
		},
		hookUrl: hookUrl(app, form),
		isNew: url.searchParams.has('new'),
		deliveries,
		keys,
		reveals
	};
};

export const actions: Actions = {
	toggle: async ({ params, request }) => {
		const on = (await request.formData()).get('enabled') === 'true';
		await setEnabled((await getApp()).db, params.id, on);
	},
	archive: async ({ params, request }) => {
		const archived = (await request.formData()).get('archived') === 'true';
		await setArchived((await getApp()).db, params.id, archived);
	},
	renew: async ({ params }) => {
		await renewHook((await getApp()).db, params.id);
		return { renewed: true };
	},
	retry: async ({ params, request }) => {
		const id = String((await request.formData()).get('delivery'));
		const { ok, reason } = await retryDelivery(await getApp(), params.id, id);
		if (!ok) return fail(502, { retryProblem: reason });
	},
	retryAll: async ({ params }) => {
		const app = await getApp();
		const stopAt = Date.now() + RETRY_ALL_MS;
		// Oldest first, so rows end up in the order people submitted.
		const failed = (await listDeliveries(app.db, params.id))
			.filter((d) => d.status === 'failed')
			.reverse();
		for (const { id } of failed) {
			if (Date.now() > stopAt) return fail(502, { retryProblem: 'Some are left. Retry again to continue.' });
			const { ok, reason } = await retryDelivery(app, params.id, id);
			// The rest would most likely fail for the same reason.
			if (!ok) return fail(502, { retryProblem: reason });
		}
	},
	reveal: async ({ params, request, locals }) => {
		const keyId = String((await request.formData()).get('key'));
		try {
			return {
				revealed: { id: keyId, key: await revealKey(await getApp(), params.id, keyId, locals.member!.email) }
			};
		} catch (e) {
			if (e instanceof InputError) return fail(400, { keyProblem: e.message });
			throw e;
		}
	},
	replaceKey: async ({ params, request, locals }) => {
		const key = String((await request.formData()).get('secretKey') ?? '');
		try {
			await replaceKey(await getApp(), params.id, key, locals.member!.email);
			return { replaced: true };
		} catch (e) {
			if (e instanceof InputError) return fail(400, { keyProblem: e.message });
			throw e;
		}
	}
};
