import { fail } from '@sveltejs/kit';
import { getApp } from '#lib/server/app.ts';
import { InputError } from '#lib/server/forms.ts';
import { addMember, listMembers, removeMember } from '#lib/server/members.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => ({ members: await listMembers((await getApp()).db) });

const explain = (error: unknown) => {
	if (error instanceof InputError) return fail(400, { message: error.message });
	throw error;
};

export const actions: Actions = {
	add: async ({ request, locals }) => {
		const email = String((await request.formData()).get('email') ?? '');
		try {
			await addMember((await getApp()).db, email, locals.member!.email);
		} catch (error) {
			return explain(error);
		}
	},
	remove: async ({ request, locals }) => {
		const id = String((await request.formData()).get('id'));
		try {
			await removeMember((await getApp()).db, id, locals.member!);
		} catch (error) {
			return explain(error);
		}
	}
};
