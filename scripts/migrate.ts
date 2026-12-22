// Creates any missing tables. Runs before each build.
import { existsSync } from 'node:fs';
import { createDb, migrate } from '../src/lib/server/db.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const url = process.env.DATABASE_URL;
if (!url) {
	console.error('DATABASE_URL is not set, so the database tables could not be created.');
	process.exit(1);
}
const db = await createDb(url, process.env.DATABASE_TOKEN);
await migrate(db);
db.close();
console.log('Database is up to date.');
