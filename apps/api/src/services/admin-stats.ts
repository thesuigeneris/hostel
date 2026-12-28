import type { AdminStats, User } from '@hostels/shared';
import { eq, sql } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { overdueInvoices } from './subscriptions';
import { escalatedIssues } from './community';
import { flaggedQueue, reportQueue } from './moderation';
import { adminRevenue } from './money';
import { adminOwnerInvoices } from './plans';
import { countRefundsDue } from './refunds';
import { staffStats } from './staff';

/** The admin overview: a field rep's work queues, plus money, bills and moderation. */
export async function adminStats(user: User): Promise<AdminStats> {
  const db = getDb();
  const n = sql<number>`count(*)::int`;
  const count = async (q: Promise<{ n: number }[]>) => (await q)[0]!.n;
  // Independent reads, so they run side by side.
  const [queues, activeSubscriptions, flagged, reports, overdue, escalated, refundsDue, revenue, ownerOverdue, suspendedHostels] = await Promise.all([
    staffStats(),
    count(db.select({ n }).from(schema.subscriptions).where(eq(schema.subscriptions.status, 'active'))),
    flaggedQueue(),
    reportQueue(),
    overdueInvoices(),
    escalatedIssues(user),
    countRefundsDue(),
    adminRevenue(),
    adminOwnerInvoices({ overdue: true }),
    count(db.select({ n }).from(schema.ownerPlans).where(eq(schema.ownerPlans.suspended, true))),
  ]);
  return {
    ...queues,
    activeSubscriptions,
    flaggedReviews: flagged.length,
    openReports: reports.length,
    overdueBills: overdue.length,
    escalatedIssues: escalated.length,
    refundsDue,
    revenue,
    overdueOwnerBills: ownerOverdue.length,
    suspendedHostels,
  };
}
