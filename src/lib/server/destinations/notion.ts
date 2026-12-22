import type { Db } from '../db.ts';
import { DestinationError, requestJson, type Fetch } from './http.ts';
import { cut, type Destination, type Target, type WriteJob } from './types.ts';

const API = 'https://api.notion.com/v1';
const PIECE = 2000;
const MAX_TEXT = PIECE * 100;
const MAX_NAME = 100;
const SUBMITTED = { key: 'submitted', label: 'Submitted (SGT)' };

type Header = { key: string; label: string };
type Property = { id: string; type: string; name: string };
type Layout = { title: string; properties: Property[]; names: Map<string, string> };

/** The Response ID is the page title. Other columns are remembered by Notion's property ID. */
export class NotionDestination implements Destination {
	#db: Db;
	#token: string;
	#fetch: Fetch;

	constructor(db: Db, token: string, fetchFn: Fetch = fetch) {
		this.#db = db;
		this.#token = token;
		this.#fetch = fetchFn;
	}

	#call<T>(method: string, path: string, body?: object): Promise<T> {
		return requestJson<T>(
			this.#fetch,
			`${API}/${path}`,
			{
				method,
				headers: {
					authorization: `Bearer ${this.#token}`,
					'notion-version': '2026-12-01',
					'content-type': 'application/json'
				},
				body: body && JSON.stringify(body)
			},
			(status) => {
				if (status === 401) return 'Notion did not accept the app’s connection token.';
				if (status === 403) return 'The app’s Notion connection needs permission to read, insert and update content.';
				if (status === 404)
					return 'Notion could not find this database. Open it, choose ••• → Connections, and add this app.';
				if (status === 429) return 'Notion is receiving too many requests. Try again in a minute.';
				return `Notion returned an error (${status}).`;
			}
		);
	}

	async inspect(link: string) {
		let path = '';
		try {
			path = new URL(link.trim()).pathname;
		} catch {
			// Falls through to the message below.
		}
		const id = /([0-9a-f]{32})$/i.exec(path.replaceAll('-', ''))?.[1];
		if (!id) throw new DestinationError('Paste the full link to a Notion database.');
		const found = await this.#call<{
			title?: { plain_text: string }[];
			data_sources: { id: string; name: string }[];
		}>('GET', `databases/${id}`);
		const title = found.title?.map((t) => t.plain_text).join('') || 'Untitled database';
		return {
			id,
			title,
			options: found.data_sources.map((s) => ({ id: s.id, name: s.name || title }))
		};
	}

	async #layout(formId: string, target: Target): Promise<Layout> {
		const [found, saved] = await Promise.all([
			this.#call<{ properties: Record<string, Omit<Property, 'name'>> }>(
				'GET',
				`data_sources/${target.optionId}`
			),
			this.#db.execute({
				sql: 'SELECT key, property_id FROM notion_columns WHERE form_id = ?',
				args: [formId]
			})
		]);
		return this.#read(found.properties, new Map(saved.rows.map((r) => [String(r.key), String(r.property_id)])));
	}

	#read(live: Record<string, Omit<Property, 'name'>>, ids: Map<string, string>): Layout {
		const properties = Object.entries(live).map(([name, p]) => ({ id: p.id, type: p.type, name }));
		const names = new Map<string, string>();
		for (const [key, id] of ids) {
			// A deleted column, or one changed to another type, counts as missing.
			const property = properties.find((p) => p.id === id && p.type === 'rich_text');
			if (property) names.set(key, property.name);
		}
		const title = properties.find((p) => p.type === 'title');
		if (!title) throw new DestinationError('This Notion database has no title column.');
		return { title: title.name, properties, names };
	}

	async #ensure(job: Pick<WriteJob, 'formId' | 'target' | 'lockColumns'>, headers: Header[]) {
		const layout = await this.#layout(job.formId, job.target);
		if (headers.every((h) => layout.names.has(h.key))) return layout;

		return job.lockColumns(async () => {
			const fresh = await this.#layout(job.formId, job.target);
			const mine = new Set(fresh.names.values());
			const taken = new Set(fresh.properties.map((p) => p.name.toLowerCase()));
			// A same-named text column we have not claimed is one a timed-out attempt created,
			// or one the team set up for this question.
			const unclaimed = new Map(
				fresh.properties
					.filter((p) => p.type === 'rich_text' && !mine.has(p.name))
					.map((p) => [p.name, p])
			);
			const create: Record<string, object> = {};
			const chosen = new Map<string, string>();
			for (const { key, label } of headers) {
				if (fresh.names.has(key)) continue;
				const base = label.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) || key;
				let name = base;
				for (let n = 2; ; n++) {
					if (unclaimed.delete(name)) break;
					if (!taken.has(name.toLowerCase())) {
						create[name] = { rich_text: {} };
						break;
					}
					name = `${base} (${n})`;
				}
				taken.add(name.toLowerCase());
				chosen.set(key, name);
			}
			if (chosen.size === 0) return fresh;

			const live = Object.keys(create).length
				? (
						await this.#call<{ properties: Record<string, Omit<Property, 'name'>> }>(
							'PATCH',
							`data_sources/${job.target.optionId}`,
							{ properties: create }
						)
					).properties
				: Object.fromEntries(fresh.properties.map((p) => [p.name, p]));

			await this.#db.batch(
				[...chosen].map(([key, name]) => {
					if (!live[name]) throw new DestinationError('Notion did not create a column.');
					return {
						sql: `INSERT INTO notion_columns (form_id, key, property_id) VALUES (?, ?, ?)
							ON CONFLICT (form_id, key) DO UPDATE SET property_id = excluded.property_id`,
						args: [job.formId, key, live[name].id]
					};
				}),
				'write'
			);
			for (const [key, name] of chosen) fresh.names.set(key, name);
			return fresh;
		});
	}

	async prepare(job: Pick<WriteJob, 'formId' | 'target' | 'lockColumns'>) {
		await this.#ensure(job, [SUBMITTED]);
	}

	async write(job: WriteJob): Promise<string> {
		const { title, names } = await this.#ensure(job, job.columns);
		const properties: Record<string, object> = {
			[title]: { title: [{ text: { content: job.responseId } }] }
		};
		for (const c of job.columns) properties[names.get(c.key)!] = { rich_text: pieces(c.value) };

		if (job.ref) {
			try {
				await this.#call('PATCH', `pages/${job.ref}`, { properties });
				return job.ref;
			} catch (error) {
				// The page was deleted. Anything else is a real failure.
				if (!(error instanceof DestinationError && [400, 404].includes(error.status))) throw error;
			}
		}
		if (job.mayExist) {
			const found = await this.#call<{ results: { id: string }[] }>(
				'POST',
				`data_sources/${job.target.optionId}/query`,
				{
					filter: { property: title, rich_text: { equals: job.responseId } },
					result_type: 'page',
					page_size: 1
				}
			);
			const id = found.results[0]?.id;
			if (id) {
				await this.#call('PATCH', `pages/${id}`, { properties });
				return id;
			}
		}
		const page = await this.#call<{ id: string }>('POST', 'pages', {
			parent: { type: 'data_source_id', data_source_id: job.target.optionId },
			properties
		});
		return page.id;
	}
}

function pieces(text: string) {
	const whole = cut(text, MAX_TEXT);
	const parts = [];
	for (let i = 0; i < whole.length; i += PIECE) {
		parts.push({ text: { content: whole.slice(i, i + PIECE) } });
	}
	return parts;
}
