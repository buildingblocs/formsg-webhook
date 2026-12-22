import { DestinationError, requestJson, type Fetch } from './http.ts';
import { cut, type Destination, type Target, type WriteJob } from './types.ts';

const API = 'https://sheets.googleapis.com/v4/spreadsheets';
const MAX_CELL = 50_000;
const RESPONSE = { key: 'response', label: 'Response ID' };
const SUBMITTED = { key: 'submitted', label: 'Submitted (SGT)' };

type Header = { key: string; label: string };
type Layout = { columnCount: number; nextFree: number; at: Map<string, number> };

/** Our columns carry hidden metadata, so people can rename and move them. */
export class SheetsDestination implements Destination {
	#email: string;
	#token: () => Promise<string>;
	#fetch: Fetch;

	constructor(email: string, token: () => Promise<string>, fetchFn: Fetch = fetch) {
		this.#email = email;
		this.#token = token;
		this.#fetch = fetchFn;
	}

	async #call<T>(path: string, body?: object): Promise<T> {
		return requestJson<T>(
			this.#fetch,
			`${API}/${path}`,
			{
				method: body ? 'POST' : 'GET',
				headers: {
					authorization: `Bearer ${await this.#token()}`,
					'content-type': 'application/json'
				},
				body: body && JSON.stringify(body)
			},
			(status) => {
				if (status === 403) return `Google refused access. Share the sheet with ${this.#email} as an Editor.`;
				if (status === 404) return 'Google could not find this sheet. It may have been deleted.';
				if (status === 429) return 'Google Sheets is receiving too many requests. Try again in a minute.';
				return `Google Sheets returned an error (${status}).`;
			}
		);
	}

	async inspect(link: string) {
		const id = /\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,})/.exec(link)?.[1];
		if (!id) throw new DestinationError('Paste the full link to a Google Sheet.');
		const found = await this.#call<{
			properties: { title: string };
			sheets: { properties: { sheetId: number; title: string; sheetType: string } }[];
		}>(`${id}?fields=properties.title,sheets.properties(sheetId,title,sheetType)`);
		return {
			id,
			title: found.properties.title,
			options: found.sheets
				.filter((s) => s.properties.sheetType === 'GRID')
				.map((s) => ({ id: String(s.properties.sheetId ?? 0), name: s.properties.title }))
		};
	}

	async #layout(formId: string, target: Target): Promise<Layout> {
		const fields =
			'sheets(properties(sheetId,gridProperties.columnCount),data(' +
			'columnMetadata.developerMetadata(metadataKey,metadataValue),rowData.values.formattedValue))';
		const found = await this.#call<{
			sheets?: {
				properties: { sheetId?: number; gridProperties: { columnCount: number } };
				data?: {
					columnMetadata?: { developerMetadata?: { metadataKey: string; metadataValue: string }[] }[];
					rowData?: { values?: { formattedValue?: string }[] }[];
				}[];
			}[];
		}>(`${target.id}:getByDataFilter?fields=${encodeURIComponent(fields)}`, {
			dataFilters: [
				{ gridRange: { sheetId: Number(target.optionId), startRowIndex: 0, endRowIndex: 1 } }
			]
		});
		const sheet = found.sheets?.find((s) => (s.properties.sheetId ?? 0) === Number(target.optionId));
		if (!sheet) throw new DestinationError('This tab is no longer in the sheet.', 404);

		const at = new Map<string, number>();
		let nextFree = 0;
		const grid = sheet.data?.[0];
		grid?.columnMetadata?.forEach((column, index) => {
			for (const item of column.developerMetadata ?? []) {
				if (!item.metadataKey.startsWith('formsg-sync:')) continue;
				nextFree = Math.max(nextFree, index + 1);
				if (item.metadataKey === `formsg-sync:${formId}`) at.set(item.metadataValue, index);
			}
		});
		grid?.rowData?.[0]?.values?.forEach((cell, index) => {
			if (cell.formattedValue) nextFree = Math.max(nextFree, index + 1);
		});
		return { columnCount: sheet.properties.gridProperties.columnCount, nextFree, at };
	}

	async #ensure(job: Pick<WriteJob, 'formId' | 'target' | 'lockColumns'>, headers: Header[]) {
		const layout = await this.#layout(job.formId, job.target);
		if (headers.every((h) => layout.at.has(h.key))) return layout;

		return job.lockColumns(async () => {
			const fresh = await this.#layout(job.formId, job.target);
			const missing = headers.filter((h) => !fresh.at.has(h.key));
			if (missing.length === 0) return fresh;
			const sheetId = Number(job.target.optionId);
			const extra = fresh.nextFree + missing.length - fresh.columnCount;
			await this.#call(`${job.target.id}:batchUpdate`, {
				requests: [
					...(extra > 0
						? [{ appendDimension: { sheetId, dimension: 'COLUMNS', length: extra } }]
						: []),
					{
						updateCells: {
							start: { sheetId, rowIndex: 0, columnIndex: fresh.nextFree },
							rows: [{ values: missing.map((h) => cell(h.label)) }],
							fields: 'userEnteredValue'
						}
					},
					...missing.map((h, i) => ({
						createDeveloperMetadata: {
							developerMetadata: {
								metadataKey: `formsg-sync:${job.formId}`,
								metadataValue: h.key,
								visibility: 'DOCUMENT',
								location: {
									dimensionRange: {
										sheetId,
										dimension: 'COLUMNS',
										startIndex: fresh.nextFree + i,
										endIndex: fresh.nextFree + i + 1
									}
								}
							}
						}
					}))
				]
			});
			missing.forEach((h, i) => fresh.at.set(h.key, fresh.nextFree + i));
			return fresh;
		});
	}

	async prepare(job: Pick<WriteJob, 'formId' | 'target' | 'lockColumns'>) {
		await this.#ensure(job, [RESPONSE, SUBMITTED]);
	}

	async #findRow(target: Target, column: number, responseId: string): Promise<number> {
		const found = await this.#call<{
			valueRanges?: { valueRange: { values?: string[][] } }[];
		}>(`${target.id}/values:batchGetByDataFilter`, {
			majorDimension: 'COLUMNS',
			dataFilters: [
				{
					gridRange: {
						sheetId: Number(target.optionId),
						startColumnIndex: column,
						endColumnIndex: column + 1
					}
				}
			]
		});
		return found.valueRanges?.[0]?.valueRange.values?.[0]?.indexOf(responseId) ?? -1;
	}

	async write(job: WriteJob): Promise<null> {
		const { at } = await this.#ensure(job, [RESPONSE, ...job.columns]);
		const sheetId = Number(job.target.optionId);
		const values = [{ ...RESPONSE, value: job.responseId }, ...job.columns];

		const row = job.mayExist
			? await this.#findRow(job.target, at.get(RESPONSE.key)!, job.responseId)
			: -1;
		if (row >= 0) {
			await this.#call(`${job.target.id}:batchUpdate`, {
				requests: values.map((c) => ({
					updateCells: {
						start: { sheetId, rowIndex: row, columnIndex: at.get(c.key) },
						rows: [{ values: [cell(c.value)] }],
						fields: 'userEnteredValue'
					}
				}))
			});
			return null;
		}

		const cells: object[] = Array.from(
			{ length: Math.max(...values.map((c) => at.get(c.key)!)) + 1 },
			() => ({})
		);
		for (const c of values) cells[at.get(c.key)!] = cell(c.value);
		await this.#call(`${job.target.id}:batchUpdate`, {
			requests: [{ appendCells: { sheetId, rows: [{ values: cells }], fields: 'userEnteredValue' } }]
		});
		return null;
	}
}

/** `stringValue` is stored exactly as given, so "=1+1" and "0042" stay as text. */
const cell = (text: string) =>
	text === '' ? {} : { userEnteredValue: { stringValue: cut(text, MAX_CELL) } };
