import { describe, expect, test } from 'bun:test';
import { newId, SHARING_TYPES } from '@hostels/shared';
import { getTableName, sql } from 'drizzle-orm';
import { DB_POOL_SIZE, getDb, schema } from '../src/db';
import { ALL_TABLES, seed } from '../src/db/seed';
import { resetDb } from './helpers';

/** Ten resets of an empty database take about 20 ms each at worst, so one second leaves fivefold headroom. */
const TEN_RESETS_BUDGET_MS = 1000;

async function filledTables() {
  const query = ALL_TABLES.map((t) => `select '${t}' as name, count(*)::int as n from "${t}"`).join(' union all ');
  const rows = (await getDb().execute(sql.raw(query))) as unknown as { name: string; n: number }[];
  return rows.filter((r) => r.n > 0).map((r) => r.name);
}

describe('test database reset', () => {
  test('empties every table after a full seed, including rows that reference each other', async () => {
    await resetDb();
    await seed(getDb(), '2026-10-24');
    const parentAndChildren = [schema.users, schema.hostels, schema.roomTypes, schema.subscriptions].map(getTableName);
    expect(await filledTables()).toEqual(expect.arrayContaining(parentAndChildren));
    await resetDb();
    expect(await filledTables()).toEqual([]);
  });

  test('foreign keys are enforced again once the reset has committed', async () => {
    await resetDb();
    const orphan = () =>
      getDb()
        .insert(schema.roomTypes)
        .values({ id: newId('rmt'), hostelId: newId('hst'), sharing: SHARING_TYPES[0], monthlyRent: 9000, totalBeds: 1, bedsAvailable: 1 })
        .then(() => 'stored', (e: Error) => String((e.cause as Error | undefined)?.message));
    const results = await Promise.all(Array.from({ length: DB_POOL_SIZE }, orphan));
    expect(results.every((m) => m.includes('foreign key'))).toBe(true);
    expect(await filledTables()).toEqual([]);
  });

  test('ten resets of an empty database stay within the budget', async () => {
    await resetDb();
    const started = performance.now();
    for (let i = 0; i < 10; i++) await resetDb();
    expect(performance.now() - started).toBeLessThan(TEN_RESETS_BUDGET_MS);
  });
});
