import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { beginSignIn, finishSignIn, readIdentity, SignInError } from './auth.ts';
import type { Db } from './db.ts';
import {
	addMember,
	admit,
	endSession,
	listMembers,
	memberForSession,
	NotOnListError,
	removeMember,
	startSession
} from './members.ts';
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

describe('team', () => {
	let db: Db, cleanup: () => void;
	beforeEach(async () => ({ db, cleanup } = await testDb()));
	afterEach(() => cleanup());
	const ann = { oid: 'oid-1', email: 'Ann@x.sg', name: 'Ann' };
	const bob = { oid: 'oid-2', email: 'bob@x.sg', name: 'Bob' };

	it('lets the first member in, but only while the list is empty', async () => {
		await expect(admit(db, bob, 'ann@x.sg')).rejects.toThrow(NotOnListError);
		const member = await admit(db, ann, 'ann@x.sg');
		expect(member.email).toBe('ann@x.sg');
		await expect(admit(db, bob, 'bob@x.sg')).rejects.toThrow(NotOnListError);
	});
	it('ties a member to their Microsoft account, not their email', async () => {
		const first = await admit(db, ann, 'ann@x.sg');
		expect((await admit(db, { ...ann, email: 'married@x.sg' }, '')).id).toBe(first.id);
		await expect(admit(db, { ...bob, email: 'ann@x.sg' }, '')).rejects.toThrow(NotOnListError);
	});
	it('adds and removes people, ending their sessions', async () => {
		const me = await admit(db, ann, 'ann@x.sg');
		await addMember(db, ' Bob@x.sg ', me.email);
		await expect(addMember(db, 'bob@x.sg', me.email)).rejects.toThrow(/already/);
		await expect(addMember(db, 'bob', me.email)).rejects.toThrow(/full email/);
		const other = await admit(db, bob, '');
		const session = await startSession(db, other.id);
		expect(await memberForSession(db, session.id)).toMatchObject({ email: 'bob@x.sg' });
		await expect(removeMember(db, me.id, me)).rejects.toThrow(/yourself/);
		await removeMember(db, other.id, me);
		expect(await memberForSession(db, session.id)).toBeNull();
		expect(await listMembers(db)).toHaveLength(1);
	});
	it('ends sessions on sign-out and on expiry', async () => {
		const me = await admit(db, ann, 'ann@x.sg');
		const a = await startSession(db, me.id);
		const b = await startSession(db, me.id);
		await endSession(db, a.id);
		await db.execute('UPDATE sessions SET expires_at = 1');
		expect(await memberForSession(db, a.id)).toBeNull();
		expect(await memberForSession(db, b.id)).toBeNull();
	});
});
