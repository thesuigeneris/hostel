import { addDays, OVERDUE_GRACE_DAYS, type RentChangeNotice } from '@hostels/shared';
import { and, desc, eq, exists, gt, gte, inArray, lte, notExists, or, sql } from 'drizzle-orm';
import { getDb, schema, type Tx } from '../db';
import { clock } from '../lib/clock';
import * as say from './notification-messages';
import { enqueue } from './notifications';
import { rentOutlook } from './plan-rent';

// The events people are told about outside the app. Each runs inside the transaction of the change it tells about,
// except the overdue notice, which the jobs find. Every event key is unique, so running any of them twice tells once.

type InvoiceRow = typeof schema.invoices.$inferSelect;
type OwnerInvoiceRow = typeof schema.ownerInvoices.$inferSelect;
type SubRow = typeof schema.subscriptions.$inferSelect;
type MoveRow = typeof schema.moveRequests.$inferSelect;
type ExceptionRow = typeof schema.paymentExceptions.$inferSelect;
type RentChangeRow = Pick<typeof schema.rentChanges.$inferSelect, 'id' | 'roomTypeId' | 'rentAfter'>;

/** A rent rise is held this long before it goes, so a mistyped rent put right soon after is never told (staleRise). */
export const RENT_RISE_HOLD_MS = 45 * 60_000;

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

/**
 * A monthly bill was made by the jobs. Keyed by the bill, which is what the send re-checks (still due) and what the
 * overdue notice looks for.
 */
export async function notifyBillIssued(tx: Tx, bill: InvoiceRow) {
  if (bill.totalAmount <= 0) return 0;
  return enqueue(tx, { userId: bill.userId, kind: 'bill_issued', event: `bill_issued:${bill.id}`, message: say.billIssued(await billFacts(tx, bill)) });
}

/**
 * Bills that are overdue and not yet told. A bill whose issue was told is told overdue however late the jobs find it
 * (they may have been down for days); any other (from before notices began, or made again after a change) only within
 * a week of turning overdue, so the first run on an old database sends no backlog of reminders.
 */
export async function enqueueOverdueNotices(today = clock.today()) {
  const db = getDb();
  const i = schema.invoices;
  const n = schema.notifications;
  const newest = addDays(today, -(OVERDUE_GRACE_DAYS + 1));
  const told = (kind: 'bill_issued' | 'bill_overdue') => db.select({ one: sql`1` }).from(n).where(eq(n.dedupeKey, sql`${kind} || ':' || ${i.id}`));
  const bills = await db
    .select()
    .from(i)
    .where(and(eq(i.status, 'due'), gt(i.totalAmount, 0), lte(i.dueDate, newest), or(gte(i.dueDate, addDays(newest, -7)), exists(told('bill_issued'))), notExists(told('bill_overdue'))));
  let queued = 0;
  for (const bill of bills) {
    queued += await enqueue(db, { userId: bill.userId, kind: 'bill_overdue', event: `bill_overdue:${bill.id}`, message: say.billOverdue(await billFacts(db, bill)) });
  }
  return queued + (await enqueueOwnerOverdueNotices(today));
}

async function ownerBillFacts(tx: Tx, bill: OwnerInvoiceRow): Promise<say.OwnerBillFacts> {
  return { name: await nameOf(tx, bill.ownerId), hostelName: await hostelName(tx, bill.hostelId), ...bill };
}

/**
 * A hostel owner's monthly platform bill was made by the jobs (`plans.ts` `generateOwnerInvoices`), told to the owner
 * it bills. A bill made by the owner's own plan change, on screen, is not told.
 */
export async function notifyOwnerBillIssued(tx: Tx, bill: OwnerInvoiceRow) {
  if (bill.amount <= 0) return 0;
  return enqueue(tx, { userId: bill.ownerId, kind: 'owner_bill_issued', event: `owner_bill_issued:${bill.id}`, message: say.ownerBillIssued(await ownerBillFacts(tx, bill)) });
}

/** Owner bills overdue and not yet told, by the same rule as residents' (enqueueOverdueNotices). */
async function enqueueOwnerOverdueNotices(today: string) {
  const db = getDb();
  const i = schema.ownerInvoices;
  const n = schema.notifications;
  const newest = addDays(today, -(OVERDUE_GRACE_DAYS + 1));
  const told = (kind: 'owner_bill_issued' | 'owner_bill_overdue') => db.select({ one: sql`1` }).from(n).where(eq(n.dedupeKey, sql`${kind} || ':' || ${i.id}`));
  const bills = await db
    .select()
    .from(i)
    .where(and(eq(i.status, 'due'), gt(i.amount, 0), lte(i.dueDate, newest), or(gte(i.dueDate, addDays(newest, -7)), exists(told('owner_bill_issued'))), notExists(told('owner_bill_overdue'))));
  let queued = 0;
  for (const bill of bills) {
    queued += await enqueue(db, { userId: bill.ownerId, kind: 'owner_bill_overdue', event: `owner_bill_overdue:${bill.id}`, message: say.ownerBillOverdue(await ownerBillFacts(db, bill)) });
  }
  return queued;
}

