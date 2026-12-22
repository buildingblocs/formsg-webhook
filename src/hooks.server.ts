import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { getApp } from '#lib/server/app.ts';
import { memberForSession } from '#lib/server/members.ts';

/** Everything else needs a signed-in team member. */
const isPublic = (path: string) =>
	path === '/login' || path.startsWith('/auth/') || path.startsWith('/hook/');

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.member = null;
	if (!event.url.pathname.startsWith('/hook/')) {
		const session = event.cookies.get('session');
		if (session) event.locals.member = await memberForSession((await getApp()).db, session);
	}
	if (!event.locals.member && !isPublic(event.url.pathname)) redirect(303, '/login');

	const response = await resolve(event);
	response.headers.set('referrer-policy', 'same-origin');
	response.headers.set('x-content-type-options', 'nosniff');
	response.headers.set('cache-control', 'private, no-store');
	return response;
};
