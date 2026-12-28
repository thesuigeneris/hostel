import { and, asc, eq, inArray } from 'drizzle-orm';
import { schema, type Tx } from '../db';

// Row locks taken on a resident's plan. Every caller takes the plan's bills before the plan itself, the order a
// payment uses, so two of them never wait on each other.

/**
 * Same lock order as a payment (the bill, then the plan): taking the plan first while a payment holds the bill and waits
 * for the plan was a deadlock, and one of the two requests failed.
 */
export async function lockUnpaidBills(tx: Tx, subscriptionId: string) {
  await tx
    .select({ id: schema.invoices.id })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.subscriptionId, subscriptionId), eq(schema.invoices.status, 'due')))
    .orderBy(asc(schema.invoices.id))
    .for('update');
}

/**
 * Holds the plan's bills, then the plan, until the transaction ends: a payment, a new bill and a move can't each decide
 * on what the other is about to change. Same order as a payment and a cancelled plan (the bill, then the plan).
 */
export async function lockPlan(tx: Tx, subscriptionId: string) {
  const i = schema.invoices;
  await tx
    .select({ id: i.id })
    .from(i)
    .where(and(eq(i.subscriptionId, subscriptionId), inArray(i.status, ['due', 'paid'])))
    .orderBy(asc(i.id))
    .for('update');
  await tx.select({ id: schema.subscriptions.id }).from(schema.subscriptions).where(eq(schema.subscriptions.id, subscriptionId)).for('no key update');
}