type Rise = { rise: RentChangeNotice; move: { moveDate: string; toHostelId: string } | undefined };

/**
 * What a rent change means for one plan, as its own outlook has it: a rise in the room it is in (now, or if a booked
 * move falls through) or in the room it is booked to move into. Null when this change raises nothing for it.
 */
async function riseFor(tx: Tx, sub: SubRow, change: RentChangeRow): Promise<Rise | null> {
  const m = schema.moveRequests;
  const [move] = await tx.select({ moveDate: m.moveDate, toHostelId: m.toHostelId, toRoomTypeId: m.toRoomTypeId }).from(m).where(and(eq(m.subscriptionId, sub.id), eq(m.status, 'scheduled')));
  const rooms: RentChangeNotice['room'][] = [];
  if (sub.roomTypeId === change.roomTypeId) rooms.push('this', 'if_staying');
  if (move?.toRoomTypeId === change.roomTypeId) rooms.push('new');
  if (!rooms.length) return null;
  const { changes } = await rentOutlook(tx, sub);
  const rise = changes.filter((c) => rooms.includes(c.room) && c.rent > c.was).pop();
  if (!rise || rise.rent !== change.rentAfter) return null;
  return { rise, move };
}

/** The event key carries what the notice says, so the send can check it still holds. */
const riseEvent = (changeId: string, subId: string, r: RentChangeNotice) => `rent_rise:${changeId}:${subId}:${r.room}:${r.from}:${r.was}`;

/**
 * The owner changed a room's rent (written in the same transaction as the change). Each resident with a plan in the
 * room, or booked to move into it, whose outlook now has a rise to this rent is told it and the first bill it is on; a
 * resident whose plan ends first hears nothing, and a cut that leaves no rise tells nobody. A cut that still leaves a
 * smaller rise (12,000 put back to 11,000 against 10,000 paid) tells the smaller one, and the earlier notice, if not
 * yet sent, is dropped as superseded. Notices are held RENT_RISE_HOLD_MS so a mistyped rent put right is never sent.
 */
export async function notifyRentRise(tx: Tx, change: RentChangeRow) {
  const s = schema.subscriptions;
  const m = schema.moveRequests;
  const [room] = await tx.select({ hostelId: schema.roomTypes.hostelId }).from(schema.roomTypes).where(eq(schema.roomTypes.id, change.roomTypeId));
  if (!room) return 0;
  const movingIn = tx.select({ id: m.subscriptionId }).from(m).where(and(eq(m.toRoomTypeId, change.roomTypeId), eq(m.status, 'scheduled')));
  const subs = await tx.select().from(s).where(and(eq(s.status, 'active'), or(eq(s.roomTypeId, change.roomTypeId), inArray(s.id, movingIn))));
  const hostel = await hostelName(tx, room.hostelId);
  const notBefore = new Date(clock.now().getTime() + RENT_RISE_HOLD_MS);
  let queued = 0;
  for (const sub of subs) {
    const found = await riseFor(tx, sub, change);
    if (!found) continue;
    const { rise, move } = found;
    const moving = move && { moveDate: move.moveDate, toHostelName: await hostelName(tx, move.toHostelId) };
    const message = say.rentRise({ name: await nameOf(tx, sub.userId), hostelName: hostel, ...rise, move: moving });
    queued += await enqueue(tx, {
      userId: sub.userId,
      kind: 'rent_rise',
      event: riseEvent(change.id, sub.id, rise),
      message,
      // The registered text template states the rise as certain; one that holds only if a move falls through goes by email.
      channels: rise.room === 'if_staying' ? ['email'] : undefined,
      notBefore,
    });
  }
  return queued;
}

/**
 * Why a held rent-rise notice must not go (it is no longer what this plan faces), or null when it still holds: the
 * change is still the room's latest, and the plan's outlook still has the same rise, in the same room, from the same bill.
 */
export async function staleRise(db: Tx, event: string): Promise<string | null> {
  const [, changeId, subId, room, from, was] = event.split(':');
  const c = schema.rentChanges;
  const [change] = await db.select().from(c).where(eq(c.id, changeId ?? ''));
  const [sub] = await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, subId ?? ''));
  if (!change || !sub || sub.status !== 'active') return 'the plan or the rent change is gone';
  const [latest] = await db.select({ id: c.id }).from(c).where(eq(c.roomTypeId, change.roomTypeId)).orderBy(desc(c.createdAt), desc(c.id)).limit(1);
  if (latest?.id !== change.id) return 'superseded by a later rent change';
  const found = await riseFor(db, sub, change);
  if (!found || found.rise.room !== room || found.rise.from !== from || String(found.rise.was) !== was) return 'the rise no longer applies as told';
  return null;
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
