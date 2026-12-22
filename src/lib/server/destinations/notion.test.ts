import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Column } from '../answers.ts';
import type { Db } from '../db.ts';
import { testDb } from '../testing.ts';
import { NotionDestination } from './notion.ts';
import { fakeNotion } from './testing.ts';

const col = (key: string, value: string, label = key.toUpperCase()): Column => ({ key, label, value });

let db: Db, cleanup: () => void;
let fake: ReturnType<typeof fakeNotion>;
let notion: NotionDestination;
const write = (responseId: string, columns: Column[], more = {}) =>
	notion.write({
		formId: 'f1',
		target: { id: 'db', optionId: 'ds' },
		responseId,
		columns,
		ref: null,
		mayExist: false,
		lockColumns: (fn) => fn(),
		...more
	});
beforeEach(async () => {
	({ db, cleanup } = await testDb());
	fake = fakeNotion();
	notion = new NotionDestination(db, 'token', fake.fetch);
});
afterEach(() => cleanup());

describe('NotionDestination', () => {
	it('puts the Response ID in the title and makes columns once', async () => {
		await write('r1', [col('a', '1'), col('b', '')]);
		fake.state.calls.length = 0;
		await write('r2', [col('a', '2'), col('b', '=1+1')]);
		expect(fake.rows()).toEqual([
			{ Name: 'r1', A: '1', B: '' },
			{ Name: 'r2', A: '2', B: '=1+1' }
		]);
		expect(fake.state.calls).toEqual(['GET data_sources/ds', 'POST pages']);
	});
	it('follows renamed columns, including the title', async () => {
		await write('r1', [col('a', '1')]);
		const { Name, A } = fake.state.properties;
		fake.state.properties = { Response: Name, Renamed: A };
		await write('r2', [col('a', '2')]);
		expect(fake.rows()[1]).toEqual({ Response: 'r2', Renamed: '2' });
	});
	it('recreates a deleted column, and avoids one whose type was changed', async () => {
		await write('r1', [col('a', '1'), col('b', '1')]);
		delete fake.state.properties.A;
		fake.state.properties.B.type = 'number';
		await write('r2', [col('a', '2'), col('b', '2')]);
		expect(fake.rows()[1]).toMatchObject({ A: '2', 'B (2)': '2' });
	});
	it('gives questions with the same text, or the title’s name, their own columns', async () => {
		await write('r1', [col('a', '1', 'Name'), col('b', '2', 'Name'), col('c', '3', 'name')]);
		expect(fake.rows()).toEqual([{ Name: 'r1', 'Name (2)': '1', 'Name (3)': '2', 'name (4)': '3' }]);
	});
	it('reuses columns left behind by an interrupted attempt', async () => {
		await write('r1', [col('a', '1')]);
		await db.execute('DELETE FROM notion_columns');
		await write('r2', [col('a', '2')]);
		expect(Object.keys(fake.state.properties)).toEqual(['Name', 'A']);
	});
	it('splits long answers and cuts very long ones', async () => {
		await write('r1', [col('a', 'x'.repeat(4500)), col('b', 'y'.repeat(300_000))]);
		const [row] = fake.rows();
		expect(row.A).toHaveLength(4500);
		expect(row.B).toHaveLength(200_000);
		expect(row.B.endsWith('[cut: too long]')).toBe(true);
	});
	it('updates by reference, then by Response ID, then adds', async () => {
		const ref = await write('r1', [col('a', '1')]);
		expect(await write('r1', [col('a', '2')], { ref, mayExist: true })).toBe(ref);
		expect(await write('r1', [col('a', '3')], { mayExist: true })).toBe(ref);
		expect(fake.rows()).toEqual([{ Name: 'r1', A: '3' }]);
		fake.state.pages.length = 0;
		await write('r1', [col('a', '4')], { ref, mayExist: true });
		expect(fake.rows()).toEqual([{ Name: 'r1', A: '4' }]);
	});
	it('gives advice, never the response body, when Notion refuses', async () => {
		fake.state.failWith = 404;
		const error = await write('r1', [col('a', '1')]).catch((e) => e);
		expect(error.message).toMatch(/Connections/);
		expect(error.message).not.toMatch(/secret/);
	});
	it('reads databases from a link', async () => {
		const id = '0123456789abcdef0123456789abcdef';
		const result = await notion.inspect(`https://www.notion.so/team/Signups-${id}?v=${'f'.repeat(32)}`);
		expect(result).toEqual({ id, title: 'Signups', options: [{ id: 'ds', name: 'Signups' }] });
		await expect(notion.inspect('nope')).rejects.toThrow(/full link/);
	});
});
