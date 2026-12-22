import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from './context.ts';
import { listDeliveries, purgeExpired, receive, retryDelivery } from './deliver.ts';
import { NotionDestination } from './destinations/notion.ts';
import { SheetsDestination } from './destinations/sheets.ts';
import { fakeNotion, fakeSheets } from './destinations/testing.ts';
import {
	createForm,
	getForm,
	hookUrl,
	listKeys,
	listReveals,
	renewHook,
	replaceKey,
	revealKey,
	setArchived,
	setEnabled,
	type Form
} from './forms.ts';
import { TEST_MASTER_KEY, testDb } from './testing.ts';
import { FORM_ID, newKeypair, sign, v4Body } from './testing-formsg.ts';
import { Vault } from './vault.ts';

const keys = newKeypair();
let app: App, cleanup: () => void, form: Form;
let sheets: ReturnType<typeof fakeSheets>;
let notion: ReturnType<typeof fakeNotion>;

const input = {
	name: 'Signups',
	formLink: `https://form.gov.sg/${FORM_ID}`,
	secretKey: keys.secretKey,
	mode: 'development',
	destination: 'sheets',
	targetId: 'doc',
	optionId: '0',
	targetLabel: 'Signups / Sheet1'
};
const send = (name: string, { submissionId = 'sub-1', step = 0 } = {}) =>
	receive(
		app,
		form.hookToken,
		sign(hookUrl(app, form), submissionId),
		v4Body(
			keys.publicKey,
			{ a: { fieldType: 'textfield', question: 'Name', answer: { value: name } } },
			{ submissionId, step }
		)
	);
const deliveries = () => listDeliveries(app.db, form.id);
const payloads = async () =>
	(await app.db.execute('SELECT payload FROM deliveries')).rows.map((r) => r.payload);
const names = () => sheets.rows().slice(1).map((r) => [r[0], r[2]]);

beforeEach(async () => {
	const { db, cleanup: done } = await testDb();
	cleanup = done;
	sheets = fakeSheets();
	notion = fakeNotion();
	app = {
		db,
		vault: new Vault(TEST_MASTER_KEY),
		url: 'https://sync.example',
		destinations: {
			sheets: new SheetsDestination('bot@x.iam', async () => 't', sheets.fetch),
			notion: new NotionDestination(db, 't', notion.fetch)
		}
	};
	form = (await getForm(db, await createForm(app, input, 'me@x.sg')))!;
});
afterEach(() => cleanup());

describe('receive', () => {
	it('saves a submission and then forgets its contents', async () => {
		expect(await send('Kow')).toEqual({ status: 200, message: 'Saved.' });
		expect(sheets.rows()).toEqual([
			['Response ID', 'Submitted (SGT)', 'Name'],
			['sub-1', '2026-10-01 11:00:00', 'Kow']
		]);
		expect(await payloads()).toEqual([null]);
	});
	it('saves to Notion', async () => {
		const id = await createForm(app, { ...input, destination: 'notion', optionId: 'ds' }, 'me@x.sg');
		form = (await getForm(app.db, id))!;
		await send('Kow');
		await send('Kow again', { step: 1 });
		expect(notion.rows()).toEqual([
			{ Name: 'sub-1', 'Submitted (SGT)': '2026-10-01 11:00:00', 'Name (2)': 'Kow again' }
		]);
	});
	it('ignores a repeat', async () => {
		await send('Kow');
		expect((await send('Kow')).status).toBe(200);
		expect(names()).toEqual([['sub-1', 'Kow']]);
		expect(await payloads()).toEqual([null]);
	});
	it('keeps a failed submission encrypted, and saves it when FormSG retries', async () => {
		sheets.state.failWith = 500;
		expect((await send('Kow')).status).toBe(502);
		const [payload] = await payloads();
		expect(payload).toContain('encryptedContent');
		expect(payload).not.toContain('Kow');
		expect(await deliveries()).toMatchObject([{ status: 'failed', reason: expect.stringMatching(/500/) }]);
		sheets.state.failWith = 0;
		expect((await send('Kow')).status).toBe(200);
		expect(names()).toEqual([['sub-1', 'Kow']]);
	});
	it.each(['sheets', 'notion'])('does not duplicate after a lost reply from %s', async (kind) => {
		const fake = kind === 'sheets' ? sheets : notion;
		if (kind === 'notion') {
			const id = await createForm(app, { ...input, destination: kind, optionId: 'ds' }, 'me');
			form = (await getForm(app.db, id))!;
		}
		fake.state.loseNextReply = true;
		expect((await send('Kow')).status).toBe(502);
		expect((await send('Kow')).status).toBe(200);
		expect(kind === 'sheets' ? names() : notion.rows()).toHaveLength(1);
	});
	it('updates one row per submission as steps arrive, ignoring late older ones', async () => {
		await send('step 1', { step: 1 });
		expect((await send('step 0', { step: 0 })).status).toBe(200);
		expect(names()).toEqual([['sub-1', 'step 1']]);
		await send('step 2', { step: 2 });
		expect(names()).toEqual([['sub-1', 'step 2']]);
		expect((await deliveries()).map((d) => d.status).sort()).toEqual(['saved', 'saved', 'skipped']);
	});
	it('handles simultaneous submissions, including the same one twice', async () => {
		const results = await Promise.all([
			send('A', { submissionId: 'a' }),
			send('B', { submissionId: 'b' }),
			send('B', { submissionId: 'b' }),
			send('C', { submissionId: 'c' })
		]);
		expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
		expect(sheets.rows()[0]).toEqual(['Response ID', 'Submitted (SGT)', 'Name']);
		expect(names().sort()).toEqual([['a', 'A'], ['b', 'B'], ['c', 'C']]);
	});
	it('refuses unknown, forged and switched-off requests without storing them', async () => {
		const body = v4Body(keys.publicKey, {});
		expect((await receive(app, 'nope', null, body)).status).toBe(404);
		expect((await receive(app, form.hookToken, null, body)).status).toBe(401);
		await setEnabled(app.db, form.id, false);
		expect((await send('x')).status).toBe(409);
		await setEnabled(app.db, form.id, true);
		await setArchived(app.db, form.id, true);
		expect((await send('x')).status).toBe(409);
		expect(await deliveries()).toEqual([]);
	});
	it('stops using an old address once it is renewed', async () => {
		await renewHook(app.db, form.id);
		expect((await send('x')).status).toBe(404);
	});
	it('never logs what an unexpected error says', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		app.destinations.sheets.write = async () => {
			throw new Error('answer: Kow');
		};
		expect((await send('Kow')).message).toBe('Something went wrong inside the app.');
		expect(JSON.stringify(log.mock.calls)).not.toContain('Kow');
		log.mockRestore();
	});
});

