import type { Invoice, MoveView, Subscriber, Subscription, User } from '@hostels/shared';
import {
  addDays,
  billingPeriod,
  type BillingPeriod,
  computeBill,
  dateLabel,
  FOOD_PLANS,
  invoiceGenerationDate,
  MEALS,
  isOverdue,
  newId,
  OVERDUE_BILLS_TO_END_PLAN,
  PENDING_SUBSCRIPTION_TTL_MINUTES,
  periodContaining,
  SKIP_CREDITS,
  rupees,
  type subscribeSchema,
} from '@hostels/shared';
import { and, asc, desc, eq, gt, gte, inArray, lt, lte, ne, type SQL, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { getDb, schema, type Tx } from '../db';
import { clock } from '../lib/clock';
import { isUniqueViolation } from '../lib/db-errors';
import { AppError, notFound } from '../lib/errors';
import { isBookable, planFor } from './access';
import { cancelFoodChangesAfter, planOn, scheduledFoodChange, toFoodPlanChange } from './food-plan-state';
import { toRoomType } from './mappers';
import { notifyBillIssued, notifyMoveCancelled, notifyPlanEndedUnpaid } from './notification-events';
import { placeOn, rentOn, rentOutlook } from './plan-rent';

type SubRow = typeof schema.subscriptions.$inferSelect;
type InvoiceRow = typeof schema.invoices.$inferSelect;

export function toSubscription(r: SubRow): Subscription {
  return { ...r, createdAt: r.createdAt.toISOString() };
}

/** Listed field by field on purpose: spreading the row would publish every column we add next. */
export function toInvoice(r: InvoiceRow): Invoice {
  return {
    id: r.id,
    subscriptionId: r.subscriptionId,
    userId: r.userId,
    hostelId: r.hostelId,
    periodStart: r.periodStart,
    periodEnd: r.periodEnd,
    rentAmount: r.rentAmount,
    foodAmount: r.foodAmount,
    creditAmount: r.creditAmount,
    totalAmount: r.totalAmount,
    status: r.status,
    dueDate: r.dueDate,
    razorpayOrderId: r.razorpayOrderId,
    razorpayPaymentId: r.razorpayPaymentId,
    paidAt: r.paidAt?.toISOString() ?? null,
    paymentMode: r.paymentMode,
    isOverdue: isOverdue(r, clock.now()),
  };
}

// --- beds ------------------------------------------------------------------

/** Takes one bed if any is free. Returns false when the room is full; never overbooks. */
export async function reserveBed(tx: Tx, roomTypeId: string): Promise<boolean> {
  const rows = await tx
    .update(schema.roomTypes)
    .set({ bedsAvailable: sql`${schema.roomTypes.bedsAvailable} - 1`, bedsUpdatedAt: clock.now() })
    .where(and(eq(schema.roomTypes.id, roomTypeId), gt(schema.roomTypes.bedsAvailable, 0)))
    .returning({ id: schema.roomTypes.id });
  return rows.length === 1;
}

export async function releaseBed(tx: Tx, roomTypeId: string) {
  await tx
    .update(schema.roomTypes)
    .set({ bedsAvailable: sql`least(${schema.roomTypes.totalBeds}, ${schema.roomTypes.bedsAvailable} + 1)`, bedsUpdatedAt: clock.now() })
    .where(eq(schema.roomTypes.id, roomTypeId));
}

// --- invoices --------------------------------------------------------------

/** Skip credits that belong on the bill for period n (n ≥ 1): skips dated from the previous bill's generation day up to the day before this one's. */
export function creditWindow(startDate: string, n: number) {
  const from = n === 1 ? startDate : invoiceGenerationDate(billingPeriod(startDate, n - 1).start);
  const to = addDays(invoiceGenerationDate(billingPeriod(startDate, n).start), -1);
  return { from, to };
}

async function skipCredits(tx: Tx, subscriptionId: string, from: string, to: string) {
  const [row] = await tx
    .select({ total: sql<number>`coalesce(sum(${schema.mealSkips.creditAmount}), 0)::int` })
    .from(schema.mealSkips)
    .where(
      and(eq(schema.mealSkips.subscriptionId, subscriptionId), gte(schema.mealSkips.date, from), lte(schema.mealSkips.date, to)),
    );
  return row!.total;
}

/**
 * The credit on the bill of period n. Its window holds the last days of the period before last and most of the last one,
 * and the skips of each count up to the food charged in it: who stops food keeps what they earned in the last days with it.
 * Together they are never more than a month's food.
 */
async function creditsFor(tx: Tx, sub: SubRow, change: Awaited<ReturnType<typeof scheduledFoodChange>>, n: number) {
  const foodIn = async (index: number) => {
    const { start } = billingPeriod(sub.startDate, index);
    const i = schema.invoices;
    const [bill] = await tx
      .select({ foodAmount: i.foodAmount })
      .from(i)
      .where(and(eq(i.subscriptionId, sub.id), eq(i.periodStart, start), ne(i.status, 'void')));
    return bill?.foodAmount ?? FOOD_PLANS[planOn(sub, change, start).mealPlan].price;
  };
  const { from, to } = creditWindow(sub.startDate, n);
  const last = billingPeriod(sub.startDate, n - 1).start;
  const food = await foodIn(n - 1);
  const earned = Math.min(await skipCredits(tx, sub.id, last, to), food);
  if (n === 1) return earned;
  const before = billingPeriod(sub.startDate, n - 2).start;
  const foodBefore = await foodIn(n - 2);
  const left = foodBefore - (await skipCredits(tx, sub.id, before, addDays(from, -1)));
  const lastDays = Math.min(await skipCredits(tx, sub.id, from, addDays(last, -1)), Math.max(0, left));
  return Math.min(earned + lastDays, Math.max(food, foodBefore));
}

/** Creates the bill for a period unless a live one exists. Returns the new row, or null. */
export async function createInvoiceForPeriod(tx: Tx, sub: SubRow, period: BillingPeriod): Promise<InvoiceRow | null> {
  const place = await placeOn(tx, sub, period.start);
  const rent = await rentOn(tx, sub, place, period.start);
  // A food plan change counts from the first period it covers.
  const change = await scheduledFoodChange(tx, sub.id);
  const { mealPlan } = planOn(sub, change, period.start);
  const credits = period.index === 0 ? 0 : await creditsFor(tx, sub, change, period.index);
  const bill = computeBill({ rent, mealPlan, skipCredits: credits, creditCap: credits });
  const rows = await tx
    .insert(schema.invoices)
    .values({
      id: newId('inv'),
      subscriptionId: sub.id,
      userId: sub.userId,
      hostelId: place.hostelId,
      periodStart: period.start,
      periodEnd: period.end,
      ...bill,
      dueDate: period.start,
    })
    .onConflictDoNothing()
    .returning();
  return rows[0] ?? null;
}

/** Voids unpaid bills from a date on and generates them again (after a move changes the room). */
export async function regenerateUnpaidFrom(tx: Tx, sub: SubRow, fromDate: string) {
  const voided = await tx
    .update(schema.invoices)
    .set({ status: 'void' })
    .where(
      and(
        eq(schema.invoices.subscriptionId, sub.id),
        eq(schema.invoices.status, 'due'),
        gte(schema.invoices.periodStart, fromDate),
      ),
    )
    .returning();
  // Oldest first: a bill's credit looks at the food on the ones before it.
  for (const v of voided.sort((a, b) => a.periodStart.localeCompare(b.periodStart))) {
    const period = periodContaining(sub.startDate, v.periodStart);
    await createInvoiceForPeriod(tx, sub, period);
  }
  return voided.length;
}

// --- unpaid bills ----------------------------------------------------------

async function overdueBillsOf(tx: Tx, where: SQL | undefined) {
  const i = schema.invoices;
  const rows = await tx.select().from(i).where(and(where, eq(i.status, 'due'))).orderBy(asc(i.dueDate));
  return rows.filter((r) => isOverdue(r, clock.now()));
}

/** While a bill is overdue, at any hostel and for an ended plan too, nothing new is taken on that adds to it. */
export async function refuseWhileOverdue(tx: Tx, userId: string, then: string) {
  const [bill] = await overdueBillsOf(tx, eq(schema.invoices.userId, userId));
  if (!bill) return;
  throw new AppError('invalid_state', `Your bill of ${rupees(bill.totalAmount)}, due ${dateLabel(bill.dueDate)}, is overdue. Pay it first, then ${then}.`, 409);
}

/** What each plan owes this hostel and is overdue. Bills of a hostel they lived in before are that hostel's matter. */
export async function overdueByPlan(tx: Tx, hostelId: string, subscriptionIds: string[]) {
  const found = new Map<string, NonNullable<Subscriber['overdue']>>();
  if (!subscriptionIds.length) return found;
  const theirs = and(eq(schema.invoices.hostelId, hostelId), inArray(schema.invoices.subscriptionId, subscriptionIds));
  for (const b of await overdueBillsOf(tx, theirs)) {
    const o = found.get(b.subscriptionId) ?? { bills: 0, amount: 0, since: b.dueDate };
    found.set(b.subscriptionId, { ...o, bills: o.bills + 1, amount: o.amount + b.totalAmount });
  }
  return found;
}

/**
 * The hostel ends a plan with two or more bills overdue: it stops with the current month, as when the resident cancels.
 * What is owed stays owed. The resident sees why, and keeps the plan by paying what is overdue before that day.
 */
export async function endUnpaidPlan(hostelId: string, subscriptionId: string) {
  return getDb().transaction(async (tx) => {
    const s = schema.subscriptions;
    await lockUnpaidBills(tx, subscriptionId);
    const [sub] = await tx.select().from(s).where(and(eq(s.id, subscriptionId), eq(s.hostelId, hostelId), eq(s.status, 'active'))).for('update');
    if (!sub) throw notFound('Subscriber');
    if (sub.cancelAt) throw new AppError('invalid_state', `This plan already ends on ${dateLabel(sub.cancelAt)}.`, 409);
    const overdue = (await overdueByPlan(tx, hostelId, [sub.id])).get(sub.id);
    if ((overdue?.bills ?? 0) < OVERDUE_BILLS_TO_END_PLAN) {
      throw new AppError('invalid_state', `A plan can be ended for unpaid bills once ${OVERDUE_BILLS_TO_END_PLAN} of them are overdue.`, 409);
    }
    const ended = await endWithPeriod(tx, sub, 'unpaid');
    await notifyPlanEndedUnpaid(tx, ended, overdue!);
    return toSubscription(ended);
  });
}

/**
 * Paid up by the last day: a plan the hostel ended for unpaid bills goes on. Once the last day has passed the plan is
 * over even if the job that closes it has not run yet, so a late payment only settles what is owed.
 */
export async function keepPlanWhenPaidUp(tx: Tx, subscriptionId: string) {
  const s = schema.subscriptions;
  const ending = and(eq(s.id, subscriptionId), eq(s.status, 'active'), eq(s.endReason, 'unpaid'), gte(s.cancelAt, clock.today()));
  const [sub] = await tx.select().from(s).where(ending).for('update');
  if (!sub || (await overdueBillsOf(tx, eq(schema.invoices.subscriptionId, sub.id))).length) return;
  await tx.update(s).set({ cancelAt: null, endReason: null }).where(ending);
  // Meals skipped for days that had no bill left to carry a credit have one again.
  const k = schema.mealSkips;
  for (const meal of MEALS) {
    await tx.update(k).set({ creditAmount: SKIP_CREDITS[meal] }).where(and(eq(k.subscriptionId, sub.id), eq(k.meal, meal), eq(k.creditAmount, 0)));
  }
}

// --- subscribe -------------------------------------------------------------

export async function subscribe(user: User, hostelId: string, input: z.output<typeof subscribeSchema>) {
  const db = getDb();
  const today = clock.today();
  try {
    return await db.transaction(async (tx) => {
      // Read shared: an owner turning food off waits for this plan, and then counts it (listings.ts updateHostel).
      const [hostel] = await tx.select().from(schema.hostels).where(eq(schema.hostels.id, hostelId)).for('share');
      if (!hostel || hostel.status !== 'live') throw notFound('Hostel');
      // Anyone signed in may take a plan (owners and admins live in hostels too), but never at their own hostel:
      // they would be billing themselves, and their rent records and reviews would count as a resident's.
      if (hostel.ownerId === user.id) {
        throw new AppError('cannot_subscribe_own_hostel', 'You own this hostel, so you can’t take a plan here.', 409);
      }
      const plan = await planFor(hostel.id, tx);
      if (!isBookable(hostel, plan)) {
        // A verified partner whose platform bill is overdue is paused, not unverified: say so, without the billing detail.
        throw hostel.partnerStatus === 'verified' && plan.suspended
          ? new AppError('not_verified', 'This hostel isn’t taking new subscriptions right now. Try again later or pick another hostel.')
          : new AppError('not_verified', 'Only verified partner hostels take subscriptions');
      }
      const [room] = await tx
        .select()
        .from(schema.roomTypes)
        .where(and(eq(schema.roomTypes.id, input.roomTypeId), eq(schema.roomTypes.hostelId, hostel.id)));
      if (!room) throw notFound('Room type');
      if (input.mealPlan !== 'none' && !hostel.foodAvailable) {
        throw new AppError('validation', 'This hostel does not serve food; pick the no-food plan', 400);
      }

      const [open] = await tx
        .select({ id: schema.subscriptions.id })
        .from(schema.subscriptions)
        .where(and(eq(schema.subscriptions.userId, user.id), inArray(schema.subscriptions.status, ['pending', 'active'])));
      if (open) throw new AppError('already_subscribed', 'You already have a plan. Move or cancel it first.');

      await refuseWhileOverdue(tx, user.id, 'choose a new plan');

      if (!(await reserveBed(tx, room.id))) throw new AppError('no_beds_available', 'No beds left in this room type');

      const [sub] = await tx
        .insert(schema.subscriptions)
        .values({
          id: newId('sub'),
          userId: user.id,
          hostelId: hostel.id,
          roomTypeId: room.id,
          mealPlan: input.mealPlan,
          diet: input.diet,
          status: 'pending',
          startDate: today,
          createdAt: clock.now(),
        })
        .returning();
      const invoice = await createInvoiceForPeriod(tx, sub!, billingPeriod(today, 0));
      // No payment order here: Razorpay can be slow or down, and the room row stays locked until this commits.
      // The pay page creates the order when the tenant pays (`orderFor`). If that fails or they never pay,
      // the pending plan expires after PENDING_SUBSCRIPTION_TTL_MINUTES and the bed is released.
      return { subscription: toSubscription(sub!), invoice: toInvoice(invoice!) };
    });
  } catch (e) {
    if (isUniqueViolation(e, 'subscriptions_one_open_per_user')) {
      throw new AppError('already_subscribed', 'You already have a plan. Move or cancel it first.');
    }
    throw e;
  }
}

/**
 * Runs when a bill is paid: a pending subscription becomes active and its residency starts. `from: 'expired'` takes
 * back up a plan whose bed hold ran out before its first payment arrived (see `markOrderPaid`).
 */
export async function activateIfPending(tx: Tx, subscriptionId: string, from: 'pending' | 'expired' = 'pending') {
  const [sub] = await tx
    .update(schema.subscriptions)
    .set({ status: 'active' })
    .where(and(eq(schema.subscriptions.id, subscriptionId), eq(schema.subscriptions.status, from)))
    .returning();
  if (!sub) return null;
  const [user] = await tx.select().from(schema.users).where(eq(schema.users.id, sub.userId));
  // Someone the owner already listed as a resident now pays through the platform: their owner-added stay ends the day
  // before the plan starts (or is withdrawn if never accepted), so the rent tracker doesn't count them twice.
  const r = schema.residencies;
  const ownerStays = await tx
    .select()
    .from(r)
    .where(and(eq(r.hostelId, sub.hostelId), eq(r.source, 'owner'), eq(r.phone, user!.phone), inArray(r.status, ['invited', 'active'])));
  for (const stay of ownerStays) {
    const endDate = addDays(sub.startDate, -1) < stay.startDate ? stay.startDate : addDays(sub.startDate, -1);
    await tx
      .update(r)
      .set(stay.status === 'invited' ? { status: 'declined' } : { status: 'ended', endDate })
      .where(and(eq(r.id, stay.id), eq(r.status, stay.status)));
  }
  await tx.insert(schema.residencies).values({
    id: newId('res'),
    userId: sub.userId,
    phone: user!.phone,
    name: user!.name,
    hostelId: sub.hostelId,
    roomTypeId: sub.roomTypeId,
    source: 'subscription',
    subscriptionId: sub.id,
    startDate: sub.startDate,
    status: 'active',
  });
  return sub;
}

// --- reading ---------------------------------------------------------------

export async function openSubscription(userId: string, db: Tx = getDb()) {
  const [sub] = await db
    .select()
    .from(schema.subscriptions)
    .where(and(eq(schema.subscriptions.userId, userId), inArray(schema.subscriptions.status, ['pending', 'active'])))
    .limit(1);
  return sub ?? null;
}

/** The tenant's recent moves with where each goes, newest first. */
async function moveViews(subscriptionId: string): Promise<MoveView[]> {
  const db = getDb();
  const m = schema.moveRequests;
  const rows = await db
    .select({ move: m, hostel: schema.hostels, toSharing: schema.roomTypes.sharing })
    .from(m)
    .innerJoin(schema.hostels, eq(schema.hostels.id, m.toHostelId))
    .leftJoin(schema.roomTypes, eq(schema.roomTypes.id, m.toRoomTypeId))
    .where(eq(m.subscriptionId, subscriptionId))
    .orderBy(desc(m.createdAt))
    .limit(5);
  return Promise.all(
    rows.map(async ({ move, hostel, toSharing }) => ({
      ...move,
      createdAt: move.createdAt.toISOString(),
      toHostelName: hostel.name,
      toSharing,
      toHostelOpen: isBookable(hostel, await planFor(hostel.id, db)),
    })),
  );
}

export async function mySubscription(user: User) {
  const db = getDb();
  const sub = await openSubscription(user.id);
  if (!sub) return null;
  const [[hostel], [room], invoices, moves, foodChange, rent] = await Promise.all([
    db
      .select({ id: schema.hostels.id, slug: schema.hostels.slug, name: schema.hostels.name, area: schema.hostels.area })
      .from(schema.hostels)
      .where(eq(schema.hostels.id, sub.hostelId)),
    db.select().from(schema.roomTypes).where(eq(schema.roomTypes.id, sub.roomTypeId)),
    db
      .select()
      .from(schema.invoices)
      .where(and(eq(schema.invoices.subscriptionId, sub.id), inArray(schema.invoices.status, ['due', 'paid'])))
      .orderBy(desc(schema.invoices.periodStart)),
    moveViews(sub.id),
    scheduledFoodChange(db, sub.id),
    rentOutlook(db, sub),
  ]);
  const today = clock.today();
  const latest = moves[0];
  return {
    subscription: toSubscription(sub),
    hostel: hostel!,
    roomType: toRoomType(room!),
    rent: rent.rent,
    rentChanges: rent.changes,
    currentPeriod: periodContaining(sub.startDate, today),
    invoices: invoices.map(toInvoice),
    scheduledMove: moves.find((m) => m.status === 'scheduled') ?? null,
    // The latest move, when we cancelled it for them (the destination stopped taking residents): shown for a month so
    // they know why they're staying put.
    cancelledMove: latest?.status === 'cancelled' && latest.cancelReason && latest.moveDate >= addDays(today, -30) ? latest : null,
    scheduledFoodChange: foodChange ? toFoodPlanChange(foodChange) : null,
  };
}

export async function myInvoices(user: User) {
  const rows = await getDb()
    .select()
    .from(schema.invoices)
    .where(and(eq(schema.invoices.userId, user.id), inArray(schema.invoices.status, ['due', 'paid'])))
    .orderBy(desc(schema.invoices.periodStart));
  return rows.map(toInvoice);
}

// --- cancel ----------------------------------------------------------------

async function cancelScheduledMoves(tx: Tx, subscriptionId: string, after?: string, cancelReason: string | null = null) {
  const moves = await tx
    .update(schema.moveRequests)
    .set({ status: 'cancelled', cancelReason })
    .where(
      and(
        eq(schema.moveRequests.subscriptionId, subscriptionId),
        eq(schema.moveRequests.status, 'scheduled'),
        ...(after ? [gt(schema.moveRequests.moveDate, after)] : []),
      ),
    )
    .returning();
  for (const m of moves) {
    await releaseBed(tx, m.toRoomTypeId);
    // Moves we cancel for a reason (the plan was ended) are told; one the resident cancels with their plan is not.
    await notifyMoveCancelled(tx, m);
  }
}

/**
 * Same lock order as a payment (the bill, then the plan): taking the plan first while a payment holds the bill and waits
 * for the plan was a deadlock, and one of the two requests failed.
 */
async function lockUnpaidBills(tx: Tx, subscriptionId: string) {
  await tx
    .select({ id: schema.invoices.id })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.subscriptionId, subscriptionId), eq(schema.invoices.status, 'due')))
    .orderBy(asc(schema.invoices.id))
    .for('update');
}

