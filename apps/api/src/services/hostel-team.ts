import { HOSTEL_TEAM_MAX, type HostelTeamRole, type MyTeamHostel, newId, type TeamArea, type TeamMember, type teamMemberInputSchema, type User } from '@hostels/shared';
import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { isUniqueViolation } from '../lib/db-errors';
import { AppError, notFound } from '../lib/errors';
import { myTeamRows, ownedHostel, requirePlan } from './access';

// PRP-23: people an owner adds to run one hostel. What each role reaches is `TEAM_ROUTES` with `teamAllows`.

const t = schema.hostelTeam;
type Row = typeof t.$inferSelect;

/** Owner routes a hostel team may call, and the area each needs. Any owner route not listed, new ones too, is the owner's. */
export const TEAM_ROUTES: ReadonlyMap<string, TeamArea> = new Map<string, TeamArea>([
  ['GET /owner/hostels/:id', 'view'],
  ['GET /owner/hostels/:id/residents', 'residents'],
  ['POST /owner/hostels/:id/residents', 'residents.edit'],
  ['POST /owner/hostels/:id/residents/:rid/end', 'residents.edit'],
  ['POST /owner/hostels/:id/residents/:rid/invite-link', 'residents.edit'],
  ['GET /owner/hostels/:id/rent', 'rent'],
  ['PUT /owner/hostels/:id/rent/:rid', 'rent'],
  ['POST /owner/hostels/:id/rent/remind', 'rent'],
  ['POST /owner/hostels/:id/rent/:rid/remind', 'rent'],
  ['GET /owner/hostels/:id/deposits', 'deposits'],
  ['PUT /owner/hostels/:id/residents/:rid/deposit', 'deposits'],
  ['POST /owner/hostels/:id/residents/:rid/deposit/refund', 'deposits'],
  ['GET /owner/visits', 'enquiries'],
  ['GET /owner/visits/summary', 'enquiries'],
  ['PUT /owner/visits/:id/follow-up', 'enquiries'],
  ['PATCH /owner/visits/:id', 'enquiries'],
  ['GET /owner/issues', 'issues'],
  ['GET /owner/issues/summary', 'issues'],
  ['GET /owner/reports', 'community'],
  ['GET /owner/hostels/:id/menus/:weekStart', 'menu'],
  ['PUT /owner/hostels/:id/menus/:weekStart', 'menu'],
  ['POST /owner/hostels/:id/menus/:weekStart/copy-last', 'menu'],
  ['GET /owner/hostels/:id/headcount', 'kitchen'],
  ['GET /owner/hostels/:id/subscribers', 'subscribers'],
]);

const toMember = (r: Row): TeamMember => ({
  id: r.id,
  hostelId: r.hostelId,
  phone: r.phone,
  name: r.name,
  role: r.role,
  signedIn: r.userId !== null,
  createdAt: r.createdAt.toISOString(),
});

/** Only the hostel's owner, or an admin acting for them, manages its team. */
async function ownersHostel(user: User, hostelId: string) {
  const h = await ownedHostel(user, hostelId);
  if (h.ownerId !== user.id && user.role !== 'admin') throw notFound('Hostel');
  return h;
}

export async function hostelTeam(user: User, hostelId: string): Promise<TeamMember[]> {
  const h = await ownersHostel(user, hostelId);
  return (await getDb().select().from(t).where(and(eq(t.hostelId, h.id), isNull(t.removedAt))).orderBy(asc(t.createdAt))).map(toMember);
}

