import { addDays, OVERDUE_GRACE_DAYS } from '@hostels/shared';
import { and, eq, gt, gte, lte } from 'drizzle-orm';
import { getDb, schema, type Tx } from '../db';
import { clock } from '../lib/clock';
import * as say from './notification-messages';
import { enqueue } from './notifications';
import { rentOutlook } from './plan-rent';

// The events people are told about outside the app. Each runs inside the transaction of the change it tells about,
// except the overdue notice, which the jobs find. Every event key is unique, so running any of them twice tells once.

type InvoiceRow = typeof schema.invoices.$inferSelect;
type SubRow = typeof schema.subscriptions.$inferSelect;
type MoveRow = typeof schema.moveRequests.$inferSelect;
type ExceptionRow = typeof schema.paymentExceptions.$inferSelect;

async function nameOf(tx: Tx, userId: string) {
  const [u] = await tx.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId));
  return u?.name ?? '';
}

async function hostelName(tx: Tx, hostelId: string) {
  const [h] = await tx.select({ name: schema.hostels.name }).from(schema.hostels).where(eq(schema.hostels.id, hostelId));
  return h?.name ?? 'your hostel';
}

async function billFacts(tx: Tx, bill: InvoiceRow): Promise<say.BillFacts> {
  return { name: await nameOf(tx, bill.userId), hostelName: await hostelName(tx, bill.hostelId), ...bill };
}

/** A monthly bill was made by the jobs. Keyed by the plan and month, so a bill made again for the same month tells nothing new. */
export async function notifyBillIssued(tx: Tx, bill: InvoiceRow) {
  if (bill.totalAmount <= 0) return 0;
  return enqueue(tx, { userId: bill.userId, kind: 'bill_issued', event: `bill_issued:${bill.subscriptionId}:${bill.periodStart}`, message: say.billIssued(await billFacts(tx, bill)) });
}

/**
 * Bills that turned overdue lately. A bill is overdue from the day after its grace days; the look-back of a week lets a
 * few days without jobs miss nothing, and stops the first run on an old database from sending a backlog of reminders.
 */
export async function enqueueOverdueNotices(today = clock.today()) {
  const db = getDb();
  const i = schema.invoices;
  const newest = addDays(today, -(OVERDUE_GRACE_DAYS + 1));
  const bills = await db.select().from(i).where(and(eq(i.status, 'due'), gt(i.totalAmount, 0), lte(i.dueDate, newest), gte(i.dueDate, addDays(newest, -7))));
  let queued = 0;
  for (const bill of bills) {
    queued += await enqueue(db, { userId: bill.userId, kind: 'bill_overdue', event: `bill_overdue:${bill.id}`, message: say.billOverdue(await billFacts(db, bill)) });
  }
  return queued;
}

/**
 * The owner raised a room's rent (written in the same transaction as the change). Each resident with a plan there is
 * told the rise and the first bill it is on, as their own outlook has it; a resident whose plan ends first hears nothing.
 * People about to move into the room agreed to the rent of the day they chose it, so they are not told.
 */
export async function notifyRentRise(tx: Tx, change: { id: string; roomTypeId: string; rentBefore: number; rentAfter: number }) {
  if (change.rentAfter <= change.rentBefore) return 0;
  const s = schema.subscriptions;
  const subs = await tx.select().from(s).where(and(eq(s.roomTypeId, change.roomTypeId), eq(s.status, 'active')));
  let queued = 0;
  for (const sub of subs) {
    const { changes } = await rentOutlook(tx, sub);
    const rise = changes.filter((c) => c.room !== 'new' && c.rent > c.was).pop();
    if (!rise || rise.rent !== change.rentAfter) continue;
    const message = say.rentRise({ name: await nameOf(tx, sub.userId), hostelName: await hostelName(tx, sub.hostelId), ...rise });
    queued += await enqueue(tx, { userId: sub.userId, kind: 'rent_rise', event: `rent_rise:${change.id}:${sub.id}`, message });
  }
  return queued;
}

/** The hostel ended a plan for unpaid bills: the last day, and that paying what is overdue by then keeps it. */
export async function notifyPlanEndedUnpaid(tx: Tx, sub: SubRow, overdue: { bills: number; amount: number }) {
  const message = say.planEndedUnpaid({
    name: await nameOf(tx, sub.userId),
    hostelName: await hostelName(tx, sub.hostelId),
    lastDay: sub.cancelAt!,
    overdueBills: overdue.bills,
    overdueAmount: overdue.amount,
  });
  return enqueue(tx, { userId: sub.userId, kind: 'plan_ended_unpaid', event: `plan_ended_unpaid:${sub.id}:${sub.cancelAt}`, message });
}

/** We cancelled a scheduled move for the resident (never one they cancelled themselves), with the reason we kept. */
export async function notifyMoveCancelled(tx: Tx, move: MoveRow) {
  if (!move.cancelReason) return 0;
  const [sub] = await tx.select({ userId: schema.subscriptions.userId }).from(schema.subscriptions).where(eq(schema.subscriptions.id, move.subscriptionId));
  if (!sub) return 0;
  const message = say.moveCancelled({ name: await nameOf(tx, sub.userId), toHostelName: await hostelName(tx, move.toHostelId), moveDate: move.moveDate, reason: move.cancelReason });
  return enqueue(tx, { userId: sub.userId, kind: 'move_cancelled', event: `move_cancelled:${move.id}`, message });
}

/** A payment could not be used and is owed back. A simulated payment moved no money, so nobody is told about it. */
export async function notifyRefundDue(tx: Tx, row: ExceptionRow) {
  if (row.paymentMode === 'simulated') return 0;
  const message = say.refundDue({ name: await nameOf(tx, row.userId), amount: row.amount, reason: row.reason, paymentMode: row.paymentMode as Exclude<typeof row.paymentMode, 'waived'> });
  return enqueue(tx, { userId: row.userId, kind: 'refund_due', event: `refund_due:${row.razorpayPaymentId}`, message });
}
