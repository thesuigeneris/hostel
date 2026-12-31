import { type SQL, sql } from 'drizzle-orm';
import type { Tx } from './index';

/**
 * A review counts toward a hostel's rating only when the stay is corroborated.
 * Owner-added residents need at least one rent record; platform subscribers always count.
 */
export function countsTowardRating(reviewTable: string): SQL {
  return sql.raw(
    `exists (select 1 from residencies rs where rs.id = ${reviewTable}.residency_id` +
      ` and (rs.source <> 'owner' or exists (select 1 from rent_records rr where rr.residency_id = rs.id)))`,
  );
}

/** Recounts one hostel's rating totals in the caller's transaction, serialized per hostel so the last writer sees every commit. */
export async function refreshHostelRating(tx: Tx, hostelId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`hostel_rating:${hostelId}`}, 0))`);
  await tx.execute(sql`
    insert into hostel_ratings (hostel_id, review_count, rating_sum)
    select ${hostelId}, count(*)::int, coalesce(sum(reviews.rating), 0)::int
    from reviews where reviews.hostel_id = ${hostelId} and not reviews.hidden and ${countsTowardRating('reviews')}
    on conflict (hostel_id) do update set review_count = excluded.review_count, rating_sum = excluded.rating_sum
  `);
}

/** Recounts every hostel's rating totals, for seeding and repair. */
export async function refreshAllHostelRatings(tx: Tx) {
  await tx.execute(sql`
    insert into hostel_ratings (hostel_id, review_count, rating_sum)
    select h.id, count(reviews.id)::int, coalesce(sum(reviews.rating), 0)::int
    from hostels h left join reviews on reviews.hostel_id = h.id and not reviews.hidden and ${countsTowardRating('reviews')}
    group by h.id
    on conflict (hostel_id) do update set review_count = excluded.review_count, rating_sum = excluded.rating_sum
  `);
}
