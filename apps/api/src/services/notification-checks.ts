import { eq } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { staleRise } from './notification-events';

// What a queued message says is checked again just before it goes: a bill can be paid, a plan kept, a refund made or a
// mistyped rent put right between the event and the send (a provider down for an hour, a held rent notice). Each
// event's key names the record it tells of (notification-events.ts), and that record is read again here.

type Row = Pick<typeof schema.notifications.$inferSelect, 'kind' | 'dedupeKey'>;

/** Why this message is no longer true, or null when it still is. */
export async function staleReason(row: Row): Promise<string | null> {
  const db = getDb();
  const [, id = '', extra] = row.dedupeKey.split(':');
  switch (row.kind) {
    case 'bill_issued':
    case 'bill_overdue': {
      const [bill] = await db.select({ status: schema.invoices.status }).from(schema.invoices).where(eq(schema.invoices.id, id));
      if (!bill) return 'the bill is gone';
      if (bill.status === 'paid') return 'the bill was paid';
      return bill.status === 'due' ? null : 'the bill was replaced';
    }
    case 'plan_ended_unpaid': {
      const s = schema.subscriptions;
      const [sub] = await db.select({ endReason: s.endReason, cancelAt: s.cancelAt }).from(s).where(eq(s.id, id));
      return sub?.endReason === 'unpaid' && sub.cancelAt === extra ? null : 'the plan is no longer ending for unpaid bills';
    }
    case 'move_cancelled': {
      const [move] = await db.select({ status: schema.moveRequests.status }).from(schema.moveRequests).where(eq(schema.moveRequests.id, id));
      return move?.status === 'cancelled' ? null : 'the move is no longer cancelled';
    }
    case 'refund_due': {
      const p = schema.paymentExceptions;
      const [owed] = await db.select({ status: p.status }).from(p).where(eq(p.razorpayPaymentId, id));
      if (!owed) return 'no payment is owed back';
      return owed.status === 'refund_due' ? null : 'the money was already refunded';
    }
    case 'rent_rise':
      return staleRise(db, row.dedupeKey);
  }
}
