import type { User } from '@hostels/shared';
import { periodContaining } from '@hostels/shared';
import { and, desc, eq, gt } from 'drizzle-orm';
import { getDb, schema, type Tx } from '../db';
import { clock } from '../lib/clock';
import { AppError, notFound } from '../lib/errors';
import { openSubscription, releaseBed, toSubscription } from './billing';
import { cancelFoodChangesAfter } from './food-plan-state';
import { notifyMoveCancelled } from './notification-events';
import { lockUnpaidBills } from './plan-locks';

type SubRow = typeof schema.subscriptions.$inferSelect;

// --- cancel ----------------------------------------------------------------

export async function cancelScheduledMoves(tx: Tx, subscriptionId: string, after?: string, cancelReason: string | null = null) {
  const moves = await tx
    .update(schema.moveRequests)
    .set({ status: 'cancelled', cancelReason })
    .where(
      and(
        eq(schema.moveRequests.subscriptionId, subscriptionId),
        eq(schema.moveRequests.status, 'scheduled'),
        ...(after ? [gt(schema.moveRequests.moveDate, after)] : []),
      ),
    )
    .returning();
  for (const m of moves) {
    await releaseBed(tx, m.toRoomTypeId);
    // Moves we cancel for a reason (the plan was ended) are told; one the resident cancels with their plan is not.
    await notifyMoveCancelled(tx, m);
  }
}

/** Ends an active plan with its current month; a bill paid early for the next period keeps it to the end of that one. */
export async function endWithPeriod(tx: Tx, sub: SubRow, endReason: 'unpaid' | null) {
  const [lastPaid] = await tx
    .select({ periodEnd: schema.invoices.periodEnd })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.subscriptionId, sub.id), eq(schema.invoices.status, 'paid')))
    .orderBy(desc(schema.invoices.periodEnd))
    .limit(1);
  const currentEnd = periodContaining(sub.startDate, clock.today()).end;
  const cancelAt = lastPaid && lastPaid.periodEnd > currentEnd ? lastPaid.periodEnd : currentEnd;
  const [updated] = await tx.update(schema.subscriptions).set({ cancelAt, endReason }).where(eq(schema.subscriptions.id, sub.id)).returning();
  await tx
    .update(schema.invoices)
    .set({ status: 'void' })
    .where(and(eq(schema.invoices.subscriptionId, sub.id), eq(schema.invoices.status, 'due'), gt(schema.invoices.periodStart, cancelAt)));
  await cancelScheduledMoves(tx, sub.id, cancelAt, endReason === 'unpaid' ? 'your plan was ended for unpaid bills' : null);
  // Paying up brings an unpaid plan back, and the food change they chose must come with it. If the plan does end, the
  // change is dropped on its day (applyDueFoodChanges).
  if (endReason !== 'unpaid') await cancelFoodChangesAfter(tx, sub.id, cancelAt);
  return updated!;
}

/** Pending plans cancel now; active plans end with the current paid period. Cancelling twice changes nothing. */
export async function cancelSubscription(user: User) {
  const db = getDb();
  return db.transaction(async (tx) => {
    const sub = await openSubscription(user.id, tx);
    if (!sub) throw notFound('Subscription');
    await lockUnpaidBills(tx, sub.id);
    if (sub.status === 'pending') {
      const [cancelled] = await tx
        .update(schema.subscriptions)
        .set({ status: 'cancelled', cancelAt: clock.today() })
        .where(and(eq(schema.subscriptions.id, sub.id), eq(schema.subscriptions.status, 'pending')))
        .returning();
      if (!cancelled) throw new AppError('invalid_state', 'This plan changed while cancelling; refresh and try again');
      await tx
        .update(schema.invoices)
        .set({ status: 'void' })
        .where(and(eq(schema.invoices.subscriptionId, sub.id), eq(schema.invoices.status, 'due')));
      await releaseBed(tx, sub.roomTypeId);
      await cancelScheduledMoves(tx, sub.id);
      await cancelFoodChangesAfter(tx, sub.id);
      return toSubscription(cancelled);
    }
    if (sub.cancelAt && sub.endReason === 'unpaid') {
      // The hostel ended this plan for unpaid bills and now the resident chooses to leave too: it ends on the same day,
      // and paying what is owed no longer brings it back. Food changes after that day go, as with any cancel.
      const s = schema.subscriptions;
      const [left] = await tx
        .update(s)
        .set({ endReason: null })
        .where(and(eq(s.id, sub.id), eq(s.status, 'active'), eq(s.endReason, 'unpaid')))
        .returning();
      if (!left) throw new AppError('invalid_state', 'This plan changed while cancelling; refresh and try again');
      await cancelFoodChangesAfter(tx, sub.id, sub.cancelAt);
      return toSubscription(left);
    }
    if (sub.cancelAt) return toSubscription(sub);
    return toSubscription(await endWithPeriod(tx, sub, null));
  });
}
