import type { Diet, MealPlan, User } from '@hostels/shared';
import { billingPeriod, dateLabel, FOOD_PLANS, newId, periodContaining } from '@hostels/shared';
import { and, eq, gte, lte } from 'drizzle-orm';
import { getDb, schema, type Tx } from '../db';
import { clock } from '../lib/clock';
import { isUniqueViolation } from '../lib/db-errors';
import { AppError, notFound } from '../lib/errors';
import { openSubscription, regenerateUnpaidFrom } from './billing';
import { dropSkipsOutside, scheduledFoodChange, toFoodPlanChange } from './food-plan-state';
import { lockPlan } from './plan-locks';
import { placeOn } from './plan-rent';
import { refuseWhileOverdue } from './unpaid-plans';

/**
 * Changing the food plan or diet without cancelling (product gap 1a, spec
 * `docs/superpowers/specs/2026-11-13-food-plan-change.md`). A change starts with the first billing period whose bill is
 * not paid yet, so nobody is charged twice or refunded for days already eaten. Bills already made for that period on are
 * made again at the new price, and the daily job writes the change onto the subscription on its first day. Until then,
 * the menu, skips and the kitchen headcount use the plan in force on each date (`planOn`).
 */

type SubRow = typeof schema.subscriptions.$inferSelect;

/** First day of the first billing period after today whose bill is not paid. */
async function firstUnpaidPeriodStart(tx: Tx, sub: SubRow) {
  const today = clock.today();
  const paid = await tx
    .select({ periodStart: schema.invoices.periodStart })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.subscriptionId, sub.id), eq(schema.invoices.status, 'paid'), gte(schema.invoices.periodStart, today)));
  const paidStarts = new Set(paid.map((p) => p.periodStart));
  let n = periodContaining(sub.startDate, today).index + 1;
  while (paidStarts.has(billingPeriod(sub.startDate, n).start)) n++;
  return billingPeriod(sub.startDate, n).start;
}

/**
 * A waiting change whose first month is paid stays: that bill was made for it. Cancelling or replacing it would leave a
 * month paid without food on a plan that still serves it, or the other way round.
 */
async function refuseOncePaid(tx: Tx, sub: { id: string; mealPlan: MealPlan }, to: 'cancel' | 'replace') {
  const [waiting] = await tx
    .select({ from: schema.foodPlanChanges.effectiveFrom, mealPlan: schema.foodPlanChanges.mealPlan })
    .from(schema.foodPlanChanges)
    .where(and(eq(schema.foodPlanChanges.subscriptionId, sub.id), eq(schema.foodPlanChanges.status, 'scheduled')));
  // Another diet costs the same, so no paid bill stands against changing one's mind. Another plan would start after the
  // paid month, and the diet they wait for would not come.
  const sameFood = waiting?.mealPlan === sub.mealPlan;
  if (!waiting || (sameFood && to === 'cancel')) return;
  const [paid] = await tx
    .select({ id: schema.invoices.id })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.subscriptionId, sub.id), eq(schema.invoices.status, 'paid'), gte(schema.invoices.periodStart, waiting.from)))
    .limit(1);
  if (!paid) return;
  throw new AppError(
    'invalid_state',
    `You've paid the bill of ${dateLabel(waiting.from)} with your new ${sameFood ? 'diet' : `food plan (${FOOD_PLANS[waiting.mealPlan].label})`}, so it starts then. You can choose another one from that day.`,
  );
}

/**
 * Puts a waiting change into the plan. The job does it on the change's first day, and a request that comes before the job
 * on that day does it first: from then on the new plan is what they have.
 */
async function applyChange(tx: Tx, c: typeof schema.foodPlanChanges.$inferSelect) {
  const t = schema.foodPlanChanges;
  const [sub] = await tx.select().from(schema.subscriptions).where(eq(schema.subscriptions.id, c.subscriptionId)).for('update');
  const live = sub && sub.status === 'active' && (!sub.cancelAt || sub.cancelAt >= c.effectiveFrom);
  const [row] = await tx
    .update(t)
    .set({ status: live ? 'applied' : 'cancelled' })
    .where(and(eq(t.id, c.id), eq(t.status, 'scheduled')))
    .returning();
  if (!row || !live) return false;
  await tx.update(schema.subscriptions).set({ mealPlan: c.mealPlan, diet: c.diet }).where(eq(schema.subscriptions.id, sub.id));
  return true;
}

