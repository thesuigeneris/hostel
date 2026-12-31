import {
  type HouseholdCreateInput,
  type HouseholdDetail,
  type HouseholdInviteInput,
  type HouseholdMember,
  LEDGER_BUCKETS,
  type MyHouseholds,
  newId,
  settleUp,
  type User,
} from '@hostels/shared';
import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { isUniqueViolation } from '../lib/db-errors';
import { AppError, notFound } from '../lib/errors';
import { activeMember, type MemberRow, shownName } from './household-access';
import { releaseOpenOrders } from './household-group-orders';
import { householdBalances, recentExpenses, recentPayments } from './household-ledger';

// PRP-15: households and who is in them. The money records are in household-ledger.ts.

const m = schema.householdMembers;

function toMember(row: MemberRow, me: string): HouseholdMember {
  return { id: row.id, name: shownName(row), status: row.status, isMe: row.id === me, upiId: row.upiId };
}

export async function createHousehold(user: User, input: HouseholdCreateInput): Promise<HouseholdDetail> {
  const id = newId('hh');
  await getDb().transaction(async (tx) => {
    await tx.insert(schema.households).values({ id, name: input.name, kind: input.kind, createdBy: user.id });
    await tx
      .insert(m)
      .values({ id: newId('mem'), householdId: id, userId: user.id, phone: user.phone, name: user.name || `+91 ${user.phone}`, status: 'active', joinedAt: clock.now() });
  });
  return householdDetail(user, id);
}

/** Any member may invite a phone; the person joins only once they accept from a proven phone. */
export async function inviteMember(user: User, householdId: string, input: HouseholdInviteInput): Promise<HouseholdMember> {
  const me = await activeMember(user, householdId);
  try {
    const [row] = await getDb()
      .insert(m)
      .values({ id: newId('mem'), householdId, phone: input.phone, name: input.name, status: 'invited', invitedBy: me.id })
      .returning();
    return toMember(row!, me.id);
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('invalid_state', 'That phone is already in this household or invited', 409);
    throw e;
  }
}

export async function myHouseholds(user: User): Promise<MyHouseholds> {
  const db = getDb();
  const h = schema.households;
  const mine = await db
    .select({ member: m, household: h })
    .from(m)
    .innerJoin(h, eq(h.id, m.householdId))
    .where(and(eq(m.userId, user.id), eq(m.status, 'active')))
    .orderBy(desc(h.createdAt));
  const ids = mine.map((r) => r.household.id);
  const [counts, balances] = await Promise.all([
    ids.length ? db.select({ householdId: m.householdId, status: m.status }).from(m).where(and(inArray(m.householdId, ids), eq(m.status, 'active'))) : [],
    Promise.all(ids.map((id) => householdBalances(id))),
  ]);
  // An invite is addressed to a phone; only someone who proved they hold it may see or take it.
  const inviter = schema.householdMembers;
  const invites = user.phoneVerified
    ? await db
        .select({ member: m, household: h })
        .from(m)
        .innerJoin(h, eq(h.id, m.householdId))
        .where(and(eq(m.phone, user.phone), eq(m.status, 'invited'), isNull(m.userId)))
    : [];
  const inviterIds = invites.map((r) => r.member.invitedBy).filter((x): x is string => !!x);
  const inviters = inviterIds.length ? await db.select({ id: inviter.id, name: inviter.name }).from(inviter).where(inArray(inviter.id, inviterIds)) : [];
  return {
    households: mine.map(({ member, household }, i) => ({
      id: household.id,
      name: household.name,
      kind: household.kind,
      members: counts.filter((c) => c.householdId === household.id).length,
      myBalance: { rent: balances[i]!.rent.get(member.id) ?? 0, expenses: balances[i]!.expenses.get(member.id) ?? 0 },
    })),
    invites: invites.map(({ member, household }) => ({
      memberId: member.id,
      householdId: household.id,
      name: household.name,
      kind: household.kind,
      invitedBy: shownName(inviters.find((x) => x.id === member.invitedBy) ?? { name: '' }),
    })),
  };
}

/** Accepts or declines an invite sent to the caller's proven phone, once. */
export async function answerInvite(user: User, memberId: string, accept: boolean) {
  if (!user.phoneVerified) throw notFound('Invite');
  const [row] = await getDb()
    .update(m)
    .set(accept ? { status: 'active', userId: user.id, joinedAt: clock.now() } : { status: 'declined' })
    .where(and(eq(m.id, memberId), eq(m.phone, user.phone), eq(m.status, 'invited'), isNull(m.userId)))
    .returning();
  if (!row) throw notFound('Invite');
  return accept ? householdDetail(user, row.householdId) : { ok: true as const };
}

/** Leaving is for someone who owes and is owed nothing; otherwise the others' records would stop adding up. */
export async function leaveHousehold(user: User, householdId: string) {
  const me = await activeMember(user, householdId);
  await getDb().transaction(async (tx) => {
    // Holding the member row first stops a group order placing a new share while the balance is checked.
    const [row] = await tx.select({ id: m.id }).from(m).where(and(eq(m.id, me.id), eq(m.status, 'active'))).for('no key update');
    if (!row) return;
    const net = await householdBalances(householdId, tx);
    if (LEDGER_BUCKETS.some((b) => (net[b].get(me.id) ?? 0) !== 0)) {
      throw new AppError('invalid_state', 'Settle up first: you owe or are owed money here', 409);
    }
    await tx.update(m).set({ status: 'left', leftAt: clock.now() }).where(eq(m.id, me.id));
    await releaseOpenOrders(tx, [{ id: me.id, householdId }]);
  });
  return { ok: true as const };
}

/** The UPI ID the others may pay this person on, or null to stop sharing it. */
export async function setUpiId(user: User, householdId: string, upiId: string | null) {
  const me = await activeMember(user, householdId);
  const [row] = await getDb().update(m).set({ upiId }).where(eq(m.id, me.id)).returning();
  return toMember(row!, me.id);
}

export async function householdDetail(user: User, householdId: string): Promise<HouseholdDetail> {
  const me = await activeMember(user, householdId);
  const db = getDb();
  const [[household], members, net, expenses, payments] = await Promise.all([
    db.select().from(schema.households).where(eq(schema.households.id, householdId)),
    // Declined invites aren't members; everyone else (active, invited, left) can appear in the records.
    db.select().from(m).where(and(eq(m.householdId, householdId), ne(m.status, 'declined'))).orderBy(m.createdAt, m.id),
    householdBalances(householdId),
    recentExpenses(householdId),
    recentPayments(householdId),
  ]);
  const list = (bucket: (typeof LEDGER_BUCKETS)[number]) =>
    members.filter((x) => net[bucket].has(x.id)).map((x) => ({ memberId: x.id, amount: net[bucket].get(x.id)! }));
  return {
    id: household!.id,
    name: household!.name,
    kind: household!.kind,
    me: me.id,
    members: members.map((row) => toMember(row, me.id)),
    balances: { rent: list('rent'), expenses: list('expenses') },
    settle: { rent: settleUp(net.rent), expenses: settleUp(net.expenses) },
    expenses,
    payments,
  };
}