/** Adds a person by phone; a verified account with that phone is linked now, others when the phone is proved. */
export async function addTeamMember(user: User, hostelId: string, input: z.output<typeof teamMemberInputSchema>): Promise<TeamMember> {
  const h = await ownersHostel(user, hostelId);
  await requirePlan(h.id, 'pro');
  const db = getDb();
  const [owner] = await db.select({ phone: schema.users.phone }).from(schema.users).where(eq(schema.users.id, h.ownerId));
  if (owner?.phone === input.phone) {
    throw new AppError('validation', 'That is your own number; you already reach every part of this hostel.', 400, [{ path: 'phone', message: 'Your own number' }]);
  }
  const [account] = await db.select().from(schema.users).where(eq(schema.users.phone, input.phone));
  if (account && (account.role === 'admin' || account.role === 'staff')) {
    throw new AppError('invalid_state', 'This number belongs to a Hostels platform account, which can’t join a hostel team.', 409);
  }
  try {
    const row = await db.transaction(async (tx) => {
      // The hostel row lock makes two adds at once count each other, so the limit holds.
      await tx.select({ id: schema.hostels.id }).from(schema.hostels).where(eq(schema.hostels.id, h.id)).for('update');
      const [{ n }] = (await tx.select({ n: count() }).from(t).where(and(eq(t.hostelId, h.id), isNull(t.removedAt)))) as [{ n: number }];
      if (n >= HOSTEL_TEAM_MAX) throw new AppError('invalid_state', `A hostel can have up to ${HOSTEL_TEAM_MAX} people on its team. Remove someone first.`, 409);
      const [inserted] = await tx
        .insert(t)
        .values({
          id: newId('htm'),
          hostelId: h.id,
          phone: input.phone,
          name: input.name,
          role: input.role,
          userId: account?.phoneVerifiedAt ? account.id : null,
          addedBy: user.id,
          createdAt: clock.now(),
        })
        .returning();
      return inserted!;
    });
    return toMember(row);
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('invalid_state', 'This number is already on the hostel’s team.', 409);
    throw e;
  }
}

async function memberAt(user: User, hostelId: string, memberId: string) {
  const h = await ownersHostel(user, hostelId);
  const [row] = await getDb().select().from(t).where(and(eq(t.id, memberId), eq(t.hostelId, h.id), isNull(t.removedAt)));
  if (!row) throw notFound('Team member');
  return row;
}

export async function setTeamRole(user: User, hostelId: string, memberId: string, role: HostelTeamRole): Promise<TeamMember> {
  const m = await memberAt(user, hostelId, memberId);
  const [row] = await getDb().update(t).set({ role }).where(and(eq(t.id, m.id), isNull(t.removedAt))).returning();
  if (!row) throw notFound('Team member');
  return toMember(row);
}

export async function removeTeamMember(user: User, hostelId: string, memberId: string) {
  const m = await memberAt(user, hostelId, memberId);
  await getDb().update(t).set({ removedAt: clock.now() }).where(and(eq(t.id, m.id), isNull(t.removedAt)));
  return { ok: true as const };
}

/** Hostels the signed-in person helps run, with their role. */
export async function myTeam(user: User): Promise<MyTeamHostel[]> {
  const rows = await myTeamRows(user);
  if (!rows.length) return [];
  const h = schema.hostels;
  const hostels = await getDb()
    .select({ id: h.id, name: h.name, slug: h.slug, area: h.area })
    .from(h)
    .where(inArray(h.id, rows.map((r) => r.hostelId)));
  return rows.flatMap((r) => {
    const x = hostels.find((y) => y.id === r.hostelId);
    return x ? [{ memberId: r.id, hostelId: x.id, hostelName: x.name, slug: x.slug, area: x.area, role: r.role }] : [];
  });
}

const notOnTeam = () => new AppError('not_found', 'You are not a member of this team.');

export async function leaveTeam(user: User, memberId: string) {
  const mine = (await myTeamRows(user)).find((r) => r.id === memberId);
  if (!mine) throw notOnTeam();
  const db = getDb();
  const [left] = await db.update(t).set({ removedAt: clock.now() }).where(and(eq(t.id, mine.id), isNull(t.removedAt))).returning({ id: t.id });
  if (!left) throw notOnTeam();
  const [hostel] = await db.select({ name: schema.hostels.name }).from(schema.hostels).where(eq(schema.hostels.id, mine.hostelId));
  return { ok: true as const, hostelName: hostel!.name };
}
