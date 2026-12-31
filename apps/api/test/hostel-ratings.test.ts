import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { addDays } from '@hostels/shared';
import { sql } from 'drizzle-orm';
import { getDb } from '../src/db';
import { countsTowardRating } from '../src/db/hostel-ratings';
import { seed } from '../src/db/seed';
import { setClock } from '../src/lib/clock';
import { activeSubscriber, admin, liveHostel, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';

const TODAY = '2026-11-09';
const ROOM = { sharing: '2-sharing', monthlyRent: 9000, totalBeds: 20, bedsAvailable: 20 };

beforeEach(async () => {
  await resetDb();
  setClock(`${TODAY}T06:00:00Z`);
});

afterEach(() => setClock(null));

type Totals = { id: string; reviewCount: number; ratingSum: number };

/** Each hostel's stored totals, reading a missing row as no reviews. */
async function stored(): Promise<Totals[]> {
  return (await getDb().execute(sql`
    select h.id, coalesce(s.review_count, 0)::int as "reviewCount", coalesce(s.rating_sum, 0)::int as "ratingSum"
    from hostels h left join hostel_ratings s on s.hostel_id = h.id order by h.id
  `)) as unknown as Totals[];
}

/** Each hostel's totals recounted from its reviews with the counting rule. */
async function recounted(): Promise<Totals[]> {
  return (await getDb().execute(sql`
    select h.id, count(reviews.id)::int as "reviewCount", coalesce(sum(reviews.rating), 0)::int as "ratingSum"
    from hostels h left join reviews on reviews.hostel_id = h.id and not reviews.hidden and ${countsTowardRating('reviews')}
    group by h.id order by h.id
  `)) as unknown as Totals[];
}

describe('stored rating totals', () => {
  test('after a full seed every hostel holds the totals a recount gives, and some have reviews', async () => {
    await seed(getDb(), TODAY);
    const totals = await stored();
    expect(totals).toEqual(await recounted());
    expect(totals.some((t) => t.reviewCount > 0)).toBe(true);
  });

  test('the backfill in the migration gives the same totals as a recount', async () => {
    await seed(getDb(), TODAY);
    const migration = await Bun.file(new URL('../migrations/0033_gifted_spiral.sql', import.meta.url)).text();
    const backfill = migration.split('--> statement-breakpoint').at(-1)!;
    await getDb().execute(sql`delete from hostel_ratings`);
    await getDb().execute(sql.raw(backfill));
    expect(await stored()).toEqual(await recounted());
  });

  test('reviews posted and then edited at the same moment leave the totals equal to a recount', async () => {
    const ownerToken = await newOwner();
    const adminToken = await admin();
    const { hostel, rooms } = await liveHostel(ownerToken, adminToken, { name: 'Busy House', partner: true, foodAvailable: false, rooms: [ROOM] });
    const tenants = [];
    for (let i = 0; i < 8; i++) {
      const t = await newTenant('Resident Reviewer');
      await activeSubscriber(t.token, hostel.id, rooms[0].id, 'none');
      tenants.push(t);
    }
    setClock(`${addDays(TODAY, 15)}T06:00:00Z`);
    const post = (rating: number) =>
      Promise.all(
        tenants.map((t) =>
          call(`/hostels/${hostel.id}/review`, {
            token: t.token,
            method: 'PUT',
            body: { rating, cleanliness: rating, safety: rating, responsiveness: rating, body: 'Lived here for a few weeks and this is how it went.' },
          }),
        ),
      );
    expect((await post(5)).map((r) => r.status)).toEqual(tenants.map(() => 200));
    expect((await stored()).find((t) => t.id === hostel.id)).toEqual({ id: hostel.id, reviewCount: 8, ratingSum: 40 });
    expect((await post(3)).map((r) => r.status)).toEqual(tenants.map(() => 200));
    expect((await stored()).find((t) => t.id === hostel.id)).toEqual({ id: hostel.id, reviewCount: 8, ratingSum: 24 });
    expect(await stored()).toEqual(await recounted());
  });
});
