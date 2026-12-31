import type { AdminHostel, AdminListing, HostelStatus, PartnerStatus } from '@hostels/shared';
import { and, asc, eq, ilike, inArray, isNotNull, or } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { notFound } from '../lib/errors';
import { hostelDetail } from './listings';
import { toAdminHostel, toPhoto, toRoomType } from './mappers';
import { escapeLike } from './search';

export type AdminHostelFilter = {
  status?: HostelStatus;
  partnerStatus?: PartnerStatus;
  q?: string;
  recheck?: boolean;
  limit: number;
  offset: number;
};

/** A page of hostels for the console, oldest first so the queue is worked in the order owners submitted. */
export async function adminHostels(f: AdminHostelFilter): Promise<AdminHostel[]> {
  const h = schema.hostels;
  const like = f.q ? `%${escapeLike(f.q)}%` : '';
  const rows = await getDb()
    .select()
    .from(h)
    .where(
      and(
        f.status ? eq(h.status, f.status) : undefined,
        f.partnerStatus ? eq(h.partnerStatus, f.partnerStatus) : undefined,
        f.recheck ? isNotNull(h.partnerRecheckSince) : undefined,
        f.q ? or(ilike(h.name, like), ilike(h.area, like), ilike(h.slug, like), ilike(h.contactPhone, like)) : undefined,
      ),
    )
    // id breaks ties, so pages stay stable.
    .orderBy(asc(h.createdAt), asc(h.id))
    .limit(f.limit)
    .offset(f.offset);
  return rows.map(toAdminHostel);
}

/** One hostel with everything a reviewer looks at, in any state. */
export async function adminHostelDetail(id: string) {
  const [h] = await getDb().select().from(schema.hostels).where(eq(schema.hostels.id, id));
  if (!h) throw notFound('Hostel');
  return hostelDetail(h);
}

/** Rows grouped by hostel, keeping their order. */
function byHostel<T extends { hostelId: string }>(rows: T[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.hostelId);
    if (group) group.push(row);
    else groups.set(row.hostelId, [row]);
  }
  return groups;
}

/** The review queue: a page of hostels with their photos and rooms, in three queries however long the page. */
export async function listingQueue(f: AdminHostelFilter): Promise<AdminListing[]> {
  const hostels = await adminHostels(f);
  if (hostels.length === 0) return [];
  const ids = hostels.map((x) => x.id);
  const p = schema.hostelPhotos;
  const r = schema.roomTypes;
  const db = getDb();
  // Same order as the hostel detail, with id as the tie-break.
  const [photos, rooms] = await Promise.all([
    db.select().from(p).where(inArray(p.hostelId, ids)).orderBy(asc(p.sortOrder), asc(p.id)),
    db.select().from(r).where(inArray(r.hostelId, ids)).orderBy(asc(r.monthlyRent), asc(r.id)),
  ]);
  const photosOf = byHostel(photos);
  const roomsOf = byHostel(rooms);
  return hostels.map((x) => ({
    ...x,
    photos: (photosOf.get(x.id) ?? []).map(toPhoto),
    roomTypes: (roomsOf.get(x.id) ?? []).map(toRoomType),
  }));
}
