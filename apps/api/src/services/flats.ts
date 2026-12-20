import {
  addDays,
  FLAT_LIVE_DAYS,
  FLAT_MAX_PHOTOS,
  type FlatCard,
  type FlatData,
  type FlatDetail,
  type FlatRequestView,
  type FlatSearchData,
  type FlatUpdateData,
  firstNameAndInitial,
  type MyFlat,
  type MyFlats,
  newId,
  type User,
} from '@hostels/shared';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { isUniqueViolation } from '../lib/db-errors';
import { AppError, notFound } from '../lib/errors';
import { storage } from '../lib/storage';
import { claimUpload, photoUrl, uploadKeyOf } from '../lib/uploads';

// PRP-17: flats and rooms to rent. Reviewed before going live (flat-review.ts); the address never leaves this file publicly.

const f = schema.flats;
const fr = schema.flatRequests;
const u = schema.users;
type FlatRow = typeof f.$inferSelect;

/** Listing or asking needs a proven phone, so the number behind it is real. */
function requireProven(user: User) {
  if (!user.phoneVerified) throw new AppError('not_verified', 'Prove your phone with a texted code first', 403);
}

/** Live and inside its 30 days. */
export const isPublic = (today: string) => and(eq(f.status, 'live'), gte(f.liveUntil, today));

const round2 = (n: number) => Math.round(n * 100) / 100;

function fields(r: FlatRow) {
  return {
    id: r.id,
    kind: r.kind,
    layout: r.layout,
    roomType: r.roomType,
    roomFor: r.roomFor,
    title: r.title,
    area: r.area,
    rent: r.rent,
    deposit: r.deposit,
    maintenance: r.maintenance,
    furnishing: r.furnishing,
    availableFrom: r.availableFrom,
    suits: r.suits,
    visited: r.visitedAt !== null,
    photos: r.photos.map((p) => photoUrl(p)),
  };
}

export function toMyFlat(r: FlatRow, today = clock.today()): MyFlat {
  const expired = r.status === 'live' && r.liveUntil !== null && r.liveUntil < today;
  return {
    ...fields(r),
    description: r.description,
    amenities: r.amenities as MyFlat['amenities'],
    rules: r.rules,
    address: r.address,
    lat: r.lat,
    lng: r.lng,
    status: expired ? 'expired' : r.status,
    rejectReason: r.rejectReason,
    liveUntil: r.liveUntil,
  };
}

/** The pin is rounded to two decimals (about a kilometre), so the exact door stays private. */
const toCard = (r: FlatRow): FlatCard => ({
  ...fields(r),
  approxPin: r.lat !== null && r.lng !== null ? { lat: round2(r.lat), lng: round2(r.lng) } : null,
  liveSince: (r.approvedAt ?? r.createdAt).toISOString(),
});

/** The columns an input sets; a flat keeps only flat fields and a room only room fields. */
const columns = (i: FlatData) => ({
  kind: i.kind,
  layout: i.kind === 'flat' ? i.layout : null,
  roomType: i.kind === 'room' ? i.roomType : null,
  roomFor: i.kind === 'room' ? i.roomFor : null,
  title: i.title,
  description: i.description,
  area: i.area,
  address: i.address,
  lat: i.lat,
  lng: i.lng,
  rent: i.rent,
  deposit: i.deposit,
  maintenance: i.maintenance,
  furnishing: i.furnishing,
  availableFrom: i.availableFrom,
  suits: i.suits,
  amenities: [...new Set(i.amenities)],
  rules: i.rules,
});

export async function createFlat(user: User, input: FlatData): Promise<MyFlat> {
  requireProven(user);
  const photos = input.photos.map((p) => claimUpload(user, p, 'listing', 'photos'));
  const now = clock.now();
  const [row] = await getDb()
    .insert(f)
    .values({ id: newId('flt'), listerId: user.id, ...columns(input), photos, createdAt: now, updatedAt: now })
    .returning();
  return toMyFlat(row!);
}

