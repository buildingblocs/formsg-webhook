import { randomUUID } from 'node:crypto';
import type { Db } from './db.ts';

export class BusyError extends Error {}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `fn` while holding a named lock shared by every function instance.
 * `leaseMs` must be longer than `fn` can take; it only matters if an instance dies.
 */
export async function withLock<T>(
	db: Db,
	name: string,
	fn: () => Promise<T>,
	{ waitMs = 5000, leaseMs = 60_000 } = {}
): Promise<T> {
	const token = randomUUID();
	const giveUpAt = Date.now() + waitMs;
	for (;;) {
		const now = Date.now();
		const result = await db.execute({
			sql: `INSERT INTO locks (name, token, until) VALUES (?, ?, ?)
				ON CONFLICT (name) DO UPDATE SET token = excluded.token, until = excluded.until
				WHERE locks.until < ?`,
			args: [name, token, now + leaseMs, now]
		});
		if (result.rowsAffected === 1) break;
		if (Date.now() >= giveUpAt) throw new BusyError('Another submission is being saved.');
		await sleep(100 + Math.random() * 150);
	}
	try {
		return await fn();
	} finally {
		// A failed release is not worth failing the work for: the lease runs out by itself.
		await db
			.execute({ sql: 'DELETE FROM locks WHERE name = ? AND token = ?', args: [name, token] })
			.catch(() => {});
	}
}
