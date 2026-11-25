import { INVITE_LINK_DAYS, type InviteClaim, type InviteInfo, type InviteKind, type InviteLink, newId, type User } from '@hostels/shared';
import { and, eq, isNull, or } from 'drizzle-orm';
import { getDb, schema, type Tx } from '../db';
import { clock } from '../lib/clock';
import { randomToken, sha256Hex } from '../lib/crypto';
import { env } from '../lib/env';
import { AppError, notFound } from '../lib/errors';
import { ownedHostel, requirePlan } from './access';

// PRP-24: a private link that claims an invited stay or a team place without SMS. Only the token's hash is stored.

const l = schema.inviteLinks;
const res = schema.residencies;
const team = schema.hostelTeam;
const h = schema.hostels;

/** One answer for unknown, used, replaced and expired links, so a link can't be probed. */
const dead = () => new AppError('not_found', 'This link no longer works. Ask the hostel to send a new one.', 404);

async function issue(user: User, kind: InviteKind, targetId: string): Promise<InviteLink> {
  const token = randomToken(16);
  const now = clock.now();
  const expiresAt = new Date(now.getTime() + INVITE_LINK_DAYS * 86_400_000);
  await getDb().transaction(async (tx) => {
    // A new link replaces the old one, so only the latest message works.
    await tx.update(l).set({ usedAt: now }).where(and(eq(l.kind, kind), eq(l.targetId, targetId), isNull(l.usedAt)));
    await tx.insert(l).values({ id: newId('inl'), kind, targetId, tokenHash: sha256Hex(token), createdBy: user.id, createdAt: now, expiresAt });
  });
  return { url: `${env.webUrl}/join/${token}`, token, expiresAt: expiresAt.toISOString() };
}

/** A link for a stay the owner added and nobody has claimed yet; the owner or a manager may send it. */
export async function stayInviteLink(user: User, hostelId: string, residencyId: string): Promise<InviteLink> {
  const hostel = await ownedHostel(user, hostelId);
  await requirePlan(hostel.id, 'pro');
  const [stay] = await getDb()
    .select()
    .from(res)
    .where(and(eq(res.id, residencyId), eq(res.hostelId, hostel.id), eq(res.source, 'owner')));
  if (!stay) throw notFound('Resident');
  if (stay.status !== 'invited' || stay.userId) {
    throw new AppError('invalid_state', stay.userId ? 'They have signed in already and can accept the stay in the app.' : 'Only an open invite can be shared.', 409);
  }
  return issue(user, 'stay', stay.id);
}

/** A link for a team place nobody has signed in to yet; the hostel's owner only. */
export async function teamInviteLink(user: User, hostelId: string, memberId: string): Promise<InviteLink> {
  const hostel = await ownedHostel(user, hostelId);
  if (hostel.ownerId !== user.id && user.role !== 'admin') throw notFound('Hostel');
  await requirePlan(hostel.id, 'pro');
  const [m] = await getDb()
    .select()
    .from(team)
    .where(and(eq(team.id, memberId), eq(team.hostelId, hostel.id), isNull(team.removedAt)));
  if (!m) throw notFound('Team member');
  if (m.userId) throw new AppError('invalid_state', 'They have signed in already.', 409);
  return issue(user, 'team', m.id);
}

/** The live link and what it points at; anything that can no longer be claimed is "dead". */
async function liveTarget(token: string, db: Tx, lock = false) {
  const q = db.select().from(l).where(eq(l.tokenHash, sha256Hex(token)));
  const [link] = lock ? await q.for('update') : await q;
  if (!link || link.usedAt || link.expiresAt <= clock.now()) throw dead();
  if (link.kind === 'stay') {
    const [row] = await db
      .select({ hostelId: h.id, hostelName: h.name, phone: res.phone, userId: res.userId })
      .from(res)
      .innerJoin(h, eq(h.id, res.hostelId))
      .where(and(eq(res.id, link.targetId), eq(res.status, 'invited'), eq(res.source, 'owner')));
    if (!row) throw dead();
    return { link, ...row, role: null };
  }
  const [row] = await db
    .select({ hostelId: h.id, hostelName: h.name, phone: team.phone, userId: team.userId, role: team.role })
    .from(team)
    .innerJoin(h, eq(h.id, team.hostelId))
    .where(and(eq(team.id, link.targetId), isNull(team.removedAt)));
  if (!row) throw dead();
  return { link, ...row };
}

export async function inviteInfo(token: string): Promise<InviteInfo> {
  const t = await liveTarget(token, getDb());
  return { kind: t.link.kind, hostelName: t.hostelName, phoneEnding: t.phone.slice(-4), role: t.role, expiresAt: t.link.expiresAt.toISOString() };
}

/** Claims the link for the signed-in person, whose account phone must be the one the owner entered. Used once. */
export async function claimInvite(user: User, token: string): Promise<InviteClaim> {
  if (user.role === 'admin' || user.role === 'staff') throw new AppError('invalid_state', 'Hostels platform accounts can’t claim a hostel’s invite.', 409);
  return getDb().transaction(async (tx) => {
    const t = await liveTarget(token, tx, true);
    if (t.phone !== user.phone) {
      throw new AppError('invalid_state', `This invite is for the number ending ${t.phone.slice(-4)}. Sign in with that number to claim it.`, 409);
    }
    if (t.userId && t.userId !== user.id) throw dead();
    const mine = (id: typeof res.userId | typeof team.userId) => or(isNull(id), eq(id, user.id));
    const linked =
      t.link.kind === 'stay'
        ? await tx.update(res).set({ userId: user.id }).where(and(eq(res.id, t.link.targetId), eq(res.status, 'invited'), mine(res.userId))).returning({ id: res.id })
        : await tx.update(team).set({ userId: user.id }).where(and(eq(team.id, t.link.targetId), isNull(team.removedAt), mine(team.userId))).returning({ id: team.id });
    if (!linked.length) throw dead();
    await tx.update(l).set({ usedAt: clock.now(), usedBy: user.id }).where(eq(l.id, t.link.id));
    return { kind: t.link.kind, hostelId: t.hostelId };
  });
}
