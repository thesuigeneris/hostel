import { addMonths, HOSTEL_EXPENSE_CATEGORY_LABEL, REAL_MONEY_MODES, type HostelExpense, type HostelExpenseCategory, type MonthProfit, newId, type ProfitLine, type User } from '@hostels/shared';
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { notFound } from '../lib/errors';
import { ownedHostel, requirePlan } from './access';

// PRP-21: an owner's expenses and a month's profit, made only of numbers entered or recorded by Hostels.

const e = schema.hostelExpenses;
type ExpenseRow = typeof e.$inferSelect;

const toExpense = (row: ExpenseRow): HostelExpense => ({
  id: row.id,
  hostelId: row.hostelId,
  spentOn: row.spentOn,
  category: row.category,
  amount: row.amount,
  note: row.note,
  createdAt: row.createdAt.toISOString(),
});

/** The hostel, if it is the caller's and on Pro or Partner. */
async function paidHostel(user: User, hostelId: string) {
  const h = await ownedHostel(user, hostelId);
  await requirePlan(h.id, 'pro');
  return h;
}

/** First day of the month and of the next, as IST dates: the month's range for date columns. */
const monthRange = (month: string) => ({ from: `${month}-01`, to: addMonths(`${month}-01`, 1) });

export async function addExpense(user: User, hostelId: string, input: { spentOn: string; category: HostelExpenseCategory; amount: number; note: string }) {
  const h = await paidHostel(user, hostelId);
  const [row] = await getDb()
    .insert(e)
    .values({ id: newId('xpn'), hostelId: h.id, ...input, createdBy: user.id, createdAt: clock.now() })
    .returning();
  return toExpense(row!);
}

export async function listExpenses(user: User, hostelId: string, month: string) {
  const h = await paidHostel(user, hostelId);
  const { from, to } = monthRange(month);
  const rows = await getDb()
    .select()
    .from(e)
    .where(and(eq(e.hostelId, h.id), gte(e.spentOn, from), lt(e.spentOn, to)))
    .orderBy(desc(e.spentOn), desc(e.createdAt));
  return rows.map(toExpense);
}

/** Deleting is how a wrong entry is fixed, so the log never changes behind the owner's back. */
export async function deleteExpense(user: User, hostelId: string, expenseId: string) {
  const h = await paidHostel(user, hostelId);
  const [row] = await getDb()
    .delete(e)
    .where(and(eq(e.id, expenseId), eq(e.hostelId, h.id)))
    .returning({ id: e.id });
  if (!row) throw notFound('Expense');
  return { ok: true as const };
}

/** Income: rent recorded for the month and its payout net of the fee. Costs: expenses, and plan bills paid with real money. */
export async function monthProfit(user: User, hostelId: string, month: string): Promise<MonthProfit> {
  const h = await paidHostel(user, hostelId);
  const db = getDb();
  const { from, to } = monthRange(month);
  const r = schema.residencies;
  const rr = schema.rentRecords;
  const oi = schema.ownerInvoices;
  const [[rent], [payout], spent, [plan]] = await Promise.all([
    db
      .select({ total: sql<number>`coalesce(sum(${rr.amountPaid}), 0)::int` })
      .from(rr)
      .innerJoin(r, eq(r.id, rr.residencyId))
      .where(and(eq(r.hostelId, h.id), eq(rr.month, month))),
    db.select().from(schema.payouts).where(and(eq(schema.payouts.hostelId, h.id), eq(schema.payouts.periodMonth, month))),
    db
      .select({ category: e.category, total: sql<number>`sum(${e.amount})::int` })
      .from(e)
      .where(and(eq(e.hostelId, h.id), gte(e.spentOn, from), lt(e.spentOn, to)))
      .groupBy(e.category),
    db
      .select({ total: sql<number>`coalesce(sum(${oi.amount}), 0)::int` })
      .from(oi)
      .where(and(eq(oi.hostelId, h.id), eq(oi.status, 'paid'), inArray(oi.paymentMode, [...REAL_MONEY_MODES]), gte(oi.periodStart, from), lt(oi.periodStart, to))),
  ]);
  const income: ProfitLine[] = [{ label: 'Rent recorded in the rent tracker', amount: rent!.total }];
  if (payout) income.push({ label: `Hostels payout, after the platform fee (${payout.status === 'paid' ? 'paid' : 'not paid yet'})`, amount: payout.netAmount });
  const costs: ProfitLine[] = spent
    .map((x) => ({ label: HOSTEL_EXPENSE_CATEGORY_LABEL[x.category], amount: x.total }))
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));
  if (plan!.total > 0) costs.push({ label: 'Hostels plan bill', amount: plan!.total });
  const totalIncome = income.reduce((n, x) => n + x.amount, 0);
  const totalCosts = costs.reduce((n, x) => n + x.amount, 0);
  return { month, income, costs, totalIncome, totalCosts, profit: totalIncome - totalCosts };
}
