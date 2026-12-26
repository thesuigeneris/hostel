import { addDays, billingPeriod, periodContaining, RENT_NOTICE_DAYS, type RentChangeNotice, rentAfterNotice } from '@hostels/shared';
import { and, asc, desc, eq, gt, gte, inArray, lt, lte } from 'drizzle-orm';
import { schema, type Tx } from '../db';
import { clock } from '../lib/clock';

// What a plan pays in rent. The owner's price for a room is what new residents pay; someone already living there
// keeps the rent they pay until a rise has been known for RENT_NOTICE_DAYS. A cut reaches them on the next bill.

type SubRow = typeof schema.subscriptions.$inferSelect;
type Place = { hostelId: string; roomTypeId: string; since: Date; from: string };

/** The hostel and room a subscription will be in on a date, counting a scheduled move, and since when it was agreed. */
export async function placeOn(tx: Tx, sub: SubRow, date: string): Promise<Place> {
  const m = schema.moveRequests;
  const [move] = await tx
    .select()
    .from(m)
    .where(and(eq(m.subscriptionId, sub.id), eq(m.status, 'scheduled'), lte(m.moveDate, date)))
    .limit(1);
  if (move) return { hostelId: move.toHostelId, roomTypeId: move.toRoomTypeId, since: move.createdAt, from: move.moveDate };
  const [last] = await tx
    .select()
    .from(m)
    .where(and(eq(m.subscriptionId, sub.id), eq(m.status, 'completed'), eq(m.toRoomTypeId, sub.roomTypeId)))
    .orderBy(desc(m.moveDate), desc(m.createdAt))
    .limit(1);
  return { hostelId: sub.hostelId, roomTypeId: sub.roomTypeId, since: last?.createdAt ?? sub.createdAt, from: last?.moveDate ?? sub.startDate };
}

/**
 * The rent on a bill that starts on `date`. `paidBefore` is the rent of the bill before it in the same room, when the
 * caller already knows it. The room is read before its changes, so a change saved in between can only be missed, never
 * charged without notice.
 */
export async function rentOn(tx: Tx, sub: SubRow, place: Place, date: string, paidBefore?: number): Promise<number> {
  const [room] = await tx.select().from(schema.roomTypes).where(eq(schema.roomTypes.id, place.roomTypeId));
  if (!room) throw new Error(`room ${place.roomTypeId} missing`);
  const c = schema.rentChanges;
  const changes = await tx.select().from(c).where(and(eq(c.roomTypeId, room.id), gt(c.createdAt, place.since))).orderBy(asc(c.createdAt), asc(c.id));
  if (!changes.length) return room.monthlyRent;
  const recent = changes.filter((x) => addDays(x.changedOn, RENT_NOTICE_DAYS) > date).map((x) => x.rentBefore);
  // Before a first bill for this room, what they agreed to is the rent of the day they took it.
  const agreed = paidBefore ?? (await lastRentIn(tx, sub, place, date)) ?? changes[0]!.rentBefore;
  return rentAfterNotice({ listed: room.monthlyRent, agreed, recent });
}

async function lastRentIn(tx: Tx, sub: SubRow, place: Place, before: string) {
  const i = schema.invoices;
  const [bill] = await tx
    .select({ rent: i.rentAmount })
    .from(i)
    .where(and(eq(i.subscriptionId, sub.id), inArray(i.status, ['due', 'paid']), gte(i.periodStart, place.from), lt(i.periodStart, before)))
    .orderBy(desc(i.periodStart))
    .limit(1);
  return bill?.rent;
}

/**
 * The rent of the month a plan is in, and what the resident must know before it is charged: the first coming bill whose
 * rent differs in this room, and, with a move ahead, a rent there that is no longer the one the move was agreed at.
 */
export async function rentOutlook(tx: Tx, sub: SubRow): Promise<{ rent: number; changes: RentChangeNotice[] }> {
  const today = clock.today();
  const now = periodContaining(sub.startDate, today);
  const bills = await tx
    .select({ start: schema.invoices.periodStart, rent: schema.invoices.rentAmount })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.subscriptionId, sub.id), inArray(schema.invoices.status, ['due', 'paid'])));
  const billed = (start: string) => bills.find((b) => b.start === start)?.rent;
  let place = await placeOn(tx, sub, now.start);
  const rent = billed(now.start) ?? (await rentOn(tx, sub, place, now.start));
  const changes: RentChangeNotice[] = [];
  let was = rent;
  let known = false;
  // A rise announced today is on a bill within the notice and one month, counted from the move if one is ahead.
  for (let n = now.index + 1, until = addDays(today, RENT_NOTICE_DAYS + 31); ; n++) {
    const { start } = billingPeriod(sub.startDate, n);
    const next = await placeOn(tx, sub, start);
    if (next.roomTypeId !== place.roomTypeId) {
      place = next;
      was = await agreedRent(tx, next);
      known = false;
    }
    if (sub.cancelAt && start > sub.cancelAt) return { rent, changes };
    if (start > until) {
      const [ahead] = await tx
        .select({ moveDate: schema.moveRequests.moveDate })
        .from(schema.moveRequests)
        .where(and(eq(schema.moveRequests.subscriptionId, sub.id), eq(schema.moveRequests.status, 'scheduled'), gte(schema.moveRequests.moveDate, start)));
      if (!ahead) return { rent, changes };
      until = addDays(ahead.moveDate, 31);
    }
    const due = billed(start) ?? (await rentOn(tx, sub, place, start, was));
    if (due !== was && !known) {
      changes.push({ was, rent: due, from: start, newRoom: place.from > today });
      known = true;
    }
    was = due;
  }
}

/** The rent of a room on the day it was taken, before any change after that. */
async function agreedRent(tx: Tx, place: Place) {
  const c = schema.rentChanges;
  const [first] = await tx.select().from(c).where(and(eq(c.roomTypeId, place.roomTypeId), gt(c.createdAt, place.since))).orderBy(asc(c.createdAt), asc(c.id)).limit(1);
  if (first) return first.rentBefore;
  const [room] = await tx.select().from(schema.roomTypes).where(eq(schema.roomTypes.id, place.roomTypeId));
  return room!.monthlyRent;
}
