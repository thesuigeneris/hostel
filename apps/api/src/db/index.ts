import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '../lib/env';
import * as schema from './schema';

export type DB = ReturnType<typeof createDb>['db'];
/** A database handle or an open transaction; services accept either. */
export type Tx = DB | Parameters<Parameters<DB['transaction']>[0]>[0];

/** Connections each API process keeps open to the database. */
export const DB_POOL_SIZE = 10;

function createDb(url: string) {
  // Just-in-time compilation adds hundreds of milliseconds to short queries, so API sessions turn it off.
  const client = postgres(url, { max: DB_POOL_SIZE, onnotice: () => {}, connection: { jit: 'off' } });
  return { client, db: drizzle(client, { schema }) };
}

let cached: ReturnType<typeof createDb> | null = null;

export function getDb(): DB {
  if (!cached) cached = createDb(env.databaseUrl);
  return cached.db;
}

export async function closeDb() {
  if (cached) {
    await cached.client.end({ timeout: 5 });
    cached = null;
  }
}

export async function pingDb(): Promise<boolean> {
  try {
    await getDb().execute('select 1');
    return true;
  } catch {
    return false;
  }
}

export { schema };
