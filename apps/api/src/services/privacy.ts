import type { User } from '@hostels/shared';
import { and, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { AppError } from '../lib/errors';
import { storage } from '../lib/storage';
import { photoUrl, uploadKeyOf } from '../lib/uploads';
import { clearLoginAttempts, locked, requireFreshCode, takeLoginAttempt } from './auth';
import { releaseOpenOrders } from './household-group-orders';
import { toUser } from './mappers';

/**
 * A person's rights over their data under India's DPDP Act 2023 (product gap 1c, spec
 * docs/superpowers/specs/2026-11-13-account-deletion-and-export.md): a copy of everything we hold about them, and
 * deleting the account. Deleting erases who they are and what they wrote on the board; reviews and issues stay on the
 * hostel's record without their name; bills and payments stay because the law requires financial records to be kept.
 */

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Everything we hold about the signed-in person, as one JSON document they can download. */
export async function exportMyData(user: User) {
  const db = getDb();
  const s = schema;
  const [me] = await db.select().from(s.users).where(eq(s.users.id, user.id));
  const subs = await db.select().from(s.subscriptions).where(eq(s.subscriptions.userId, user.id));
  const subIds = subs.map((x) => x.id);
  const [
    invoices,
    skips,
    moves,
    foodChanges,
    residencies,
    reviews,
    issues,
    issueUpdates,
    posts,
    comments,
    likes,
    visits,
    refunds,
    flags,
    reports,
    upvotes,
    messages,
  ] = await Promise.all([
    db.select().from(s.invoices).where(eq(s.invoices.userId, user.id)),
    subIds.length ? db.select().from(s.mealSkips).where(inArray(s.mealSkips.subscriptionId, subIds)) : [],
    subIds.length ? db.select().from(s.moveRequests).where(inArray(s.moveRequests.subscriptionId, subIds)) : [],
    subIds.length ? db.select().from(s.foodPlanChanges).where(inArray(s.foodPlanChanges.subscriptionId, subIds)) : [],
    db.select().from(s.residencies).where(eq(s.residencies.userId, user.id)),
    db.select().from(s.reviews).where(eq(s.reviews.userId, user.id)),
    db.select().from(s.issues).where(eq(s.issues.reporterId, user.id)),
    db.select().from(s.issueUpdates).where(eq(s.issueUpdates.authorId, user.id)),
    db.select().from(s.communityPosts).where(eq(s.communityPosts.authorId, user.id)),
    db.select().from(s.communityComments).where(eq(s.communityComments.authorId, user.id)),
    db.select().from(s.communityPostLikes).where(eq(s.communityPostLikes.userId, user.id)),
    db.select().from(s.visitRequests).where(eq(s.visitRequests.userId, user.id)),
    db.select().from(s.paymentExceptions).where(eq(s.paymentExceptions.userId, user.id)),
    db.select().from(s.reviewFlags).where(eq(s.reviewFlags.userId, user.id)),
    db.select().from(s.contentReports).where(eq(s.contentReports.userId, user.id)),
    db.select().from(s.issueUpvotes).where(eq(s.issueUpvotes.userId, user.id)),
    db.select().from(s.notifications).where(eq(s.notifications.userId, user.id)),
  ]);
  // Shared homes (PRP-15): my memberships, what I paid, my shares, and payments I'm part of.
  const memberships = await db.select().from(s.householdMembers).where(eq(s.householdMembers.userId, user.id));
  const memberIds = memberships.map((x) => x.id);
  const homeIds = [...new Set(memberships.map((x) => x.householdId))];
  const hp = s.householdPayments;
  const [homes, homePaid, homeShares, homePayments, homePrices, homeOrderItems] = memberIds.length
    ? await Promise.all([
        db.select().from(s.households).where(inArray(s.households.id, homeIds)),
        db.select().from(s.householdExpenses).where(and(inArray(s.householdExpenses.householdId, homeIds), inArray(s.householdExpenses.paidBy, memberIds))),
        db.select().from(s.householdExpenseShares).where(inArray(s.householdExpenseShares.memberId, memberIds)),
        db.select().from(hp).where(and(inArray(hp.householdId, homeIds), or(inArray(hp.fromMember, memberIds), inArray(hp.toMember, memberIds)))),
        db.select().from(s.householdPrices).where(and(inArray(s.householdPrices.householdId, homeIds), inArray(s.householdPrices.notedBy, memberIds))),
        db
          .select()
          .from(s.householdGroupOrderItems)
          .where(
            and(
              inArray(s.householdGroupOrderItems.memberId, memberIds),
              inArray(s.householdGroupOrderItems.orderId, db.select({ id: s.householdGroupOrders.id }).from(s.householdGroupOrders).where(inArray(s.householdGroupOrders.householdId, homeIds))),
            ),
          ),
      ])
    : [[], [], [], [], [], []];
  const offerClaims = await db.select().from(s.offerClaims).where(eq(s.offerClaims.userId, user.id));
  const rr = s.roommateRequests;
  const [[roommateProfile], roommateRequests, roommateBlocks] = await Promise.all([
    db.select().from(s.roommateProfiles).where(eq(s.roommateProfiles.userId, user.id)),
    db.select().from(rr).where(or(eq(rr.fromUser, user.id), eq(rr.toUser, user.id))),
    db.select().from(s.roommateBlocks).where(eq(s.roommateBlocks.blocker, user.id)),
  ]);
  // Deposits on my stays (PRP-20), as the owner recorded them.
  const stayIds = residencies.map((r) => r.id);
  const deposits = stayIds.length ? await db.select().from(s.deposits).where(inArray(s.deposits.residencyId, stayIds)) : [];
  // Rent the owner recorded for my stays, and their reminders (PRP-22), without the owner's account id.
  const [rentRecords, rentReminders] = stayIds.length
    ? await Promise.all([
        db.select().from(s.rentRecords).where(inArray(s.rentRecords.residencyId, stayIds)),
        db.select().from(s.rentReminders).where(inArray(s.rentReminders.residencyId, stayIds)),
      ])
    : [[], []];
  // Flats I listed (with the address), requests I sent, and listings I reported.
  const [flats, flatRequests, flatReports] = await Promise.all([
    db.select().from(s.flats).where(eq(s.flats.listerId, user.id)),
    db.select().from(s.flatRequests).where(eq(s.flatRequests.seekerId, user.id)),
    db.select().from(s.flatReports).where(eq(s.flatReports.reporterId, user.id)),
  ]);
  // Hostel teams I'm on or was on; for an owner, their hostels now and the money records and edits that are theirs.
  const htm = s.hostelTeam;
  // A place found only by my proved phone counts while it is open: a number can be reissued, and a place removed before
  // anyone claimed it belongs to whoever held the number then.
  const mine = me!.phoneVerifiedAt
    ? or(eq(htm.userId, user.id), and(isNull(htm.userId), isNull(htm.removedAt), eq(htm.phone, me!.phone)))
    : eq(htm.userId, user.id);
  // A hostel can change hands, so payouts and owner bills are picked by the person they name, never by the hostels I own
  // now: otherwise a new owner's copy would carry the previous owner's. Expenses and listing edits: see ownerRecords.
  const [teamPlaces, hostels, ownerInvoices, payouts] = await Promise.all([
    db
      .select({ id: htm.id, hostelId: htm.hostelId, hostelName: s.hostels.name, name: htm.name, phone: htm.phone, role: htm.role, createdAt: htm.createdAt, removedAt: htm.removedAt })
      .from(htm)
      .innerJoin(s.hostels, eq(s.hostels.id, htm.hostelId))
      .where(mine),
    db.select().from(s.hostels).where(eq(s.hostels.ownerId, user.id)),
    db.select().from(s.ownerInvoices).where(eq(s.ownerInvoices.ownerId, user.id)),
    db.select().from(s.payouts).where(eq(s.payouts.ownerId, user.id)),
  ]);
  const hostelIds = hostels.map((h) => h.id);
  const { expenses, listingChanges } = await ownerRecords(user, me!.createdAt, hostelIds);
  // The rest name no person: they are the hostel's standing now (its rooms, photos, plan and partner record), which its
  // current owner holds and already sees on their owner pages. Who owned a hostel when is not recorded, so older rows
  // can't be cut at a handover; TODO.md keeps that open for when handing a hostel over is built. A previous owner's own
  // record of the plans they paid for is in their owner bills above.
  const [rooms, hostelPhotos, ownerPlans, partnerApplications] = hostelIds.length
    ? await Promise.all([
        db.select().from(s.roomTypes).where(inArray(s.roomTypes.hostelId, hostelIds)),
        db.select().from(s.hostelPhotos).where(inArray(s.hostelPhotos.hostelId, hostelIds)),
        db.select().from(s.ownerPlans).where(inArray(s.ownerPlans.hostelId, hostelIds)),
        db.select().from(s.partnerApplications).where(inArray(s.partnerApplications.hostelId, hostelIds)),
      ])
    : [[], [], [], []];
  // Rows go out as stored, minus secrets and internal payment references; photos as links that work for an hour or so.
  const photo = <T extends { photoUrl: string | null }>(r: T) => ({ ...r, photoUrl: r.photoUrl ? photoUrl(r.photoUrl) : null });
  return {
    exportedAt: clock.now().toISOString(),
    about:
      'Everything Hostels holds about you, as of the time above. Bills and payments are kept for as long as the law requires, even after you delete your account. If you own a hostel: its residents, team and visit requests are other people’s data, so they are on your owner pages and not in this file.',
    account: { ...toUser(me!), deletedAt: iso(me!.deletedAt) },
    subscriptions: subs,
    bills: invoices.map(({ razorpayOrderId: _o, ...r }) => r),
    mealSkips: skips,
    moves,
    foodPlanChanges: foodChanges,
    stays: residencies,
    reviews,
    issuesReported: issues.map(photo),
    issueComments: issueUpdates,
    issueMeToos: upvotes,
    boardPosts: posts.map(photo),
    boardComments: comments,
    boardLikes: likes,
    visitRequests: visits,
    refunds: refunds.map(({ razorpayOrderId: _o, ...r }) => r),
    reviewFlags: flags,
    contentReports: reports,
    // Email and text messages written to them (kept 180 days); which dispatcher held one is internal.
    messages: messages.map(({ claimId: _c, claimedUntil: _u, ...r }) => r),
    households: homes.map((h) => ({ ...h, membership: memberships.find((x) => x.householdId === h.id) })),
    householdExpensesPaid: homePaid,
    householdShares: homeShares,
    householdPayments: homePayments,
    householdPricesNoted: homePrices,
    householdOrderItems: homeOrderItems,
    offerClaims,
    roommateProfile: roommateProfile ?? null,
    roommateRequests,
    roommateBlocks,
    flats: flats.map((f) => ({ ...f, photos: f.photos.map((p) => photoUrl(p)) })),
    flatRequests,
    flatReports,
    deposits,
    rentRecords,
    rentReminders: rentReminders.map(({ sentBy: _by, ...r }) => r),
    hostelTeams: teamPlaces,
    hostelsOwned: hostels.map((h) => ({
      ...h,
      rooms: rooms.filter((x) => x.hostelId === h.id),
      photos: hostelPhotos.filter((x) => x.hostelId === h.id).map((p) => photoUrl(p.url)),
    })),
    ownerPlans,
    ownerBills: ownerInvoices.map(({ razorpayOrderId: _o, ...r }) => r),
    payouts,
    hostelExpenses: expenses,
    partnerApplications: partnerApplications.map(({ decidedBy: _by, ...r }) => r),
    listingChanges: listingChanges.map(({ changedBy: _by, ...r }) => r),
  };
}

type Authored = { hostelId: string; createdAt: Date };

/**
 * The hostel expenses and listing edits that belong in this person's copy. Only an owner or an admin writes either (no
 * team area reaches them), and an edit's before-values can hold the phone number of whoever owned the listing then.
 * - What I entered myself as an owner stays mine, also after I hand the hostel over.
 * - On a hostel I own now, an admin's entries count as mine (an admin keying in spending for me, or editing my
 *   listing, processes my business records), but only from when I could have owned it: not before my account existed,
 *   and not before the last entry by anyone else who isn't an admin, which only a previous owner can have made. Who
 *   owned a hostel when isn't recorded, so an admin's entry from a previous owner's time after their last own entry
 *   still reaches the new owner (TODO.md, before building a hostel handover). Edits whose author was erased stay out.
 * - An admin's export carries none of this from hostels the admin doesn't own: those rows are the owners' business
 *   records, and the only thing of the admin's in them, that the admin made them and when, is already on the audit
 *   trail, the platform's record of its staff's work.
 */
async function ownerRecords(user: User, joinedAt: Date, hostelIds: string[]) {
  const db = getDb();
  const e = schema.hostelExpenses;
  const c = schema.listingChanges;
  const u = schema.users;
  const isAdmin = user.role === 'admin';
  const [myExpenses, myEdits, theirExpenses, theirEdits] = await Promise.all([
    isAdmin && !hostelIds.length ? [] : db.select().from(e).where(and(eq(e.createdBy, user.id), isAdmin ? inArray(e.hostelId, hostelIds) : undefined)),
    isAdmin && !hostelIds.length ? [] : db.select().from(c).where(and(eq(c.changedBy, user.id), isAdmin ? inArray(c.hostelId, hostelIds) : undefined)),
    hostelIds.length
      ? db
          .select({ row: e, role: u.role })
          .from(e)
          .innerJoin(u, eq(u.id, e.createdBy))
          .where(and(inArray(e.hostelId, hostelIds), ne(e.createdBy, user.id)))
      : [],
    hostelIds.length
      ? db
          .select({ row: c, role: u.role })
          .from(c)
          .innerJoin(u, eq(u.id, c.changedBy))
          .where(and(inArray(c.hostelId, hostelIds), ne(c.changedBy, user.id)))
      : [],
  ]);
  // Per hostel, the newest entry by a non-admin who isn't me, in either table: my time as owner began after it.
  const lastOther = new Map<string, number>();
  for (const { row, role } of [...theirExpenses, ...theirEdits]) {
    if (role !== 'admin') lastOther.set(row.hostelId, Math.max(lastOther.get(row.hostelId) ?? 0, row.createdAt.getTime()));
  }
  const inMyTime = ({ row, role }: { row: Authored; role: string }) =>
    role === 'admin' && row.createdAt >= joinedAt && row.createdAt.getTime() > (lastOther.get(row.hostelId) ?? 0);
  const byTime = (a: Authored, b: Authored) => a.createdAt.getTime() - b.createdAt.getTime();
  return {
    expenses: [...myExpenses, ...theirExpenses.filter(inMyTime).map((x) => x.row)].sort(byTime),
    listingChanges: [...myEdits, ...theirEdits.filter(inMyTime).map((x) => x.row)].sort(byTime),
  };
}

/** Why an account can't be deleted yet, in the person's words; null when it can. */
async function blocker(user: User): Promise<string | null> {
  const db = getDb();
  if (user.isDemo) return 'Demo accounts can’t be deleted.';
  if (user.role === 'admin') return 'Admins are removed by the platform team, not here.';
  if (user.role === 'staff') return 'Staff accounts are removed by the platform team, not here.';
  const [hostel] = await db.select({ id: schema.hostels.id }).from(schema.hostels).where(eq(schema.hostels.ownerId, user.id)).limit(1);
  if (hostel) return 'You own a hostel on Hostels. Write to us to close or hand over your listing first.';
  const [open] = await db
    .select({ id: schema.subscriptions.id })
    .from(schema.subscriptions)
    .where(and(eq(schema.subscriptions.userId, user.id), inArray(schema.subscriptions.status, ['pending', 'active'])))
    .limit(1);
  if (open) return 'You have a plan running. Cancel it, and delete your account once it has ended.';
  const [due] = await db
    .select({ id: schema.invoices.id })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.userId, user.id), eq(schema.invoices.status, 'due')))
    .limit(1);
  if (due) return 'You have a bill to pay first.';
  const [owed] = await db
    .select({ id: schema.paymentExceptions.id })
    .from(schema.paymentExceptions)
    .where(and(eq(schema.paymentExceptions.userId, user.id), eq(schema.paymentExceptions.status, 'refund_due')))
    .limit(1);
  if (owed) return 'We still owe you a refund. You can delete your account once it has reached you.';
  return null;
}

