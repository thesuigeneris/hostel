import type { Invoice, Subscription } from '@hostels/shared';
import {
  addDays,
  billingPeriod,
  type BillingPeriod,
  computeBill,
  FOOD_PLANS,
  invoiceGenerationDate,
  isOverdue,
  newId,
  periodContaining,
} from '@hostels/shared';
import { and, eq, gt, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import { getDb, schema, type Tx } from '../db';
import { clock } from '../lib/clock';
import { planOn, scheduledFoodChange } from './food-plan-state';
import { placeOn, rentOn } from './plan-rent';

// The building blocks of a resident's plan: its rows as the API shows them, beds, the open plan and its bills.
// Subscribing and reading are in subscriptions.ts, ending a plan in subscription-end.ts, unpaid bills in
// unpaid-plans.ts, the scheduled jobs in billing-jobs.ts and row locks in plan-locks.ts.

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

// --- the open plan ---------------------------------------------------------

export async function openSubscription(userId: string, db: Tx = getDb()) {
  const [sub] = await db
    .select()
    .from(schema.subscriptions)
    .where(and(eq(schema.subscriptions.userId, userId), inArray(schema.subscriptions.status, ['pending', 'active'])))
    .limit(1);
  return sub ?? null;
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
