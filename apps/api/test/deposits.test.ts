import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { activeSubscriber, admin, liveHostel, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';

// PRP-20: the deposit an owner takes from a resident they added, and what they return, recorded where both can see it.

let ownerToken: string;
let adminToken: string;

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-20T06:00:00Z');
  ownerToken = await newOwner();
  adminToken = await admin();
});

afterEach(() => setClock(null));

async function hostel(plan: 'free' | 'pro' = 'pro', opts: { partner?: boolean } = {}) {
  const h = await liveHostel(ownerToken, adminToken, opts);
  if (plan === 'pro' && !opts.partner) expect((await call(`/owner/hostels/${h.hostel.id}/plan`, { token: ownerToken, body: { plan: 'pro' } })).status).toBe(200);
  return h;
}

/** An owner-added resident who has signed in and accepted the stay. */
async function resident(hostelId: string) {
  const t = await newTenant('Kavya Rao');
  const added = await call(`/owner/hostels/${hostelId}/residents`, { token: ownerToken, body: { phone: t.phone, name: 'Kavya Rao', monthlyRent: 7000, startDate: '2026-11-01' } });
  expect(added.status).toBe(201);
  const rid = added.body.id as string;
  expect((await call(`/me/residencies/${rid}/accept`, { token: t.token, method: 'POST' })).status).toBe(200);
  return { ...t, rid };
}

const DEPOSIT = { amount: 14000, receivedOn: '2026-11-01', method: 'upi', note: 'Two months' };
const record = (hostelId: string, rid: string, body: Record<string, unknown> = DEPOSIT, token = ownerToken) =>
  call(`/owner/hostels/${hostelId}/residents/${rid}/deposit`, { token, method: 'PUT', body });
const refund = (hostelId: string, rid: string, body: Record<string, unknown>, token = ownerToken) =>
  call(`/owner/hostels/${hostelId}/residents/${rid}/deposit/refund`, { token, body });

describe('recording and refunding', () => {
  test('the owner records and corrects a deposit; the total held counts it; the resident sees the same record', async () => {
    const { hostel: h } = await hostel();
    const r = await resident(h.id);
    expect((await record(h.id, r.rid)).status).toBe(200);
    expect((await record(h.id, r.rid, { ...DEPOSIT, amount: 15000 })).body).toMatchObject({ amount: 15000, refundAmount: null });
    expect((await call(`/owner/hostels/${h.id}/deposits`, { token: ownerToken })).body).toMatchObject({ held: 15000, deposits: [{ residencyId: r.rid, amount: 15000 }] });

    const [stay] = (await call('/me/residencies', { token: r.token })).body;
    expect(stay.deposit).toMatchObject({ amount: 15000, receivedOn: '2026-11-01', method: 'upi', refundedOn: null });
  });

  test('a refund itemises deductions, never goes below zero, and is final', async () => {
    const { hostel: h } = await hostel();
    const r = await resident(h.id);
    await record(h.id, r.rid);
    const deductions = [
      { reason: 'Broken cupboard lock', amount: 800 },
      { reason: 'Unpaid electricity', amount: 1200 },
    ];
    expect((await refund(h.id, r.rid, { deductions: [{ reason: 'Everything', amount: 14001 }], refundedOn: '2026-11-20', method: 'upi' })).status).toBe(400);
    expect((await refund(h.id, r.rid, { deductions, refundedOn: '2026-11-21', method: 'upi' })).status).toBe(400);

    const done = await refund(h.id, r.rid, { deductions, refundedOn: '2026-11-20', method: 'bank' });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ refundAmount: 12000, refundedOn: '2026-11-20', refundMethod: 'bank', deductions });
    expect((await refund(h.id, r.rid, { deductions: [], refundedOn: '2026-11-20', method: 'cash' })).status).toBe(409);
    expect((await record(h.id, r.rid, { ...DEPOSIT, amount: 1 })).status).toBe(409);
    expect((await call(`/owner/hostels/${h.id}/deposits`, { token: ownerToken })).body.held).toBe(0);

    const [stay] = (await call('/me/residencies', { token: r.token })).body;
    expect(stay.deposit).toMatchObject({ refundAmount: 12000, deductions });
  });

  test('a refund needs a deposit first; two refunds at once leave one', async () => {
    const { hostel: h } = await hostel();
    const r = await resident(h.id);
    const body = { deductions: [], refundedOn: '2026-11-20', method: 'cash' };
    expect((await refund(h.id, r.rid, body)).status).toBe(404);
    await record(h.id, r.rid);
    const results = await Promise.all([refund(h.id, r.rid, body), refund(h.id, r.rid, body)]);
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
  });
});

describe('access', () => {
  test('Free plans get 402; another owner 404; a resident 403; partner subscribers have no deposit here', async () => {
    const free = await hostel('free');
    expect((await record(free.hostel.id, 'res_nope')).status).toBe(402);

    const { hostel: h } = await hostel();
    const r = await resident(h.id);
    const other = await newOwner();
    expect((await record(h.id, r.rid, DEPOSIT, other)).status).toBe(404);
    expect((await record(h.id, r.rid, DEPOSIT, r.token)).status).toBe(403);

    const partner = await hostel('pro', { partner: true });
    const sub = await newTenant('Subscriber');
    await activeSubscriber(sub.token, partner.hostel.id, partner.rooms[0].id);
    const [stay] = await getDb().select().from(schema.residencies).where(eq(schema.residencies.phone, sub.phone));
    expect((await record(partner.hostel.id, stay!.id)).status).toBe(404);
  });
});

describe('privacy', () => {
  test('the export carries the deposit; deleting the account keeps it on the hostel side without the name', async () => {
    const { hostel: h } = await hostel();
    const r = await resident(h.id);
    await record(h.id, r.rid);
    await refund(h.id, r.rid, { deductions: [], refundedOn: '2026-11-20', method: 'cash' });
    expect((await call('/me/export', { token: r.token })).body.deposits).toMatchObject([{ amount: 14000, refundAmount: 14000 }]);

    await call('/auth/otp', { body: { phone: r.phone } });
    expect((await call('/me/delete', { token: r.token, body: { confirm: 'DELETE', otp: '123456' } })).body).toEqual({ ok: true });
    const ownerView = (await call(`/owner/hostels/${h.id}/deposits`, { token: ownerToken })).body;
    expect(ownerView.deposits).toMatchObject([{ residencyId: r.rid, amount: 14000, name: '' }]);
  });
});
