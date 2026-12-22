import {
  addDays,
  addMonths,
  equalShares,
  exactSharesProblem,
  type ExpenseInput,
  type HouseholdExpense,
  type HouseholdMonth,
  type HouseholdPayment,
  type HouseholdPaymentInput,
  type LedgerBucket,
  newId,
  type Share,
  type User,
} from '@hostels/shared';
import { and, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { getDb, schema, type Tx } from '../db';
import { clock } from '../lib/clock';
import { AppError, forbidden, notFound } from '../lib/errors';
import { activeMember } from './household-access';

// PRP-15: what was spent and paid in a household, and who owes whom. A record only; money never moves here.

const e = schema.householdExpenses;
const s = schema.householdExpenseShares;
const p = schema.householdPayments;
const m = schema.householdMembers;
const bucketOf = sql<LedgerBucket>`case when ${e.category} = 'rent' then 'rent' else 'expenses' end`;
const invalid = (message: string) => new AppError('validation', message, 400);

/**
 * What each member is owed (positive) or owes (negative), per bucket. Three grouped queries, so the cost doesn't grow
 * with the household's history. A payment from A to B raises A and lowers B.
 */
export async function householdBalances(householdId: string, db: Tx = getDb()): Promise<Record<LedgerBucket, Map<string, number>>> {
  const live = and(eq(e.householdId, householdId), isNull(e.removedAt));
  const total = (col: typeof e.amount | typeof s.amount | typeof p.amount) => sql<number>`sum(${col})::int`;
  const [paid, owed, payments] = await Promise.all([
    db.select({ memberId: e.paidBy, bucket: bucketOf, amount: total(e.amount) }).from(e).where(live).groupBy(e.paidBy, bucketOf),
    db.select({ memberId: s.memberId, bucket: bucketOf, amount: total(s.amount) }).from(s).innerJoin(e, eq(e.id, s.expenseId)).where(live).groupBy(s.memberId, bucketOf),
    db.select({ from: p.fromMember, to: p.toMember, bucket: p.bucket, amount: total(p.amount) }).from(p).where(eq(p.householdId, householdId)).groupBy(p.fromMember, p.toMember, p.bucket),
  ]);
  const net: Record<LedgerBucket, Map<string, number>> = { rent: new Map(), expenses: new Map() };
  const add = (bucket: LedgerBucket, id: string, n: number) => net[bucket].set(id, (net[bucket].get(id) ?? 0) + n);
  for (const r of paid) add(r.bucket, r.memberId, r.amount);
  for (const r of owed) add(r.bucket, r.memberId, -r.amount);
  for (const r of payments) {
    add(r.bucket, r.from, r.amount);
    add(r.bucket, r.to, -r.amount);
  }
  return net;
}

/** The newest 100 expenses, removed ones included and marked, each with its shares. */
export async function recentExpenses(householdId: string): Promise<HouseholdExpense[]> {
  const db = getDb();
  const rows = await db.select().from(e).where(eq(e.householdId, householdId)).orderBy(desc(e.createdAt), desc(e.id)).limit(100);
  const shares = rows.length ? await db.select().from(s).where(inArray(s.expenseId, rows.map((r) => r.id))) : [];
  return rows.map((r) => ({
    id: r.id,
    description: r.description,
    amount: r.amount,
    category: r.category,
    merchant: r.merchant,
    spentOn: r.spentOn,
    paidBy: r.paidBy,
    addedBy: r.addedBy,
    removed: r.removedAt !== null,
    shares: shares.filter((x) => x.expenseId === r.id).map((x) => ({ memberId: x.memberId, amount: x.amount })),
  }));
}

const toPayment = (r: typeof p.$inferSelect): HouseholdPayment => ({
  id: r.id,
  from: r.fromMember,
  to: r.toMember,
  amount: r.amount,
  bucket: r.bucket,
  paidOn: r.paidOn,
  note: r.note,
  addedBy: r.addedBy,
});

/** The newest 100 payments between members. */
export async function recentPayments(householdId: string): Promise<HouseholdPayment[]> {
  const rows = await getDb().select().from(p).where(eq(p.householdId, householdId)).orderBy(desc(p.createdAt), desc(p.id)).limit(100);
  return rows.map(toPayment);
}

/** The named ids that are current members, locked until the transaction ends so none of them can leave meanwhile. */
async function lockedActiveIds(tx: Tx, householdId: string, ids: string[]) {
  const rows = await tx
    .select({ id: m.id })
    .from(m)
    .where(and(eq(m.householdId, householdId), eq(m.status, 'active'), inArray(m.id, ids)))
    .for('share');
  return new Set(rows.map((r) => r.id));
}

export async function addExpense(user: User, householdId: string, input: ExpenseInput): Promise<HouseholdExpense> {
  const me = await activeMember(user, householdId);
  let shares: Share[];
  if (input.split.type === 'equal') {
    try {
      shares = equalShares(input.amount, input.split.members);
    } catch (err) {
      throw invalid((err as Error).message);
    }
  } else {
    const problem = exactSharesProblem(input.amount, input.split.shares);
    if (problem) throw invalid(problem);
    // A zero share means "didn't use it".
    shares = input.split.shares.filter((x) => x.amount > 0);
  }
  const id = newId('exp');
  await getDb().transaction(async (tx) => {
    const named = [input.paidBy, ...shares.map((x) => x.memberId)];
    const active = await lockedActiveIds(tx, householdId, named);
    if (named.some((x) => !active.has(x))) throw invalid('Choose people who are in this household.');
    await tx.insert(e).values({
      id,
      householdId,
      description: input.description,
      amount: input.amount,
      category: input.category,
      merchant: input.merchant ?? null,
      spentOn: input.spentOn,
      paidBy: input.paidBy,
      addedBy: me.id,
    });
    await tx.insert(s).values(shares.map((x) => ({ expenseId: id, memberId: x.memberId, amount: x.amount })));
  });
  const merchant = input.merchant ?? null;
  return { id, description: input.description, amount: input.amount, category: input.category, merchant, spentOn: input.spentOn, paidBy: input.paidBy, addedBy: me.id, removed: false, shares };
}

/** Only whoever added an expense removes it, while everyone it names is still here; it stays listed as removed. */
export async function removeExpense(user: User, householdId: string, expenseId: string) {
  const me = await activeMember(user, householdId);
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .select({ addedBy: e.addedBy, paidBy: e.paidBy, removedAt: e.removedAt })
      .from(e)
      .where(and(eq(e.id, expenseId), eq(e.householdId, householdId)));
    if (!row) throw notFound('Expense');
    if (row.addedBy !== me.id) throw forbidden('Only who added an expense can remove it');
    if (row.removedAt) return { ok: true as const };
    const shares = await tx.select({ id: s.memberId }).from(s).where(eq(s.expenseId, expenseId));
    const named = [row.paidBy, ...shares.map((x) => x.id)];
    const active = await lockedActiveIds(tx, householdId, named);
    // A member left at a zero balance; removing an expense that names them would change it after the fact.
    if (named.some((x) => !active.has(x))) throw new AppError('invalid_state', 'Someone in this expense has left the household, so it stays as recorded', 409);
    await tx.update(e).set({ removedAt: clock.now() }).where(and(eq(e.id, expenseId), isNull(e.removedAt)));
    return { ok: true as const };
  });
}

