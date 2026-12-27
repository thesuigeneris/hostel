import type { Diet, FoodPlanChange, MealPlan } from '@hostels/shared';
import { MEALS, planIncludesMeal } from '@hostels/shared';
import { and, eq, gt, gte, inArray, lt, ne, sql } from 'drizzle-orm';
import { type getDb, schema, type Tx } from '../db';

// Read side of food plan changes, shared by billing, the menu and the kitchen headcount (services/food-plan.ts has the
// writes). Kept apart so billing can use it without importing the service that imports billing.

type ChangeRow = typeof schema.foodPlanChanges.$inferSelect;

export function toFoodPlanChange(r: ChangeRow): FoodPlanChange {
  return { ...r, createdAt: r.createdAt.toISOString() };
}

/** The change waiting for its first day, if any (at most one per subscription). */
export async function scheduledFoodChange(tx: Tx | ReturnType<typeof getDb>, subscriptionId: string): Promise<ChangeRow | null> {
  const [row] = await tx
    .select()
    .from(schema.foodPlanChanges)
    .where(and(eq(schema.foodPlanChanges.subscriptionId, subscriptionId), eq(schema.foodPlanChanges.status, 'scheduled')));
  return row ?? null;
}

/** The plan and diet in force on a date: a scheduled change counts from its first day. */
export function planOn(
  sub: { mealPlan: MealPlan; diet: Diet },
  change: Pick<ChangeRow, 'status' | 'effectiveFrom' | 'mealPlan' | 'diet'> | null,
  date: string,
): { mealPlan: MealPlan; diet: Diet } {
  return change && change.status === 'scheduled' && date >= change.effectiveFrom
    ? { mealPlan: change.mealPlan, diet: change.diet }
    : { mealPlan: sub.mealPlan, diet: sub.diet };
}

/** Drops scheduled changes that would start after `lastDay` (all of them without it): the plan ends first. */
export async function cancelFoodChangesAfter(tx: Tx, subscriptionId: string, lastDay?: string) {
  const t = schema.foodPlanChanges;
  await tx
    .update(t)
    .set({ status: 'cancelled' })
    .where(and(eq(t.subscriptionId, subscriptionId), eq(t.status, 'scheduled'), ...(lastDay ? [gt(t.effectiveFrom, lastDay)] : [])));
}

/** Takes away skips of meals a plan doesn't have, from a day on (up to another): their credit would be for food nobody charged. */
export async function dropSkipsOutside(tx: Tx, subscriptionId: string, mealPlan: MealPlan, from: string, before?: string) {
  const outside = MEALS.filter((m) => !planIncludesMeal(mealPlan, m));
  if (!outside.length) return;
  const k = schema.mealSkips;
  await tx
    .delete(k)
    .where(and(eq(k.subscriptionId, subscriptionId), gte(k.date, from), inArray(k.meal, outside), ...(before ? [lt(k.date, before)] : [])));
}

/**
 * How many plans eat at a hostel now or later: open plans there with food or a scheduled change to food, and plans
 * with a scheduled move there that carry food. A hostel that stops serving food would bill them for meals nobody
 * serves, so it may stop only when this is 0. It counts a plan whose food ends later too; erring on that side is safe.
 */
export async function plansEatingAt(tx: Tx, hostelId: string): Promise<number> {
  const s = schema.subscriptions;
  const f = schema.foodPlanChanges;
  const m = schema.moveRequests;
  const eats = sql`(${s.mealPlan} <> 'none' or exists (select 1 from ${f} where ${f.subscriptionId} = ${s.id} and ${f.status} = 'scheduled' and ${f.mealPlan} <> 'none'))`;
  const open = inArray(s.status, ['pending', 'active']);
  const [here] = await tx.select({ n: sql<number>`count(*)::int` }).from(s).where(and(eq(s.hostelId, hostelId), open, eats));
  const [coming] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(m)
    .innerJoin(s, eq(s.id, m.subscriptionId))
    .where(and(eq(m.toHostelId, hostelId), ne(s.hostelId, hostelId), eq(m.status, 'scheduled'), open, eats));
  return (here?.n ?? 0) + (coming?.n ?? 0);
}
