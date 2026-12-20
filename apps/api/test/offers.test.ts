import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { grantStaff } from '../src/services/staff';
import { activeSubscriber, admin, liveHostel, newOwner, newTenant, nextPhone } from './fixtures';
import { call, login, resetDb } from './helpers';

// PRP-18: partner offers. The whole system, with no partner seeded: an admin adds each brand once its deal is signed.

let adminToken: string;

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-20T06:00:00Z');
  adminToken = await admin();
});

afterEach(() => setClock(null));

async function brand(name = 'Test Brand') {
  const res = await call('/admin/brands', { token: adminToken, body: { name, description: 'Meals delivered', link: 'https://example.com' } });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

async function offer(brandId: string, body: Record<string, unknown> = {}) {
  const res = await call('/admin/offers', {
    token: adminToken,
    body: { brandId, title: '20% off your first order', details: 'Up to ₹100.', terms: 'New users only.', code: 'HOSTELS20', startsOn: '2026-11-01', endsOn: '2026-11-30', audience: 'everyone', ...body },
  });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

const visible = async (token: string) => ((await call('/offers', { token })).body as { id: string }[]).map((o) => o.id);

describe('offers', () => {
  test('nothing until an admin adds one; the code shows only after a claim; a second claim returns the same code', async () => {
    const t = await newTenant();
    expect((await call('/offers', { token: t.token })).body).toEqual([]);
    expect((await call('/offers')).status).toBe(401);

    const id = await offer(await brand());
    const [listed] = (await call('/offers', { token: t.token })).body;
    expect(listed).toMatchObject({ id, title: '20% off your first order', brand: { name: 'Test Brand', link: 'https://example.com' }, claimed: false, code: null });

    const claim = await call(`/offers/${id}/claim`, { token: t.token, method: 'POST' });
    expect(claim.status).toBe(200);
    expect(claim.body).toMatchObject({ code: 'HOSTELS20' });
    expect((await call(`/offers/${id}/claim`, { token: t.token, method: 'POST' })).body.code).toBe('HOSTELS20');
    expect((await call('/offers', { token: t.token })).body[0]).toMatchObject({ claimed: true, code: 'HOSTELS20' });
    const [reported] = (await call('/admin/offers', { token: adminToken })).body;
    expect(reported).toMatchObject({ id, claims: 1 });
  });

  test('only active, in-date offers of active brands, for the right people', async () => {
    const b = await brand();
    const live = await offer(b);
    const paused = await offer(b, { active: false });
    const later = await offer(b, { startsOn: '2026-12-01', endsOn: '2026-12-31' });
    const over = await offer(b, { startsOn: '2026-10-01', endsOn: '2026-10-31' });
    const forResidents = await offer(b, { audience: 'residents' });
    const forOwners = await offer(b, { audience: 'owners' });

    const t = await newTenant();
    expect(await visible(t.token)).toEqual([live]);
    expect(await visible(t.token)).not.toContain(paused);
    expect(await visible(t.token)).not.toContain(later);
    expect(await visible(t.token)).not.toContain(over);

    // A resident with a running plan sees the residents' offer; an owner sees the owners' one.
    const ownerToken = await newOwner();
    const { hostel, rooms } = await liveHostel(ownerToken, adminToken, { partner: true });
    await activeSubscriber(t.token, hostel.id, rooms[0]!.id);
    expect((await visible(t.token)).sort()).toEqual([live, forResidents].sort());
    expect((await visible(ownerToken)).sort()).toEqual([live, forOwners].sort());

    // A brand switched off takes its offers with it.
    expect((await call(`/admin/brands/${b}`, { token: adminToken, method: 'PATCH', body: { active: false } })).status).toBe(200);
    expect(await visible(t.token)).toEqual([]);
  });

  test('a total limit holds when two people claim the last coupon at once', async () => {
    const id = await offer(await brand(), { totalLimit: 1 });
    const [a, b] = [await newTenant(), await newTenant()];
    const results = await Promise.all([a, b].map((p) => call(`/offers/${id}/claim`, { token: p.token, method: 'POST' })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body.message).toBe('This offer has run out');
    // Used up: it no longer shows to people who didn't claim it, but the winner keeps their code.
    const c = await newTenant();
    expect(await visible(c.token)).toEqual([]);
    const winner = [a, b][results.findIndex((r) => r.status === 200)]!;
    expect((await call('/offers', { token: winner.token })).body).toMatchObject([{ id, claimed: true, code: 'HOSTELS20' }]);
  });

  test('only admins manage brands and offers; field staff and residents cannot', async () => {
    const repPhone = nextPhone();
    await login(repPhone);
    await grantStaff(repPhone);
    const rep = await login(repPhone);
    const t = await newTenant();
    for (const token of [rep, t.token]) {
      expect((await call('/admin/brands', { token, body: { name: 'X', description: '', link: 'https://example.com' } })).status).toBe(403);
      expect((await call('/admin/offers', { token })).status).toBe(403);
    }
    // An offer needs a code or a link, and ends on or after it starts.
    const b = await brand();
    const bad = await call('/admin/offers', { token: adminToken, body: { brandId: b, title: 'T', details: '', terms: '', startsOn: '2026-11-10', endsOn: '2026-11-01', audience: 'everyone' } });
    expect(bad.status).toBe(400);
  });

  test('brands list by name; an admin switches an offer off and on again; an unknown offer or a bad body is refused', async () => {
    expect((await call('/admin/brands', { token: adminToken })).body).toEqual([]);
    const zeta = await brand('Zeta Meals');
    const alpha = await brand('Alpha Laundry');
    const brands = (await call('/admin/brands', { token: adminToken })).body as { id: string; name: string; active: boolean }[];
    expect(brands.map((x) => [x.id, x.name, x.active])).toEqual([
      [alpha, 'Alpha Laundry', true],
      [zeta, 'Zeta Meals', true],
    ]);

    const id = await offer(zeta);
    const t = await newTenant();
    expect(await visible(t.token)).toEqual([id]);
    const off = await call(`/admin/offers/${id}`, { token: adminToken, method: 'PATCH', body: { active: false } });
    expect(off.status).toBe(200);
    expect(off.body).toMatchObject({ id, active: false, brand: { id: zeta, name: 'Zeta Meals' } });
    expect(await visible(t.token)).toEqual([]);
    expect((await call(`/admin/offers/${id}`, { token: adminToken, method: 'PATCH', body: { active: true } })).body).toMatchObject({ id, active: true });
    expect(await visible(t.token)).toEqual([id]);

    expect((await call('/admin/offers/ofr_missing', { token: adminToken, method: 'PATCH', body: { active: false } })).status).toBe(404);
    for (const body of [{}, { active: 'no' }, { active: null }]) {
      expect((await call(`/admin/offers/${id}`, { token: adminToken, method: 'PATCH', body })).status).toBe(400);
    }
    expect((await call('/admin/brands', { token: t.token })).status).toBe(403);
    expect((await call(`/admin/offers/${id}`, { token: t.token, method: 'PATCH', body: { active: false } })).status).toBe(403);
    expect((await call(`/admin/offers/${id}`, { method: 'PATCH', body: { active: false } })).status).toBe(401);
    expect(await visible(t.token)).toEqual([id]);
    const switched = (await getDb().select().from(schema.auditEvents)).filter((a) => a.action === 'offer.update').map((a) => a.summary);
    expect(switched.sort()).toEqual(['Zeta Meals: 20% off your first order switched off', 'Zeta Meals: 20% off your first order switched on']);
  });

  test('my export has my claims; deleting my account removes them, and the brand keeps its count', async () => {
    const id = await offer(await brand());
    const t = await newTenant();
    await call(`/offers/${id}/claim`, { token: t.token, method: 'POST' });
    expect((await call('/me/export', { token: t.token })).body.offerClaims).toMatchObject([{ offerId: id }]);

    await call('/auth/otp', { body: { phone: t.phone } });
    expect((await call('/me/delete', { token: t.token, body: { confirm: 'DELETE', otp: '123456' } })).body).toEqual({ ok: true });
    expect(await getDb().select().from(schema.offerClaims)).toEqual([]);
    expect((await call('/admin/offers', { token: adminToken })).body[0]).toMatchObject({ id, claims: 1 });
  });
});
