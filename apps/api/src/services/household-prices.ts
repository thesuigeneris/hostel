import { comparePrices, itemKey, newId, type PriceBoardItem, type PriceInput, type PriceQuote, type User } from '@hostels/shared';
import { and, desc, eq, inArray, like, max } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { forbidden, notFound } from '../lib/errors';
import { activeMember } from './household-access';
import { escapeLike } from './search';

// PRP-25: prices members saw at shops, compared per item. Typed by people; nothing is fetched from a shop.

const pr = schema.householdPrices;
const BOARD_ITEMS = 50;

const toQuote = (r: typeof pr.$inferSelect): PriceQuote => ({ id: r.id, merchant: r.merchant, price: r.price, delivery: r.delivery, notedOn: r.notedOn, notedBy: r.notedBy });

export async function notePrice(user: User, householdId: string, input: PriceInput): Promise<PriceQuote> {
  const me = await activeMember(user, householdId);
  const [row] = await getDb()
    .insert(pr)
    .values({ id: newId('hpr'), householdId, item: input.item, itemKey: itemKey(input.item), merchant: input.merchant, price: input.price, delivery: input.delivery, notedBy: me.id, notedOn: clock.today() })
    .returning();
  return toQuote(row!);
}

/** The 50 most recently noted items, each with the latest price per shop and speed, compared. */
export async function priceBoard(user: User, householdId: string, q?: string): Promise<PriceBoardItem[]> {
  await activeMember(user, householdId);
  const db = getDb();
  const term = q ? itemKey(q) : '';
  const scope = and(eq(pr.householdId, householdId), term ? like(pr.itemKey, `%${escapeLike(term)}%`) : undefined);
  const recent = await db
    .select({ key: pr.itemKey, last: max(pr.createdAt) })
    .from(pr)
    .where(scope)
    .groupBy(pr.itemKey)
    .orderBy(desc(max(pr.createdAt)), pr.itemKey)
    .limit(BOARD_ITEMS);
  if (recent.length === 0) return [];
  const latest = await db
    .selectDistinctOn([pr.itemKey, pr.merchant, pr.delivery])
    .from(pr)
    .where(and(eq(pr.householdId, householdId), inArray(pr.itemKey, recent.map((r) => r.key))))
    .orderBy(pr.itemKey, pr.merchant, pr.delivery, desc(pr.createdAt), desc(pr.id));
  const byKey = new Map<string, (typeof latest)[number][]>(recent.map((r) => [r.key, []]));
  for (const row of latest) byKey.get(row.itemKey)!.push(row);
  return recent.map(({ key }) => {
    const rows = byKey.get(key)!;
    // The item reads as it was last typed.
    const newest = rows.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
    return { item: newest.item, key, ...comparePrices(rows.map(toQuote))! };
  });
}

/** Only whoever noted a price removes it. */
export async function removePrice(user: User, householdId: string, priceId: string) {
  const me = await activeMember(user, householdId);
  const db = getDb();
  const [done] = await db
    .delete(pr)
    .where(and(eq(pr.id, priceId), eq(pr.householdId, householdId), eq(pr.notedBy, me.id)))
    .returning({ id: pr.id });
  if (done) return { ok: true as const };
  const [row] = await db.select({ id: pr.id }).from(pr).where(and(eq(pr.id, priceId), eq(pr.householdId, householdId)));
  if (!row) throw notFound('Price');
  throw forbidden('Only the member who noted a price can remove it');
}
