import { defineEnvVars } from '@sveltejs/kit/env';

// Missing values are reported by src/lib/server/app.ts, so that builds do not need secrets.
const setting = (description: string) => ({ description, schema: (v?: string) => v ?? '' });

export const variables = defineEnvVars({
	APP_URL: setting('Public address of this app, without a trailing slash'),
	DATABASE_URL: setting('Turso database URL, or file:local.db for development'),
	DATABASE_TOKEN: setting('Turso database token'),
	MASTER_KEY: setting('32 random bytes in base64. Encrypts form secret keys. Keep a copy elsewhere'),
	FIRST_MEMBER_EMAIL: setting('Who can sign in while the team list is empty'),
	MS_TENANT_ID: setting('Microsoft Entra directory (tenant) ID'),
	MS_CLIENT_ID: setting('Microsoft Entra application (client) ID'),
	MS_CLIENT_SECRET: setting('Microsoft Entra client secret value'),
	GOOGLE_CLIENT_EMAIL: setting('client_email from the Google service account file'),
	GOOGLE_PRIVATE_KEY: setting('private_key from the Google service account file'),
	NOTION_TOKEN: setting('Notion internal connection token')
});
