import { getApp } from '#lib/server/app.ts';
import { purgeExpired } from '#lib/server/deliver.ts';
import { listForms } from '#lib/server/forms.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const { db } = await getApp();
	await purgeExpired(db);
	const forms = await listForms(db);
	return {
		forms: forms.map(({ id, name, enabled, archivedAt, destination, targetLabel, lastSaved, failed }) => ({
			id,
			name,
			enabled,
			archived: archivedAt !== null,
			destination,
			targetLabel,
			lastSaved,
			failed
		}))
	};
};
