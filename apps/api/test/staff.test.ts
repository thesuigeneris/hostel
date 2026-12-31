import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { standardsFor } from '@hostels/shared';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { adminRoutes } from '../src/routes/admin';
import { grantStaff, revokeStaff, STAFF_ROUTES } from '../src/services/staff';
import { addListingPhoto, admin, liveHostel, newOwner, nextPhone } from './fixtures';
import { call, login, resetDb } from './helpers';

// PRP-13: a field rep's account. It onboards hostels and never sees fees or money.

let adminToken: string;
let staffToken: string;
let staffPhone: string;

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-09T06:00:00Z');
  adminToken = await admin();
  staffPhone = nextPhone();
  await login(staffPhone);
  await grantStaff(staffPhone);
  // Signing in again must keep the role.
  staffToken = await login(staffPhone);
});

afterEach(() => setClock(null));

/** Every admin route as "METHOD /path", read from the router itself so new routes are checked too. */
const ROUTES = adminRoutes.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path}`);

/** Fills in route parameters; the guard answers before anything is looked up. */
const concrete = (path: string) => path.replace(':action{hide|unhide|keep}', 'hide').replace(':type', 'post').replace(/:[a-zA-Z]+/g, 'none');

/** A listing its owner submitted that nobody has reviewed yet. */
async function submitted() {
  const owner = await newOwner();
  const body = { name: `Queue ${nextPhone().slice(-5)}`, area: 'Ameerpet', lat: 17.43, lng: 78.44, genderType: 'coliving', contactPhone: '9876500000', foodAvailable: true, amenities: ['WiFi'] };
  const id = (await call('/owner/hostels', { token: owner, body })).body.id as string;
  await call(`/owner/hostels/${id}/rooms`, { token: owner, body: { sharing: '2-sharing', monthlyRent: 9000, totalBeds: 4, bedsAvailable: 2, advanceAmount: 0 } });
  await addListingPhoto(owner, id);
  expect((await call(`/owner/hostels/${id}/submit`, { token: owner, method: 'POST' })).status).toBe(200);
  return id;
}

const hasFee = (body: unknown) => /"platformFeePct":\d/.test(JSON.stringify(body));

describe('deny by default', () => {
  test('staff reach their routes and get 403 on every other admin route', async () => {
    expect(ROUTES.length).toBeGreaterThan(30);
    for (const route of STAFF_ROUTES) expect(ROUTES).toContain(route);
    for (const route of ROUTES) {
      const [method, path] = route.split(' ') as [string, string];
      const res = await call(concrete(path), { token: staffToken, method, body: method === 'GET' ? undefined : {} });
      const seen = { route, forbidden: res.status === 403 };
      expect(seen).toEqual({ route, forbidden: !STAFF_ROUTES.has(route) });
    }
  });
});

describe('no fees', () => {
  test('hostel list, detail, approve, reject and re-check give staff a null fee; admins still see it', async () => {
    const { hostel } = await liveHostel(await newOwner(), adminToken, { partner: true });

    const list = (await call('/admin/hostels', { token: staffToken })).body as { platformFeePct: number | null }[];
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((h) => h.platformFeePct === null)).toBe(true);
    expect((await call(`/admin/hostels/${hostel.id}`, { token: staffToken })).body.platformFeePct).toBeNull();
    expect((await call(`/admin/hostels/${hostel.id}`, { token: adminToken })).body.platformFeePct).toBe(10);
    expect(((await call('/admin/hostels', { token: adminToken })).body as { platformFeePct: number }[]).every((h) => typeof h.platformFeePct === 'number')).toBe(true);

    const approved = await call(`/admin/hostels/${await submitted()}/approve`, { token: staffToken, method: 'POST' });
    expect(approved.status).toBe(200);
    expect(approved.body).toMatchObject({ status: 'live', platformFeePct: null });
    const rejected = await call(`/admin/hostels/${await submitted()}/reject`, { token: staffToken, body: { reason: 'Photos are of another building' } });
    expect(rejected.status).toBe(200);
    expect(rejected.body).toMatchObject({ status: 'rejected', platformFeePct: null });

    // The partner moved: the rep visits and records the new check.
    await getDb().update(schema.hostels).set({ partnerRecheckSince: new Date() }).where(eq(schema.hostels.id, hostel.id));
    const checklist = standardsFor(true).map((s) => s.id);
    const recheck = await call(`/admin/hostels/${hostel.id}/partner/recheck`, { token: staffToken, body: { checklist, note: 'Visited the new address' } });
    expect(recheck.status).toBe(200);
    expect(recheck.body.platformFeePct).toBeNull();

    for (const path of ['/admin/partner-applications?status=verified', '/admin/listing-changes']) {
      const res = await call(path, { token: staffToken });
      expect(res.status).toBe(200);
      expect(hasFee(res.body)).toBe(false);
    }
  });
});

describe('stats', () => {
  test('staff get five counts and nothing about money, bills or moderation', async () => {
    const mine = (await call('/admin/stats', { token: staffToken })).body;
    expect(Object.keys(mine).sort()).toEqual(['listingChanges7d', 'listingsPending', 'liveHostels', 'partnerRechecks', 'partnersApplied']);
    const full = (await call('/admin/stats', { token: adminToken })).body;
    expect(full.revenue).toBeDefined();
    expect(full).toMatchObject(mine);
  });
});

describe('granting', () => {
  test('grant and revoke on the server; refused for an admin or a hostel owner; staff cannot delete themselves', async () => {
    expect((await call('/me', { token: staffToken })).body.role).toBe('staff');
    expect((await call('/me/deletion', { token: staffToken })).body).toEqual({ canDelete: false, reason: 'Staff accounts are removed by the platform team, not here.' });

    await expect(grantStaff('9000000001')).rejects.toThrow('already an admin');
    const ownerPhone = nextPhone();
    await liveHostel(await login(ownerPhone, 'owner'), adminToken);
    await expect(grantStaff(ownerPhone)).rejects.toThrow('owns a hostel');
    await expect(grantStaff(nextPhone())).rejects.toThrow('No account');

    // Revoking takes effect on the open session at its next request.
    expect(await revokeStaff(staffPhone)).toMatchObject({ wasStaff: true, user: { role: 'tenant' } });
    expect((await call('/admin/stats', { token: staffToken })).status).toBe(403);
    expect((await revokeStaff(staffPhone)).wasStaff).toBe(false);
  });
});
