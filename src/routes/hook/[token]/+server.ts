import { json } from '@sveltejs/kit';
import { getApp } from '#lib/server/app.ts';
import { purgeExpired, receive } from '#lib/server/deliver.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
	const app = await getApp();
	const { status, message } = await receive(
		app,
		params.token,
		request.headers.get('x-formsg-signature'),
		await request.text()
	);
	// Tidying up must not turn a saved submission into a failure.
	if (status === 200) await purgeExpired(app.db).catch(() => {});
	return json({ message }, { status });
};
