// In-memory Google Sheets and Notion for tests. They accept only what the real APIs accept here.
import type { Fetch } from './http.ts';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const json = (body: unknown, status = 200) => Response.json(body, { status });

export function fakeSheets({ columnCount = 26, sheetId = 0 } = {}) {
	const state = {
		columnCount,
		/** One entry per column: its tag, and its cells including the header. */
		columns: [] as { tags: { metadataKey: string; metadataValue: string }[]; cells: string[] }[],
		calls: [] as string[],
		failWith: 0,
		/** Performs the next append but reports a failure, like a timeout. */
		loseNextReply: false
	};
	const column = (i: number) => {
		if (i >= state.columnCount) throw new Error(`Column ${i} is outside the sheet`);
		while (state.columns.length <= i) state.columns.push({ tags: [], cells: [] });
		return state.columns[i];
	};
	const text = (cell: Any): string => {
		const v = cell.userEnteredValue;
		if (!v) return '';
		if (typeof v.stringValue !== 'string') throw new Error('Not stored as text');
		if (v.stringValue.length > 50_000) throw new Error('Cell too long');
		return v.stringValue;
	};
	const lastRow = () => Math.max(0, ...state.columns.map((c) => c.cells.findLastIndex(Boolean) + 1));

	const apply = (request: Any) => {
		const [kind, r] = Object.entries(request)[0] as [string, Any];
		if (kind === 'appendDimension') state.columnCount += r.length;
		else if (kind === 'updateCells')
			r.rows[0].values.forEach((c: Any, i: number) => {
				column(r.start.columnIndex + i).cells[r.start.rowIndex] = text(c);
			});
		else if (kind === 'createDeveloperMetadata') {
			const { metadataKey, metadataValue, location } = r.developerMetadata;
			column(location.dimensionRange.startIndex).tags.push({ metadataKey, metadataValue });
		} else if (kind === 'appendCells') {
			const row = lastRow();
			r.rows[0].values.forEach((c: Any, i: number) => (column(i).cells[row] = text(c)));
		} else throw new Error(`Unknown request ${kind}`);
	};

	const fetchFn: Fetch = async (input, init) => {
		await new Promise((r) => setTimeout(r, 1));
		const url = new URL(String(input));
		const body = init?.body ? JSON.parse(String(init.body)) : undefined;
		const action = url.pathname.split(':')[1] ?? 'get';
		state.calls.push(action);
		if (state.failWith) return json({ error: { message: 'secret answer' } }, state.failWith);
		if (action === 'getByDataFilter')
			return json({
				sheets: [
					{
						properties: { sheetId, gridProperties: { columnCount: state.columnCount } },
						data: [
							{
								columnMetadata: Array.from({ length: state.columnCount }, (_, i) =>
									state.columns[i]?.tags.length ? { developerMetadata: state.columns[i].tags } : {}
								),
								rowData: [
									{ values: state.columns.map((c) => ({ formattedValue: c.cells[0] || undefined })) }
								]
							}
						]
					}
				]
			});
		if (action === 'batchGetByDataFilter') {
			const i = body.dataFilters[0].gridRange.startColumnIndex;
			const cells = Array.from(state.columns[i].cells, (c) => c ?? '');
			return json({ valueRanges: [{ valueRange: { values: [cells] } }] });
		}
		if (action === 'batchUpdate') {
			body.requests.forEach(apply);
			if (state.loseNextReply && body.requests[0].appendCells) {
				state.loseNextReply = false;
				throw new Error('socket closed');
			}
			return json({});
		}
		return json({
			properties: { title: 'Signups' },
			sheets: [{ properties: { sheetId, title: 'Sheet1', sheetType: 'GRID' } }]
		});
	};
	/** Rows as text, header first, ignoring columns with nothing in them. */
	const rows = () =>
		Array.from({ length: lastRow() }, (_, r) => state.columns.map((c) => c.cells[r] ?? ''));
	return { state, fetch: fetchFn, rows };
}

export function fakeNotion() {
	let next = 1;
	const state = {
		properties: { Name: { id: 'title', type: 'title' } } as Record<string, { id: string; type: string }>,
		pages: [] as { id: string; values: Record<string, string> }[],
		calls: [] as string[],
		failWith: 0,
		loseNextReply: false
	};
	const store = (page: { values: Record<string, string> }, properties: Any) => {
		for (const [name, value] of Object.entries(properties) as [string, Any][]) {
			const property = state.properties[name];
			const parts = value[property?.type];
			if (!parts) return false;
			if (parts.length > 100 || parts.some((p: Any) => p.text.content.length > 2000)) return false;
			page.values[property.id] = parts.map((p: Any) => p.text.content).join('');
		}
		return true;
	};
	const fetchFn: Fetch = async (input, init) => {
		await new Promise((r) => setTimeout(r, 1));
		const path = new URL(String(input)).pathname.replace('/v1/', '');
		const body = init?.body ? JSON.parse(String(init.body)) : undefined;
		state.calls.push(`${init?.method} ${path}`);
		if (state.failWith) return json({ message: 'secret answer' }, state.failWith);
		if (path.startsWith('databases/'))
			return json({ title: [{ plain_text: 'Signups' }], data_sources: [{ id: 'ds', name: 'Signups' }] });
		if (path.endsWith('/query')) {
			const found = state.pages.filter((p) => p.values.title === body.filter.rich_text.equals);
			return json({ results: found.map((p) => ({ id: p.id })) });
		}
		if (path.startsWith('data_sources/')) {
			for (const name of Object.keys(body?.properties ?? {}))
				state.properties[name] = { id: `p${next++}`, type: 'rich_text' };
			return json({ properties: state.properties });
		}
		if (path === 'pages') {
			const page = { id: `page${next++}`, values: {} };
			if (!store(page, body.properties)) return json({}, 400);
			state.pages.push(page);
			if (state.loseNextReply) {
				state.loseNextReply = false;
				throw new Error('socket closed');
			}
			return json({ id: page.id });
		}
		const page = state.pages.find((p) => path === `pages/${p.id}`);
		if (!page) return json({}, 404);
		return store(page, body.properties) ? json({ id: page.id }) : json({}, 400);
	};
	/** Pages as { column name: text }. */
	const rows = () =>
		state.pages.map((p) =>
			Object.fromEntries(Object.entries(state.properties).map(([n, { id }]) => [n, p.values[id] ?? '']))
		);
	return { state, fetch: fetchFn, rows };
}
