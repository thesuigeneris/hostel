import {
  deliverySaving,
  GROUP_ORDER_MAX_ITEMS,
  type GroupOrder,
  type GroupOrderCreateInput,
  type GroupOrderItemInput,
  type GroupOrderPlaced,
  groupOrderCategory,
  groupOrderSplit,
  newId,
  type User,
} from '@hostels/shared';
import { and, asc, count, desc, eq, inArray } from 'drizzle-orm';
import { getDb, schema, type Tx } from '../db';
import { clock } from '../lib/clock';
import { AppError, forbidden, notFound } from '../lib/errors';
import { activeMember } from './household-access';

// PRP-25: one order put together by a household and split into one expense. The order is placed in the shop's own app.

const go = schema.householdGroupOrders;
const gi = schema.householdGroupOrderItems;
const m = schema.householdMembers;
const RECENT_ORDERS = 20;

type OrderRow = typeof go.$inferSelect;
type ItemRow = typeof gi.$inferSelect;

const notOpen = () => new AppError('invalid_state', 'This order is no longer open', 409);

function toOrder(row: OrderRow, items: ItemRow[]): GroupOrder {
  const split = groupOrderSplit(items, row.deliveryFee);
  return {
    id: row.id,
    title: row.title,
    merchant: row.merchant,
    status: row.status,
    deliveryFee: row.deliveryFee,
    createdBy: row.createdBy,
    expenseId: row.expenseId,
    createdAt: row.createdAt.toISOString(),
    placedAt: row.placedAt?.toISOString() ?? null,
    items: items.map((i) => ({ id: i.id, memberId: i.memberId, item: i.item, amount: i.amount })),
    total: split.reduce((n, s) => n + s.amount, 0),
    split,
    deliverySaving: deliverySaving(split.length, row.deliveryFee),
  };
}

const itemsOf = (tx: Tx, orderIds: string[]) => tx.select().from(gi).where(inArray(gi.orderId, orderIds)).orderBy(asc(gi.createdAt), asc(gi.id));

/** The order row, locked until the transaction ends, so item changes and placing happen one at a time. */
async function lockedOrder(tx: Tx, householdId: string, orderId: string): Promise<OrderRow> {
  const [row] = await tx.select().from(go).where(and(eq(go.id, orderId), eq(go.householdId, householdId))).for('update');
  if (!row) throw notFound('Order');
  return row;
}

export async function groupOrders(user: User, householdId: string): Promise<GroupOrder[]> {
  await activeMember(user, householdId);
  const db = getDb();
  const rows = await db.select().from(go).where(eq(go.householdId, householdId)).orderBy(desc(go.createdAt), desc(go.id)).limit(RECENT_ORDERS);
  const byOrder = new Map<string, ItemRow[]>(rows.map((r) => [r.id, []]));
  if (rows.length) for (const i of await itemsOf(db, rows.map((r) => r.id))) byOrder.get(i.orderId)!.push(i);
  return rows.map((r) => toOrder(r, byOrder.get(r.id)!));
}

export async function openGroupOrder(user: User, householdId: string, input: GroupOrderCreateInput): Promise<GroupOrder> {
  const me = await activeMember(user, householdId);
  const [row] = await getDb().insert(go).values({ id: newId('gor'), householdId, title: input.title, merchant: input.merchant, createdBy: me.id }).returning();
  return toOrder(row!, []);
}

/** Adds the caller's own item to an open order, up to the order's item limit. */
export async function addOrderItem(user: User, householdId: string, orderId: string, input: GroupOrderItemInput): Promise<GroupOrder> {
  const me = await activeMember(user, householdId);
  return getDb().transaction(async (tx) => {
    const order = await lockedOrder(tx, householdId, orderId);
    if (order.status !== 'open') throw notOpen();
    const [held] = await tx.select({ n: count() }).from(gi).where(eq(gi.orderId, orderId));
    if (held!.n >= GROUP_ORDER_MAX_ITEMS) throw new AppError('invalid_state', `An order holds at most ${GROUP_ORDER_MAX_ITEMS} items`, 409);
    await tx.insert(gi).values({ id: newId('goi'), orderId, memberId: me.id, item: input.item, amount: input.amount });
    return toOrder(order, await itemsOf(tx, [orderId]));
  });
}

