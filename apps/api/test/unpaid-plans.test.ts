import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq, sql } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { runJobs } from '../src/services/jobs';
import { activeSubscriber, admin, liveHostel, newOwner, newTenant, nextPhone } from './fixtures';
import { call, login, resetDb } from './helpers';
import { holdRow } from './latch';

/**
 * Not paying has a consequence, decided by a person and undone by paying: nothing new while a bill is overdue, the
 * hostel sees what is owed, and with two bills overdue its owner may end the plan with the month that is running.
 */

let ownerToken: string;
let adminToken: string;
let home: { hostel: { id: string }; rooms: { id: string }[] };
let other: typeof home;

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-09T06:00:00Z');
  ownerToken = await newOwner();
  adminToken = await admin();
  home = await liveHostel(ownerToken, adminToken, { partner: true });
  other = await liveHostel(ownerToken, adminToken, { partner: true, area: 'Madhapur' });
});

afterEach(() => setClock(null));

/** A resident who paid the first month and nothing since; the jobs ran on every bill's day up to `now`. */
async function unpaid(now: string) {
  const t = await newTenant('Asha Rao');
  const { subscription } = await activeSubscriber(t.token, home.hostel.id, home.rooms[0]!.id, 'none');
  for (const day of ['2026-12-04', '2027-01-04', '2027-02-04']) {
    if (day > now) break;
    setClock(`${day}T06:00:00Z`);
    await runJobs();
  }
  setClock(`${now}T06:00:00Z`);
  await runJobs();
  return { ...t, id: subscription.id as string };
}
const end = (id: string, token = ownerToken, hostelId = home.hostel.id) => call(`/owner/hostels/${hostelId}/subscribers/${id}/end-unpaid`, { token, method: 'POST' });
const subscribers = async () => (await call(`/owner/hostels/${home.hostel.id}/subscribers`, { token: ownerToken })).body;
const plan = async (token: string) => (await call('/me/subscription', { token })).body;
const dueBills = async (token: string) => ((await call('/me/invoices', { token })).body as { id: string; status: string; dueDate: string }[]).filter((b) => b.status === 'due').reverse();
const pay = (token: string, id: string) => call(`/payments/${id}/simulate`, { token, method: 'POST' });

describe('while a bill is overdue', () => {
  test('no move, and no new plan after the old one ended, until it is paid', async () => {
    const t = await unpaid('2026-12-16'); // seven days late: not overdue yet
    expect((await subscribers())[0].overdue).toBeNull();
    const move = () => call('/me/moves', { token: t.token, body: { toRoomTypeId: other.rooms[0]!.id, moveDate: '2027-01-09' } });
    setClock('2026-12-17T06:00:00Z');
    expect((await subscribers())[0].overdue).toEqual({ bills: 1, amount: 10000, since: '2026-12-09' });
    const refused = await move();
    expect(refused.status).toBe(409);
    expect(refused.body.message).toBe('Your bill of ₹10,000, due 9 Dec 2026, is overdue. Pay it first, then schedule your move.');

    await call('/me/subscription/cancel', { token: t.token, method: 'POST' });
    setClock('2027-01-09T06:00:00Z');
    expect((await runJobs()).endedSubscriptions).toBe(1);
    await getDb().update(schema.ownerPlans).set({ suspended: false }); // the owner's own bill is another matter
    const again = () => call(`/hostels/${other.hostel.id}/subscribe`, { token: t.token, body: { roomTypeId: other.rooms[0]!.id, mealPlan: 'none' } });
    expect((await again()).body.message).toContain('Pay it first, then choose a new plan.');
    for (const b of await dueBills(t.token)) await pay(t.token, b.id);
    expect((await again()).status).toBe(201);
  });
});

describe('the food plan while a bill is overdue', () => {
  test('can get smaller, not bigger', async () => {
    const t = await newTenant();
    await activeSubscriber(t.token, home.hostel.id, home.rooms[0]!.id, 'two-meals');
    setClock('2026-12-04T06:00:00Z');
    await runJobs();
    setClock('2026-12-17T06:00:00Z');
    const change = (mealPlan: string) => call('/me/food-plan', { token: t.token, body: { mealPlan, diet: 'veg' } });
    expect((await change('full')).body.message).toContain('Pay it first, then choose a bigger food plan.');
    expect((await change('none')).status).toBe(201);
    for (const b of await dueBills(t.token)) await pay(t.token, b.id);
    expect((await change('full')).status).toBe(201);
  });
});