/** Ends an active plan with its current month; a bill paid early for the next period keeps it to the end of that one. */
async function endWithPeriod(tx: Tx, sub: SubRow, endReason: 'unpaid' | null) {
  const [lastPaid] = await tx
    .select({ periodEnd: schema.invoices.periodEnd })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.subscriptionId, sub.id), eq(schema.invoices.status, 'paid')))
    .orderBy(desc(schema.invoices.periodEnd))
    .limit(1);
  const currentEnd = periodContaining(sub.startDate, clock.today()).end;
  const cancelAt = lastPaid && lastPaid.periodEnd > currentEnd ? lastPaid.periodEnd : currentEnd;
  const [updated] = await tx.update(schema.subscriptions).set({ cancelAt, endReason }).where(eq(schema.subscriptions.id, sub.id)).returning();
  await tx
    .update(schema.invoices)
    .set({ status: 'void' })
    .where(and(eq(schema.invoices.subscriptionId, sub.id), eq(schema.invoices.status, 'due'), gt(schema.invoices.periodStart, cancelAt)));
  await cancelScheduledMoves(tx, sub.id, cancelAt, endReason === 'unpaid' ? 'your plan was ended for unpaid bills' : null);
  // Paying up brings an unpaid plan back, and the food change they chose must come with it. If the plan does end, the
  // change is dropped on its day (applyDueFoodChanges).
  if (endReason !== 'unpaid') await cancelFoodChangesAfter(tx, sub.id, cancelAt);
  return updated!;
}