async function ownFlat(user: User, id: string) {
  const [row] = await getDb().select().from(f).where(and(eq(f.id, id), eq(f.listerId, user.id)));
  if (!row) throw notFound('Listing');
  return row;
}

/** Any edit goes back to review: what people see must be what a reviewer approved. */
export async function updateFlat(user: User, id: string, input: FlatUpdateData): Promise<MyFlat> {
  const row = await ownFlat(user, id);
  const removed = new Set(input.removePhotos.map(uploadKeyOf));
  const kept = row.photos.filter((p) => !removed.has(uploadKeyOf(p)));
  const photos = [...kept, ...input.photos.map((p) => claimUpload(user, p, 'listing', 'photos'))];
  if (photos.length > FLAT_MAX_PHOTOS) throw new AppError('validation', `Keep it to ${FLAT_MAX_PHOTOS} photos`, 400, [{ path: 'photos', message: `Up to ${FLAT_MAX_PHOTOS} photos` }]);
  const [saved] = await getDb()
    .update(f)
    .set({ ...columns(input), photos, status: 'pending', rejectReason: null, approvedAt: null, liveUntil: null, updatedAt: clock.now() })
    .where(and(eq(f.id, id), eq(f.listerId, user.id)))
    .returning();
  for (const p of row.photos.filter((x) => !kept.includes(x))) {
    const key = uploadKeyOf(p);
    if (key) await storage.remove(key).catch(() => {});
  }
  return toMyFlat(saved!);
}

/** Another 30 days in search, from today. Only an approved listing can be renewed. */
export async function renewFlat(user: User, id: string): Promise<MyFlat> {
  await ownFlat(user, id);
  const [row] = await getDb()
    .update(f)
    .set({ liveUntil: addDays(clock.today(), FLAT_LIVE_DAYS) })
    .where(and(eq(f.id, id), eq(f.listerId, user.id), eq(f.status, 'live')))
    .returning();
  if (!row) throw new AppError('invalid_state', 'Only an approved listing can be renewed', 409);
  return toMyFlat(row);
}

/** Takes it down; requests still waiting are declined. */
export async function withdrawFlat(user: User, id: string): Promise<MyFlat> {
  await ownFlat(user, id);
  const row = await getDb().transaction(async (tx) => {
    const [saved] = await tx.update(f).set({ status: 'withdrawn', liveUntil: null }).where(and(eq(f.id, id), eq(f.listerId, user.id))).returning();
    await tx.update(fr).set({ status: 'declined', answeredAt: clock.now() }).where(and(eq(fr.flatId, id), eq(fr.status, 'pending')));
    return saved!;
  });
  return toMyFlat(row);
}

/** Live listings, newest first. Search never carries the address or the exact pin. */
export async function searchFlats(q: FlatSearchData): Promise<FlatCard[]> {
  const rows = await getDb()
    .select()
    .from(f)
    .where(
      and(
        isPublic(clock.today()),
        // Listers type the area, so "madhapur" finds "Madhapur".
        q.area ? sql`lower(${f.area}) = ${q.area.toLowerCase()}` : undefined,
        q.kind ? eq(f.kind, q.kind) : undefined,
        q.maxRent !== undefined ? lte(f.rent, q.maxRent) : undefined,
        q.availableBy ? lte(f.availableFrom, q.availableBy) : undefined,
      ),
    )
    .orderBy(desc(f.approvedAt), desc(f.id))
    .limit(q.limit)
    .offset(q.offset);
  return rows.map(toCard);
}

async function publicRow(id: string) {
  const [row] = await getDb().select({ flat: f, name: u.name }).from(f).innerJoin(u, eq(u.id, f.listerId)).where(and(eq(f.id, id), isPublic(clock.today())));
  if (!row) throw notFound('Listing');
  return row;
}

