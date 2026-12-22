import * as env from '$app/env/private';
import type { MicrosoftConfig } from './auth.ts';
import type { App } from './context.ts';
import { createDb } from './db.ts';
import { googleToken } from './destinations/google-auth.ts';
import { DestinationError } from './destinations/http.ts';
import { NotionDestination } from './destinations/notion.ts';
import { SheetsDestination } from './destinations/sheets.ts';
import type { Destination } from './destinations/types.ts';
import { Vault } from './vault.ts';

function need(name: keyof typeof env): string {
	const value = env[name];
	if (!value) throw new Error(`The ${name} setting is missing.`);
	return value;
}

const appUrl = () => need('APP_URL').replace(/\/+$/, '');

function notSetUp(name: string): Destination {
	const refuse = async () => {
		throw new DestinationError(`${name} is not set up for this app yet.`);
	};
	return { inspect: refuse, prepare: refuse, write: refuse };
}

async function build(): Promise<App> {
	const url = appUrl();
	const vault = new Vault(need('MASTER_KEY'));
	const db = await createDb(need('DATABASE_URL'), env.DATABASE_TOKEN);
	return {
		url,
		vault,
		db,
		destinations: {
			sheets:
				env.GOOGLE_CLIENT_EMAIL && env.GOOGLE_PRIVATE_KEY
					? new SheetsDestination(
							env.GOOGLE_CLIENT_EMAIL,
							// Hosting dashboards often store line breaks as the two characters \n.
							googleToken(env.GOOGLE_CLIENT_EMAIL, env.GOOGLE_PRIVATE_KEY.replaceAll('\\n', '\n'))
						)
					: notSetUp('Google Sheets'),
			notion: env.NOTION_TOKEN
				? new NotionDestination(db, env.NOTION_TOKEN)
				: notSetUp('Notion')
		}
	};
}

let app: Promise<App> | undefined;
export function getApp(): Promise<App> {
	app ??= build().catch((error) => {
		app = undefined;
		throw error;
	});
	return app;
}

export const googleEmail = () => env.GOOGLE_CLIENT_EMAIL;
export const firstMemberEmail = () => env.FIRST_MEMBER_EMAIL;
export const microsoft = (): MicrosoftConfig => ({
	tenantId: need('MS_TENANT_ID'),
	clientId: need('MS_CLIENT_ID'),
	clientSecret: need('MS_CLIENT_SECRET'),
	redirectUri: `${appUrl()}/auth/callback`
});
