import {
  type AdminOffer,
  type Brand,
  type BrandInput,
  type ExpenseCategory,
  type MatchedOffer,
  newId,
  type OfferAudience,
  type OfferClaim,
  type OfferInput,
  type OfferView,
  type User,
} from '@hostels/shared';
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { AppError, notFound } from '../lib/errors';
import { claimUpload, photoUrl } from '../lib/uploads';

// PRP-18: partner offers. An admin adds each brand once its deal is signed; nothing is seeded. No money or points.

const b = schema.brands;
const o = schema.offers;
const c = schema.offerClaims;

const toBrand = (r: typeof b.$inferSelect): Brand => ({
  id: r.id,
  name: r.name,
  description: r.description,
  link: r.link,
  logoUrl: photoUrl(r.logoKey),
  active: r.active,
});

export async function listBrands(): Promise<Brand[]> {
  return (await getDb().select().from(b).orderBy(asc(b.name))).map(toBrand);
}

export async function createBrand(user: User, input: BrandInput): Promise<Brand> {
  // A logo is the admin's own upload, never an outside image link.
  const logoKey = input.logo ? claimUpload(user, input.logo, 'listing', 'logo') : null;
  const [row] = await getDb()
    .insert(b)
    .values({ id: newId('brd'), name: input.name, description: input.description ?? '', link: input.link, logoKey })
    .returning();
  return toBrand(row!);
}

export async function setBrandActive(id: string, active: boolean): Promise<Brand> {
  const [row] = await getDb().update(b).set({ active }).where(eq(b.id, id)).returning();
  if (!row) throw notFound('Brand');
  return toBrand(row);
}

const toAdminOffer = (r: typeof o.$inferSelect, brand: { id: string; name: string }): AdminOffer => ({
  id: r.id,
  brand,
  title: r.title,
  details: r.details,
  terms: r.terms,
  code: r.code,
  link: r.link,
  startsOn: r.startsOn,
  endsOn: r.endsOn,
  audience: r.audience,
  totalLimit: r.totalLimit,
  spendCategory: r.spendCategory,
  claims: r.claimsCount,
  active: r.active,
});

export async function adminOffers(): Promise<AdminOffer[]> {
  const rows = await getDb().select({ offer: o, brand: { id: b.id, name: b.name } }).from(o).innerJoin(b, eq(b.id, o.brandId)).orderBy(desc(o.createdAt), desc(o.id));
  return rows.map((r) => toAdminOffer(r.offer, r.brand));
}

export async function createOffer(input: OfferInput): Promise<AdminOffer> {
  const db = getDb();
  const [brand] = await db.select({ id: b.id, name: b.name }).from(b).where(eq(b.id, input.brandId));
  if (!brand) throw new AppError('validation', 'Choose a brand that exists', 400);
  const [row] = await db
    .insert(o)
    .values({
      id: newId('ofr'),
      brandId: brand.id,
      title: input.title,
      details: input.details ?? '',
      terms: input.terms ?? '',
      code: input.code || null,
      link: input.link || null,
      startsOn: input.startsOn,
      endsOn: input.endsOn,
      audience: input.audience,
      totalLimit: input.totalLimit ?? null,
      spendCategory: input.spendCategory ?? null,
      active: input.active ?? true,
    })
    .returning();
  return toAdminOffer(row!, brand);
}

export async function setOfferActive(id: string, active: boolean): Promise<AdminOffer> {
  const db = getDb();
  const [row] = await db.update(o).set({ active }).where(eq(o.id, id)).returning();
  if (!row) throw notFound('Offer');
  const [brand] = await db.select({ id: b.id, name: b.name }).from(b).where(eq(b.id, row.brandId));
  return toAdminOffer(row, brand!);
}