/** For the account page: whether deleting is possible now, and if not, what to do first. */
export async function deletionStatus(user: User) {
  const reason = await blocker(user);
  return { canDelete: reason === null, reason };
}

/**
 * Deletes the account: erases who the person is and what they wrote, keeps the hostel's record without their name and
 * the bills the law makes us keep. Signs them out everywhere. Cannot be undone.
 */
export async function deleteMyAccount(user: User, input: { confirm: string; password?: string; otp?: string }) {
  if (input.confirm !== 'DELETE') throw new AppError('validation', 'Type DELETE to confirm.', 400, [{ path: 'confirm', message: 'Type DELETE' }]);
  const reason = await blocker(user);
  if (reason) throw new AppError('invalid_state', reason);
  const db = getDb();
  const [row] = await db.select().from(schema.users).where(eq(schema.users.id, user.id));
  if (!row || row.deletedAt) throw new AppError('invalid_state', 'This account is already deleted.');
  if (row.passwordHash) {
    // A stolen session must not be enough to delete someone's account.
    if (!(await takeLoginAttempt(row.phone, clock.now()))) throw locked();
    if (!input.password || !(await Bun.password.verify(input.password, row.passwordHash))) {
      throw new AppError('invalid_credentials', 'Your password is wrong.', 401, [{ path: 'password', message: 'Wrong password' }]);
    }
    await clearLoginAttempts(row.phone);
  } else {
    // Most accounts have no password; for them a fresh code is the proof.
    await requireFreshCode(row.phone, input.otp);
  }

  const s = schema;
  const photos: string[] = [];
  await db.transaction(async (tx) => {
    const posts = await tx.select({ id: s.communityPosts.id, photoUrl: s.communityPosts.photoUrl }).from(s.communityPosts).where(eq(s.communityPosts.authorId, user.id));
    const issues = await tx.select({ id: s.issues.id, photoUrl: s.issues.photoUrl }).from(s.issues).where(eq(s.issues.reporterId, user.id));
    for (const p of [...posts, ...issues]) if (p.photoUrl) photos.push(p.photoUrl);

    // What they wrote on the board, and their likes, go (replies to their posts go with the post, as when they delete one).
    await tx.delete(s.communityComments).where(eq(s.communityComments.authorId, user.id));
    await tx.delete(s.communityPosts).where(eq(s.communityPosts.authorId, user.id));
    await tx.delete(s.communityPostLikes).where(eq(s.communityPostLikes.userId, user.id));
    await tx.delete(s.visitRequests).where(eq(s.visitRequests.userId, user.id));
    await tx.delete(s.issueReads).where(eq(s.issueReads.userId, user.id));
    // Issues and reviews stay on the hostel's record; nothing on them says who wrote them once the name is gone.
    await tx.update(s.issues).set({ photoUrl: null }).where(eq(s.issues.reporterId, user.id));
    // Stays: an open one ends today (an invite is declined), so the hostel's roster no longer lists them; then the
    // name and phone on every stay are erased. The stay itself stays, as the proof behind their reviews.
    const today = clock.today();
    await tx.update(s.residencies).set({ status: 'declined' }).where(and(eq(s.residencies.userId, user.id), eq(s.residencies.status, 'invited')));
    await tx
      .update(s.residencies)
      .set({ status: 'ended', endDate: sql`greatest(${s.residencies.startDate}, ${today}::date)` })
      .where(and(eq(s.residencies.userId, user.id), eq(s.residencies.status, 'active')));
    await tx
      .update(s.residencies)
      .set({ name: '', phone: '', directoryOptIn: false })
      .where(eq(s.residencies.userId, user.id));
    // Shared homes: an open invite to this phone is declined; memberships end and lose their name, phone and UPI ID.
    // The records stay, so the others' balances still add up (they see "Former member").
    const hm = s.householdMembers;
    // Rows only their number points at are theirs once they proved the number, not on a number they merely typed in.
    const provedPhone = row.phoneVerifiedAt !== null || !row.passwordHash;
    if (provedPhone) {
      const unclaimed = and(eq(hm.phone, row.phone), isNull(hm.userId));
      await tx.update(hm).set({ status: 'declined' }).where(and(unclaimed, eq(hm.status, 'invited')));
      await tx.update(hm).set({ name: '', phone: '' }).where(unclaimed);
    }
    await tx.update(hm).set({ status: 'left', leftAt: clock.now() }).where(and(eq(hm.userId, user.id), eq(hm.status, 'active')));
    await tx.update(hm).set({ name: '', phone: '', upiId: null }).where(eq(hm.userId, user.id));
    const myMembers = await tx.select({ id: hm.id, householdId: hm.householdId }).from(hm).where(eq(hm.userId, user.id));
    await releaseOpenOrders(tx, myMembers);
    // Hostel teams: they leave every team they are on, and the place keeps no name or number, past places included.
    const htm = s.hostelTeam;
    await tx
      .update(htm)
      .set({ removedAt: sql`coalesce(${htm.removedAt}, ${clock.now().toISOString()}::timestamptz)`, name: '', phone: '' })
      .where(provedPhone ? or(eq(htm.userId, user.id), and(isNull(htm.userId), eq(htm.phone, row.phone))) : eq(htm.userId, user.id));
    // Which offers they claimed goes; each offer's count of claims stays, for the brand's report.
    await tx.delete(s.offerClaims).where(eq(s.offerClaims.userId, user.id));
    // Roommate profile (its reports go with it), requests and blocks, both ways.
    const rr = s.roommateRequests;
    const rb = s.roommateBlocks;
    await tx.delete(rr).where(or(eq(rr.fromUser, user.id), eq(rr.toUser, user.id)));
    await tx.delete(rb).where(or(eq(rb.blocker, user.id), eq(rb.blocked, user.id)));
    await tx.delete(s.roommateProfiles).where(eq(s.roommateProfiles.userId, user.id));
    // Flats: my requests go; my listings come down and lose the address, pin, photos and text; their open requests are declined.
    const fl = s.flats;
    await tx.delete(s.flatRequests).where(eq(s.flatRequests.seekerId, user.id));
    const myFlats = await tx.select({ id: fl.id, photos: fl.photos }).from(fl).where(eq(fl.listerId, user.id));
    for (const f of myFlats) photos.push(...f.photos);
    if (myFlats.length) {
      const ids = myFlats.map((f) => f.id);
      await tx
        .update(s.flatRequests)
        .set({ status: 'declined', answeredAt: clock.now() })
        .where(and(inArray(s.flatRequests.flatId, ids), eq(s.flatRequests.status, 'pending')));
      await tx
        .update(fl)
        .set({ status: 'withdrawn', liveUntil: null, address: '', lat: null, lng: null, photos: [], description: '', rules: '' })
        .where(eq(fl.listerId, user.id));
    }
    // Messages written to them, sent or waiting, go: they name their hostel and what they owed.
    await tx.delete(s.notifications).where(eq(s.notifications.userId, user.id));
    // Signed out everywhere; login codes and throttles for the phone go too.
    await tx.delete(s.sessions).where(eq(s.sessions.userId, user.id));
    await tx.delete(s.loginHandoffs).where(eq(s.loginHandoffs.userId, user.id));
    await tx.delete(s.otpCodes).where(eq(s.otpCodes.phone, row.phone));
    await tx.delete(s.emailCodes).where(eq(s.emailCodes.userId, user.id));
    await tx.delete(s.loginThrottle).where(eq(s.loginThrottle.phone, row.phone));
    // The phone becomes a placeholder no real number matches, so the same number can sign up again as a new person.
    await tx
      .update(s.users)
      .set({ name: '', phone: `deleted:${user.id}`, email: null, emailVerifiedAt: null, passwordHash: null, phoneVerifiedAt: null, deletedAt: clock.now() })
      .where(eq(s.users.id, user.id));
  });
  for (const p of photos) {
    const key = uploadKeyOf(p);
    if (key) await storage.remove(key).catch(() => {});
  }
  return { ok: true as const };
}
