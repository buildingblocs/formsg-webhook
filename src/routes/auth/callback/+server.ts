import { redirect } from '@sveltejs/kit';
import { firstMemberEmail, getApp, microsoft } from '#lib/server/app.ts';
import { finishSignIn, SignInError, type Handshake } from '#lib/server/auth.ts';
import { admit, NotOnListError, startSession, type Member } from '#lib/server/members.ts';
import type { RequestHandler } from './$types';

function readHandshake(text: string | undefined): Handshake | null {
	try {
		return text ? JSON.parse(text) : null;
	} catch {
		return null;
	}
}

export const GET: RequestHandler = async ({ url, cookies }) => {
	const handshake = readHandshake(cookies.get('handshake'));
	cookies.delete('handshake', { path: '/auth' });

	const { db } = await getApp();
	let member: Member;
	try {
		const who = await finishSignIn(microsoft(), url.searchParams, handshake);
		member = await admit(db, who, firstMemberEmail());
	} catch (error) {
		if (error instanceof NotOnListError) redirect(303, '/login?problem=team');
		if (error instanceof SignInError) redirect(303, '/login?problem=signin');
		throw error;
	}
	const session = await startSession(db, member.id);
	cookies.set('session', session.id, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		expires: new Date(session.expiresAt)
	});
	redirect(303, '/');
};
