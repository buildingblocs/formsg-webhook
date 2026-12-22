/** Every statement must be safe to run again: this is applied on each deploy. */
export const schema = `
CREATE TABLE IF NOT EXISTS members (
	id TEXT PRIMARY KEY,
	email TEXT NOT NULL UNIQUE,
	ms_oid TEXT UNIQUE,
	name TEXT,
	added_by TEXT,
	created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
	id_hash TEXT PRIMARY KEY,
	member_id TEXT NOT NULL,
	expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS forms (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	formsg_id TEXT NOT NULL,
	mode TEXT NOT NULL,
	hook_token TEXT NOT NULL UNIQUE,
	enabled INTEGER NOT NULL DEFAULT 1,
	archived_at INTEGER,
	destination TEXT NOT NULL,
	target_id TEXT NOT NULL,
	target_option TEXT NOT NULL,
	target_label TEXT NOT NULL,
	created_by TEXT NOT NULL,
	created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS form_keys (
	id TEXT PRIMARY KEY,
	form_id TEXT NOT NULL,
	sealed TEXT NOT NULL,
	is_current INTEGER NOT NULL,
	added_by TEXT NOT NULL,
	created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS form_keys_form ON form_keys (form_id);
CREATE TABLE IF NOT EXISTS key_reveals (
	id TEXT PRIMARY KEY,
	form_id TEXT NOT NULL,
	key_id TEXT NOT NULL,
	member_email TEXT NOT NULL,
	created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS key_reveals_form ON key_reveals (form_id);
CREATE TABLE IF NOT EXISTS deliveries (
	id TEXT PRIMARY KEY,
	form_id TEXT NOT NULL,
	submission_id TEXT NOT NULL,
	step INTEGER NOT NULL,
	status TEXT NOT NULL,
	payload TEXT,
	reason TEXT,
	attempts INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	UNIQUE (form_id, submission_id, step)
);
CREATE INDEX IF NOT EXISTS deliveries_recent ON deliveries (form_id, created_at);
CREATE INDEX IF NOT EXISTS deliveries_status ON deliveries (status, created_at);
CREATE TABLE IF NOT EXISTS submissions (
	form_id TEXT NOT NULL,
	submission_id TEXT NOT NULL,
	saved_step INTEGER NOT NULL,
	ref TEXT,
	PRIMARY KEY (form_id, submission_id)
);
CREATE TABLE IF NOT EXISTS notion_columns (
	form_id TEXT NOT NULL,
	key TEXT NOT NULL,
	property_id TEXT NOT NULL,
	PRIMARY KEY (form_id, key)
);
CREATE TABLE IF NOT EXISTS locks (
	name TEXT PRIMARY KEY,
	token TEXT NOT NULL,
	until INTEGER NOT NULL
);
`;
