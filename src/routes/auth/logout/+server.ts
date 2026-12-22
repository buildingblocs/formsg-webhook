import { redirect } from '@sveltejs/kit';
import { getApp } from '#lib/server/app.ts';
import { endSession } from '#lib/server/members.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies }) => {
	const session = cookies.get('session');
	if (session) await endSession((await getApp()).db, session);
	cookies.delete('session', { path: '/' });
	redirect(303, '/login');
};
