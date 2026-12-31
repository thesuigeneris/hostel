import type { OwnerVisit, User, VisitOutcome, VisitRequest, VisitStatus, VisitSummary } from '@hostels/shared';
import { newId, VISIT_NEXT, visitDateProblem } from '@hostels/shared';
import { and, asc, desc, eq, gte, inArray, lte, ne, type SQL, sql } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { isUniqueViolation } from '../lib/db-errors';
import { AppError, notFound } from '../lib/errors';
import { hostelIdsFor, ownedHostel, planFor, requirePlan } from './access';

type VisitRow = typeof schema.visitRequests.$inferSelect;

/** What the seeker sees. Listed field by field so the owner's note, call-back and outcome never reach them. */
const toVisit = (v: VisitRow): VisitRequest => ({
  id: v.id,
  hostelId: v.hostelId,
  userId: v.userId,
  preferredDate: v.preferredDate,
  message: v.message,
  status: v.status,
  createdAt: v.createdAt.toISOString(),
});

const alreadyWaiting = () => new AppError('invalid_state', 'You already have a visit request waiting at this hostel');

export async function requestVisit(user: User, hostelId: string, input: { preferredDate: string; message: string }) {
  const db = getDb();
  const [h] = await db.select().from(schema.hostels).where(and(eq(schema.hostels.id, hostelId), eq(schema.hostels.status, 'live')));
  if (!h) throw notFound('Hostel');
  if (h.ownerId === user.id) throw new AppError('invalid_state', 'This is your own hostel, so there is no visit to request.');
  const problem = visitDateProblem(input.preferredDate, clock.today());
  if (problem) throw new AppError('validation', problem, 400);
  const [open] = await db
    .select({ id: schema.visitRequests.id })
    .from(schema.visitRequests)
    .where(and(eq(schema.visitRequests.hostelId, h.id), eq(schema.visitRequests.userId, user.id), eq(schema.visitRequests.status, 'new')));
  if (open) throw alreadyWaiting();
  try {
    const [row] = await db
      .insert(schema.visitRequests)
      .values({ id: newId('vis'), hostelId: h.id, userId: user.id, ...input, createdAt: clock.now() })
      .returning();
    return toVisit(row!);
  } catch (e) {
    // A double-submitted form: both requests passed the check above, and the partial unique index lets one in.
    if (isUniqueViolation(e, 'visit_requests_one_open')) throw alreadyWaiting();
    throw e;
  }
}

export async function myVisits(user: User) {
  const rows = await getDb()
    .select({ visit: schema.visitRequests, hostel: { name: schema.hostels.name, slug: schema.hostels.slug } })
    .from(schema.visitRequests)
    .innerJoin(schema.hostels, eq(schema.hostels.id, schema.visitRequests.hostelId))
    .where(eq(schema.visitRequests.userId, user.id))
    .orderBy(desc(schema.visitRequests.createdAt));
  return rows.map((r) => ({ ...toVisit(r.visit), hostel: r.hostel }));
}

/** A seeker withdraws a visit request the hostel has not acted on yet. */
export async function cancelVisit(user: User, visitId: string) {
  const db = getDb();
  const [v] = await db.select().from(schema.visitRequests).where(eq(schema.visitRequests.id, visitId));
  if (!v || v.userId !== user.id) throw notFound('Visit request');
  // Conditional on status, so a hostel reply landing at the same moment wins and the seeker is told.
  const [row] = await db
    .update(schema.visitRequests)
    .set({ status: 'closed', followUpOn: null })
    .where(and(eq(schema.visitRequests.id, v.id), eq(schema.visitRequests.status, 'new')))
    .returning();
  if (!row) throw new AppError('invalid_state', 'The hostel has already responded to this request');
  return toVisit(row);
}

const vr = schema.visitRequests;

/** Open, with a call-back date of today or earlier. */
const isDue = () => and(ne(vr.status, 'closed'), lte(vr.followUpOn, clock.today()));

function ownerRows(where: SQL | undefined) {
  return getDb()
    .select({ visit: vr, hostelName: schema.hostels.name, visitor: { name: schema.users.name, phone: schema.users.phone } })
    .from(vr)
    .innerJoin(schema.hostels, eq(schema.hostels.id, vr.hostelId))
    .innerJoin(schema.users, eq(schema.users.id, vr.userId))
    .where(where);
}

type OwnerRow = Awaited<ReturnType<typeof ownerRows>>[number];

/** Owner rows with whether each hostel's plan includes follow-ups, read once per hostel. */
async function toOwnerVisits(rows: OwnerRow[]): Promise<OwnerVisit[]> {
  const ids = [...new Set(rows.map((r) => r.visit.hostelId))];
  const paid = new Map(await Promise.all(ids.map(async (id) => [id, (await planFor(id)).effective !== 'free'] as const)));
  return rows.map((r) => ({
    ...toVisit(r.visit),
    hostelName: r.hostelName,
    visitor: r.visitor,
    note: r.visit.ownerNote,
    followUpOn: r.visit.followUpOn,
    outcome: r.visit.outcome,
    followUps: paid.get(r.visit.hostelId) ?? false,
  }));
}

