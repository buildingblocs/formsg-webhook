// Helpers for tests only.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDb, migrate, type Db } from './db.ts';

export async function testDb(): Promise<{ db: Db; cleanup: () => void }> {
	const dir = mkdtempSync(join(tmpdir(), 'formsg-sync-'));
	const db = await createDb(`file:${join(dir, 'test.db')}`);
	await migrate(db);
	return {
		db,
		cleanup: () => {
			db.close();
			rmSync(dir, { recursive: true, force: true });
		}
	};
}

export const TEST_MASTER_KEY = Buffer.alloc(32, 7).toString('base64');
