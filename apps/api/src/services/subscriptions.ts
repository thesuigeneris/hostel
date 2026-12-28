import type { MoveView, Subscription, User } from '@hostels/shared';
import { addDays, billingPeriod, isOverdue, newId, periodContaining, type subscribeSchema } from '@hostels/shared';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import { getDb, schema, type Tx } from '../db';
import { clock } from '../lib/clock';
import { isUniqueViolation } from '../lib/db-errors';
import { AppError, notFound } from '../lib/errors';
import { isBookable, planFor } from './access';
import { createInvoiceForPeriod, openSubscription, reserveBed, toInvoice, toSubscription } from './billing';
import { scheduledFoodChange, toFoodPlanChange } from './food-plan-state';
import { toRoomType } from './mappers';
import { rentOutlook } from './plan-rent';
import { refuseWhileOverdue } from './unpaid-plans';

// --- subscribe -------------------------------------------------------------

export async function subscribe(user: User, hostelId: string, input: z.output<typeof subscribeSchema>) {
  const db = getDb();
  const today = clock.today();
  try {
    return await db.transaction(async (tx) => {
      // Read shared: an owner turning food off waits for this plan, and then counts it (listings.ts updateHostel).
      const [hostel] = await tx.select().from(schema.hostels).where(eq(schema.hostels.id, hostelId)).for('share');
      if (!hostel || hostel.status !== 'live') throw notFound('Hostel');
      // Anyone signed in may take a plan (owners and admins live in hostels too), but never at their own hostel:
      // they would be billing themselves, and their rent records and reviews would count as a resident's.
      if (hostel.ownerId === user.id) {
        throw new AppError('cannot_subscribe_own_hostel', 'You own this hostel, so you can’t take a plan here.', 409);
      }
      const plan = await planFor(hostel.id, tx);
      if (!isBookable(hostel, plan)) {
        // A verified partner whose platform bill is overdue is paused, not unverified: say so, without the billing detail.
        throw hostel.partnerStatus === 'verified' && plan.suspended
          ? new AppError('not_verified', 'This hostel isn’t taking new subscriptions right now. Try again later or pick another hostel.')
          : new AppError('not_verified', 'Only verified partner hostels take subscriptions');
      }
      const [room] = await tx
        .select()
        .from(schema.roomTypes)
        .where(and(eq(schema.roomTypes.id, input.roomTypeId), eq(schema.roomTypes.hostelId, hostel.id)));
      if (!room) throw notFound('Room type');
      if (input.mealPlan !== 'none' && !hostel.foodAvailable) {
        throw new AppError('validation', 'This hostel does not serve food; pick the no-food plan', 400);
      }

      const [open] = await tx
        .select({ id: schema.subscriptions.id })
        .from(schema.subscriptions)
        .where(and(eq(schema.subscriptions.userId, user.id), inArray(schema.subscriptions.status, ['pending', 'active'])));
      if (open) throw new AppError('already_subscribed', 'You already have a plan. Move or cancel it first.');

      await refuseWhileOverdue(tx, user.id, 'choose a new plan');

      if (!(await reserveBed(tx, room.id))) throw new AppError('no_beds_available', 'No beds left in this room type');

      const [sub] = await tx
        .insert(schema.subscriptions)
        .values({
          id: newId('sub'),
          userId: user.id,
          hostelId: hostel.id,
          roomTypeId: room.id,
          mealPlan: input.mealPlan,
          diet: input.diet,
          status: 'pending',
          startDate: today,
          createdAt: clock.now(),
        })
        .returning();
      const invoice = await createInvoiceForPeriod(tx, sub!, billingPeriod(today, 0));
      // No payment order here: Razorpay can be slow or down, and the room row stays locked until this commits.
      // The pay page creates the order when the tenant pays (`orderFor`). If that fails or they never pay,
      // the pending plan expires after PENDING_SUBSCRIPTION_TTL_MINUTES and the bed is released.
      return { subscription: toSubscription(sub!), invoice: toInvoice(invoice!) };
    });
  } catch (e) {
    if (isUniqueViolation(e, 'subscriptions_one_open_per_user')) {
      throw new AppError('already_subscribed', 'You already have a plan. Move or cancel it first.');
    }
    throw e;
  }
}

/**
 * Runs when a bill is paid: a pending subscription becomes active and its residency starts. `from: 'expired'` takes
 * back up a plan whose bed hold ran out before its first payment arrived (see `markOrderPaid`).
 */
export async function activateIfPending(tx: Tx, subscriptionId: string, from: 'pending' | 'expired' = 'pending') {
  const [sub] = await tx
    .update(schema.subscriptions)
    .set({ status: 'active' })
    .where(and(eq(schema.subscriptions.id, subscriptionId), eq(schema.subscriptions.status, from)))
    .returning();
  if (!sub) return null;
  const [user] = await tx.select().from(schema.users).where(eq(schema.users.id, sub.userId));
  // Someone the owner already listed as a resident now pays through the platform: their owner-added stay ends the day
  // before the plan starts (or is withdrawn if never accepted), so the rent tracker doesn't count them twice.
  const r = schema.residencies;
  const ownerStays = await tx
    .select()
    .from(r)
    .where(and(eq(r.hostelId, sub.hostelId), eq(r.source, 'owner'), eq(r.phone, user!.phone), inArray(r.status, ['invited', 'active'])));
  for (const stay of ownerStays) {
    const endDate = addDays(sub.startDate, -1) < stay.startDate ? stay.startDate : addDays(sub.startDate, -1);
    await tx
      .update(r)
      .set(stay.status === 'invited' ? { status: 'declined' } : { status: 'ended', endDate })
      .where(and(eq(r.id, stay.id), eq(r.status, stay.status)));
  }
  await tx.insert(schema.residencies).values({
    id: newId('res'),
    userId: sub.userId,
    phone: user!.phone,
    name: user!.name,
    hostelId: sub.hostelId,
    roomTypeId: sub.roomTypeId,
    source: 'subscription',
    subscriptionId: sub.id,
    startDate: sub.startDate,
    status: 'active',
  });
  return sub;
}

