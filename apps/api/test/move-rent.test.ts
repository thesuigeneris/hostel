import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { and, eq, ne } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { generateUpcomingInvoices } from '../src/services/billing-jobs';
import { runJobs } from '../src/services/jobs';
import { activeSubscriber, admin, liveHostel, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';
import { holdRow } from './latch';

/**
 * Every whole-month bill is for the room the person lives in that month: a move starts on the first day of a billing
 * month, so stepping out of a dearer room for just the day its bill starts is not possible, and a move, a payment and a
 * new bill decided at the same moment end in one consistent state.
 */

const CHEAP = 6000;
const DEAR = 16000;
let ownerToken: string;
let adminToken: string;
let cheap: { hostel: { id: string }; rooms: { id: string }[] };
let dear: { hostel: { id: string }; rooms: { id: string }[] };

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-09T06:00:00Z');
  ownerToken = await newOwner();
  adminToken = await admin();
  const room = (sharing: string, monthlyRent: number) => ({ partner: true, rooms: [{ sharing, monthlyRent, totalBeds: 9, bedsAvailable: 9 }] });
  cheap = await liveHostel(ownerToken, adminToken, room('3-sharing', CHEAP));
  dear = await liveHostel(ownerToken, adminToken, { ...room('private', DEAR), area: 'Madhapur' });
});

afterEach(() => setClock(null));

const move = (token: string, to: typeof cheap, moveDate: string) => call('/me/moves', { token, body: { toRoomTypeId: to.rooms[0]!.id, moveDate } });
const live = (periodStart: string) =>
  getDb()
    .select()
    .from(schema.invoices)
    .where(and(eq(schema.invoices.periodStart, periodStart), ne(schema.invoices.status, 'void')));
const pay = async (token: string, periodStart: string) => {
  const bill = (await call('/me/invoices', { token })).body.find((b: { periodStart: string; status: string }) => b.periodStart === periodStart && b.status === 'due');
  return call(`/payments/${bill.id}/simulate`, { token, method: 'POST' });
};

describe('a move starts on the first day of a billing month', () => {
  test('any other day is refused with the days it can be, so a dearer room is never lived in at the cheaper rent', async () => {
    const t = await newTenant();
    await activeSubscriber(t.token, cheap.hostel.id, cheap.rooms[0]!.id, 'none');
    // The way round the rent: in the dear room the day after paying, and back for the day the next bill starts.
    const refused = await move(t.token, dear, '2026-11-10');
    expect(refused.body).toEqual({
      error: 'move_not_allowed',
      message: 'A move starts on the first day of a billing month, so each month is paid at the room you live in. Pick 9 Dec 2026 or 9 Jan 2027.',
    });
    for (const day of ['2026-12-08', '2026-12-10', '2027-01-08']) expect((await move(t.token, dear, day)).body.error).toBe('move_not_allowed');

    expect((await move(t.token, dear, '2026-12-09')).status).toBe(201);
    setClock('2026-12-05T06:00:00Z');
    await runJobs();
    expect((await pay(t.token, '2026-12-09')).status).toBe(200);
    setClock('2026-12-09T06:00:00Z');
    expect((await runJobs()).completedMoves).toBe(1);
    expect((await move(t.token, cheap, '2026-12-20')).body.message).toContain('Pick 9 Jan 2027 or 9 Feb 2027.');
    expect((await move(t.token, cheap, '2027-01-09')).status).toBe(201);
    expect(await live('2026-12-09')).toMatchObject([{ rentAmount: DEAR, hostelId: dear.hostel.id }]);
  });

  test('a plan that starts on the 31st moves on the last day of a shorter month', async () => {
    setClock('2027-01-31T06:00:00Z');
    const t = await newTenant();
    await activeSubscriber(t.token, cheap.hostel.id, cheap.rooms[0]!.id, 'none');
    expect((await move(t.token, dear, '2027-03-01')).body.message).toContain('Pick 28 Feb 2027 or 31 Mar 2027.');
    expect((await move(t.token, dear, '2027-02-28')).status).toBe(201);
  });

  test('a plan that ends with this month has no day to move on', async () => {
    const t = await newTenant();
    await activeSubscriber(t.token, cheap.hostel.id, cheap.rooms[0]!.id, 'none');
    await call('/me/subscription/cancel', { token: t.token, method: 'POST' });
    expect((await move(t.token, dear, '2026-11-20')).body.message).toBe('Your plan ends before a move could start. Subscribe at the new hostel when it ends.');
  });

  test('a move to a cheaper room can’t be cancelled once its bill is paid; before that it can, at the present rent', async () => {
    const t = await newTenant();
    await activeSubscriber(t.token, dear.hostel.id, dear.rooms[0]!.id, 'none');
    setClock('2026-12-05T06:00:00Z');
    await runJobs();
    const first = await move(t.token, cheap, '2026-12-09');
    expect((await call(`/me/moves/${first.body.id}`, { token: t.token, method: 'DELETE' })).status).toBe(200);
    expect(await live('2026-12-09')).toMatchObject([{ rentAmount: DEAR, status: 'due' }]);

    const second = await move(t.token, cheap, '2026-12-09');
    await pay(t.token, '2026-12-09');
    const refused = await call(`/me/moves/${second.body.id}`, { token: t.token, method: 'DELETE' });
    expect(refused.body.message).toBe(
      "You've already paid the new room's rent (₹6,000), which is less than your present room's, so this move can't be cancelled. You can plan another move from the month after.",
    );
    setClock('2026-12-09T06:00:00Z');
    expect((await runJobs()).completedMoves).toBe(1);
  });
});

