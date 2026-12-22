import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { beginSignIn, finishSignIn, readIdentity, SignInError } from './auth.ts';
import type { Db } from './db.ts';
import { admit, endSession, memberForSession, startSession } from './members.ts';
import { testDb } from './testing.ts';

const config = {
	tenantId: 'tenant',
	clientId: 'client',
	clientSecret: 'secret',
	redirectUri: 'https://sync.example/auth/callback'
};
const claims = {
	aud: 'client',
	tid: 'tenant',
	iss: 'https://login.microsoftonline.com/tenant/v2.0',
	nonce: 'n',
	exp: Date.now() / 1000 + 600,
	oid: 'oid-1',
	preferred_username: 'Ann@x.sg',
	name: 'Ann'
};
const token = (change = {}) =>
	`h.${Buffer.from(JSON.stringify({ ...claims, ...change })).toString('base64url')}.s`;

describe('Microsoft sign-in', () => {
	it('reads who signed in', () => {
		expect(readIdentity(token(), config, 'n')).toEqual({ oid: 'oid-1', email: 'Ann@x.sg', name: 'Ann' });
	});
	it.each([{ aud: 'x' }, { tid: 'x' }, { iss: 'x' }, { nonce: 'x' }, { exp: 1 }, { oid: undefined }])(
		'refuses %o',
		(change) => {
			expect(() => readIdentity(token(change), config, 'n')).toThrow(SignInError);
		}
	);
	it('completes a round trip and refuses a mismatched state', async () => {
		const { url, handshake } = beginSignIn(config);
		const sent = new URL(url).searchParams;
		const reply = new URLSearchParams({ code: 'c', state: sent.get('state')! });
		const microsoft: typeof fetch = async (_, init) => {
			expect((init!.body as URLSearchParams).get('code_verifier')).toBe(handshake.verifier);
			return Response.json({ id_token: token({ nonce: sent.get('nonce') }) });
		};
		expect((await finishSignIn(config, reply, handshake, microsoft)).oid).toBe('oid-1');
		await expect(
			finishSignIn(config, reply, { ...handshake, state: 'other' }, microsoft)
		).rejects.toThrow(SignInError);
		await expect(finishSignIn(config, reply, null, microsoft)).rejects.toThrow(SignInError);
	});
});

describe('people', () => {
	let db: Db, cleanup: () => void;
	beforeEach(async () => ({ db, cleanup } = await testDb()));
	afterEach(() => cleanup());
	const ann = { oid: 'oid-1', email: 'Ann@x.sg', name: 'Ann' };

	it('lets in anyone from the organisation', async () => {
		const first = await admit(db, ann);
		const second = await admit(db, { oid: 'oid-2', email: 'bob@x.sg', name: 'Bob' });
		expect(first.email).toBe('ann@x.sg');
		const session = await startSession(db, second.id);
		expect(await memberForSession(db, session.id)).toMatchObject({ email: 'bob@x.sg' });
	});
	it('follows the Microsoft account, not the email', async () => {
		const first = await admit(db, ann);
		expect(await admit(db, { ...ann, email: 'married@x.sg' })).toMatchObject({
			id: first.id,
			email: 'married@x.sg'
		});
		// An address given to someone new is a different person.
		expect((await admit(db, { ...ann, oid: 'oid-2', email: 'married@x.sg' })).id).not.toBe(first.id);
	});
	it('ends sessions on sign-out and on expiry', async () => {
		const me = await admit(db, ann);
		const a = await startSession(db, me.id);
		const b = await startSession(db, me.id);
		await endSession(db, a.id);
		await db.execute('UPDATE sessions SET expires_at = 1');
		expect(await memberForSession(db, a.id)).toBeNull();
		expect(await memberForSession(db, b.id)).toBeNull();
	});
});
