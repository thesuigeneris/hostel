import type { HostelSummary, SearchResult, Suggestion, Suggestions } from '@hostels/shared';
import { RATING_MIN_REVIEWS, RATING_PRIOR_WEIGHT, SUGGEST_MAX_AREAS, type searchSchema, type suggestSchema } from '@hostels/shared';
import { type SQL, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { getDb } from '../db';
import { clock } from '../lib/clock';
import { photoUrl } from '../lib/uploads';
import { slugify } from './listings';
import { countsTowardRating } from './review-rating';

type Search = z.output<typeof searchSchema>;

/** Great-circle distance in km between a point and a hostel row (no PostGIS). */
function haversine(lat: number, lng: number): SQL {
  return sql`(6371 * 2 * asin(sqrt(
    power(sin(radians(h.lat - ${lat}) / 2), 2) +
    cos(radians(${lat})) * cos(radians(h.lat)) * power(sin(radians(h.lng - ${lng}) / 2), 2)
  )))`;
}

/** Typed text matched literally inside ILIKE: `%` and `_` are characters to find, not wildcards. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}
const contains = (text: string) => `%${escapeLike(text)}%`;
const startsWith = (text: string) => `${escapeLike(text)}%`;

const and = (parts: SQL[]) => sql.join(parts, sql` and `);

// Hostels matching the hostel filters, then the cheapest matching room, beds free and ratings for those hostels only.
function ctes(hostelWhere: SQL[], roomWhere: SQL[]) {
  return sql`
    with cand as (
      select h.id from hostels h where ${and(hostelWhere)}
    ), rm as (
      select r.hostel_id, min(r.monthly_rent) as min_rent, sum(r.beds_available)::int as beds_free,
             count(*)::int as room_count
      from room_types r join cand on cand.id = r.hostel_id where ${and(roomWhere)} group by r.hostel_id
    ), rv as (
      select reviews.hostel_id, round(avg(rating)::numeric, 1)::float as rating, count(*)::int as review_count, sum(rating)::float as rating_sum
      from reviews join cand on cand.id = reviews.hostel_id where not hidden and ${countsTowardRating('reviews')} group by reviews.hostel_id
    )`;
}

/** How long one API process reuses the mean rating that anchors the ranking score. */
export const RATING_PRIOR_TTL_MS = 60_000;
let priorCache: { mean: number; at: number } | null = null;
let priorLoad: Promise<number> | null = null;

/** Mean of every counted review on a live hostel, recomputed at most once a minute since it scans every review. */
async function ratingPrior(): Promise<number> {
  const now = clock.now().getTime();
  if (priorCache && now >= priorCache.at && now - priorCache.at < RATING_PRIOR_TTL_MS) return priorCache.mean;
  priorLoad ??= (async () => {
    const [row] = (await getDb().execute(sql`
      select coalesce(avg(r.rating)::float, 0) as mean
      from reviews r join hostels x on x.id = r.hostel_id and x.status = 'live' where not r.hidden and ${countsTowardRating('r')}
    `)) as unknown as { mean: number }[];
    priorCache = { mean: Number(row?.mean ?? 0), at: now };
    return priorCache.mean;
  })().finally(() => {
    priorLoad = null;
  });
  return priorLoad;
}

/** Drops the cached ranking anchor, for test resets. */
export function clearRatingPrior() {
  priorCache = null;
}

// Looked up per returned row after the limit, so a search never reads the photos of hostels it does not show.
const coverPhoto = sql`(select ph.url from hostel_photos ph where ph.hostel_id = h.id order by ph.sort_order, ph.id limit 1)`;

/** Sharing types of the matching rooms, computed only for the hostels a page returns. */
const sharingTypes = (roomWhere: SQL[]) =>
  sql`coalesce((select array_agg(distinct r.sharing::text) from room_types r where r.hostel_id = h.id and ${sql.join(roomWhere, sql` and `)}), '{}')`;

export async function searchHostels(q: Search): Promise<SearchResult> {
  const near = q.lat !== undefined && q.lng !== undefined;
  const distance = near ? haversine(q.lat!, q.lng!) : sql`null::float`;
  const verified = sql`(h.partner_status = 'verified' and not coalesce(p.suspended, false))`;
  const ranked = q.sort === 'recommended' || q.sort === 'rating';
  const prior = ranked ? await ratingPrior() : 0;
  // Shrunk average: few reviews stay near the overall mean, so one 5★ review can't outrank fifty at 4.8.
  const score = sql`(case when rv.review_count > 0 then (${RATING_PRIOR_WEIGHT} * ${prior}::float8 + rv.rating_sum) / (${RATING_PRIOR_WEIGHT} + rv.review_count) end)`;

  const hostelWhere: SQL[] = [sql`h.status = 'live'`];
  if (q.area) hostelWhere.push(sql`lower(h.area) = lower(${q.area})`);
  if (q.q) {
    const text = contains(q.q);
    hostelWhere.push(sql`(h.name ilike ${text} or h.area ilike ${text} or h.address ilike ${text})`);
  }
  if (q.gender) hostelWhere.push(sql`h.gender_type = ${q.gender}`);
  if (q.food) hostelWhere.push(sql`h.food_available`);
  if (near && q.radiusKm) hostelWhere.push(sql`${distance} <= ${q.radiusKm}`);

  const where: SQL[] = [sql`true`];
  if (q.verified) where.push(verified);
  // "Rated 4★ or higher" means a rating the page shows: below the review threshold a hostel reads "New".
  if (q.minRating) where.push(sql`rv.review_count >= ${RATING_MIN_REVIEWS} and rv.rating >= ${q.minRating}`);

  // Room filters narrow which rooms count toward the price shown, and drop hostels with none left.
  const roomWhere: SQL[] = [sql`true`];
  if (q.sharing) roomWhere.push(sql`r.sharing = ${q.sharing}`);
  if (q.minRent !== undefined) roomWhere.push(sql`r.monthly_rent >= ${q.minRent}`);
  if (q.maxRent !== undefined) roomWhere.push(sql`r.monthly_rent <= ${q.maxRent}`);
  const roomFiltered = q.sharing || q.minRent !== undefined || q.maxRent !== undefined;
  if (roomFiltered) where.push(sql`rm.room_count > 0`);

  // Every order ends with the id, so equal rows keep one order and paging never repeats or skips a hostel.
  const order = {
    recommended: sql`${verified} desc, (rm.beds_free > 0) desc, ${score} desc nulls last, h.name, h.id`,
    rent_asc: sql`rm.min_rent asc nulls last, h.name, h.id`,
    rent_desc: sql`rm.min_rent desc nulls last, h.name, h.id`,
    distance: near ? sql`${distance} asc, h.name, h.id` : sql`h.name, h.id`,
    rating: sql`${score} desc nulls last, rv.review_count desc nulls last, h.name, h.id`,
  }[q.sort];

  const from = sql`
    from hostels h
    join cand on cand.id = h.id
    left join rm on rm.hostel_id = h.id
    left join rv on rv.hostel_id = h.id
    left join owner_plans p on p.hostel_id = h.id
    where ${and(where)}`;

  const db = getDb();
  const offset = (q.page - 1) * q.limit;
  const rows = (await db.execute(sql`
    ${ctes(hostelWhere, roomWhere)}
    select h.id, h.slug, h.name, h.city, h.area, h.lat, h.lng, h.gender_type, h.food_available, ${verified} as is_verified,
           ${coverPhoto} as cover, rm.min_rent, coalesce(rm.beds_free, 0) as beds_free, ${sharingTypes(roomWhere)} as sharing_types,
           rv.rating, coalesce(rv.review_count, 0) as review_count, ${distance} as distance_km, count(*) over ()::int as total
    ${from}
    order by ${order}
    limit ${q.limit} offset ${offset}
  `)) as unknown as Record<string, unknown>[];

  // A page past the end carries no rows, so only then is the total counted on its own.
  const total =
    rows.length > 0
      ? Number(rows[0]!.total)
      : offset === 0
        ? 0
        : Number(((await db.execute(sql`${ctes(hostelWhere, roomWhere)} select count(*)::int as total ${from}`)) as unknown as { total: number }[])[0]!.total);

  const items: HostelSummary[] = rows.map((r) => ({
    id: r.id as string,
    slug: r.slug as string,
    name: r.name as string,
    city: r.city as string,
    area: r.area as string,
    lat: Number(r.lat),
    lng: Number(r.lng),
    genderType: r.gender_type as HostelSummary['genderType'],
    foodAvailable: r.food_available as boolean,
    isVerified: r.is_verified as boolean,
    coverPhotoUrl: photoUrl((r.cover as string | null) ?? null),
    minRent: r.min_rent === null ? null : Number(r.min_rent),
    bedsAvailable: Number(r.beds_free),
    sharingTypes: r.sharing_types as HostelSummary['sharingTypes'],
    rating: r.rating === null ? null : Number(r.rating),
    reviewCount: Number(r.review_count),
    ...(near ? { distanceKm: Math.round(Number(r.distance_km) * 10) / 10 } : {}),
  }));
  return { items, total, page: q.page, limit: q.limit };
}

/**
 * Suggestions while a seeker types: areas first (they lead to an area page), then hostel names. Areas match at the
 * start of a word ("hi" finds HiTech City, not Gachibowli). Names match anywhere, with matches at the start of the
 * name, then at the start of a word, ranked first.
 */
export async function suggest(input: z.output<typeof suggestSchema>): Promise<Suggestions> {
  const q = input.q.replace(/\s+/g, ' ');
  const text = contains(q);
  const rank = (col: SQL) =>
    sql`case when ${col} ilike ${startsWith(q)} then 0 when ${col} ilike ${contains(` ${q}`)} then 1 else 2 end`;
  const db = getDb();
  const [areas, hostels] = await Promise.all([
    db.execute(sql`
      select h.area, count(*)::int as count from hostels h
      where h.status = 'live' and (h.area ilike ${startsWith(q)} or h.area ilike ${contains(` ${q}`)})
      group by h.area
      order by min(${rank(sql`h.area`)}), count(*) desc, h.area
      limit ${Math.min(SUGGEST_MAX_AREAS, input.limit)}
    `) as unknown as Promise<{ area: string; count: number }[]>,
    db.execute(sql`
      select h.slug, h.name, h.area, (h.partner_status = 'verified' and not coalesce(p.suspended, false)) as is_verified
      from hostels h left join owner_plans p on p.hostel_id = h.id
      where h.status = 'live' and h.name ilike ${text}
      order by ${rank(sql`h.name`)}, is_verified desc, h.name, h.id
      limit ${input.limit}
    `) as unknown as Promise<{ slug: string; name: string; area: string; is_verified: boolean }[]>,
  ]);
  const items: Suggestion[] = [
    ...areas.map((a): Suggestion => ({ kind: 'area', label: a.area, slug: slugify(a.area), count: Number(a.count) })),
    ...hostels.map((h): Suggestion => ({ kind: 'hostel', label: h.name, slug: h.slug, area: h.area, isVerified: h.is_verified })),
  ];
  return { q, items: items.slice(0, input.limit) };
}
