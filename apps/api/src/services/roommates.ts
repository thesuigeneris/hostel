import {
  type AdminRoommateReport,
  canMatch,
  firstNameAndInitial,
  matchScore,
  type MyRoommateProfile,
  newId,
  ROOMMATE_DAILY_REQUESTS,
  ROOMMATE_REQUEST_DAYS,
  type RoommateCard,
  type RoommateProfileInput,
  type RoommateRequestView,
  type RoommateTraits,
  type User,
} from '@hostels/shared';
import { and, arrayOverlaps, desc, eq, gte, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { isUniqueViolation } from '../lib/db-errors';
import { AppError, notFound } from '../lib/errors';

// PRP-16: finding a roommate safely. Phones stay hidden until both people accept; blocks and reports keep people safe.

const p = schema.roommateProfiles;
const r = schema.roommateRequests;
const bl = schema.roommateBlocks;
type ProfileRow = typeof p.$inferSelect;

/** Requests made before this moment and still unanswered have closed. */
const openSince = () => new Date(clock.now().getTime() - ROOMMATE_REQUEST_DAYS * 86_400_000);

const traits = (row: ProfileRow): RoommateTraits => ({
  gender: row.gender,
  sameGenderOnly: row.sameGenderOnly,
  areas: row.areas,
  budget: row.budget,
  moveIn: row.moveIn,
  food: row.food,
  smoking: row.smoking,
  sleep: row.sleep,
  occupation: row.occupation,
  languages: row.languages,
});

/** An invite to share a home with a stranger needs a proven phone, not just a password sign-up. */
function requireProven(user: User) {
  if (!user.phoneVerified) throw new AppError('not_verified', 'Prove your phone with a texted code first', 403);
}

async function profileOf(userId: string) {
  const [row] = await getDb().select().from(p).where(eq(p.userId, userId));
  return row ?? null;
}

export async function myRoommateProfile(user: User): Promise<MyRoommateProfile> {
  const row = await profileOf(user.id);
  return row ? { ...traits(row), note: row.note, paused: row.paused } : null;
}

export async function saveRoommateProfile(user: User, input: RoommateProfileInput & { note: string }): Promise<MyRoommateProfile> {
  requireProven(user);
  const values = { ...input, areas: [...new Set(input.areas)], languages: [...new Set(input.languages)], updatedAt: clock.now() };
  await getDb()
    .insert(p)
    .values({ id: newId('rmp'), userId: user.id, ...values })
    .onConflictDoUpdate({ target: p.userId, set: values });
  return myRoommateProfile(user);
}

export async function pauseRoommateProfile(user: User, paused: boolean) {
  const [row] = await getDb().update(p).set({ paused }).where(eq(p.userId, user.id)).returning({ id: p.id });
  if (!row) throw notFound('Roommate profile');
  return myRoommateProfile(user);
}

/** Removes my profile and the requests I'm part of. */
export async function deleteRoommateProfile(user: User) {
  await getDb().transaction(async (tx) => {
    await tx.delete(r).where(or(eq(r.fromUser, user.id), eq(r.toUser, user.id)));
    await tx.delete(p).where(eq(p.userId, user.id));
  });
  return { ok: true as const };
}

/** The months from two before to two after, for the move-in filter. */
function nearbyMonths(month: string) {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
  return [-2, -1, 0, 1, 2].map((d) => `${Math.floor((index + d) / 12)}-${String(((index + d) % 12) + 1).padStart(2, '0')}`);
}

/** Profiles that pass the cheap filters in SQL, then every rule in `canMatch`. */
async function candidates(me: ProfileRow, userId: string, profileId?: string) {
  const notBlocked = sql`not exists (select 1 from ${bl} where (${bl.blocker} = ${userId} and ${bl.blocked} = ${p.userId}) or (${bl.blocker} = ${p.userId} and ${bl.blocked} = ${userId}))`;
  const rows = await getDb()
    .select({ profile: p, name: schema.users.name })
    .from(p)
    .innerJoin(schema.users, eq(schema.users.id, p.userId))
    .where(
      and(
        profileId ? eq(p.id, profileId) : undefined,
        ne(p.userId, userId),
        eq(p.paused, false),
        isNull(p.hiddenAt),
        isNull(schema.users.deletedAt),
        arrayOverlaps(p.areas, me.areas),
        gte(p.budget, Math.ceil(me.budget / 1.25)),
        sql`${p.budget} <= ${Math.floor(me.budget * 1.25)}`,
        inArray(p.moveIn, nearbyMonths(me.moveIn)),
        notBlocked,
      ),
    )
    .orderBy(desc(p.updatedAt), desc(p.id))
    .limit(500);
  const mine = traits(me);
  return rows.filter((x) => canMatch(mine, traits(x.profile)));
}

async function myActiveProfile(user: User) {
  requireProven(user);
  const me = await profileOf(user.id);
  if (!me) throw new AppError('invalid_state', 'Make your roommate profile first', 409);
  return me;
}

/** People who fit, best first: at most 50. Only people with a profile see others. */
export async function browseRoommates(user: User): Promise<RoommateCard[]> {
  const me = await myActiveProfile(user);
  const found = await candidates(me, user.id);
  const ids = found.map((x) => x.profile.userId);
  // A request either way counts, so nobody asks back someone who already asked them.
  const between = ids.length
    ? await getDb()
        .select({ fromUser: r.fromUser, toUser: r.toUser })
        .from(r)
        .where(or(and(eq(r.fromUser, user.id), inArray(r.toUser, ids)), and(eq(r.toUser, user.id), inArray(r.fromUser, ids))))
    : [];
  const asked = new Set(between.map((x) => (x.fromUser === user.id ? x.toUser : x.fromUser)));
  const mine = traits(me);
  return found
    .map(({ profile, name }) => ({
      ...traits(profile),
      id: profile.id,
      name: firstNameAndInitial(name),
      note: profile.note,
      score: matchScore(mine, traits(profile)),
      requested: asked.has(profile.userId),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 50);
}

/** Asks someone to connect. At most 10 new requests a day; once per person while a request is open. */
export async function requestRoommate(user: User, profileId: string, note: string) {
  const me = await myActiveProfile(user);
  const [target] = await candidates(me, user.id, profileId);
  if (!target) throw notFound('Roommate');
  const db = getDb();
  const since = new Date(clock.now().getTime() - 86_400_000);
  const [{ n }] = (await db.select({ n: sql<number>`count(*)::int` }).from(r).where(and(eq(r.fromUser, user.id), gte(r.createdAt, since)))) as [{ n: number }];
  if (n >= ROOMMATE_DAILY_REQUESTS) throw new AppError('rate_limited', `You can ask ${ROOMMATE_DAILY_REQUESTS} people a day. Try again tomorrow.`, 429);
  const [theirs] = await db.select({ id: r.id }).from(r).where(and(eq(r.fromUser, target.profile.userId), eq(r.toUser, user.id)));
  if (theirs) throw new AppError('invalid_state', 'They already asked you. Answer them under Requests.', 409);
  try {
    const [row] = await db.insert(r).values({ id: newId('rmq'), fromUser: user.id, toUser: target.profile.userId, note, createdAt: clock.now() }).returning({ id: r.id });
    return { id: row!.id };
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('invalid_state', "You've already asked them", 409);
    throw e;
  }
}

/**
 * My requests, both ways. A decline looks like no answer to the sender, and both close quietly after 14 days.
 * Phones show only once accepted.
 */
export async function myRoommateRequests(user: User): Promise<RoommateRequestView[]> {
  const db = getDb();
  const since = openSince();
  const received = and(eq(r.toUser, user.id), or(eq(r.status, 'accepted'), and(eq(r.status, 'pending'), gte(r.createdAt, since))));
  const rows = await db
    .select()
    .from(r)
    .where(or(eq(r.fromUser, user.id), received))
    .orderBy(desc(r.createdAt), desc(r.id));
  const others = [...new Set(rows.map((x) => (x.fromUser === user.id ? x.toUser : x.fromUser)))];
  const people = others.length ? await db.select({ id: schema.users.id, name: schema.users.name, phone: schema.users.phone }).from(schema.users).where(inArray(schema.users.id, others)) : [];
  return rows.map((x) => {
    const sent = x.fromUser === user.id;
    const other = people.find((u) => u.id === (sent ? x.toUser : x.fromUser));
    const accepted = x.status === 'accepted';
    const closed = !accepted && x.createdAt < since;
    return {
      id: x.id,
      person: { name: firstNameAndInitial(other?.name), phone: accepted ? (other?.phone ?? null) : null },
      note: x.note,
      direction: sent ? 'sent' : 'received',
      status: accepted ? 'accepted' : closed ? 'closed' : 'pending',
      createdAt: x.createdAt.toISOString(),
    };
  });
}

/** Only the person asked can answer, once, while the request is open. */
export async function answerRoommateRequest(user: User, requestId: string, accept: boolean) {
  const [row] = await getDb()
    .update(r)
    .set({ status: accept ? 'accepted' : 'declined', answeredAt: clock.now() })
    .where(and(eq(r.id, requestId), eq(r.toUser, user.id), eq(r.status, 'pending'), gte(r.createdAt, openSince())))
    .returning({ id: r.id });
  if (!row) throw notFound('Request');
  return { ok: true as const };
}

async function profileById(profileId: string) {
  const [row] = await getDb().select().from(p).where(eq(p.id, profileId));
  if (!row) throw notFound('Roommate');
  return row;
}

/** Both people disappear from each other for good, and any request between them goes. */
export async function blockRoommate(user: User, profileId: string) {
  const target = await profileById(profileId);
  if (target.userId === user.id) throw new AppError('validation', "You can't block yourself", 400);
  await getDb().transaction(async (tx) => {
    await tx.insert(bl).values({ blocker: user.id, blocked: target.userId }).onConflictDoNothing();
    await tx.delete(r).where(or(and(eq(r.fromUser, user.id), eq(r.toUser, target.userId)), and(eq(r.fromUser, target.userId), eq(r.toUser, user.id))));
  });
  return { ok: true as const };
}

export async function reportRoommate(user: User, profileId: string, reason: string) {
  const target = await profileById(profileId);
  const rep = schema.roommateReports;
  // A repeat while the first report is still open changes nothing and answers with that report.
  const [row] = await getDb()
    .insert(rep)
    .values({ id: newId('rmr'), reporterId: user.id, profileId: target.id, reason })
    .onConflictDoUpdate({ target: [rep.profileId, rep.reporterId], targetWhere: sql`not ${rep.resolved}`, set: { resolved: false } })
    .returning({ id: rep.id });
  return { id: row!.id };
}

// --- admin moderation ---------------------------------------------------------------------------------------------

export async function roommateReports(): Promise<AdminRoommateReport[]> {
  const rep = schema.roommateReports;
  const rows = await getDb()
    .select({ report: rep, profile: { id: p.id, note: p.note, hiddenAt: p.hiddenAt }, name: schema.users.name })
    .from(rep)
    .innerJoin(p, eq(p.id, rep.profileId))
    .innerJoin(schema.users, eq(schema.users.id, p.userId))
    .where(eq(rep.resolved, false))
    .orderBy(desc(rep.createdAt));
  return rows.map(({ report, profile, name }) => ({
    id: report.id,
    reason: report.reason,
    createdAt: report.createdAt.toISOString(),
    profile: { id: profile.id, name, note: profile.note, hidden: profile.hiddenAt !== null },
  }));
}

/** Hides the reported profile from everyone and closes every open report on it; or dismisses one report. */
export async function resolveRoommateReport(reportId: string, hide: boolean) {
  const rep = schema.roommateReports;
  await getDb().transaction(async (tx) => {
    // Closing the report in one conditional update lets only one of two concurrent decisions apply.
    const [report] = await tx
      .update(rep)
      .set({ resolved: true })
      .where(and(eq(rep.id, reportId), eq(rep.resolved, false)))
      .returning({ profileId: rep.profileId });
    if (!report) throw notFound('Report');
    if (hide) {
      await tx.update(p).set({ hiddenAt: clock.now() }).where(eq(p.id, report.profileId));
      await tx.update(rep).set({ resolved: true }).where(and(eq(rep.profileId, report.profileId), eq(rep.resolved, false)));
    }
  });
  return { ok: true as const };
}