/** Removes an item from an open order: the item's own member or the order's creator may. */
export async function removeOrderItem(user: User, householdId: string, orderId: string, itemId: string): Promise<GroupOrder> {
  const me = await activeMember(user, householdId);
  return getDb().transaction(async (tx) => {
    const order = await lockedOrder(tx, householdId, orderId);
    const [item] = await tx.select().from(gi).where(and(eq(gi.id, itemId), eq(gi.orderId, orderId)));
    if (!item) throw notFound('Item');
    if (item.memberId !== me.id && order.createdBy !== me.id) throw forbidden('Only the member who added an item, or who opened the order, can remove it');
    if (order.status !== 'open') throw notOpen();
    await tx.delete(gi).where(eq(gi.id, itemId));
    return toOrder(order, await itemsOf(tx, [orderId]));
  });
}

/** Places the order: one household expense paid by the creator, each person's share their items plus part of the fee. */
export async function placeGroupOrder(user: User, householdId: string, orderId: string, deliveryFee: number): Promise<GroupOrderPlaced> {
  const me = await activeMember(user, householdId);
  return getDb().transaction(async (tx) => {
    // Member rows are held before the order row, the same order leaving uses, so nobody leaves mid-placement.
    const members = await tx.select({ id: m.id }).from(m).where(and(eq(m.householdId, householdId), eq(m.status, 'active'))).for('share');
    const active = new Set(members.map((r) => r.id));
    const order = await lockedOrder(tx, householdId, orderId);
    if (order.createdBy !== me.id) throw forbidden('Only the member who opened the order can place it');
    if (order.status !== 'open') throw notOpen();
    const items = await itemsOf(tx, [orderId]);
    if (items.length === 0) throw new AppError('invalid_state', 'Add at least one item first', 409);
    if (items.some((i) => !active.has(i.memberId))) throw new AppError('invalid_state', 'Someone in this order has left the household; remove their items first', 409);
    const shares = groupOrderSplit(items, deliveryFee);
    const expenseId = newId('exp');
    await tx.insert(schema.householdExpenses).values({
      id: expenseId,
      householdId,
      description: order.title,
      amount: shares.reduce((n, s) => n + s.amount, 0),
      category: groupOrderCategory(order.merchant),
      merchant: order.merchant,
      spentOn: clock.today(),
      paidBy: me.id,
      addedBy: me.id,
    });
    await tx.insert(schema.householdExpenseShares).values(shares.map((s) => ({ expenseId, memberId: s.memberId, amount: s.amount })));
    const [placed] = await tx
      .update(go)
      .set({ status: 'placed', deliveryFee, expenseId, placedAt: clock.now() })
      .where(and(eq(go.id, orderId), eq(go.status, 'open')))
      .returning();
    return { order: toOrder(placed!, items), expenseId };
  });
}

export async function cancelGroupOrder(user: User, householdId: string, orderId: string): Promise<GroupOrder> {
  const me = await activeMember(user, householdId);
  return getDb().transaction(async (tx) => {
    const order = await lockedOrder(tx, householdId, orderId);
    if (order.createdBy !== me.id) throw forbidden('Only the member who opened the order can cancel it');
    if (order.status !== 'open') throw notOpen();
    const [cancelled] = await tx.update(go).set({ status: 'cancelled' }).where(eq(go.id, orderId)).returning();
    return toOrder(cancelled!, await itemsOf(tx, [orderId]));
  });
}

/** For members leaving: their items leave open orders, and the open orders they opened are cancelled. */
export async function releaseOpenOrders(tx: Tx, members: { id: string; householdId: string }[]) {
  if (members.length === 0) return;
  const memberIds = members.map((x) => x.id);
  // Scoped to the members' households, so both statements read through the household index.
  const open = and(inArray(go.householdId, [...new Set(members.map((x) => x.householdId))]), eq(go.status, 'open'));
  await tx.delete(gi).where(and(inArray(gi.memberId, memberIds), inArray(gi.orderId, tx.select({ id: go.id }).from(go).where(open))));
  await tx.update(go).set({ status: 'cancelled' }).where(and(open, inArray(go.createdBy, memberIds)));
}
