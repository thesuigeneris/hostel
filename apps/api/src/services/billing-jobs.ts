import { billingPeriod, invoiceGenerationDate, PENDING_SUBSCRIPTION_TTL_MINUTES, periodContaining } from '@hostels/shared';
import { and, eq, inArray, lt } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { createInvoiceForPeriod, releaseBed } from './billing';
import { notifyBillIssued } from './notification-events';
import { cancelScheduledMoves } from './subscription-end';

// --- jobs ------------------------------------------------------------------

export async function expirePendingSubscriptions(now = clock.now()) {
  const cutoff = new Date(now.getTime() - PENDING_SUBSCRIPTION_TTL_MINUTES * 60_000);
  const db = getDb();
  const stale = await db
    .select()
    .from(schema.subscriptions)
    .where(and(eq(schema.subscriptions.status, 'pending'), lt(schema.subscriptions.createdAt, cutoff)));
  let expired = 0;
  for (const s of stale) {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.subscriptions)
        .set({ status: 'expired' })
        .where(and(eq(schema.subscriptions.id, s.id), eq(schema.subscriptions.status, 'pending')))
        .returning();
      if (!row) return;
      await tx
        .update(schema.invoices)
        .set({ status: 'void' })
        .where(and(eq(schema.invoices.subscriptionId, s.id), eq(schema.invoices.status, 'due')));
      await releaseBed(tx, s.roomTypeId);
      await cancelScheduledMoves(tx, s.id);
      expired++;
    });
  }
  return expired;
}

/** Generates every bill whose generation day has come (catching up if the job was down). */
export async function generateUpcomingInvoices(today = clock.today()) {
  const db = getDb();
  const subs = await db.select().from(schema.subscriptions).where(eq(schema.subscriptions.status, 'active'));
  let created = 0;
  for (const sub of subs) {
    const last = periodContaining(sub.startDate, today).index + 1;
    for (let n = 1; n <= last; n++) {
      const period = billingPeriod(sub.startDate, n);
      if (invoiceGenerationDate(period.start) > today) break;
      if (sub.cancelAt && period.start > sub.cancelAt) break;
      // A month that has its bill needs no lock: a payment holding that bill may be waiting for this plan.
      const [billed] = await db
        .select({ id: schema.invoices.id })
        .from(schema.invoices)
        .where(and(eq(schema.invoices.subscriptionId, sub.id), eq(schema.invoices.periodStart, period.start), inArray(schema.invoices.status, ['due', 'paid'])));
      if (billed) continue;
      // Waits for a move being scheduled or cancelled right now, then bills the room it leaves the person in.
      const row = await db.transaction(async (tx) => {
        const [now] = await tx.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, sub.id)).for('no key update');
        // Cancelled or ended a moment ago: no bill for a month after its last day.
        if (now?.status !== 'active' || (now.cancelAt && period.start > now.cancelAt)) return null;
        const bill = await createInvoiceForPeriod(tx, now, period);
        if (bill) await notifyBillIssued(tx, bill);
        return bill;
      });
      if (row) created++;
    }
  }
  return created;
}

export async function endCancelledSubscriptions(today = clock.today()) {
  const db = getDb();
  const due = await db
    .select()
    .from(schema.subscriptions)
    .where(and(eq(schema.subscriptions.status, 'active'), lt(schema.subscriptions.cancelAt, today)));
  let ended = 0;
  for (const s of due) {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.subscriptions)
        .set({ status: 'ended' })
        .where(and(eq(schema.subscriptions.id, s.id), eq(schema.subscriptions.status, 'active')))
        .returning();
      if (!row) return;
      await releaseBed(tx, s.roomTypeId);
      await tx
        .update(schema.residencies)
        .set({ status: 'ended', endDate: s.cancelAt })
        .where(and(eq(schema.residencies.subscriptionId, s.id), eq(schema.residencies.status, 'active')));
      ended++;
    });
  }
  return ended;
}