describe('at the same moment', () => {
  async function billed() {
    const t = await newTenant();
    const { subscription } = await activeSubscriber(t.token, cheap.hostel.id, cheap.rooms[0]!.id, 'none');
    setClock('2026-12-05T06:00:00Z');
    return { t, subId: subscription.id as string, userId: subscription.userId as string };
  }

  for (const first of ['payment', 'move'] as const) {
    test(`paying the next bill and moving on its first day, the ${first} first: never a paid month at the old rent`, async () => {
      const { t } = await billed();
      await runJobs();
      const [bill] = await live('2026-12-09');
      const order = (await call(`/payments/${bill!.id}/order`, { token: t.token, method: 'POST' })).body;
      const latch = await holdRow('invoices', bill!.id);
      const asks = { payment: () => call(`/payments/${bill!.id}/simulate`, { token: t.token, method: 'POST' }), move: () => move(t.token, dear, '2026-12-09') };
      const a = asks[first]();
      await latch.queued(1);
      const b = asks[first === 'payment' ? 'move' : 'payment']();
      await latch.queued(2);
      await latch.release();
      const answers = await Promise.all([a, b]);
      expect(answers.map((r) => r.status)).not.toContain(500);
      const [now] = await live('2026-12-09');
      const moves = await getDb().select().from(schema.moveRequests);
      if (first === 'payment') {
        expect(now).toMatchObject({ status: 'paid', rentAmount: CHEAP, hostelId: cheap.hostel.id });
        expect(moves).toEqual([]);
      } else {
        expect(now).toMatchObject({ status: 'due', rentAmount: DEAR, hostelId: dear.hostel.id });
        expect(moves).toMatchObject([{ status: 'scheduled' }]);
        // The payment met a bill the move had replaced: it is owed back, not lost.
        expect(order.orderId).toBeTruthy();
        expect((await call('/admin/payment-exceptions', { token: adminToken })).body).toMatchObject([{ billId: bill!.id, status: 'refund_due' }]);
      }
    });
  }

  for (const first of ['cancel', 'move'] as const) {
    test(`cancelling the plan and planning a move at the same moment, the ${first} first: every bed comes back once`, async () => {
      const beds = async () => (await getDb().select().from(schema.roomTypes)).map((r) => [r.id, r.bedsAvailable] as const).sort();
      const before = await beds();
      const { t, subId } = await billed();
      const latch = await holdRow('subscriptions', subId);
      const asks = { cancel: () => call('/me/subscription/cancel', { token: t.token, method: 'POST' }), move: () => move(t.token, dear, '2026-12-09') };
      const a = asks[first]();
      await latch.queued(1);
      const b = asks[first === 'cancel' ? 'move' : 'cancel']();
      await latch.queued(2);
      await latch.release();
      expect((await Promise.all([a, b])).map((r) => r.status)).toEqual(first === 'cancel' ? [200, 409] : [201, 200]);
      setClock('2026-12-20T06:00:00Z');
      await runJobs();
      expect(await beds()).toEqual(before);
    });
  }

  for (const first of ['food', 'move'] as const) {
    test(`dropping the food and moving at the same moment, the ${first} first: the bill has the new room and no food`, async () => {
      const t = await newTenant();
      const { subscription } = await activeSubscriber(t.token, cheap.hostel.id, cheap.rooms[0]!.id, 'full');
      setClock('2026-12-05T06:00:00Z');
      await runJobs();
      const latch = await holdRow('subscriptions', subscription.id);
      const asks = { food: () => call('/me/food-plan', { token: t.token, body: { mealPlan: 'none', diet: 'veg' } }), move: () => move(t.token, dear, '2026-12-09') };
      const a = asks[first]();
      await latch.queued(1);
      const b = asks[first === 'food' ? 'move' : 'food']();
      await latch.queued(2);
      await latch.release();
      expect((await Promise.all([a, b])).map((r) => r.status)).toEqual([201, 201]);
      expect(await live('2026-12-09')).toMatchObject([{ rentAmount: DEAR, foodAmount: 0, hostelId: dear.hostel.id }]);
    });
  }

  test('a move, a payment and a food change sent together, many times: no error and no bill with food they dropped', async () => {
    for (let i = 0; i < 8; i++) {
      setClock('2026-11-09T06:00:00Z');
      const t = await newTenant();
      await activeSubscriber(t.token, cheap.hostel.id, cheap.rooms[0]!.id, 'full');
      setClock('2026-12-05T06:00:00Z');
      await generateUpcomingInvoices();
      const bill = ((await call('/me/invoices', { token: t.token })).body as { id: string; status: string }[]).find((b) => b.status === 'due')!;
      const answers = await Promise.all([
        move(t.token, dear, '2026-12-09'),
        call(`/payments/${bill.id}/simulate`, { token: t.token, method: 'POST' }),
        call('/me/food-plan', { token: t.token, body: { mealPlan: 'none', diet: 'veg' } }),
      ]);
      expect(answers.map((r) => r.status).filter((s) => s >= 500)).toEqual([]);
      const mine = (await call('/me/subscription', { token: t.token })).body;
      const open = mine.invoices.filter((b: { status: string }) => b.status === 'due');
      for (const b of open) if (mine.scheduledFoodChange && b.periodStart >= mine.scheduledFoodChange.effectiveFrom) expect(b.foodAmount).toBe(0);
    }
  });

  test('a plan cancelled while the bill job runs gets no bill for a month after its last day', async () => {
    const { t, subId } = await billed();
    const latch = await holdRow('subscriptions', subId);
    const cancel = call('/me/subscription/cancel', { token: t.token, method: 'POST' });
    await latch.queued(1);
    const job = generateUpcomingInvoices();
    await latch.queued(2);
    await latch.release();
    expect((await cancel).status).toBe(200);
    expect(await job).toBe(0);
    expect(await live('2026-12-09')).toEqual([]);
  });

  test('the next bill is made while a move is being scheduled: it is for the new room', async () => {
    const { t, userId } = await billed();
    // The job has read which room to bill and waits to write; the move comes in between.
    const latch = await holdRow('users', userId);
    const job = generateUpcomingInvoices();
    await latch.queued(1);
    const moving = move(t.token, dear, '2026-12-09');
    await Promise.race([latch.queued(2), moving]);
    await latch.release();
    expect((await moving).status).toBe(201);
    expect(await job).toBe(1);
    expect(await live('2026-12-09')).toMatchObject([{ rentAmount: DEAR, hostelId: dear.hostel.id }]);
  });
});
