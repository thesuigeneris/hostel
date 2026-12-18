import { beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { admin } from './fixtures';
import { call, resetDb } from './helpers';

let adminToken: string;

beforeEach(async () => {
  await resetDb();
  adminToken = await admin();
});

const add = (name: string) => call('/admin/food-partners', { token: adminToken, body: { name, cuisine: 'South Indian' } });
const partners = async () => getDb().select().from(schema.foodPartners);
const audits = async () => getDb().select().from(schema.auditEvents).where(eq(schema.auditEvents.action, 'food_partner.add'));

describe('food partners', () => {
  test('a name already used, in any case or with surrounding spaces, is refused and stores nothing', async () => {
    expect((await add('Spice Route')).status).toBe(201);
    for (const name of ['Spice Route', 'spice route', '  SPICE ROUTE  ']) {
      const res = await add(name);
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ error: 'invalid_state', message: 'A food partner with this name already exists.' });
    }
    expect(await partners()).toHaveLength(1);
    expect(await audits()).toHaveLength(1);
  });

  test('renaming onto another partner is refused; changing the case of its own name is allowed', async () => {
    const first = (await add('Spice Route')).body.id as string;
    const second = (await add('Tiffin Box')).body.id as string;
    const clash = await call(`/admin/food-partners/${second}`, { token: adminToken, method: 'PATCH', body: { name: 'spice route' } });
    expect(clash.status).toBe(409);
    expect((await partners()).find((p) => p.id === second)?.name).toBe('Tiffin Box');
    const own = await call(`/admin/food-partners/${first}`, { token: adminToken, method: 'PATCH', body: { name: 'SPICE ROUTE' } });
    expect(own.status).toBe(200);
    expect(own.body.name).toBe('SPICE ROUTE');
  });

  test('twenty identical requests at once store one partner; the rest are refused', async () => {
    const res = await Promise.all(Array.from({ length: 20 }, () => add('Annapurna Kitchen')));
    expect(res.filter((r) => r.status === 201)).toHaveLength(1);
    expect(res.filter((r) => r.status === 409)).toHaveLength(19);
    expect(await partners()).toHaveLength(1);
    expect(await audits()).toHaveLength(1);
  });
});
