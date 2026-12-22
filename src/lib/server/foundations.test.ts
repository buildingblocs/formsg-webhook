import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BusyError, withLock } from './locks.ts';
import { TEST_MASTER_KEY, testDb } from './testing.ts';
import { Vault } from './vault.ts';
import type { Db } from './db.ts';

describe('Vault', () => {
	const vault = new Vault(TEST_MASTER_KEY);

	it('opens what it sealed', () => {
		expect(vault.open(vault.seal('s3cret', 'form-1'), 'form-1')).toBe('s3cret');
	});
	it('never seals to the same text twice', () => {
		expect(vault.seal('a', 'x')).not.toBe(vault.seal('a', 'x'));
	});
	it('refuses another context, another key and altered text', () => {
		const sealed = vault.seal('s3cret', 'form-1');
		const other = new Vault(Buffer.alloc(32, 8).toString('base64'));
		const parts = sealed.split('.');
		parts[3] = Buffer.from('tamper').toString('base64url');
		expect(() => vault.open(sealed, 'form-2')).toThrow();
		expect(() => other.open(sealed, 'form-1')).toThrow();
		expect(() => vault.open(parts.join('.'), 'form-1')).toThrow();
	});
	it('needs a 32-byte key', () => {
		expect(() => new Vault('c2hvcnQ=')).toThrow(/32 bytes/);
	});
});

describe('withLock', () => {
	let db: Db, cleanup: () => void;
	beforeEach(async () => ({ db, cleanup } = await testDb()));
	afterEach(() => cleanup());

	it('never overlaps', async () => {
		let inside = 0;
		let most = 0;
		const work = () =>
			withLock(db, 'a', async () => {
				most = Math.max(most, ++inside);
				await new Promise((r) => setTimeout(r, 20));
				inside--;
			});
		await Promise.all([work(), work(), work()]);
		expect(most).toBe(1);
	});
	it('takes over an expired lease', async () => {
		await db.execute({ sql: 'INSERT INTO locks VALUES (?, ?, ?)', args: ['a', 'dead', 1] });
		expect(await withLock(db, 'a', async () => 'ran')).toBe('ran');
	});
	it('gives up when it waits too long', async () => {
		await db.execute({
			sql: 'INSERT INTO locks VALUES (?, ?, ?)',
			args: ['a', 'held', Date.now() + 60_000]
		});
		await expect(withLock(db, 'a', async () => 1, { waitMs: 50 })).rejects.toThrow(BusyError);
	});
	it('releases after a failure', async () => {
		await expect(
			withLock(db, 'a', async () => {
				throw new Error('boom');
			})
		).rejects.toThrow('boom');
		expect(await withLock(db, 'a', async () => 2, { waitMs: 0 })).toBe(2);
	});
});
