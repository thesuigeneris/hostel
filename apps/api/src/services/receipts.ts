import type { Receipt, User } from '@hostels/shared';
import { and, eq } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { notFound } from '../lib/errors';

/** The receipt for one of the caller's paid bills (PRP-14). Any other bill, or an unpaid one, is not found. */
export async function myReceipt(user: User, invoiceId: string): Promise<Receipt> {
  const inv = schema.invoices;
  const h = schema.hostels;
  const [row] = await getDb()
    .select({
      bill: inv,
      hostel: { name: h.name, address: h.address, area: h.area, city: h.city },
      payer: { name: schema.users.name, phone: schema.users.phone },
    })
    .from(inv)
    .innerJoin(h, eq(h.id, inv.hostelId))
    .innerJoin(schema.users, eq(schema.users.id, inv.userId))
    .where(and(eq(inv.id, invoiceId), eq(inv.userId, user.id), eq(inv.status, 'paid')));
  const b = row?.bill;
  const { paidAt, paymentMode } = b ?? {};
  if (!row || !b || !paidAt || !paymentMode) throw notFound('Receipt');
  const lines = [{ label: 'Rent', amount: b.rentAmount }];
  if (b.foodAmount > 0) lines.push({ label: 'Food', amount: b.foodAmount });
  if (b.creditAmount > 0) lines.push({ label: 'Credit for skipped meals', amount: -b.creditAmount });
  return {
    invoiceId: b.id,
    // Only live Razorpay is real money, as in payouts and revenue.
    real: paymentMode === 'razorpay_live',
    paymentMode,
    paymentRef: b.razorpayPaymentId,
    paidAt: paidAt.toISOString(),
    period: { start: b.periodStart, end: b.periodEnd },
    payer: row.payer,
    hostel: row.hostel,
    lines,
    total: b.totalAmount,
  };
}