describe('secret keys', () => {
	it('explains a wrong key, and retries once it is replaced', async () => {
		await replaceKey(app, form.id, newKeypair().secretKey, 'me@x.sg');
		expect((await send('Kow')).message).toMatch(/secret key does not open/);
		await replaceKey(app, form.id, keys.secretKey, 'me@x.sg');
		const [failed] = await deliveries();
		expect(await retryDelivery(app, form.id, failed.id)).toEqual({ ok: true, reason: null });
		expect(names()).toEqual([['sub-1', 'Kow']]);
	});
	it('keeps old keys, encrypted, and records each reveal', async () => {
		await replaceKey(app, form.id, newKeypair().secretKey, 'me@x.sg');
		const stored = await listKeys(app.db, form.id);
		expect(stored.map((k) => k.current)).toEqual([true, false]);
		expect(await revealKey(app, form.id, stored[1].id, 'you@x.sg')).toBe(keys.secretKey);
		expect(await listReveals(app.db, form.id)).toMatchObject([{ by: 'you@x.sg' }]);
		const raw = JSON.stringify((await app.db.execute('SELECT * FROM form_keys')).rows);
		expect(raw).not.toContain(keys.secretKey);
	});
});

describe('createForm', () => {
	it.each([
		[{ name: ' ' }, /name/],
		[{ formLink: 'https://form.gov.sg/' }, /FormSG link/],
		[{ secretKey: 'abc' }, /secret key/],
		[{ mode: 'other' }, /which FormSG/],
		[{ destination: 'excel' }, /where to save/],
		[{ optionId: '' }, /Check the sheet/]
	])('explains %o', async (change, message) => {
		await expect(createForm(app, { ...input, ...change }, 'me')).rejects.toThrow(message);
	});
	it('does not create a form it cannot write for', async () => {
		sheets.state.failWith = 403;
		await expect(createForm(app, input, 'me')).rejects.toThrow(/Share the sheet/);
		expect((await app.db.execute('SELECT id FROM forms')).rows).toHaveLength(1);
	});
});

it('deletes failed submissions after 30 days', async () => {
	sheets.state.failWith = 500;
	await send('Kow');
	const day = 24 * 60 * 60 * 1000;
	await purgeExpired(app.db, Date.now() + 29 * day);
	expect(await payloads()).not.toEqual([null]);
	await purgeExpired(app.db, Date.now() + 31 * day);
	expect(await payloads()).toEqual([null]);
	const [gone] = await deliveries();
	expect(gone.status).toBe('expired');
	expect((await retryDelivery(app, form.id, gone.id)).reason).toMatch(/30 days/);
});
