import { generateKeyPairSync, createVerify } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Column } from '../answers.ts';
import { googleToken } from './google-auth.ts';
import { SheetsDestination } from './sheets.ts';
import { fakeSheets } from './testing.ts';

const col = (key: string, value: string, label = key.toUpperCase()): Column => ({ key, label, value });

let fake: ReturnType<typeof fakeSheets>;
let sheets: SheetsDestination;
const make = (options = {}) => {
	fake = fakeSheets(options);
	sheets = new SheetsDestination('bot@x.iam', async () => 'token', fake.fetch);
};
const write = (responseId: string, columns: Column[], more = {}) =>
	sheets.write({
		formId: 'f1',
		target: { id: 'doc', optionId: '0' },
		responseId,
		columns,
		ref: null,
		mayExist: false,
		lockColumns: (fn) => fn(),
		...more
	});
beforeEach(() => make());

describe('SheetsDestination', () => {
	it('makes headers once, then only adds rows', async () => {
		await write('r1', [col('a', '1'), col('b', '2')]);
		fake.state.calls.length = 0;
		await write('r2', [col('b', '4'), col('a', '3')]);
		expect(fake.rows()).toEqual([
			['Response ID', 'A', 'B'],
			['r1', '1', '2'],
			['r2', '3', '4']
		]);
		expect(fake.state.calls).toEqual(['getByDataFilter', 'batchUpdate']);
	});
	it('adds a column for a new question', async () => {
		await write('r1', [col('a', '1')]);
		await write('r2', [col('new', 'x'), col('a', '2')]);
		expect(fake.rows()).toEqual([
			['Response ID', 'A', 'NEW'],
			['r1', '1', ''],
			['r2', '2', 'x']
		]);
	});
	it('follows columns that were renamed and moved', async () => {
		await write('r1', [col('a', '1'), col('b', '2')]);
		fake.state.columns.reverse();
		fake.state.columns[0].cells[0] = 'Renamed';
		await write('r2', [col('a', '3'), col('b', '4')]);
		expect(fake.rows()).toEqual([
			['Renamed', 'A', 'Response ID'],
			['2', '1', 'r1'],
			['4', '3', 'r2']
		]);
	});
	it('recreates a deleted column', async () => {
		await write('r1', [col('a', '1'), col('b', '2')]);
		fake.state.columns.splice(1, 1);
		await write('r2', [col('a', '3'), col('b', '4')]);
		expect(fake.rows()).toEqual([
			['Response ID', 'B', 'A'],
			['r1', '2', ''],
			['r2', '4', '3']
		]);
	});
	it('leaves the team’s own columns alone', async () => {
		fake.state.columns.push({ tags: [], cells: ['Notes', 'mine'] });
		await write('r1', [col('a', '1')]);
		expect(fake.rows()).toEqual([
			['Notes', 'Response ID', 'A'],
			['mine', '', ''],
			['', 'r1', '1']
		]);
	});
	it('gives two questions with the same text their own columns', async () => {
		await write('r1', [col('a', '1', 'Name'), col('b', '2', 'Name')]);
		expect(fake.rows()).toEqual([
			['Response ID', 'Name', 'Name'],
			['r1', '1', '2']
		]);
	});
	it('stores formulas as text and cuts very long answers', async () => {
		await write('r1', [col('a', '=1+1'), col('b', 'x'.repeat(60_000))]);
		const [, [, formula, long]] = fake.rows();
		expect(formula).toBe('=1+1');
		expect(long).toHaveLength(50_000);
		expect(long.endsWith('[cut: too long]')).toBe(true);
	});
	it('widens a sheet that is too narrow', async () => {
		make({ columnCount: 2 });
		await write('r1', [col('a', '1'), col('b', '2'), col('c', '3')]);
		expect(fake.rows()[1]).toEqual(['r1', '1', '2', '3']);
	});
	it('updates the existing row when there is one, clearing blanks', async () => {
		await write('r1', [col('a', '1'), col('b', '2')]);
		await write('r2', [col('a', '5')]);
		await write('r1', [col('a', '9'), col('b', '')], { mayExist: true });
		await write('r3', [col('a', '7')], { mayExist: true });
		expect(fake.rows().slice(1)).toEqual([
			['r1', '9', ''],
			['r2', '5', ''],
			['r3', '7', '']
		]);
	});
	it('gives advice, never the response body, when Google refuses', async () => {
		for (const [status, advice] of [
			[403, /Share the sheet with bot@x\.iam/],
			[404, /could not find/],
			[500, /error \(500\)/]
		] as const) {
			fake.state.failWith = status;
			const error = await write('r1', [col('a', '1')]).catch((e) => e);
			expect(error.message).toMatch(advice);
			expect(error.message).not.toMatch(/secret/);
		}
	});
	it('reports a tab that has gone', async () => {
		await expect(write('r1', [], { target: { id: 'doc', optionId: '99' } })).rejects.toThrow(/tab/);
	});
	it('reads tabs from a link', async () => {
		expect(await sheets.inspect('https://docs.google.com/spreadsheets/d/1AbC_defGHIjklMNOpqrs/edit#gid=0')).toEqual({
			id: '1AbC_defGHIjklMNOpqrs',
			title: 'Signups',
			options: [{ id: '0', name: 'Sheet1' }]
		});
		const other = 'https://docs.google.com/spreadsheets/u/1/d/1AbC_defGHIjklMNOpqrs/edit';
		expect((await sheets.inspect(other)).id).toBe('1AbC_defGHIjklMNOpqrs');
		await expect(sheets.inspect('https://example.com')).rejects.toThrow(/full link/);
	});
});

describe('googleToken', () => {
	it('signs a request Google can verify and reuses the token', async () => {
		const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
		let calls = 0;
		const token = googleToken(
			'bot@x.iam',
			privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
			async (_, init) => {
				calls++;
				const [head, claims, signature] = (init!.body as URLSearchParams).get('assertion')!.split('.');
				expect(
					createVerify('RSA-SHA256').update(`${head}.${claims}`).verify(publicKey, signature, 'base64url')
				).toBe(true);
				return Response.json({ access_token: 'tok', expires_in: 3600 });
			}
		);
		expect([await token(), await token()]).toEqual(['tok', 'tok']);
		expect(calls).toBe(1);
	});
});
