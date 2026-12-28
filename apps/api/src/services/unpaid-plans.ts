import { dateLabel, isOverdue, MEALS, OVERDUE_BILLS_TO_END_PLAN, rupees, SKIP_CREDITS, type Subscriber } from '@hostels/shared';
import { and, asc, eq, gte, inArray, type SQL } from 'drizzle-orm';
import { getDb, schema, type Tx } from '../db';
import { clock } from '../lib/clock';
import { AppError, notFound } from '../lib/errors';
import { toSubscription } from './billing';
import { notifyPlanEndedUnpaid } from './notification-events';
import { lockUnpaidBills } from './plan-locks';
import { endWithPeriod } from './subscription-end';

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
