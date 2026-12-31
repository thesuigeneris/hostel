import {
  addDays,
  addMonths,
  type BudgetInput,
  type CategorySpend,
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type ExpenseMerchant,
  type HouseholdBudget,
  type HouseholdInsights,
  householdNudges,
  type User,
} from '@hostels/shared';
import { and, asc, desc, eq, gte, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { activeMember } from './household-access';
import { offersForSpending } from './offers';

// PRP-25: a household's monthly budgets and what its own records say about the month.

const e = schema.householdExpenses;
const b = schema.householdBudgets;
const total = sql<number>`sum(${e.amount})::int`;

async function budgetsOf(householdId: string): Promise<HouseholdBudget[]> {
  return getDb().select({ category: b.category, amount: b.amount }).from(b).where(eq(b.householdId, householdId)).orderBy(asc(b.category));
}

/** Sets a category's monthly budget, creating or replacing it; any active member may. */
export async function setBudget(user: User, householdId: string, category: ExpenseCategory, input: BudgetInput): Promise<HouseholdBudget[]> {
  const me = await activeMember(user, householdId);
  const set = { amount: input.amount, updatedBy: me.id, updatedAt: clock.now() };
  await getDb()
    .insert(b)
    .values({ householdId, category, ...set })
    .onConflictDoUpdate({ target: [b.householdId, b.category], set });
  return budgetsOf(householdId);
}

/** Clears a category's monthly budget; clearing one that is not set changes nothing. */
export async function removeBudget(user: User, householdId: string, category: ExpenseCategory): Promise<HouseholdBudget[]> {
  await activeMember(user, householdId);
  await getDb().delete(b).where(and(eq(b.householdId, householdId), eq(b.category, category)));
  return budgetsOf(householdId);
}

/** A month's spending by category against last month and the budget, by shop, the nudges, and matching offers. */
export async function householdInsights(user: User, householdId: string, month: string): Promise<HouseholdInsights> {
  await activeMember(user, householdId);
  const start = `${month}-01`;
  const end = addDays(addMonths(start, 1), -1);
  const previous = addMonths(start, -1);
  const live = (from: string, to: string) => and(eq(e.householdId, householdId), isNull(e.removedAt), gte(e.spentOn, from), lte(e.spentOn, to));
  const db = getDb();
  const [now, before, shops, budgets] = await Promise.all([
    db.select({ category: e.category, amount: total }).from(e).where(live(start, end)).groupBy(e.category),
    db.select({ category: e.category, amount: total }).from(e).where(live(previous, addDays(start, -1))).groupBy(e.category),
    db
      .select({ merchant: e.merchant, amount: total, orders: sql<number>`count(*)::int` })
      .from(e)
      .where(and(live(start, end), isNotNull(e.merchant)))
      .groupBy(e.merchant)
      .orderBy(desc(total), asc(e.merchant)),
    budgetsOf(householdId),
  ]);
  const amountIn = (rows: { category: ExpenseCategory; amount: number }[], c: ExpenseCategory) => rows.find((r) => r.category === c)?.amount ?? 0;
  const categories: CategorySpend[] = EXPENSE_CATEGORIES.map((category) => ({
    category,
    amount: amountIn(now, category),
    lastMonth: amountIn(before, category),
    budget: budgets.find((x) => x.category === category)?.amount ?? null,
  }))
    .filter((c) => c.amount > 0 || c.lastMonth > 0 || c.budget !== null)
    .sort((x, y) => y.amount - x.amount);
  const merchants = shops.map((s) => ({ merchant: s.merchant as ExpenseMerchant, amount: s.amount, orders: s.orders }));
  const monthTotal = now.reduce((n, r) => n + r.amount, 0);
  const lastMonthTotal = before.reduce((n, r) => n + r.amount, 0);
  const today = clock.today();
  const nudges = householdNudges({
    categories,
    merchants,
    total: monthTotal,
    lastMonthTotal,
    day: today.slice(0, 7) === month ? Number(today.slice(8, 10)) : null,
    daysInMonth: Number(end.slice(8, 10)),
  });
  const spent = categories.filter((c) => c.amount > 0).map((c) => c.category);
  return { month, total: monthTotal, lastMonthTotal, categories, merchants, nudges, offers: await offersForSpending(user, spent) };
}
