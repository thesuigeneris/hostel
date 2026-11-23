import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { newId } from '@hostels/shared';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { admin, liveHostel, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';

// PRP-21: an owner's expenses, and a month's profit made only of numbers entered or recorded by Hostels.

let ownerToken: string;
let adminToken: string;

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-20T06:00:00Z');
  ownerToken = await newOwner();
  adminToken = await admin();
});

afterEach(() => setClock(null));

async function proHostel() {
  const { hostel } = await liveHostel(ownerToken, adminToken);
  expect((await call(`/owner/hostels/${hostel.id}/plan`, { token: ownerToken, body: { plan: 'pro' } })).status).toBe(200);
  return hostel.id as string;
}

const spend = (hostelId: string, body: Record<string, unknown>, token = ownerToken) => call(`/owner/hostels/${hostelId}/expenses`, { token, body });
const profit = async (hostelId: string, month: string) => (await call(`/owner/hostels/${hostelId}/profit?month=${month}`, { token: ownerToken })).body;

describe('expenses', () => {
  test('recorded with a date, category and whole rupees; listed newest first for a month; deleted when wrong', async () => {
    const h = await proHostel();
    expect((await spend(h, { spentOn: '2026-11-05', category: 'electricity', amount: 3200, note: 'TSSPDCL bill' })).status).toBe(201);
    expect((await spend(h, { spentOn: '2026-11-12', category: 'staff', amount: 9000 })).status).toBe(201);
    expect((await spend(h, { spentOn: '2026-10-30', category: 'water', amount: 700 })).status).toBe(201);
    expect((await spend(h, { spentOn: '2026-11-21', category: 'water', amount: 700 })).status).toBe(400);
    expect((await spend(h, { spentOn: '2026-11-10', category: 'party', amount: 700 })).status).toBe(400);
    expect((await spend(h, { spentOn: '2026-11-10', category: 'other', amount: 10.5 })).status).toBe(400);

    const nov = (await call(`/owner/hostels/${h}/expenses?month=2026-11`, { token: ownerToken })).body as { id: string; category: string }[];
    expect(nov.map((e) => e.category)).toEqual(['staff', 'electricity']);
    expect((await call(`/owner/hostels/${h}/expenses/${nov[0]!.id}`, { token: ownerToken, method: 'DELETE' })).status).toBe(200);
    expect((await call(`/owner/hostels/${h}/expenses?month=2026-11`, { token: ownerToken })).body).toHaveLength(1);
  });
});

describe('monthly profit', () => {
  test('rent recorded, less expenses by category; other months stay out', async () => {
    const h = await proHostel();
    const t = await newTenant('Kavya Rao');
    const added = await call(`/owner/hostels/${h}/residents`, { token: ownerToken, body: { phone: t.phone, name: 'Kavya Rao', monthlyRent: 7000, startDate: '2026-11-01' } });
    await call(`/owner/hostels/${h}/rent/${added.body.id}`, { token: ownerToken, method: 'PUT', body: { month: '2026-11', amountPaid: 7000, method: 'upi' } });
    await spend(h, { spentOn: '2026-11-05', category: 'electricity', amount: 3200 });
    await spend(h, { spentOn: '2026-11-06', category: 'electricity', amount: 800 });
    await spend(h, { spentOn: '2026-11-12', category: 'staff', amount: 9000 });
    await spend(h, { spentOn: '2026-10-30', category: 'water', amount: 700 });

    const p = await profit(h, '2026-11');
    expect(p).toMatchObject({ month: '2026-11', totalIncome: 7000, totalCosts: 13000, profit: -6000 });
    expect(p.income).toEqual([{ label: 'Rent recorded in the rent tracker', amount: 7000 }]);
    expect(p.costs).toEqual([
      { label: 'Staff', amount: 9000 },
      { label: 'Electricity', amount: 4000 },
    ]);
    expect(await profit(h, '2026-09')).toMatchObject({ totalIncome: 0, totalCosts: 0, profit: 0 });
  });

  test('a partner payout counts after the platform fee, and a paid Hostels plan bill counts as a cost', async () => {
    const h = await proHostel();
    const db = getDb();
    const [owner] = await db.select({ id: schema.hostels.ownerId }).from(schema.hostels).where(eq(schema.hostels.id, h));
    await db.insert(schema.payouts).values({ id: newId('pay'), ownerId: owner!.id, hostelId: h, periodMonth: '2026-11', grossAmount: 50000, platformFee: 5000, netAmount: 45000 });
    const [plan] = await db.select().from(schema.ownerPlans).where(eq(schema.ownerPlans.hostelId, h));
    // One bill paid with real money counts; a simulated one (as in development) never does.
    const bill = (paymentMode: 'razorpay_live' | 'simulated', periodStart: string) => ({
      id: newId('oin'),
      ownerPlanId: plan!.id,
      hostelId: h,
      ownerId: owner!.id,
      plan: 'pro' as const,
      periodStart,
      periodEnd: '2026-11-30',
      amount: 999,
      status: 'paid' as const,
      paymentMode,
      paidAt: new Date('2026-11-02T06:00:00Z'),
      dueDate: periodStart,
    });
    await db.insert(schema.ownerInvoices).values([bill('razorpay_live', '2026-11-01'), bill('simulated', '2026-11-15')]);

    const p = await profit(h, '2026-11');
    expect(p.income).toEqual([
      { label: 'Rent recorded in the rent tracker', amount: 0 },
      { label: 'Hostels payout, after the platform fee (not paid yet)', amount: 45000 },
    ]);
    expect(p.costs).toEqual([{ label: 'Hostels plan bill', amount: 999 }]);
    expect(p).toMatchObject({ totalIncome: 45000, totalCosts: 999, profit: 44001 });
  });
});

describe('access', () => {
  test('Free plans get 402; another owner 404; a resident 403', async () => {
    const free = await liveHostel(ownerToken, adminToken);
    expect((await spend(free.hostel.id, { spentOn: '2026-11-05', category: 'water', amount: 100 })).status).toBe(402);
    const h = await proHostel();
    const other = await newOwner();
    expect((await spend(h, { spentOn: '2026-11-05', category: 'water', amount: 100 }, other)).status).toBe(404);
    expect((await call(`/owner/hostels/${h}/profit?month=2026-11`, { token: other })).status).toBe(404);
    const t = await newTenant();
    expect((await spend(h, { spentOn: '2026-11-05', category: 'water', amount: 100 }, t.token)).status).toBe(403);
  });
});