export async function scheduleFoodChange(user: User, input: { mealPlan: MealPlan; diet: Diet }) {
  const db = getDb();
  try {
    return await db.transaction(async (tx) => {
      const found = await openSubscription(user.id, tx);
      // Held like a move and a payment, so the bills made again below are the ones they left.
      if (found) await lockPlan(tx, found.id);
      const m = schema.moveRequests;
      // Where they live from today, and so whether there is food, is settled by the job that completes the move.
      const [moving] = found
        ? await tx.select({ id: m.id }).from(m).where(and(eq(m.subscriptionId, found.id), eq(m.status, 'scheduled'), lte(m.moveDate, clock.today())))
        : [];
      if (moving) throw new AppError('invalid_state', 'Your move is being completed right now. Try again in a few minutes.');
      let waiting = found && (await scheduledFoodChange(tx, found.id));
      if (waiting && waiting.effectiveFrom <= clock.today()) {
        await applyChange(tx, waiting);
        waiting = null;
      }
      const sub = found && (await openSubscription(user.id, tx));
      if (!sub || sub.status !== 'active') throw new AppError('invalid_state', 'You need an active plan to change your food');
      // Without food, the diet changes nothing.
      if (input.mealPlan === sub.mealPlan && (input.mealPlan === 'none' || input.diet === sub.diet)) {
        throw new AppError('invalid_state', 'That is already your food plan. To keep it, cancel the change you scheduled.');
      }
      // A cheaper plan, or another diet, stays possible: it adds nothing to what is owed.
      if (FOOD_PLANS[input.mealPlan].price > FOOD_PLANS[sub.mealPlan].price) await refuseWhileOverdue(tx, user.id, 'choose a bigger food plan');
      await refuseOncePaid(tx, sub, 'replace');
      const effectiveFrom = await firstUnpaidPeriodStart(tx, sub);
      if (sub.cancelAt && effectiveFrom > sub.cancelAt) {
        throw new AppError('invalid_state', 'Your plan ends before your next bill, so there is no bill left to change');
      }
      if (input.mealPlan !== 'none') {
        // Where they will live then, counting a scheduled move.
        const place = await placeOn(tx, sub, effectiveFrom);
        // Read shared, so neither hostel can turn food off between these checks and the change being recorded.
        const [hostel] = await tx
          .select({ foodAvailable: schema.hostels.foodAvailable })
          .from(schema.hostels)
          .where(eq(schema.hostels.id, place.hostelId))
          .for('share');
        if (!hostel?.foodAvailable) throw new AppError('invalid_state', 'Your hostel does not serve food then');
        const [later] = await tx
          .select({ name: schema.hostels.name, foodAvailable: schema.hostels.foodAvailable })
          .from(schema.moveRequests)
          .innerJoin(schema.hostels, eq(schema.hostels.id, schema.moveRequests.toHostelId))
          .where(and(eq(schema.moveRequests.subscriptionId, sub.id), eq(schema.moveRequests.status, 'scheduled')))
          .for('share', { of: schema.hostels });
        if (later && !later.foodAvailable) throw new AppError('invalid_state', `${later.name}, where you are moving, does not serve food. Keep the plan without food, or cancel the move first.`);
      }
      // A new request replaces the one already scheduled.
      await tx
        .update(schema.foodPlanChanges)
        .set({ status: 'cancelled' })
        .where(and(eq(schema.foodPlanChanges.subscriptionId, sub.id), eq(schema.foodPlanChanges.status, 'scheduled')));
      const [change] = await tx
        .insert(schema.foodPlanChanges)
        .values({ id: newId('fpc'), subscriptionId: sub.id, mealPlan: input.mealPlan, diet: input.diet, effectiveFrom, createdAt: clock.now() })
        .returning();
      // Skips of meals the new plan leaves out would earn credit on a bill that no longer charges for them.
      await dropSkipsOutside(tx, sub.id, input.mealPlan, effectiveFrom);
      if (waiting && waiting.effectiveFrom < effectiveFrom) await dropSkipsOutside(tx, sub.id, sub.mealPlan, waiting.effectiveFrom, effectiveFrom);
      await regenerateUnpaidFrom(tx, sub, effectiveFrom);
      return toFoodPlanChange(change!);
    });
  } catch (e) {
    if (isUniqueViolation(e, 'food_plan_changes_one_scheduled')) {
      throw new AppError('invalid_state', 'Your food plan changed while saving; refresh and try again');
    }
    throw e;
  }
}

export async function cancelFoodChange(user: User, changeId: string) {
  return getDb().transaction(async (tx) => {
    const found = await openSubscription(user.id, tx);
    if (found) await lockPlan(tx, found.id);
    const sub = found && (await openSubscription(user.id, tx));
    const [change] = await tx.select().from(schema.foodPlanChanges).where(eq(schema.foodPlanChanges.id, changeId));
    if (!sub || !change || change.subscriptionId !== sub.id) throw notFound('Food plan change');
    if (change.status === 'scheduled' && change.effectiveFrom <= clock.today()) throw new AppError('invalid_state', 'This change has already started or was cancelled');
    if (change.status === 'scheduled') await refuseOncePaid(tx, sub, 'cancel');
    const [cancelled] = await tx
      .update(schema.foodPlanChanges)
      .set({ status: 'cancelled' })
      .where(and(eq(schema.foodPlanChanges.id, change.id), eq(schema.foodPlanChanges.status, 'scheduled')))
      .returning();
    if (!cancelled) throw new AppError('invalid_state', 'This change has already started or was cancelled');
    // Skips booked for the meals of the plan that isn't coming go with it.
    await dropSkipsOutside(tx, sub.id, sub.mealPlan, change.effectiveFrom);
    await regenerateUnpaidFrom(tx, sub, change.effectiveFrom);
    return toFoodPlanChange(cancelled);
  });
}

/** Job: on its first day, a change becomes the subscription's plan. A plan no longer active drops it. */
export async function applyDueFoodChanges(today = clock.today()) {
  const db = getDb();
  const t = schema.foodPlanChanges;
  const due = await db.select().from(t).where(and(eq(t.status, 'scheduled'), lte(t.effectiveFrom, today)));
  let applied = 0;
  for (const c of due) {
    if (await db.transaction((tx) => applyChange(tx, c))) applied++;
  }
  return applied;
}
