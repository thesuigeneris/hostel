import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { setClock } from '../src/lib/clock';
import * as insights from '../src/services/insights';
import * as listings from '../src/services/listings';
import { admin, liveHostel, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';

// The owner home in one request: every hostel the owner runs, with the detail and insights of its own endpoints.

let ownerToken: string;
let adminToken: string;

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-09T06:00:00Z');
  ownerToken = await newOwner();
  adminToken = await admin();
});

afterEach(() => setClock(null));

type Row = { hostel: { id: string; status: string }; detail: { id: string } | null; insights: { hostelId: string } | null };

describe('owner home', () => {
  test('lists every hostel the owner runs, oldest first and drafts included, with the detail and insights of their own endpoints', async () => {
    const partner = await liveHostel(ownerToken, adminToken, { partner: true });
    const free = await liveHostel(ownerToken, adminToken);
    const draft = await call('/owner/hostels', {
      token: ownerToken,
      body: { name: 'Draft Hostel', area: 'Kondapur', lat: 17.46, lng: 78.36, genderType: 'girls', contactPhone: '9876500001', foodAvailable: false, amenities: [] },
    });
    expect(draft.status).toBe(201);
    await liveHostel(await newOwner(), adminToken);

    const res = await call('/owner/home', { token: ownerToken });
    expect(res.status).toBe(200);
    const rows = res.body as Row[];
    expect(rows.map((r) => r.hostel.id)).toEqual([partner.hostel.id, free.hostel.id, draft.body.id]);
    expect(rows.map((r) => r.hostel.status)).toEqual(['live', 'live', 'draft']);
    for (const row of rows) {
      expect(row.detail).toEqual((await call(`/owner/hostels/${row.hostel.id}`, { token: ownerToken })).body);
      expect(row.insights).toEqual((await call(`/owner/hostels/${row.hostel.id}/insights`, { token: ownerToken })).body);
    }
  });

  test('an owner or an admin with no hostels gets an empty list; a resident, a hostel manager and a signed-out caller are refused', async () => {
    const { hostel } = await liveHostel(ownerToken, adminToken);
    expect((await call(`/owner/hostels/${hostel.id}/plan`, { token: ownerToken, body: { plan: 'pro' } })).status).toBe(200);
    const manager = await newTenant('Ravi Kumar');
    const added = await call(`/owner/hostels/${hostel.id}/team`, { token: ownerToken, body: { phone: manager.phone, name: 'Ravi Kumar', role: 'manager' } });
    expect(added.status).toBe(201);

    expect((await call('/owner/home', { token: await newOwner() })).body).toEqual([]);
    expect((await call('/owner/home', { token: adminToken })).body).toEqual([]);
    expect((await call('/owner/home', { token: manager.token })).status).toBe(403);
    expect((await call('/owner/home', { token: (await newTenant()).token })).status).toBe(403);
    expect((await call('/owner/home')).status).toBe(401);
  });

  test('a hostel whose detail or insights fail comes back without that part, and the other hostels still load', async () => {
    const a = await liveHostel(ownerToken, adminToken);
    const b = await liveHostel(ownerToken, adminToken);
    const realDetail = listings.ownerHostelDetail;
    const realInsights = insights.ownerInsights;
    const detail = spyOn(listings, 'ownerHostelDetail').mockImplementation(async (user, id) => {
      if (id === a.hostel.id) throw new Error('detail unavailable');
      return realDetail(user, id);
    });
    const insight = spyOn(insights, 'ownerInsights').mockImplementation(async (user, id, month) => {
      if (id === b.hostel.id) throw new Error('insights unavailable');
      return realInsights(user, id, month);
    });
    const logged = spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await call('/owner/home', { token: ownerToken });
      expect(res.status).toBe(200);
      const [first, second] = res.body as Row[];
      expect(first).toMatchObject({ hostel: { id: a.hostel.id }, detail: null, insights: { hostelId: a.hostel.id } });
      expect(second).toMatchObject({ hostel: { id: b.hostel.id }, detail: { id: b.hostel.id }, insights: null });
      expect(logged.mock.calls.map((c) => String(c[0])).sort()).toEqual([`[owner-home] ${a.hostel.id} failed to load`, `[owner-home] ${b.hostel.id} failed to load`].sort());
    } finally {
      detail.mockRestore();
      insight.mockRestore();
      logged.mockRestore();
    }
  });
});
