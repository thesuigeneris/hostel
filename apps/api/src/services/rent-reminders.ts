import {
  monthLabel,
  newId,
  type RemindAllResult,
  type RentDue,
  type RentReminder,
  type RentReminderStatus,
  type rentReminderSchema,
  type User,
} from '@hostels/shared';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { AppError, notFound } from '../lib/errors';
import { ownedHostel, requirePlan } from './access';

// PRP-22: in-app rent reminders for stays an owner added. Whether a month is due is read from the rent tracker.

const rr = schema.rentReminders;
const res = schema.residencies;
const rec = schema.rentRecords;
type Stay = typeof res.$inferSelect;
type Input = z.output<typeof rentReminderSchema>;

const toReminder = (row: typeof rr.$inferSelect): RentReminder => ({
  id: row.id,
  residencyId: row.residencyId,
  month: row.month,
  sentOn: row.sentOn,
  message: row.message,
  seenAt: row.seenAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

/** The month lies inside the stay, from its start month to its end date. */
export const stayCoversMonth = (s: Pick<Stay, 'startDate' | 'endDate'>, month: string) =>
  s.startDate.slice(0, 7) <= month && (!s.endDate || s.endDate >= `${month}-01`);

/** An accepted stay has someone signed in to read the reminder; an invite does not yet. */
export const inApp = (s: Pick<Stay, 'userId' | 'status'>) => !!s.userId && (s.status === 'active' || s.status === 'ended');

function notFuture(month: string) {
  if (month > clock.today().slice(0, 7)) {
    throw new AppError('validation', `Rent for ${monthLabel(month)} isn’t due yet.`, 400, [{ path: 'month', message: 'A future month' }]);
  }
}

/** Amount due (the rent record, else the stay's monthly rent) and recorded as paid, per stay, for one month. */
async function owed(stays: Stay[], month: string) {
  const records = stays.length
    ? await getDb().select().from(rec).where(and(eq(rec.month, month), inArray(rec.residencyId, stays.map((s) => s.id))))
    : [];
  return new Map(
    stays.map((s) => {
      const r = records.find((x) => x.residencyId === s.id);
      return [s.id, { due: r?.amountDue ?? s.monthlyRent ?? 0, paid: r?.amountPaid ?? 0 }];
    }),
  );
}

async function ownerPro(user: User, hostelId: string) {
  const h = await ownedHostel(user, hostelId);
  await requirePlan(h.id, 'pro');
  return h;
}

/** One reminder per stay, month and IST day: the unique index settles two taps at once. */
export async function remindRent(user: User, hostelId: string, residencyId: string, input: Input): Promise<RentReminder> {
  const h = await ownerPro(user, hostelId);
  notFuture(input.month);
  const [stay] = await getDb()
    .select()
    .from(res)
    .where(and(eq(res.id, residencyId), eq(res.hostelId, h.id), eq(res.source, 'owner'), inArray(res.status, ['invited', 'active', 'ended'])));
  if (!stay) throw notFound('Resident');
  if (!stayCoversMonth(stay, input.month)) {
    throw new AppError('validation', `${stay.name || 'This resident'} was not living here in ${monthLabel(input.month)}.`, 400, [{ path: 'month', message: 'Outside the stay' }]);
  }
  if (!inApp(stay)) {
    throw new AppError('not_on_hostels', 'They haven’t accepted the stay on Hostels yet, so a reminder in the app would not reach them. Use WhatsApp instead.', 409);
  }
  const amount = (await owed([stay], input.month)).get(stay.id)!;
  if (amount.paid >= amount.due) throw new AppError('paid_in_full', `Rent for ${monthLabel(input.month)} is recorded as paid in full.`, 409);
  const [row] = await getDb()
    .insert(rr)
    .values({ id: newId('rrm'), residencyId: stay.id, month: input.month, sentOn: clock.today(), sentBy: user.id, message: input.message, createdAt: clock.now() })
    .onConflictDoNothing()
    .returning();
  if (!row) throw new AppError('already_reminded', 'You already reminded them about this month today. You can again tomorrow.', 409);
  return toReminder(row);
}

/** Reminds every unpaid resident on Hostels not yet reminded today; `skipped` counts the unpaid ones it could not. */
export async function remindAllRent(user: User, hostelId: string, input: Input): Promise<RemindAllResult> {
  const h = await ownerPro(user, hostelId);
  notFuture(input.month);
  const stays = (
    await getDb()
      .select()
      .from(res)
      .where(and(eq(res.hostelId, h.id), eq(res.source, 'owner'), inArray(res.status, ['invited', 'active', 'ended'])))
  ).filter((s) => stayCoversMonth(s, input.month));
  const amounts = await owed(stays, input.month);
  const unpaid = stays.filter((s) => amounts.get(s.id)!.paid < amounts.get(s.id)!.due);
  const reachable = unpaid.filter(inApp);
  const [today, now] = [clock.today(), clock.now()];
  const sent = reachable.length
    ? await getDb()
        .insert(rr)
        .values(reachable.map((s) => ({ id: newId('rrm'), residencyId: s.id, month: input.month, sentOn: today, sentBy: user.id, message: input.message, createdAt: now })))
        .onConflictDoNothing()
        .returning({ id: rr.id })
    : [];
  return { reminded: sent.length, skipped: unpaid.length - sent.length };
}

/** The owner's rent-sheet view per stay for a month: how many were sent, the latest date, and when it was seen. */
export async function reminderStatuses(residencyIds: string[], month: string): Promise<Map<string, RentReminderStatus>> {
  const out = new Map<string, RentReminderStatus>();
  if (!residencyIds.length) return out;
  const rows = await getDb()
    .select()
    .from(rr)
    .where(and(eq(rr.month, month), inArray(rr.residencyId, residencyIds)))
    .orderBy(desc(rr.sentOn));
  for (const r of rows) {
    const seen = out.get(r.residencyId);
    if (seen) seen.count++;
    else out.set(r.residencyId, { count: 1, lastOn: r.sentOn, seenAt: r.seenAt?.toISOString() ?? null });
  }
  return out;
}

/** Reminded months still not paid in full, per owner-added stay, newest month first. */
export async function rentDueFor(stays: Stay[]): Promise<Map<string, RentDue[]>> {
  const out = new Map<string, RentDue[]>();
  const added = stays.filter((s) => s.source === 'owner');
  if (!added.length) return out;
  const ids = added.map((s) => s.id);
  const db = getDb();
  const reminders = await db.select().from(rr).where(inArray(rr.residencyId, ids)).orderBy(desc(rr.month), desc(rr.sentOn));
  if (!reminders.length) return out;
  const records = await db
    .select()
    .from(rec)
    .where(and(inArray(rec.residencyId, ids), inArray(rec.month, [...new Set(reminders.map((r) => r.month))])));
  for (const s of added) {
    const mine = reminders.filter((r) => r.residencyId === s.id);
    const due: RentDue[] = [];
    for (const month of [...new Set(mine.map((r) => r.month))]) {
      const sent = mine.filter((r) => r.month === month);
      const record = records.find((x) => x.residencyId === s.id && x.month === month);
      const amountDue = record?.amountDue ?? s.monthlyRent ?? 0;
      const amountPaid = record?.amountPaid ?? 0;
      if (amountPaid >= amountDue) continue;
      const latest = sent[0]!;
      due.push({ month, amountDue, amountPaid, remindedOn: latest.sentOn, reminders: sent.length, message: latest.message, seen: sent.every((r) => r.seenAt) });
    }
    if (due.length) out.set(s.id, due);
  }
  return out;
}

/** For the badge: reminded months, still unpaid, with a reminder the resident has not seen. */
export async function unseenRentReminders(user: User): Promise<number> {
  const stays = await getDb().select().from(res).where(and(eq(res.userId, user.id), eq(res.source, 'owner')));
  return [...(await rentDueFor(stays)).values()].flat().filter((d) => !d.seen).length;
}

/** "Got it": every reminder on the resident's own stay is marked seen. */
export async function markRentRemindersSeen(user: User, residencyId: string) {
  const [stay] = await getDb().select({ userId: res.userId }).from(res).where(eq(res.id, residencyId));
  if (!stay || stay.userId !== user.id) throw notFound('Residency');
  const rows = await getDb()
    .update(rr)
    .set({ seenAt: clock.now() })
    .where(and(eq(rr.residencyId, residencyId), isNull(rr.seenAt)))
    .returning({ id: rr.id });
  return { seen: rows.length };
}
