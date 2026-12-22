import { json } from '@sveltejs/kit';
import { getApp } from '#lib/server/app.ts';
import { DestinationError } from '#lib/server/destinations/http.ts';
import type { RequestHandler } from './$types';

/** Lists the tabs or databases behind a link, for the Add form page. */
export const POST: RequestHandler = async ({ request }) => {
	const { destination, link }: Record<string, unknown> = await request.json();
	if ((destination !== 'sheets' && destination !== 'notion') || typeof link !== 'string') {
		return json({ message: 'Choose where to save, then paste a link.' }, { status: 400 });
	}
	try {
		return json(await (await getApp()).destinations[destination].inspect(link));
	} catch (error) {
		if (error instanceof DestinationError) return json({ message: error.message }, { status: 400 });
		throw error;
	}
};
