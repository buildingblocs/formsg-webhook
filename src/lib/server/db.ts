import type { Client } from '@libsql/client';
import { schema } from './schema.ts';

export type Db = Client;

export async function createDb(url: string, authToken?: string): Promise<Db> {
	// The file driver needs a native binary, so only load it for local development.
	const { createClient } = url.startsWith('file:')
		? await import('@libsql/client')
		: await import('@libsql/client/http');
	return createClient({ url, authToken: authToken || undefined });
}

export async function migrate(db: Db): Promise<void> {
	await db.executeMultiple(schema);
}
