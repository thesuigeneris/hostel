import { type AdminFlat, type AdminFlatReport, addDays, FLAT_LIVE_DAYS, type FlatStatus } from '@hostels/shared';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { AppError, notFound } from '../lib/errors';
import { toMyFlat } from './flats';

// PRP-17: reviewers approve or reject flats; field reps may also mark a visit. Reports are for admins only.

const f = schema.flats;
const fr = schema.flatRequests;
const rep = schema.flatReports;
const u = schema.users;
type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

const openReports = sql<number>`(select count(*)::int from ${rep} where ${rep.flatId} = ${f.id} and ${rep.resolved} = false)`;

/** The review queue (pending by default), with the address and the lister's phone. */
export async function adminFlats(status: FlatStatus = 'pending'): Promise<AdminFlat[]> {
  const today = clock.today();
  const rows = await getDb()
    .select({ flat: f, lister: { id: u.id, name: u.name, phone: u.phone }, reports: openReports })
    .from(f)
    .innerJoin(u, eq(u.id, f.listerId))
    .where(eq(f.status, status))
    .orderBy(status === 'pending' ? f.createdAt : desc(f.approvedAt), f.id)
    .limit(200);
  return rows.map(({ flat, lister, reports }) => ({ ...toMyFlat(flat, today), lister, createdAt: flat.createdAt.toISOString(), reports }));
}

/** 404 when there is no such listing, 409 when it is in the wrong state for the action. */
async function wrongState(id: string, message: string): Promise<never> {
  const [row] = await getDb().select({ id: f.id }).from(f).where(eq(f.id, id));
  if (!row) throw notFound('Listing');
  throw new AppError('invalid_state', message, 409);
}

/** Requests still waiting on a listing that is no longer shown are declined. */
const declineOpen = (tx: Tx, flatId: string) =>
  tx.update(fr).set({ status: 'declined', answeredAt: clock.now() }).where(and(eq(fr.flatId, flatId), eq(fr.status, 'pending')));

export async function approveFlat(id: string) {
  const [row] = await getDb()
    .update(f)
    .set({ status: 'live', rejectReason: null, approvedAt: clock.now(), liveUntil: addDays(clock.today(), FLAT_LIVE_DAYS) })
    .where(and(eq(f.id, id), eq(f.status, 'pending')))
    .returning();
  return row ? toMyFlat(row) : wrongState(id, 'Only a listing waiting for review can be approved');
}

export async function rejectFlat(id: string, reason: string) {
  const row = await getDb().transaction(async (tx) => {
    const [saved] = await tx
      .update(f)
      .set({ status: 'rejected', rejectReason: reason, liveUntil: null })
      .where(and(eq(f.id, id), inArray(f.status, ['pending', 'live'])))
      .returning();
    if (saved) await declineOpen(tx, id);
    return saved;
  });
  return row ? toMyFlat(row) : wrongState(id, 'This listing is already down');
}

/** A field rep saw the place and checked the photos match. */
export async function markFlatVisited(id: string) {
  const [row] = await getDb().update(f).set({ visitedAt: clock.now() }).where(eq(f.id, id)).returning();
  if (!row) throw notFound('Listing');
  return toMyFlat(row);
}

export async function flatReportQueue(): Promise<AdminFlatReport[]> {
  const rows = await getDb()
    .select({ report: rep, flat: { id: f.id, title: f.title, area: f.area, status: f.status } })
    .from(rep)
    .innerJoin(f, eq(f.id, rep.flatId))
    .where(eq(rep.resolved, false))
    .orderBy(desc(rep.createdAt), desc(rep.id));
  return rows.map(({ report, flat }) => ({ id: report.id, reason: report.reason, createdAt: report.createdAt.toISOString(), flat }));
}

/** Closes one open report in a conditional update, so only the first of two concurrent decisions on it applies. */
async function closeOpenReport(tx: Tx, reportId: string) {
  const [report] = await tx.update(rep).set({ resolved: true }).where(and(eq(rep.id, reportId), eq(rep.resolved, false))).returning();
  if (!report) throw notFound('Report');
  return report;
}

/** Takes the listing down with the report as the reason the lister sees, and closes every report on it. */
export async function takeDownFlat(reportId: string) {
  const row = await getDb().transaction(async (tx) => {
    const report = await closeOpenReport(tx, reportId);
    const [saved] = await tx.update(f).set({ status: 'rejected', rejectReason: report.reason, liveUntil: null }).where(eq(f.id, report.flatId)).returning();
    await declineOpen(tx, report.flatId);
    await tx.update(rep).set({ resolved: true }).where(and(eq(rep.flatId, report.flatId), eq(rep.resolved, false)));
    return saved!;
  });
  return toMyFlat(row);
}

export async function dismissFlatReport(reportId: string) {
  await getDb().transaction((tx) => closeOpenReport(tx, reportId));
  return { ok: true as const };
}
