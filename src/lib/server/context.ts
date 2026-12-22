import type { Db } from './db.ts';
import type { Destination } from './destinations/types.ts';
import type { Vault } from './vault.ts';

export type DestinationKind = 'sheets' | 'notion';

/** Everything the server code needs, so tests can supply their own. */
export type App = {
	db: Db;
	vault: Vault;
	destinations: Record<DestinationKind, Destination>;
	/** Public address without a trailing slash, for example https://sync.example.org */
	url: string;
};
