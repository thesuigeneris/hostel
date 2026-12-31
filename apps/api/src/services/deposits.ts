import { type Deduction, type Deposit, deductionsTotal, newId, type OwnerDeposits, type User } from '@hostels/shared';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { AppError, notFound } from '../lib/errors';
import { ownedHostel, requirePlan } from './access';

// PRP-20: deposits for residents an owner added. Records only; the resident sees the same record.

const d = schema.deposits;
const r = schema.residencies;
type DepositRow = typeof d.$inferSelect;

export const toDeposit = (row: DepositRow): Deposit => ({
  residencyId: row.residencyId,
  amount: row.amount,
  receivedOn: row.receivedOn,
  method: row.method,
  note: row.note,
  deductions: row.deductions,
  refundAmount: row.refundAmount,
  refundedOn: row.refundedOn,
  refundMethod: row.refundMethod,
});

/** A stay the owner added at their own hostel, on Pro or Partner. Partner subscribers pay no advance, so never here. */
async function ownedStay(user: User, hostelId: string, residencyId: string) {
  const h = await ownedHostel(user, hostelId);
  await requirePlan(h.id, 'pro');
  const [stay] = await getDb()
    .select()
    .from(r)
    .where(and(eq(r.id, residencyId), eq(r.hostelId, h.id), eq(r.source, 'owner')));
  if (!stay) throw notFound('Resident');
  return stay;
}

const refunded = () => new AppError('invalid_state', 'This deposit has been refunded, so it can’t be changed.', 409);

/** Records or corrects the deposit; the database refuses the update once it is refunded. */
export async function recordDeposit(user: User, hostelId: string, residencyId: string, input: { amount: number; receivedOn: string; method: Deposit['method']; note: string }) {
  const stay = await ownedStay(user, hostelId, residencyId);
  const now = clock.now();
  const values = { amount: input.amount, receivedOn: input.receivedOn, method: input.method, note: input.note, updatedAt: now };
  const [row] = await getDb()
    .insert(d)
    .values({ id: newId('dep'), residencyId: stay.id, ...values, createdAt: now })
    .onConflictDoUpdate({ target: d.residencyId, set: values, setWhere: isNull(d.refundedOn) })
    .returning();
  if (!row) throw refunded();
  return toDeposit(row);
}

/** Records the refund: the deposit less itemised deductions, never below zero. Final once written. */
export async function refundDeposit(user: User, hostelId: string, residencyId: string, input: { deductions: Deduction[]; refundedOn: string; method: Deposit['method'] }) {
  const stay = await ownedStay(user, hostelId, residencyId);
  const db = getDb();
  const [dep] = await db.select().from(d).where(eq(d.residencyId, stay.id));
  if (!dep) throw notFound('Deposit');
  if (dep.refundedOn) throw refunded();
  const taken = deductionsTotal(input.deductions);
  if (taken > dep.amount) {
    throw new AppError('validation', 'The deductions add up to more than the deposit.', 400, [{ path: 'deductions', message: 'More than the deposit' }]);
  }
  if (input.refundedOn < dep.receivedOn) {
    throw new AppError('validation', 'The refund date is before the deposit was received.', 400, [{ path: 'refundedOn', message: 'Before the deposit' }]);
  }
  // Conditional on still unrefunded and the same amount, so two refunds at once (or a correction) leave one result.
  const [row] = await db
    .update(d)
    .set({ deductions: input.deductions, refundAmount: dep.amount - taken, refundedOn: input.refundedOn, refundMethod: input.method, updatedAt: clock.now() })
    .where(and(eq(d.id, dep.id), isNull(d.refundedOn), eq(d.amount, dep.amount)))
    .returning();
  if (!row) throw refunded();
  return toDeposit(row);
}

/** Every deposit at the hostel, with the resident's name, and the total held (received, not refunded). */
export async function ownerDeposits(user: User, hostelId: string): Promise<OwnerDeposits> {
  const h = await ownedHostel(user, hostelId);
  await requirePlan(h.id, 'pro');
  const rows = await getDb()
    .select({ deposit: d, name: r.name, phone: r.phone, status: r.status })
    .from(d)
    .innerJoin(r, eq(r.id, d.residencyId))
    .where(eq(r.hostelId, h.id))
    .orderBy(asc(d.receivedOn), asc(d.id));
  return {
    deposits: rows.map((x) => ({ ...toDeposit(x.deposit), name: x.name, phone: x.phone, status: x.status })),
    held: rows.reduce((n, x) => n + (x.deposit.refundedOn ? 0 : x.deposit.amount), 0),
  };
}

/** Deposits for a set of stays, keyed by stay, for the resident's own view. */
export async function depositsFor(residencyIds: string[]): Promise<Map<string, Deposit>> {
  if (!residencyIds.length) return new Map();
  const rows = await getDb().select().from(d).where(inArray(d.residencyId, residencyIds));
  return new Map(rows.map((row) => [row.residencyId, toDeposit(row)]));
}
