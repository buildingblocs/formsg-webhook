import { fail, redirect } from '@sveltejs/kit';
import { getApp, googleEmail } from '#lib/server/app.ts';
import { DestinationError } from '#lib/server/destinations/http.ts';
import { createForm, InputError } from '#lib/server/forms.ts';
import { BusyError } from '#lib/server/locks.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ googleEmail: googleEmail() });

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const data = await request.formData();
		const text = (name: string) => String(data.get(name) ?? '');
		let id: string;
		try {
			id = await createForm(
				await getApp(),
				{
					name: text('name'),
					formLink: text('formLink'),
					secretKey: text('secretKey'),
					mode: text('mode'),
					destination: text('destination'),
					targetId: text('targetId'),
					optionId: text('optionId'),
					targetLabel: text('targetLabel')
				},
				locals.member!.email
			);
		} catch (error) {
			if (
				error instanceof InputError ||
				error instanceof DestinationError ||
				error instanceof BusyError
			) {
				return fail(400, { message: error.message });
			}
			throw error;
		}
		redirect(303, `/forms/${id}?new`);
	}
};
