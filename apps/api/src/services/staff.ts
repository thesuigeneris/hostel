import type { StaffStats, User } from '@hostels/shared';
import { and, eq, gte, ne, type SQL, sql } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { AppError } from '../lib/errors';
import { toUser } from './mappers';

/**
 * What a field rep may call under /admin, as "METHOD /path". Anything not listed is admin only,
 * including routes added later (PRP-13).
 */
export const STAFF_ROUTES: ReadonlySet<string> = new Set([
  'GET /admin/stats',
  'GET /admin/hostels',
  'GET /admin/hostels/:id',
  'GET /admin/listing-queue',
  'POST /admin/hostels/:id/approve',
  'POST /admin/hostels/:id/reject',
  'GET /admin/partner-applications',
  'PUT /admin/hostels/:id/partner/checklist',
  'GET /admin/listing-changes',
  'POST /admin/hostels/:id/partner/recheck',
  // Flats (PRP-17): reps review and visit them; reports stay with admins.
  'GET /admin/flats',
  'POST /admin/flats/:id/approve',
  'POST /admin/flats/:id/reject',
  'POST /admin/flats/:id/visited',
]);

/** A hostel as the viewer may see it: staff never see what we charge it. */
export function withFeeFor<T extends { platformFeePct: number | null }>(user: User, row: T): Omit<T, 'platformFeePct'> & { platformFeePct: number | null } {
  return user.role === 'staff' ? { ...row, platformFeePct: null } : row;
}

/** The counts a field rep works from. The admin overview adds money, bills and moderation to these. */
export async function staffStats(): Promise<StaffStats> {
  const db = getDb();
  const h = schema.hostels;
  const count = (where: SQL) => sql<number>`(count(*) filter (where ${where}))::int`;
  const weekAgo = new Date(clock.now().getTime() - 7 * 86_400_000);
  // One pass over hostels for four counts, and one over the week's listing changes.
  const [[hostels], [changes]] = await Promise.all([
    db
      .select({
        listingsPending: count(sql`${h.status} = 'pending'`),
        partnersApplied: count(sql`${h.partnerStatus} = 'applied'`),
        liveHostels: count(sql`${h.status} = 'live'`),
        partnerRechecks: count(sql`${h.partnerRecheckSince} is not null`),
      })
      .from(h),
    db.select({ n: sql<number>`count(*)::int` }).from(schema.listingChanges).where(gte(schema.listingChanges.createdAt, weekAgo)),
  ]);
  return { ...hostels!, listingChanges7d: changes!.n };
}

/**
 * Makes an existing account staff. Run on the server (`bun run staff:grant <phone>`). Refused for an admin,
 * who can already do more, and for a hostel owner: a conflict, and staff don't pass owner checks.
 */
export async function grantStaff(phone: string) {
  const db = getDb();
  const u = schema.users;
  const ownsNone = sql`not exists (select 1 from ${schema.hostels} where ${schema.hostels.ownerId} = ${u.id})`;
  const [row] = await db.update(u).set({ role: 'staff' }).where(and(eq(u.phone, phone), ne(u.role, 'admin'), ownsNone)).returning();
  if (row) return toUser(row);
  // Nothing changed: say why.
  const [user] = await db.select({ role: u.role }).from(u).where(eq(u.phone, phone)).limit(1);
  if (!user) throw new AppError('not_found', `No account with phone ${phone}. Ask them to sign up first.`, 404);
  if (user.role === 'admin') throw new AppError('invalid_state', `${phone} is already an admin, which can do everything staff can.`, 409);
  throw new AppError('invalid_state', `${phone} owns a hostel. Use a separate account for staff work.`, 409);
}

/** Takes staff away (`bun run staff:revoke <phone>`). Open sessions lose it at their next request. */
export async function revokeStaff(phone: string) {
  const db = getDb();
  const u = schema.users;
  const [row] = await db.update(u).set({ role: 'tenant' }).where(and(eq(u.phone, phone), eq(u.role, 'staff'))).returning();
  if (row) return { user: toUser(row), wasStaff: true };
  const [user] = await db.select().from(u).where(eq(u.phone, phone)).limit(1);
  if (!user) throw new AppError('not_found', `No account with phone ${phone}.`, 404);
  return { user: toUser(user), wasStaff: false };
}
