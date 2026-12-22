import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Db } from './db.ts';

export type Member = { id: string; email: string; name: string };
export type Identity = { oid: string; email: string; name: string };

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const hash = (id: string) => createHash('sha256').update(id).digest('hex');
const toMember = (r: Record<string, unknown>): Member => ({
	id: String(r.id),
	email: String(r.email),
	name: String(r.name)
});

/** Records whoever Microsoft vouched for. Their account ID identifies them, because an email can change. */
export async function admit(db: Db, who: Identity): Promise<Member> {
	const { rows } = await db.execute({
		sql: `INSERT INTO members (id, ms_oid, email, name, created_at) VALUES (?, ?, ?, ?, ?)
			ON CONFLICT (ms_oid) DO UPDATE SET email = excluded.email, name = excluded.name
			RETURNING id, email, name`,
		args: [randomUUID(), who.oid, who.email.trim().toLowerCase(), who.name, Date.now()]
	});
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