export async function publicFlat(id: string): Promise<FlatDetail> {
  const { flat, name } = await publicRow(id);
  return { ...toCard(flat), description: flat.description, amenities: flat.amenities as FlatDetail['amenities'], rules: flat.rules, lister: firstNameAndInitial(name) };
}

/** One open request per seeker and place. */
export async function requestFlatVisit(user: User, flatId: string, input: { preferredDate: string; message: string }) {
  requireProven(user);
  const { flat } = await publicRow(flatId);
  if (flat.listerId === user.id) throw new AppError('invalid_state', 'You listed this place', 409);
  try {
    const [row] = await getDb()
      .insert(fr)
      .values({ id: newId('frq'), flatId, seekerId: user.id, preferredDate: input.preferredDate, message: input.message, createdAt: clock.now() })
      .returning({ id: fr.id });
    return { id: row!.id };
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('invalid_state', 'You’ve already asked to see it. Wait for their answer.', 409);
    throw e;
  }
}

/** Only the lister answers, once. */
export async function answerFlatRequest(user: User, requestId: string, accept: boolean) {
  const db = getDb();
  const mine = db.select({ id: f.id }).from(f).where(eq(f.listerId, user.id));
  const [row] = await db
    .update(fr)
    .set({ status: accept ? 'accepted' : 'declined', answeredAt: clock.now() })
    .where(and(eq(fr.id, requestId), eq(fr.status, 'pending'), inArray(fr.flatId, mine)))
    .returning({ id: fr.id });
  if (!row) throw notFound('Request');
  return { ok: true as const };
}

type RequestRow = { r: typeof fr.$inferSelect; flat: { id: string; title: string; area: string } };
const toView = ({ r, flat }: RequestRow, person: FlatRequestView['person']): FlatRequestView => ({
  id: r.id,
  flat,
  person,
  preferredDate: r.preferredDate,
  message: r.message,
  status: r.status,
  createdAt: r.createdAt.toISOString(),
});

/** My listings, the requests on them (with the seeker's phone), and the requests I sent. */
export async function myFlats(user: User): Promise<MyFlats> {
  const db = getDb();
  const today = clock.today();
  const flatInfo = { id: f.id, title: f.title, area: f.area };
  const [listings, received, sent] = await Promise.all([
    db.select().from(f).where(eq(f.listerId, user.id)).orderBy(desc(f.createdAt), desc(f.id)),
    db
      .select({ r: fr, flat: flatInfo, name: u.name, phone: u.phone })
      .from(fr)
      .innerJoin(f, eq(f.id, fr.flatId))
      .innerJoin(u, eq(u.id, fr.seekerId))
      .where(eq(f.listerId, user.id))
      .orderBy(desc(fr.createdAt), desc(fr.id)),
    db
      .select({ r: fr, flat: flatInfo, name: u.name, phone: u.phone })
      .from(fr)
      .innerJoin(f, eq(f.id, fr.flatId))
      .innerJoin(u, eq(u.id, f.listerId))
      .where(eq(fr.seekerId, user.id))
      .orderBy(desc(fr.createdAt), desc(fr.id)),
  ]);
  return {
    listings: listings.map((l) => toMyFlat(l, today)),
    received: received.map((x) => toView(x, { name: x.name || 'Someone', phone: x.phone })),
    // The lister's number shows only once they accept.
    sent: sent.map((x) => toView(x, { name: firstNameAndInitial(x.name), phone: x.r.status === 'accepted' ? x.phone : null })),
  };
}

export async function reportFlat(user: User, flatId: string, reason: string) {
  await publicRow(flatId);
  const rep = schema.flatReports;
  // A repeat while the first report is still open changes nothing and answers with that report.
  const [row] = await getDb()
    .insert(rep)
    .values({ id: newId('frp'), flatId, reporterId: user.id, reason, createdAt: clock.now() })
    .onConflictDoUpdate({ target: [rep.flatId, rep.reporterId], targetWhere: sql`not ${rep.resolved}`, set: { resolved: false } })
    .returning({ id: rep.id });
  return { id: row!.id };
}
