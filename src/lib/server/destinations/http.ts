/** Its message is shown to the team, so it must never contain answers or credentials. */
export class DestinationError extends Error {
	status: number;
	constructor(message: string, status = 0) {
		super(message);
		this.status = status;
	}
}

export type Fetch = typeof fetch;

/** `explain` turns a status into advice. Response bodies are not quoted: they can echo answers. */
export async function requestJson<T>(
	fetchFn: Fetch,
	url: string,
	init: RequestInit,
	explain: (status: number) => string
): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		let response: Response;
		try {
			response = await fetchFn(url, { ...init, signal: AbortSignal.timeout(8000) });
			if (response.ok) return (await response.json()) as T;
		} catch {
			throw new DestinationError(`${new URL(url).hostname} did not answer in time.`);
		}
		await response.body?.cancel();
		// A 429 means nothing was written, so it is safe to repeat.
		const wait = Number(response.headers.get('retry-after') ?? 1);
		if (response.status !== 429 || attempt > 0 || !(wait <= 2)) {
			throw new DestinationError(explain(response.status), response.status);
		}
		await new Promise((resolve) => setTimeout(resolve, wait * 1000));
	}
}