describe('ending a plan for unpaid bills', () => {
  test('only with two bills overdue, by the owner of that hostel; the resident sees why, owes what they owe, and the bed is freed', async () => {
    const t = await unpaid('2027-01-16');
    expect((await end(t.id)).body.message).toBe('A plan can be ended for unpaid bills once 2 of them are overdue.');
    setClock('2027-01-17T06:00:00Z');
    expect((await subscribers())[0].overdue).toEqual({ bills: 2, amount: 20000, since: '2026-12-09' });

    const phone = nextPhone();
    await call(`/owner/hostels/${home.hostel.id}/team`, { token: ownerToken, body: { phone, name: 'Meera', role: 'manager' } });
    expect((await end(t.id, await login(phone))).status).toBe(403);
    expect((await end(t.id, await newOwner())).status).toBe(404);
    expect((await end(t.id, ownerToken, other.hostel.id)).status).toBe(404);
    expect((await end(t.id, t.token)).status).toBe(403);

    const ended = await end(t.id);
    expect(ended.body).toMatchObject({ status: 'active', cancelAt: '2027-02-08', endReason: 'unpaid' });
    expect((await end(t.id)).status).toBe(409);
    expect((await plan(t.token)).subscription).toMatchObject({ cancelAt: '2027-02-08', endReason: 'unpaid' });
    setClock('2027-02-09T06:00:00Z');
    expect((await runJobs()).endedSubscriptions).toBe(1);
    expect(await plan(t.token)).toBeNull();
    expect(await dueBills(t.token)).toHaveLength(2); // no bill for the month after the end, none forgiven
  });

  test('paying everything overdue before the last day keeps the plan, and its next bill comes as before', async () => {
    const t = await unpaid('2027-01-17');
    expect((await end(t.id)).status).toBe(200);
    const [first, second] = await dueBills(t.token);
    await pay(t.token, first!.id);
    expect((await plan(t.token)).subscription.endReason).toBe('unpaid');
    await pay(t.token, second!.id);
    expect((await plan(t.token)).subscription).toMatchObject({ status: 'active', cancelAt: null, endReason: null });
    setClock('2027-02-04T06:00:00Z');
    expect((await runJobs()).tenantInvoices).toBe(1);
  });

  test('a resident who cancelled themselves stays cancelled after paying', async () => {
    const t = await unpaid('2027-01-17');
    await call('/me/subscription/cancel', { token: t.token, method: 'POST' });
    expect((await end(t.id)).body.message).toBe('This plan already ends on 8 Feb 2027.');
    for (const b of await dueBills(t.token)) await pay(t.token, b.id);
    expect((await plan(t.token)).subscription).toMatchObject({ cancelAt: '2027-02-08', endReason: null });
  });

  test('a food change that waits comes back with the plan, and a move that is dropped is told', async () => {
    const t = await newTenant();
    const { subscription } = await activeSubscriber(t.token, home.hostel.id, home.rooms[0]!.id, 'full');
    for (const day of ['2026-12-04', '2027-01-04']) {
      setClock(`${day}T06:00:00Z`);
      await runJobs();
    }
    const moving = await call('/me/moves', { token: t.token, body: { toRoomTypeId: other.rooms[0]!.id, moveDate: '2027-02-09' } });
    // The December bill is overdue by now, so the move was planned before that: put it in as it would have been.
    expect(moving.status).toBe(409);
    await getDb().insert(schema.moveRequests).values({ id: 'mov_early', subscriptionId: subscription.id, fromHostelId: home.hostel.id, fromRoomTypeId: home.rooms[0]!.id, toHostelId: other.hostel.id, toRoomTypeId: other.rooms[0]!.id, moveDate: '2027-02-09' });
    await getDb().update(schema.roomTypes).set({ bedsAvailable: sql`${schema.roomTypes.bedsAvailable} - 1` }).where(eq(schema.roomTypes.id, other.rooms[0]!.id));
    // Both open bills change to no food at once; the change itself waits for the first unpaid month.
    setClock('2027-01-17T06:00:00Z');
    expect((await call('/me/food-plan', { token: t.token, body: { mealPlan: 'none', diet: 'veg' } })).body.effectiveFrom).toBe('2027-02-09');
    expect((await end(subscription.id)).status).toBe(200);
    expect((await plan(t.token)).cancelledMove).toMatchObject({ cancelReason: 'your plan was ended for unpaid bills' });
    for (const b of await dueBills(t.token)) await pay(t.token, b.id);
    expect(await plan(t.token)).toMatchObject({ subscription: { cancelAt: null }, scheduledFoodChange: { mealPlan: 'none' } });
    setClock('2027-02-04T06:00:00Z');
    await runJobs();
    expect(await dueBills(t.token)).toMatchObject([{ foodAmount: 0, dueDate: '2027-02-09' }]);
  });

  test('meals skipped while the plan was ending count again once it goes on', async () => {
    const t = await newTenant();
    const { subscription } = await activeSubscriber(t.token, home.hostel.id, home.rooms[0]!.id, 'full');
    for (const day of ['2026-12-04', '2027-01-04', '2027-02-02']) {
      setClock(`${day}T06:00:00Z`);
      await runJobs();
    }
    await end(subscription.id);
    setClock('2027-02-04T06:00:00Z'); // no February bill will be made while the plan ends on the 8th
    const skip = await call('/me/skips', { token: t.token, body: { date: '2027-02-07', meal: 'dinner' } });
    expect(skip.body.creditAmount).toBe(0);
    for (const b of await dueBills(t.token)) await pay(t.token, b.id);
    await runJobs();
    setClock('2027-03-04T06:00:00Z');
    await runJobs();
    const bills = await dueBills(t.token);
    expect(bills.map((b) => (b as unknown as { creditAmount: number }).creditAmount)).toEqual([0, 80]);
  });

  test('a waiting food change goes with a plan that does end', async () => {
    const t = await newTenant();
    const { subscription } = await activeSubscriber(t.token, home.hostel.id, home.rooms[0]!.id, 'full');
    for (const day of ['2026-12-04', '2027-01-04', '2027-01-17']) {
      setClock(`${day}T06:00:00Z`);
      await runJobs();
    }
    await call('/me/food-plan', { token: t.token, body: { mealPlan: 'none', diet: 'veg' } });
    await end(subscription.id);
    setClock('2027-02-09T06:00:00Z');
    await runJobs();
    expect(await getDb().select().from(schema.foodPlanChanges)).toMatchObject([{ status: 'cancelled' }]);
    expect(await getDb().select().from(schema.subscriptions)).toMatchObject([{ status: 'ended', mealPlan: 'full' }]);
  });

  test('a hostel counts only what it is owed itself, not what a new resident owes the hostel before', async () => {
    const t = await unpaid('2026-12-04');
    const move = await call('/me/moves', { token: t.token, body: { toRoomTypeId: other.rooms[0]!.id, moveDate: '2027-01-09' } });
    expect(move.status).toBe(201);
    for (const day of ['2027-01-04', '2027-01-09', '2027-01-17']) {
      setClock(`${day}T06:00:00Z`);
      await getDb().update(schema.ownerPlans).set({ suspended: false }); // the owner's own bill is another matter
      await runJobs();
    }
    expect(await dueBills(t.token)).toHaveLength(2); // December at the first hostel, January at the second
    const there = (await call(`/owner/hostels/${other.hostel.id}/subscribers`, { token: ownerToken })).body;
    expect(there).toMatchObject([{ overdue: { bills: 1, since: '2027-01-09' } }]);
    expect((await end(t.id, ownerToken, other.hostel.id)).status).toBe(409);
  });

  for (const first of ['payment', 'end'] as const) {
    test(`a payment and the owner's end at the same moment, the ${first} first: one consistent outcome`, async () => {
      const t = await unpaid('2027-01-17');
      const [a, b] = await dueBills(t.token);
      await call(`/payments/${b!.id}/order`, { token: t.token, method: 'POST' }); // so the payment waits only to be applied
      const latch = await holdRow('invoices', b!.id);
      const asks = { payment: () => pay(t.token, b!.id), end: () => end(t.id) };
      const x = asks[first]();
      await latch.queued(1);
      const y = asks[first === 'payment' ? 'end' : 'payment']();
      await latch.queued(2);
      await latch.release();
      // Paid first, one bill is left overdue and the end is refused. Ended first, the plan waits for that last bill.
      expect((await Promise.all([x, y])).map((r) => r.status)).toEqual(first === 'payment' ? [200, 409] : [200, 200]);
      expect((await plan(t.token)).subscription.endReason).toBe(first === 'payment' ? null : 'unpaid');
      await pay(t.token, a!.id);
      expect((await plan(t.token)).subscription).toMatchObject({ status: 'active', cancelAt: null, endReason: null });
    });
  }
});