/** Pending plans cancel now; active plans end with the current paid period. Cancelling twice changes nothing. */
export async function cancelSubscription(user: User) {
  const db = getDb();
  return db.transaction(async (tx) => {
    const sub = await openSubscription(user.id, tx);
    if (!sub) throw notFound('Subscription');
    await lockUnpaidBills(tx, sub.id);
    if (sub.status === 'pending') {
      const [cancelled] = await tx
        .update(schema.subscriptions)
        .set({ status: 'cancelled', cancelAt: clock.today() })
        .where(and(eq(schema.subscriptions.id, sub.id), eq(schema.subscriptions.status, 'pending')))
        .returning();
      if (!cancelled) throw new AppError('invalid_state', 'This plan changed while cancelling; refresh and try again');
      await tx
        .update(schema.invoices)
        .set({ status: 'void' })
        .where(and(eq(schema.invoices.subscriptionId, sub.id), eq(schema.invoices.status, 'due')));
      await releaseBed(tx, sub.roomTypeId);
      await cancelScheduledMoves(tx, sub.id);
      await cancelFoodChangesAfter(tx, sub.id);
      return toSubscription(cancelled);
    }
    if (sub.cancelAt && sub.endReason === 'unpaid') {
      // The hostel ended this plan for unpaid bills and now the resident chooses to leave too: it ends on the same day,
      // and paying what is owed no longer brings it back. Food changes after that day go, as with any cancel.
      const s = schema.subscriptions;
      const [left] = await tx
        .update(s)
        .set({ endReason: null })
        .where(and(eq(s.id, sub.id), eq(s.status, 'active'), eq(s.endReason, 'unpaid')))
        .returning();
      if (!left) throw new AppError('invalid_state', 'This plan changed while cancelling; refresh and try again');
      await cancelFoodChangesAfter(tx, sub.id, sub.cancelAt);
      return toSubscription(left);
    }
    if (sub.cancelAt) return toSubscription(sub);
    return toSubscription(await endWithPeriod(tx, sub, null));
  });
}