/** Who an offer may be shown to: everyone signed in, plus residents with a running plan, plus owners. */
async function audiencesFor(user: User): Promise<OfferAudience[]> {
  const audiences: OfferAudience[] = ['everyone'];
  if (user.role === 'owner' || user.role === 'admin') audiences.push('owners');
  const [plan] = await getDb()
    .select({ id: schema.subscriptions.id })
    .from(schema.subscriptions)
    .where(and(eq(schema.subscriptions.userId, user.id), eq(schema.subscriptions.status, 'active')))
    .limit(1);
  if (plan) audiences.push('residents');
  return audiences;
}

/**
 * Offers the person may see: live, in date, meant for them, from an active brand, and not used up (unless theirs).
 * Claiming skips the "used up" filter, so the counter decides and the person hears the offer ran out.
 */
async function visibleOffers(user: User, offerId?: string, hideUsedUp = true, spendCategories?: ExpenseCategory[]) {
  const today = clock.today();
  const audiences = await audiencesFor(user);
  return getDb()
    .select({ offer: o, brand: b, claimedAt: c.claimedAt })
    .from(o)
    .innerJoin(b, eq(b.id, o.brandId))
    .leftJoin(c, and(eq(c.offerId, o.id), eq(c.userId, user.id)))
    .where(
      and(
        offerId ? eq(o.id, offerId) : undefined,
        spendCategories ? inArray(o.spendCategory, spendCategories) : undefined,
        eq(o.active, true),
        eq(b.active, true),
        lte(o.startsOn, today),
        gte(o.endsOn, today),
        inArray(o.audience, audiences),
        hideUsedUp ? or(isNull(o.totalLimit), lt(o.claimsCount, o.totalLimit), sql`${c.claimedAt} is not null`) : undefined,
      ),
    )
    .orderBy(asc(o.endsOn), asc(o.id));
}

const toView = ({ offer, brand, claimedAt }: Awaited<ReturnType<typeof visibleOffers>>[number]): OfferView => ({
  id: offer.id,
  title: offer.title,
  details: offer.details,
  terms: offer.terms,
  endsOn: offer.endsOn,
  link: offer.link,
  brand: { name: brand.name, link: brand.link, logoUrl: photoUrl(brand.logoKey) },
  claimed: claimedAt !== null,
  // The code is shown only to people who claimed it, so claims count what was really given out.
  code: claimedAt !== null ? offer.code : null,
});

export async function myOffers(user: User): Promise<OfferView[]> {
  return (await visibleOffers(user)).map(toView);
}

/** Up to three offers the person may see whose category is among those given, in the order the categories are given. */
export async function offersForSpending(user: User, categories: ExpenseCategory[]): Promise<MatchedOffer[]> {
  if (categories.length === 0) return [];
  const rank = new Map(categories.map((category, i) => [category, i]));
  const matched = await visibleOffers(user, undefined, true, categories);
  return matched
    .sort((x, y) => rank.get(x.offer.spendCategory!)! - rank.get(y.offer.spendCategory!)!)
    .slice(0, 3)
    .map((r) => ({ ...toView(r), category: r.offer.spendCategory! }));
}

/**
 * Records a claim and returns the code. One claim per person (a second returns the same code). The total limit is one
 * conditional counter update in the same transaction, so two people can't both take the last coupon.
 */
export async function claimOffer(user: User, offerId: string): Promise<OfferClaim> {
  const [row] = await visibleOffers(user, offerId, false);
  if (!row) throw notFound('Offer');
  const { offer } = row;
  const answer = { code: offer.code, link: offer.link };
  if (row.claimedAt) return answer;
  await getDb().transaction(async (tx) => {
    const [claimed] = await tx.insert(c).values({ offerId, userId: user.id }).onConflictDoNothing().returning({ offerId: c.offerId });
    // A second tap racing the first: the claim already exists, so nothing more to count.
    if (!claimed) return;
    const [counted] = await tx
      .update(o)
      .set({ claimsCount: sql`${o.claimsCount} + 1` })
      .where(and(eq(o.id, offerId), or(isNull(o.totalLimit), lt(o.claimsCount, o.totalLimit))))
      .returning({ id: o.id });
    if (!counted) throw new AppError('invalid_state', 'This offer has run out', 409);
  });
  return answer;
}