// --- reading ---------------------------------------------------------------

/** The tenant's recent moves with where each goes, newest first. */
async function moveViews(subscriptionId: string): Promise<MoveView[]> {
  const db = getDb();
  const m = schema.moveRequests;
  const rows = await db
    .select({ move: m, hostel: schema.hostels, toSharing: schema.roomTypes.sharing })
    .from(m)
    .innerJoin(schema.hostels, eq(schema.hostels.id, m.toHostelId))
    .leftJoin(schema.roomTypes, eq(schema.roomTypes.id, m.toRoomTypeId))
    .where(eq(m.subscriptionId, subscriptionId))
    .orderBy(desc(m.createdAt))
    .limit(5);
  return Promise.all(
    rows.map(async ({ move, hostel, toSharing }) => ({
      ...move,
      createdAt: move.createdAt.toISOString(),
      toHostelName: hostel.name,
      toSharing,
      toHostelOpen: isBookable(hostel, await planFor(hostel.id, db)),
    })),
  );
}

export async function mySubscription(user: User) {
  const db = getDb();
  const sub = await openSubscription(user.id);
  if (!sub) return null;
  const [[hostel], [room], invoices, moves, foodChange, rent] = await Promise.all([
    db
      .select({ id: schema.hostels.id, slug: schema.hostels.slug, name: schema.hostels.name, area: schema.hostels.area })
      .from(schema.hostels)
      .where(eq(schema.hostels.id, sub.hostelId)),
    db.select().from(schema.roomTypes).where(eq(schema.roomTypes.id, sub.roomTypeId)),
    db
      .select()
      .from(schema.invoices)
      .where(and(eq(schema.invoices.subscriptionId, sub.id), inArray(schema.invoices.status, ['due', 'paid'])))
      .orderBy(desc(schema.invoices.periodStart)),
    moveViews(sub.id),
    scheduledFoodChange(db, sub.id),
    rentOutlook(db, sub),
  ]);
  const today = clock.today();
  const latest = moves[0];
  return {
    subscription: toSubscription(sub),
    hostel: hostel!,
    roomType: toRoomType(room!),
    rent: rent.rent,
    rentChanges: rent.changes,
    currentPeriod: periodContaining(sub.startDate, today),
    invoices: invoices.map(toInvoice),
    scheduledMove: moves.find((m) => m.status === 'scheduled') ?? null,
    // The latest move, when we cancelled it for them (the destination stopped taking residents): shown for a month so
    // they know why they're staying put.
    cancelledMove: latest?.status === 'cancelled' && latest.cancelReason && latest.moveDate >= addDays(today, -30) ? latest : null,
    scheduledFoodChange: foodChange ? toFoodPlanChange(foodChange) : null,
  };
}

export async function myInvoices(user: User) {
  const rows = await getDb()
    .select()
    .from(schema.invoices)
    .where(and(eq(schema.invoices.userId, user.id), inArray(schema.invoices.status, ['due', 'paid'])))
    .orderBy(desc(schema.invoices.periodStart));
  return rows.map(toInvoice);
}

// --- admin -----------------------------------------------------------------

/** Newest first, a page at a time (`limit` + `offset`); id breaks ties so pages never repeat or skip a row. */
export async function adminSubscriptions(status?: Subscription['status'], page: { limit?: number; offset?: number } = {}) {
  const db = getDb();
  const s = schema.subscriptions;
  const rows = await db
    .select({ subscription: s, user: { id: schema.users.id, name: schema.users.name, phone: schema.users.phone }, hostelName: schema.hostels.name })
    .from(s)
    .innerJoin(schema.users, eq(schema.users.id, s.userId))
    .innerJoin(schema.hostels, eq(schema.hostels.id, s.hostelId))
    .where(status ? eq(s.status, status) : undefined)
    .orderBy(desc(s.createdAt), desc(s.id))
    .limit(page.limit ?? 100)
    .offset(page.offset ?? 0);
  return rows.map((r) => ({ ...r, subscription: toSubscription(r.subscription) }));
}

export async function overdueInvoices() {
  const rows = await getDb()
    .select({ invoice: schema.invoices, userName: schema.users.name, phone: schema.users.phone, hostelName: schema.hostels.name })
    .from(schema.invoices)
    .innerJoin(schema.users, eq(schema.users.id, schema.invoices.userId))
    .innerJoin(schema.hostels, eq(schema.hostels.id, schema.invoices.hostelId))
    .where(eq(schema.invoices.status, 'due'))
    .orderBy(asc(schema.invoices.dueDate));
  return rows.filter((r) => isOverdue(r.invoice, clock.now())).map((r) => ({ ...r, invoice: toInvoice(r.invoice) }));
}
