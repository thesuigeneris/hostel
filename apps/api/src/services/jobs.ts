import { isNotNull, lt, or } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { loggable } from '../lib/db-errors';
import { pruneRateLimits } from './request-limits';
import { endCancelledSubscriptions, expirePendingSubscriptions, generateUpcomingInvoices } from './billing-jobs';
import { autoCloseResolvedIssues } from './community';
import { applyDueFoodChanges } from './food-plan';
import { completeDueMoves } from './moves';
import { applyPendingPlanChanges, generateOwnerInvoices, refreshSuspensions } from './plans';
import { enqueueOverdueNotices } from './notification-events';
import { dispatchNotifications } from './notification-dispatch';
import { pruneNotifications } from './notifications';
import { endDueResidencies } from './residents';

export const JOB_INTERVAL_MS = 15 * 60 * 1000;

/** Sign-in already refuses these, so deleting them changes nothing except what a stolen database dump holds. */
async function pruneCredentials(now: Date) {
  const db = getDb();
  const sessions = await db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, now)).returning({ key: schema.sessions.tokenHash });
  const h = schema.loginHandoffs;
  const codes = await db.delete(h).where(or(isNotNull(h.usedAt), lt(h.expiresAt, now))).returning({ key: h.codeHash });
  return sessions.length + codes.length;
}

/** Every job is idempotent (unique constraints and status guards), so running them twice is harmless. */
async function runStateJobs() {
  const today = clock.today();
  const now = clock.now();
  const expiredSubscriptions = await expirePendingSubscriptions(now);
  const moves = await completeDueMoves(today);
  return {
    expiredSubscriptions,
    completedMoves: moves.completed,
    // Moves into a hostel that stopped taking residents, cancelled on their day.
    cancelledMoves: moves.cancelled,
    // Food plan or diet changes reaching their first day.
    foodPlanChanges: await applyDueFoodChanges(today),
    endedSubscriptions: await endCancelledSubscriptions(today),
    tenantInvoices: await generateUpcomingInvoices(today),
    planChanges: await applyPendingPlanChanges(today),
    ownerInvoices: await generateOwnerInvoices(today),
    suspensions: await refreshSuspensions(today),
    closedIssues: await autoCloseResolvedIssues(now),
    endedStays: await endDueResidencies(today),
    // Wall-clock time, the same clock sign-in judges these by, so a pinned app clock never prunes a live session.
    prunedCredentials: await pruneCredentials(new Date()),
    prunedRateLimits: await pruneRateLimits(now),
    overdueNotices: await enqueueOverdueNotices(today),
  };
}

/**
 * Sends queued messages and prunes old ones. Safe alongside any other run (rows are leased per dispatcher), so it runs
 * outside the jobs lock: a slow mail or text provider must not hold up the jobs of another instance, like bed holds
 * running out.
 */
async function runNotificationJobs() {
  const sent = await dispatchNotifications();
  return {
    notificationsSent: sent.sent,
    notificationsRetried: sent.retried,
    notificationsFailed: sent.failed,
    notificationsSkipped: sent.skipped,
    prunedNotifications: await pruneNotifications(clock.now()),
  };
}

/** Every job, then the messages, last, so what this run found goes out in the same run. */
export async function runJobs() {
  const result = await runStateJobs();
  return { ...result, ...(await runNotificationJobs()) };
}

/** Advisory lock key that lets one API instance at a time run the scheduled jobs. */
export const JOBS_LOCK_KEY = 7_341_002;

/**
 * Runs the jobs while holding the cluster-wide jobs lock, or returns null when another instance holds it. Messages are
 * sent after the lock is given back.
 */
export async function runScheduledJobs(): Promise<Awaited<ReturnType<typeof runJobs>> | null> {
  let result: Awaited<ReturnType<typeof runStateJobs>>;
  const conn = await getDb().$client.reserve();
  try {
    const [row] = await conn<{ locked: boolean }[]>`select pg_try_advisory_lock(${JOBS_LOCK_KEY}) as locked`;
    if (!row?.locked) return null;
    try {
      result = await runStateJobs();
    } finally {
      await conn`select pg_advisory_unlock(${JOBS_LOCK_KEY})`;
    }
  } finally {
    conn.release();
  }
  return { ...result, ...(await runNotificationJobs()) };
}

/** The counts of a run that are above zero: what it changed. */
export function changedCounts(result: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(result).filter(([, n]) => n > 0));
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    const result = await runScheduledJobs();
    if (!result) return;
    const changed = Object.entries(changedCounts(result));
    if (changed.length) console.log(`[jobs] ${changed.map(([k, n]) => `${k}=${n}`).join(' ')}`);
  } catch (e) {
    console.error('[jobs] failed', loggable(e));
  } finally {
    running = false;
  }
}

/** In-process scheduler: runs on startup and every 15 minutes. */
export function startScheduler() {
  if (timer) return;
  void tick();
  timer = setInterval(tick, JOB_INTERVAL_MS);
}