/** A payment between two members, recorded by one of them. The money itself moved outside Hostels. */
export async function recordPayment(user: User, householdId: string, input: HouseholdPaymentInput): Promise<HouseholdPayment> {
  const me = await activeMember(user, householdId);
  if (input.from === input.to) throw invalid('Choose two different people.');
  return getDb().transaction(async (tx) => {
    const active = await lockedActiveIds(tx, householdId, [input.from, input.to]);
    if (!active.has(input.from) || !active.has(input.to)) throw invalid('Choose people who are in this household.');
    if (me.id !== input.from && me.id !== input.to) throw forbidden('Only the two people in a payment can record it');
    const [row] = await tx
      .insert(p)
      .values({ id: newId('hpay'), householdId, fromMember: input.from, toMember: input.to, amount: input.amount, bucket: input.bucket, paidOn: input.paidOn, note: input.note ?? '', addedBy: me.id })
      .returning();
    return toPayment(row!);
  });
}

/** A month's spending (IST calendar dates): by category, largest first, and each person's share. */
export async function householdMonth(user: User, householdId: string, month: string): Promise<HouseholdMonth> {
  await activeMember(user, householdId);
  const start = `${month}-01`;
  const end = addDays(addMonths(start, 1), -1);
  const inMonth = and(eq(e.householdId, householdId), isNull(e.removedAt), gte(e.spentOn, start), lte(e.spentOn, end));
  const db = getDb();
  const [byCategory, byMember] = await Promise.all([
    db
      .select({ category: e.category, amount: sql<number>`sum(${e.amount})::int` })
      .from(e)
      .where(inMonth)
      .groupBy(e.category)
      .orderBy(desc(sql`sum(${e.amount})`), e.category),
    db.select({ memberId: s.memberId, amount: sql<number>`sum(${s.amount})::int` }).from(s).innerJoin(e, eq(e.id, s.expenseId)).where(inMonth).groupBy(s.memberId),
  ]);
  return { month, total: byCategory.reduce((n, c) => n + c.amount, 0), byCategory, byMember };
}