// --- jobs ------------------------------------------------------------------

export async function expirePendingSubscriptions(now = clock.now()) {
  const cutoff = new Date(now.getTime() - PENDING_SUBSCRIPTION_TTL_MINUTES * 60_000);
  const db = getDb();
  const stale = await db
    .select()
    .from(schema.subscriptions)
    .where(and(eq(schema.subscriptions.status, 'pending'), lt(schema.subscriptions.createdAt, cutoff)));
  let expired = 0;
  for (const s of stale) {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.subscriptions)
        .set({ status: 'expired' })
        .where(and(eq(schema.subscriptions.id, s.id), eq(schema.subscriptions.status, 'pending')))
        .returning();
      if (!row) return;
      await tx
        .update(schema.invoices)
        .set({ status: 'void' })
        .where(and(eq(schema.invoices.subscriptionId, s.id), eq(schema.invoices.status, 'due')));
      await releaseBed(tx, s.roomTypeId);
      await cancelScheduledMoves(tx, s.id);
      expired++;
    });
  }
  return expired;
}

/** Generates every bill whose generation day has come (catching up if the job was down). */
export async function generateUpcomingInvoices(today = clock.today()) {
  const db = getDb();
  const subs = await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.status, 'active'));
  let created = 0;
  for (const sub of subs) {
    const last = periodContaining(sub.startDate, today).index + 1;
    for (let n = 1; n <= last; n++) {
      const period = billingPeriod(sub.startDate, n);
      if (invoiceGenerationDate(period.start) > today) break;
      if (sub.cancelAt && period.start > sub.cancelAt) break;
      // A month that has its bill needs no lock: a payment holding that bill may be waiting for this plan.
      const [billed] = await db
        .select({ id: schema.invoices.id })
        .from(schema.invoices)
        .where(and(eq(schema.invoices.subscriptionId, sub.id), eq(schema.invoices.periodStart, period.start), inArray(schema.invoices.status, ['due', 'paid'])));
      if (billed) continue;
      // Waits for a move being scheduled or cancelled right now, then bills the room it leaves the person in.
      const row = await db.transaction(async (tx) => {
        const [now] = await tx.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, sub.id)).for('no key update');
        // Cancelled or ended a moment ago: no bill for a month after its last day.
        if (now?.status !== 'active' || (now.cancelAt && period.start > now.cancelAt)) return null;
        const bill = await createInvoiceForPeriod(tx, now, period);
        if (bill) await notifyBillIssued(tx, bill);
        return bill;
      });
      if (row) created++;
    }
  }
  return created;
}

