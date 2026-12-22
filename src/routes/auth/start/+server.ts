import { redirect } from '@sveltejs/kit';
import { microsoft } from '#lib/server/app.ts';
import { beginSignIn } from '#lib/server/auth.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ cookies }) => {
	const { url, handshake } = beginSignIn(microsoft());
	cookies.set('handshake', JSON.stringify(handshake), {
		path: '/auth',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: 600
	});
	redirect(302, url, { external: ['https://login.microsoftonline.com'] });
};
