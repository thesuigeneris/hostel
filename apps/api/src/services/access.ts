import { type HostelTeamRole, type OwnerPlanTier, type TeamArea, teamAllows, type User } from '@hostels/shared';
import { and, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { getDb, schema, type Tx } from '../db';
import { AppError, forbidden, notFound } from '../lib/errors';
import { noteAdminActing, noteTeamActing, teamArea } from '../lib/request-context';

type HostelRow = typeof schema.hostels.$inferSelect;

/**
 * The hostel, if the user owns it (admins may act on any hostel), or is on its team with a role that grants the
 * current route's area (PRP-23). Others get 404 so ids don't leak.
 */
export async function ownedHostel(user: User, hostelId: string, db: Tx = getDb()): Promise<HostelRow> {
  const [h] = await db.select().from(schema.hostels).where(eq(schema.hostels.id, hostelId));
  if (h && (h.ownerId === user.id || user.role === 'admin')) {
    // An admin working in someone else's hostel: the change is audited with the admin as the actor (edge case O7).
    noteAdminActing(user, h);
    return h;
  }
  const area = teamArea();
  const role = h && area ? await teamRoleAt(user, h.id, db) : null;
  if (!h || !area || !role || !teamAllows(role, area)) throw notFound('Hostel');
  noteTeamActing(h, role);
  return h;
}

const team = schema.hostelTeam;

/** The hostel teams this person is on. A phone counts only once proved with a code (M3); it is linked then. */
export async function myTeamRows(user: User, db: Tx = getDb()) {
  if (user.role === 'admin' || user.role === 'staff') return [];
  const mine = user.phoneVerified ? or(eq(team.userId, user.id), and(isNull(team.userId), eq(team.phone, user.phone))) : eq(team.userId, user.id);
  const rows = await db.select().from(team).where(and(isNull(team.removedAt), mine));
  const unlinked = rows.filter((r) => r.userId === null).map((r) => r.id);
  if (unlinked.length) await db.update(team).set({ userId: user.id }).where(and(inArray(team.id, unlinked), isNull(team.userId)));
  return rows;
}

export async function teamRoleAt(user: User, hostelId: string, db: Tx = getDb()): Promise<HostelTeamRole | null> {
  return (await myTeamRows(user, db)).find((r) => r.hostelId === hostelId)?.role ?? null;
}

/** Hostels whose team this person is on with a role that grants the area. */
export async function teamHostelIds(user: User, area: TeamArea, db: Tx = getDb()) {
  return (await myTeamRows(user, db)).filter((r) => teamAllows(r.role, area)).map((r) => r.hostelId);
}

/** Who has been on these hostels' teams, and when: a team member's words count as the hostel's only while they were on it. */
export async function teamHistory(hostelIds: string[], db: Tx = getDb()) {
  if (!hostelIds.length) return [];
  return db
    .select({ hostelId: team.hostelId, userId: team.userId, name: team.name, from: team.createdAt, to: team.removedAt })
    .from(team)
    .where(and(inArray(team.hostelId, hostelIds), isNotNull(team.userId)));
}
export type TeamSpan = Awaited<ReturnType<typeof teamHistory>>[number];

/** The team place someone held at the hostel at that moment, if any. */
export const teamSpanAt = (spans: TeamSpan[], hostelId: string, userId: string | null, at: Date) =>
  (userId && spans.find((s) => s.hostelId === hostelId && s.userId === userId && s.from <= at && (!s.to || s.to > at))) || null;

/** How a hostel's own words are signed: the owner as "Hostel", a team member as "Hostel · Ravi". */
export const hostelVoice = (span: TeamSpan | null, firstName: (name: string) => string) => (span ? `Hostel · ${firstName(span.name)}` : 'Hostel');

/** For lists across hostels: the person's own hostels, and those their team role grants the area at. */
export async function hostelIdsFor(user: User, area: TeamArea, db: Tx = getDb()) {
  const [owned, onTeam] = await Promise.all([hostelIdsOwnedBy(user.id, db), teamHostelIds(user, area, db)]);
  return [...new Set([...owned, ...onTeam])];
}

export type PlanState = { plan: OwnerPlanTier; suspended: boolean; effective: OwnerPlanTier };

export async function planFor(hostelId: string, db: Tx = getDb()): Promise<PlanState> {
  const [p] = await db.select().from(schema.ownerPlans).where(eq(schema.ownerPlans.hostelId, hostelId));
  if (!p) return { plan: 'free', suspended: false, effective: 'free' };
  return { plan: p.plan, suspended: p.suspended, effective: p.suspended ? 'free' : p.plan };
}

const RANK: Record<OwnerPlanTier, number> = { free: 0, pro: 1, partner: 2 };

export async function requirePlan(hostelId: string, needed: OwnerPlanTier, db: Tx = getDb()) {
  const state = await planFor(hostelId, db);
  if (RANK[state.effective] < RANK[needed]) {
    throw new AppError(
      'plan_required',
      state.suspended
        ? 'This feature is paused until the overdue platform bill is paid'
        : `This needs the ${needed === 'pro' ? 'Pro' : 'Partner'} plan`,
      402,
    );
  }
  return state;
}

/**
 * Like `requirePlan`, but a plan paused for an overdue bill still counts: for tools that existing subscribers depend
 * on (the weekly menu), which keep working while a Partner hostel is paused.
 */
export async function requirePlanTier(hostelId: string, needed: OwnerPlanTier, db: Tx = getDb()) {
  const state = await planFor(hostelId, db);
  if (RANK[state.plan] < RANK[needed]) {
    throw new AppError('plan_required', `This needs the ${needed === 'pro' ? 'Pro' : 'Partner'} plan`, 402);
  }
  return state;
}

/** A hostel can take subscriptions when it is live, verified, and its owner plan is not suspended. */
export function isBookable(h: HostelRow, plan: PlanState): boolean {
  return h.status === 'live' && h.partnerStatus === 'verified' && !plan.suspended;
}

/** The user's active residency at a hostel, if any. */
export async function activeResidency(userId: string, hostelId: string, db: Tx = getDb()) {
  const r = schema.residencies;
  const [row] = await db
    .select()
    .from(r)
    .where(and(eq(r.userId, userId), eq(r.hostelId, hostelId), eq(r.status, 'active')))
    .limit(1);
  return row ?? null;
}

/** Residents of the hostel, its owner and admins can see its community and issue list. */
export async function requireMember(user: User, hostelId: string, db: Tx = getDb()) {
  const [h] = await db.select().from(schema.hostels).where(eq(schema.hostels.id, hostelId));
  if (!h) throw notFound('Hostel');
  if (user.role === 'admin' || h.ownerId === user.id) {
    noteAdminActing(user, h);
    return { hostel: h, residency: null, isOwner: true };
  }
  // A manager or warden speaks for the hostel on its issues and community board (PRP-23).
  const role = await teamRoleAt(user, h.id, db);
  if (role && teamAllows(role, 'issues')) {
    noteTeamActing(h, role);
    return { hostel: h, residency: null, isOwner: true };
  }
  const residency = await activeResidency(user.id, hostelId, db);
  if (!residency) throw new AppError('not_a_resident', 'Only current residents of this hostel can do this', 403);
  return { hostel: h, residency, isOwner: false };
}

export async function hostelIdsOwnedBy(ownerId: string, db: Tx = getDb()) {
  const rows = await db.select({ id: schema.hostels.id }).from(schema.hostels).where(eq(schema.hostels.ownerId, ownerId));
  return rows.map((r) => r.id);
}

export function assertOwner(user: User, ownerId: string) {
  if (user.role !== 'admin' && user.id !== ownerId) throw forbidden();
}