export async function endCancelledSubscriptions(today = clock.today()) {
  const db = getDb();
  const due = await db
    .select()
    .from(schema.subscriptions)
    .where(and(eq(schema.subscriptions.status, 'active'), lt(schema.subscriptions.cancelAt, today)));
  let ended = 0;
  for (const s of due) {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.subscriptions)
        .set({ status: 'ended' })
        .where(and(eq(schema.subscriptions.id, s.id), eq(schema.subscriptions.status, 'active')))
        .returning();
      if (!row) return;
      await releaseBed(tx, s.roomTypeId);
      await tx
        .update(schema.residencies)
        .set({ status: 'ended', endDate: s.cancelAt })
        .where(and(eq(schema.residencies.subscriptionId, s.id), eq(schema.residencies.status, 'active')));
      ended++;
    });
  }
  return ended;
}

// --- admin -----------------------------------------------------------------

/** Newest first, a page at a time (`limit` + `offset`); id breaks ties so pages never repeat or skip a row. */
export async function adminSubscriptions(status?: Subscription['status'], page: { limit?: number; offset?: number } = {}) {
  const db = getDb();
  const s = schema.subscriptions;
  const rows = await db
    .select({ subscription: s, user: { id: schema.users.id, name: schema.users.name, phone: schema.users.phone }, hostelName: schema.hostels.name })
    .from(s)
    .innerJoin(schema.users, eq(schema.users.id, s.userId))
    .innerJoin(schema.hostels, eq(schema.hostels.id, s.hostelId))
    .where(status ? eq(s.status, status) : undefined)
    .orderBy(desc(s.createdAt), desc(s.id))
    .limit(page.limit ?? 100)
    .offset(page.offset ?? 0);
  return rows.map((r) => ({ ...r, subscription: toSubscription(r.subscription) }));
}

export async function overdueInvoices() {
  const rows = await getDb()
    .select({ invoice: schema.invoices, userName: schema.users.name, phone: schema.users.phone, hostelName: schema.hostels.name })
    .from(schema.invoices)
    .innerJoin(schema.users, eq(schema.users.id, schema.invoices.userId))
    .innerJoin(schema.hostels, eq(schema.hostels.id, schema.invoices.hostelId))
    .where(eq(schema.invoices.status, 'due'))
    .orderBy(asc(schema.invoices.dueDate));
  return rows.filter((r) => isOverdue(r.invoice, clock.now())).map((r) => ({ ...r, invoice: toInvoice(r.invoice) }));
}