/** The inbox, newest first; `due` lists open enquiries to call back today or earlier, oldest date first. */
export async function ownerVisits(user: User, filter: { status?: VisitStatus; due?: boolean } = {}): Promise<OwnerVisit[]> {
  const ids = await hostelIdsFor(user, 'enquiries');
  if (!ids.length) return [];
  const rows = await ownerRows(and(inArray(vr.hostelId, ids), filter.status ? eq(vr.status, filter.status) : undefined, filter.due ? isDue() : undefined)).orderBy(
    ...(filter.due ? [asc(vr.followUpOn), asc(vr.createdAt)] : [desc(vr.createdAt)]),
  );
  return toOwnerVisits(rows);
}

/** Enquiries and joins over the last 90 days, and call-backs due now, in one pass. */
export async function visitSummary(user: User): Promise<VisitSummary> {
  const ids = await hostelIdsFor(user, 'enquiries');
  if (!ids.length) return { received: 0, joined: 0, due: 0 };
  const since = new Date(clock.now().getTime() - 90 * 86_400_000);
  const count = (where: SQL | undefined) => sql<number>`(count(*) filter (where ${where}))::int`;
  const [row] = await getDb()
    .select({ received: count(gte(vr.createdAt, since)), joined: count(and(gte(vr.createdAt, since), eq(vr.outcome, 'joined'))), due: count(isDue()) })
    .from(vr)
    .where(inArray(vr.hostelId, ids));
  return row!;
}

/** The owner's note and call-back date. A call-back needs Pro or Partner, and an open enquiry. */
export async function setVisitFollowUp(user: User, visitId: string, input: { note: string; followUpOn: string | null }): Promise<OwnerVisit> {
  const [v] = await getDb().select().from(vr).where(eq(vr.id, visitId));
  if (!v) throw notFound('Visit request');
  await ownedHostel(user, v.hostelId);
  if (input.followUpOn !== null) await requirePlan(v.hostelId, 'pro');
  const closed = () => new AppError('invalid_state', 'This enquiry is closed, so there is nothing to call back about.', 409);
  if (input.followUpOn !== null && v.status === 'closed') throw closed();
  // Conditional on still being open, so a close at the same moment can't leave a call-back on a closed enquiry.
  const [row] = await getDb()
    .update(vr)
    .set({ ownerNote: input.note, followUpOn: input.followUpOn })
    .where(and(eq(vr.id, v.id), input.followUpOn !== null ? ne(vr.status, 'closed') : undefined))
    .returning({ id: vr.id });
  if (!row) throw closed();
  const [saved] = await toOwnerVisits(await ownerRows(eq(vr.id, v.id)));
  return saved!;
}

/**
 * The owner's inbox moves a request forward only (`VISIT_NEXT`): closed is final, so a request the seeker withdrew
 * can't be reopened. Asking for the status it already has is a repeat tap and changes nothing. The update is
 * conditional on the status read here, so a seeker withdrawing at the same moment wins or loses as a whole.
 */
export async function setVisitStatus(user: User, visitId: string, status: VisitStatus, outcome?: VisitOutcome) {
  const db = getDb();
  const [v] = await db.select().from(schema.visitRequests).where(eq(schema.visitRequests.id, visitId));
  if (!v) throw notFound('Visit request');
  await ownedHostel(user, v.hostelId);
  if (outcome) {
    if (status !== 'closed') throw new AppError('validation', 'An outcome is recorded when closing an enquiry', 400);
    await requirePlan(v.hostelId, 'pro');
  }
  // Already closed: the owner may still record how it ended (someone who withdrew can move in anyway).
  if (v.status === 'closed' && status === 'closed') {
    if (!outcome || outcome === v.outcome) return toVisit(v);
    const [row] = await db.update(vr).set({ outcome }).where(eq(vr.id, v.id)).returning();
    return toVisit(row!);
  }
  if (v.status === status) return toVisit(v);
  if (!VISIT_NEXT[v.status].includes(status)) {
    throw new AppError(
      'invalid_state',
      v.status === 'closed'
        ? 'This request is closed, so it can’t be reopened. The seeker can send a new one.'
        : 'A visit request only moves forward: from contacted it can only be closed.',
    );
  }
  // Closing records the outcome and ends any call-back plan.
  const closing = status === 'closed' ? { outcome: outcome ?? null, followUpOn: null } : {};
  const [row] = await db
    .update(schema.visitRequests)
    .set({ status, ...closing })
    .where(and(eq(schema.visitRequests.id, v.id), eq(schema.visitRequests.status, v.status)))
    .returning();
  if (!row) throw new AppError('invalid_state', 'This request just changed (the seeker may have withdrawn it). Refresh to see where it stands.');
  return toVisit(row);
}
