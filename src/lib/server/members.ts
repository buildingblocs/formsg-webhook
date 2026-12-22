import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Db } from './db.ts';
import { InputError } from './forms.ts';

export type Member = { id: string; email: string; name: string | null };
export type Identity = { oid: string; email: string; name: string };

export class NotOnListError extends Error {}

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const hash = (id: string) => createHash('sha256').update(id).digest('hex');
const clean = (email: string) => email.trim().toLowerCase();
const toMember = (r: Record<string, unknown>): Member => ({
	id: String(r.id),
	email: String(r.email),
	name: r.name === null ? null : String(r.name)
});

/** Finds the member for a Microsoft account. The first sign-in ties the listed email to it. */
export async function admit(db: Db, who: Identity, firstEmail: string): Promise<Member> {
	const email = clean(who.email);
	if (clean(firstEmail) === email) {
		await db.execute({
			sql: `INSERT INTO members (id, email, created_at)
				SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM members)`,
			args: [randomUUID(), email, Date.now()]
		});
	}
	await db.execute({
		sql: `UPDATE members SET ms_oid = ? WHERE email = ? AND ms_oid IS NULL
			AND NOT EXISTS (SELECT 1 FROM members WHERE ms_oid = ?)`,
		args: [who.oid, email, who.oid]
	});
	const { rows } = await db.execute({
		sql: 'UPDATE members SET name = ? WHERE ms_oid = ? RETURNING id, email, name',
		args: [who.name, who.oid]
	});
	if (!rows[0]) throw new NotOnListError(email);
	return toMember(rows[0]);
}

export async function startSession(db: Db, memberId: string) {
	const id = randomBytes(32).toString('base64url');
	const expiresAt = Date.now() + SESSION_MS;
	await db.batch(
		[
			{ sql: 'DELETE FROM sessions WHERE expires_at < ?', args: [Date.now()] },
			{
				sql: 'INSERT INTO sessions (id_hash, member_id, expires_at) VALUES (?, ?, ?)',
				args: [hash(id), memberId, expiresAt]
			}
		],
		'write'
	);
	return { id, expiresAt };
}

export async function memberForSession(db: Db, sessionId: string): Promise<Member | null> {
	const { rows } = await db.execute({
		sql: `SELECT m.id, m.email, m.name FROM sessions s JOIN members m ON m.id = s.member_id
			WHERE s.id_hash = ? AND s.expires_at > ?`,
		args: [hash(sessionId), Date.now()]
	});
	return rows[0] ? toMember(rows[0]) : null;
}

export async function endSession(db: Db, sessionId: string) {
	await db.execute({ sql: 'DELETE FROM sessions WHERE id_hash = ?', args: [hash(sessionId)] });
}

export async function listMembers(db: Db) {
	const { rows } = await db.execute(
		'SELECT id, email, name, ms_oid IS NOT NULL AS joined, added_by FROM members ORDER BY created_at'
	);
	return rows.map((r) => ({
		...toMember(r),
		joined: Number(r.joined) === 1,
		addedBy: r.added_by === null ? null : String(r.added_by)
	}));
}

export async function addMember(db: Db, email: string, by: string) {
	const address = clean(email);
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new InputError('Enter a full email address.');
	const { rowsAffected } = await db.execute({
		sql: `INSERT INTO members (id, email, added_by, created_at) VALUES (?, ?, ?, ?)
			ON CONFLICT (email) DO NOTHING`,
		args: [randomUUID(), address, by, Date.now()]
	});
	if (rowsAffected === 0) throw new InputError(`${address} is already on the team.`);
}

export async function removeMember(db: Db, id: string, by: Member) {
	if (id === by.id) throw new InputError('You cannot remove yourself. Ask someone else on the team.');
	await db.batch(
		[
			{ sql: 'DELETE FROM sessions WHERE member_id = ?', args: [id] },
			{ sql: 'DELETE FROM members WHERE id = ?', args: [id] }
		],
		'write'
	);
}
