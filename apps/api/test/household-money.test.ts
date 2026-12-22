import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { admin, newTenant } from './fixtures';
import { call, resetDb } from './helpers';

// PRP-25: where money went, budgets and nudges, a price board and group orders. Records only; money never moves here.

beforeEach(async () => {
  await resetDb();
  setClock('2026-12-15T06:00:00Z');
});

afterEach(() => setClock(null));

type Member = { id: string; name: string };

/** Asha's flat with Ravi and Kiran in it, all joined. */
async function flat() {
  const asha = await newTenant('Asha Rao');
  const ravi = await newTenant('Ravi Kumar');
  const kiran = await newTenant('Kiran S');
  const id = (await call('/households', { token: asha.token, body: { name: 'Flat 302', kind: 'flat' } })).body.id as string;
  for (const [p, name] of [[ravi, 'Ravi Kumar'], [kiran, 'Kiran S']] as const) {
    await call(`/households/${id}/members`, { token: asha.token, body: { phone: p.phone, name } });
    const { invites } = (await call('/households', { token: p.token })).body;
    expect((await call(`/households/invites/${invites[0].memberId}/accept`, { token: p.token, method: 'POST' })).status).toBe(200);
  }
  const members = (await call(`/households/${id}`, { token: asha.token })).body.members as Member[];
  const idOf = (name: string) => members.find((x) => x.name === name)!.id;
  return { id, asha, ravi, kiran, m: { asha: idOf('Asha Rao'), ravi: idOf('Ravi Kumar'), kiran: idOf('Kiran S') } };
}

type Flat = Awaited<ReturnType<typeof flat>>;
const everyone = (f: Flat) => [f.m.asha, f.m.ravi, f.m.kiran];
const expense = (f: Flat, body: Record<string, unknown>) =>
  call(`/households/${f.id}/expenses`, { token: f.asha.token, body: { category: 'groceries', spentOn: '2026-12-10', paidBy: f.m.asha, split: { type: 'equal', members: everyone(f) }, ...body } });
const budget = (token: string | undefined, id: string, category: string, body: unknown) => call(`/households/${id}/budgets/${category}`, { token, method: 'PUT', body });
const clearBudget = (token: string, id: string, category: string) => call(`/households/${id}/budgets/${category}`, { token, method: 'DELETE' });
const insights = async (token: string, id: string, month?: string) => (await call(`/households/${id}/insights${month ? `?month=${month}` : ''}`, { token })).body;
const note = (token: string | undefined, id: string, body: Record<string, unknown>) =>
  call(`/households/${id}/prices`, { token, body: { item: 'Dove soap 100g', merchant: 'zepto', price: 62, delivery: 'instant', ...body } });
const board = async (token: string, id: string, q?: string) => (await call(`/households/${id}/prices${q === undefined ? '' : `?q=${encodeURIComponent(q)}`}`, { token })).body;
const openOrder = async (token: string, id: string, body: Record<string, unknown> = {}) =>
  (await call(`/households/${id}/group-orders`, { token, body: { title: 'Sunday groceries', merchant: 'zepto', ...body } })).body.id as string;
const addItem = (token: string, id: string, orderId: string, item: string, amount: number) => call(`/households/${id}/group-orders/${orderId}/items`, { token, body: { item, amount } });
const place = (token: string, id: string, orderId: string, deliveryFee: number) => call(`/households/${id}/group-orders/${orderId}/place`, { token, body: { deliveryFee } });
const expenseCount = async () => (await getDb().select().from(schema.householdExpenses)).length;

describe('where it was bought and budgets', () => {
  test('an expense keeps its shop, or none; an unknown shop is refused; the detail lists it', async () => {
    const f = await flat();
    expect((await expense(f, { description: 'Atta', amount: 300, merchant: 'zepto' })).body).toMatchObject({ merchant: 'zepto', amount: 300 });
    expect((await expense(f, { description: 'Milk', amount: 60 })).body.merchant).toBeNull();
    expect((await expense(f, { description: 'Bread', amount: 40, merchant: null })).body.merchant).toBeNull();
    expect((await expense(f, { description: 'Eggs', amount: 90, merchant: 'dmart' })).status).toBe(400);
    const detail = (await call(`/households/${f.id}`, { token: f.ravi.token })).body;
    expect(detail.expenses.map((x: { description: string; merchant: string | null }) => [x.description, x.merchant])).toEqual([
      ['Bread', null],
      ['Milk', null],
      ['Atta', 'zepto'],
    ]);
  });

  test('any member sets, replaces and clears a budget; bad amounts and kinds are refused; two sets at once leave one row', async () => {
    const f = await flat();
    expect((await budget(f.ravi.token, f.id, 'groceries', { amount: 5000 })).body).toEqual([{ category: 'groceries', amount: 5000 }]);
    expect((await budget(f.kiran.token, f.id, 'groceries', { amount: 6000 })).body).toEqual([{ category: 'groceries', amount: 6000 }]);
    expect((await budget(f.asha.token, f.id, 'food', { amount: 1000 })).body).toEqual([
      { category: 'groceries', amount: 6000 },
      { category: 'food', amount: 1000 },
    ]);
    expect((await clearBudget(f.asha.token, f.id, 'groceries')).body).toEqual([{ category: 'food', amount: 1000 }]);
    // Clearing again changes nothing and answers the same.
    expect((await clearBudget(f.asha.token, f.id, 'groceries')).body).toEqual([{ category: 'food', amount: 1000 }]);
    expect((await budget(f.asha.token, f.id, 'other', { amount: 10_000_000 })).status).toBe(200);
    for (const body of [{ amount: 0 }, { amount: -1 }, { amount: 1.5 }, { amount: 10_000_001 }, { amount: '100' }, { amount: null }, {}]) {
      expect({ body, status: (await budget(f.asha.token, f.id, 'food', body)).status }).toEqual({ body, status: 400 });
    }
    for (const kind of ['travel', 'FOOD', '%20']) {
      expect({ kind, put: (await budget(f.asha.token, f.id, kind, { amount: 100 })).status, del: (await clearBudget(f.asha.token, f.id, kind)).status }).toEqual({ kind, put: 400, del: 400 });
    }
    const both = await Promise.all([budget(f.asha.token, f.id, 'rent', { amount: 100 }), budget(f.ravi.token, f.id, 'rent', { amount: 200 })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    const rows = await getDb().select().from(schema.householdBudgets).where(eq(schema.householdBudgets.category, 'rent'));
    expect(rows).toHaveLength(1);
    expect([100, 200]).toContain(rows[0]!.amount);
  });
});

describe('insights', () => {
  test('categories against last month and the budget, shops with order counts, nudges, and offers that match the spending', async () => {
    const f = await flat();
    const adminToken = await admin();
    const brandId = (await call('/admin/brands', { token: adminToken, body: { name: 'Test Grocer', description: 'Groceries delivered', link: 'https://example.com' } })).body.id;
    const offer = (title: string, spendCategory: string | null) =>
      call('/admin/offers', { token: adminToken, body: { brandId, title, code: 'HOME10', startsOn: '2026-12-01', endsOn: '2026-12-31', audience: 'everyone', spendCategory } });
    expect((await offer('Food deal', 'food')).body.spendCategory).toBe('food');
    await offer('Grocery deal', 'groceries');
    await offer('Rent deal', 'rent');
    await offer('Any deal', null);
    expect((await offer('Travel deal', 'travel')).status).toBe(400);

    await expense(f, { description: 'November groceries', amount: 2000, spentOn: '2026-11-10' });
    for (let i = 0; i < 5; i++) await expense(f, { description: `Blinkit order ${i + 1}`, amount: 600, merchant: 'blinkit' });
    await expense(f, { description: 'Dinner', amount: 900, category: 'food', merchant: 'swiggy' });
    await expense(f, { description: 'Power bill', amount: 1500, category: 'utilities' });
    const mistake = await expense(f, { description: 'Typed wrong', amount: 10_000, merchant: 'blinkit' });
    await call(`/households/${f.id}/expenses/${mistake.body.id}`, { token: f.asha.token, method: 'DELETE' });
    await budget(f.asha.token, f.id, 'groceries', { amount: 3000 });
    await budget(f.asha.token, f.id, 'food', { amount: 1000 });

    const now = await insights(f.kiran.token, f.id);
    expect(now).toMatchObject({ month: '2026-12', total: 5400, lastMonthTotal: 2000 });
    expect(now.categories).toEqual([
      { category: 'groceries', amount: 3000, lastMonth: 2000, budget: 3000 },
      { category: 'utilities', amount: 1500, lastMonth: 0, budget: null },
      { category: 'food', amount: 900, lastMonth: 0, budget: 1000 },
    ]);
    expect(now.merchants).toEqual([
      { merchant: 'blinkit', amount: 3000, orders: 5 },
      { merchant: 'swiggy', amount: 900, orders: 1 },
    ]);
    expect(now.nudges.map((n: { kind: string }) => n.kind)).toEqual(['over_budget', 'near_budget', 'category_up', 'one_shop', 'month_pace']);
    expect(now.nudges.at(-1)).toEqual({ kind: 'month_pace', projected: 11_160, lastMonth: 2000 });
    expect(now.offers.map((o: { title: string; category: string; code: string | null }) => [o.title, o.category, o.code])).toEqual([
      ['Grocery deal', 'groceries', null],
      ['Food deal', 'food', null],
    ]);

    // A past month has no pace; its budgets are the same monthly budgets.
    const past = await insights(f.kiran.token, f.id, '2026-11');
    expect(past).toMatchObject({ month: '2026-11', total: 2000, lastMonthTotal: 0 });
    expect(past.nudges).toEqual([]);
    expect(past.categories).toEqual([
      { category: 'groceries', amount: 2000, lastMonth: 0, budget: 3000 },
      { category: 'food', amount: 0, lastMonth: 0, budget: 1000 },
    ]);
    expect((await call(`/households/${f.id}/insights?month=2026-13`, { token: f.kiran.token })).status).toBe(400);
  });

  test('an empty household has nothing to say', async () => {
    const f = await flat();
    expect(await insights(f.asha.token, f.id)).toEqual({ month: '2026-12', total: 0, lastMonthTotal: 0, categories: [], merchants: [], nudges: [], offers: [] });
  });

  test('at most three matching offers, the soonest ending first; a switched off or ended offer is left out', async () => {
    const f = await flat();
    const adminToken = await admin();
    const brandId = (await call('/admin/brands', { token: adminToken, body: { name: 'Test Grocer', link: 'https://example.com' } })).body.id;
    const offer = async (title: string, endsOn: string) =>
      (await call('/admin/offers', { token: adminToken, body: { brandId, title, code: 'HOME10', startsOn: '2026-12-01', endsOn, audience: 'everyone', spendCategory: 'groceries' } })).body.id as string;
    await offer('Ends last', '2027-01-31');
    await offer('Ends first', '2026-12-20');
    await offer('Ends third', '2026-12-31');
    await offer('Ends second', '2026-12-25');
    await offer('Ended', '2026-12-14');
    const off = await offer('Switched off', '2026-12-16');
    expect((await call(`/admin/offers/${off}`, { token: adminToken, method: 'PATCH', body: { active: false } })).status).toBe(200);
    await expense(f, { description: 'Vegetables', amount: 500 });
    expect((await insights(f.asha.token, f.id)).offers.map((o: { title: string }) => o.title)).toEqual(['Ends first', 'Ends second', 'Ends third']);
  });
});

describe('price board', () => {
  test('members note prices; the latest per shop and speed counts; the board compares them per item, newest first', async () => {
    const f = await flat();
    const first = await note(f.asha.token, f.id, { item: 'Dove Soap 100g', price: 62 });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ merchant: 'zepto', price: 62, delivery: 'instant', notedOn: '2026-12-15', notedBy: f.m.asha });
    await note(f.ravi.token, f.id, { item: 'dove  soap 100G', merchant: 'blinkit', price: 58 });
    await note(f.kiran.token, f.id, { item: 'DOVE SOAP 100G', merchant: 'amazon', price: 48, delivery: 'next_day' });
    await note(f.asha.token, f.id, { item: 'Dove Soap 100g', price: 60 });
    await note(f.ravi.token, f.id, { item: 'Milk 1L', merchant: 'bigbasket', price: 66, delivery: 'same_day' });

    const items = await board(f.kiran.token, f.id);
    expect(items.map((i: { item: string; key: string }) => [i.item, i.key])).toEqual([
      ['Milk 1L', 'milk 1l'],
      ['Dove Soap 100g', 'dove soap 100g'],
    ]);
    const soap = items[1];
    expect(soap.quotes.map((q: { merchant: string; price: number; delivery: string }) => [q.merchant, q.price, q.delivery])).toEqual([
      ['amazon', 48, 'next_day'],
      ['blinkit', 58, 'instant'],
      ['zepto', 60, 'instant'],
    ]);
    expect(soap).toMatchObject({ cheapest: { merchant: 'amazon' }, cheapestNow: { merchant: 'blinkit' }, waitSaving: 10 });
    expect(items[0]).toMatchObject({ cheapestNow: null, waitSaving: 0 });
  });

  test('search ignores case and spacing, treats % and _ as text, and refuses a null character or a long term', async () => {
    const f = await flat();
    await note(f.asha.token, f.id, { item: '100% whole wheat atta' });
    await note(f.asha.token, f.id, { item: 'Atta 5kg' });
    const found = async (q: string) => (await board(f.asha.token, f.id, q)).map((i: { item: string }) => i.item);
    expect(await found('%')).toEqual(['100% whole wheat atta']);
    expect(await found('_')).toEqual([]);
    expect(await found('  ATTA  ')).toEqual(['Atta 5kg', '100% whole wheat atta']);
    expect(await found('whole   wheat')).toEqual(['100% whole wheat atta']);
    expect(await found('   ')).toEqual(['Atta 5kg', '100% whole wheat atta']);
    expect(await found('rice')).toEqual([]);
    expect((await call(`/households/${f.id}/prices?q=atta%00`, { token: f.asha.token })).status).toBe(400);
    expect((await call(`/households/${f.id}/prices?q=${'a'.repeat(81)}`, { token: f.asha.token })).status).toBe(400);
  });

  test('a price is whole rupees from 1 to 10 lakh for a known shop and speed; text must have something in it', async () => {
    const f = await flat();
    expect((await note(f.asha.token, f.id, { price: 1 })).status).toBe(201);
    expect((await note(f.asha.token, f.id, { price: 1_000_000, item: 'x'.repeat(80) })).status).toBe(201);
    for (const body of [{ price: 0 }, { price: 1_000_001 }, { price: 6.5 }, { price: '62' }, { item: '' }, { item: '   ' }, { item: 'x'.repeat(81) }, { item: 'soap\u0000' }, { merchant: 'dmart' }, { delivery: 'drone' }, { item: null }]) {
      expect({ body, status: (await note(f.asha.token, f.id, body)).status }).toEqual({ body, status: 400 });
    }
  });

  test('only the member who noted a price removes it; a price of another household is not found through this one', async () => {
    const f = await flat();
    const other = await newTenant('Other Person');
    const otherHome = (await call('/households', { token: other.token, body: { name: 'Other flat', kind: 'flat' } })).body.id;
    const foreign = (await note(other.token, otherHome, {})).body.id;
    const mine = (await note(f.asha.token, f.id, {})).body.id;
    const remove = (token: string, priceId: string) => call(`/households/${f.id}/prices/${priceId}`, { token, method: 'DELETE' });
    expect((await remove(f.ravi.token, mine)).status).toBe(403);
    expect((await remove(f.asha.token, foreign)).status).toBe(404);
    expect((await remove(f.asha.token, mine)).body).toEqual({ ok: true });
    expect((await remove(f.asha.token, mine)).status).toBe(404);
    expect(await board(f.asha.token, f.id)).toEqual([]);
    expect(await board(other.token, otherHome)).toHaveLength(1);
  });

  test('the board shows the 50 most recently noted items', async () => {
    const f = await flat();
    for (let i = 1; i <= 51; i++) await note(f.asha.token, f.id, { item: `Item ${String(i).padStart(2, '0')}` });
    const items = (await board(f.asha.token, f.id)).map((i: { item: string }) => i.item);
    expect(items).toHaveLength(50);
    expect(items[0]).toBe('Item 51');
    expect(items).not.toContain('Item 01');
  });
});

describe('group orders', () => {
  test('placing makes one expense: each person pays their items plus part of the fee, and who owes whom moves', async () => {
    const f = await flat();
    const order = await openOrder(f.asha.token, f.id);
    expect((await addItem(f.asha.token, f.id, order, 'Atta 5kg', 300)).status).toBe(201);
    await addItem(f.ravi.token, f.id, order, 'Milk', 120);
    await addItem(f.kiran.token, f.id, order, 'Eggs', 90);
    const open = (await addItem(f.ravi.token, f.id, order, 'Bread', 40)).body;
    expect(open).toMatchObject({ status: 'open', total: 550, deliveryFee: 0, deliverySaving: 0, expenseId: null });

    const placed = await place(f.asha.token, f.id, order, 30);
    expect(placed.status).toBe(200);
    expect(placed.body.order).toMatchObject({ status: 'placed', deliveryFee: 30, total: 580, deliverySaving: 60, expenseId: placed.body.expenseId });
    expect(placed.body.order.split).toEqual([
      { memberId: f.m.asha, amount: 310 },
      { memberId: f.m.ravi, amount: 170 },
      { memberId: f.m.kiran, amount: 100 },
    ]);
    const detail = (await call(`/households/${f.id}`, { token: f.ravi.token })).body;
    expect(detail.expenses[0]).toMatchObject({ id: placed.body.expenseId, description: 'Sunday groceries', amount: 580, category: 'groceries', merchant: 'zepto', spentOn: '2026-12-15', paidBy: f.m.asha });
    const owes = Object.fromEntries(detail.balances.expenses.map((b: { memberId: string; amount: number }) => [b.memberId, b.amount]));
    expect(owes).toEqual({ [f.m.asha]: 270, [f.m.ravi]: -170, [f.m.kiran]: -100 });

    const dinner = await openOrder(f.ravi.token, f.id, { title: 'Friday dinner', merchant: 'swiggy' });
    await addItem(f.ravi.token, f.id, dinner, 'Biryani', 250);
    expect((await place(f.ravi.token, f.id, dinner, 0)).body.order).toMatchObject({ total: 250, deliverySaving: 0 });
    expect((await call(`/households/${f.id}`, { token: f.ravi.token })).body.expenses[0]).toMatchObject({ category: 'food', merchant: 'swiggy', paidBy: f.m.ravi });
    const listed = (await call(`/households/${f.id}/group-orders`, { token: f.kiran.token })).body;
    expect(listed.map((o: { title: string; status: string }) => [o.title, o.status])).toEqual([
      ['Friday dinner', 'placed'],
      ['Sunday groceries', 'placed'],
    ]);
  });

  test('only the creator places or cancels; an item goes by its member or the creator; a closed order takes no changes', async () => {
    const f = await flat();
    const order = await openOrder(f.asha.token, f.id);
    const ravis = (await addItem(f.ravi.token, f.id, order, 'Milk', 120)).body.items[0].id;
    const kirans = (await addItem(f.kiran.token, f.id, order, 'Eggs', 90)).body.items[1].id;
    const removeItem = (token: string, itemId: string) => call(`/households/${f.id}/group-orders/${order}/items/${itemId}`, { token, method: 'DELETE' });
    const cancel = (token: string, orderId = order) => call(`/households/${f.id}/group-orders/${orderId}/cancel`, { token, method: 'POST' });

    expect((await place(f.ravi.token, f.id, order, 0)).status).toBe(403);
    expect((await cancel(f.ravi.token)).status).toBe(403);
    expect((await removeItem(f.kiran.token, ravis)).status).toBe(403);
    expect((await removeItem(f.ravi.token, ravis)).body.items.map((i: { item: string }) => i.item)).toEqual(['Eggs']);
    expect((await removeItem(f.asha.token, kirans)).body.items).toEqual([]);
    expect((await removeItem(f.asha.token, kirans)).status).toBe(404);
    expect((await place(f.asha.token, f.id, order, 0)).body).toEqual({ error: 'invalid_state', message: 'Add at least one item first' });

    await addItem(f.ravi.token, f.id, order, 'Milk', 120);
    const placed = await place(f.asha.token, f.id, order, 0);
    const itemId = placed.body.order.items[0].id;
    expect((await addItem(f.ravi.token, f.id, order, 'Late', 10)).status).toBe(409);
    expect((await removeItem(f.ravi.token, itemId)).status).toBe(409);
    expect((await place(f.asha.token, f.id, order, 0)).status).toBe(409);
    expect((await cancel(f.asha.token)).status).toBe(409);

    const other = await openOrder(f.asha.token, f.id);
    expect((await cancel(f.asha.token, other)).body).toMatchObject({ status: 'cancelled' });
    expect((await addItem(f.ravi.token, f.id, other, 'Milk', 120)).status).toBe(409);
    expect((await place(f.asha.token, f.id, other, 0)).status).toBe(409);
  });

  test('boundaries: item amounts, text, fees, and the 101st item', async () => {
    const f = await flat();
    const order = await openOrder(f.asha.token, f.id);
    expect((await addItem(f.asha.token, f.id, order, 'x'.repeat(80), 1)).status).toBe(201);
    expect((await addItem(f.asha.token, f.id, order, 'Big', 50_000)).status).toBe(201);
    for (const [item, amount] of [['Milk', 0], ['Milk', 50_001], ['Milk', 1.5], ['', 10], ['   ', 10], ['x'.repeat(81), 10], ['bad\u0000', 10]] as const) {
      expect({ item, amount, status: (await addItem(f.asha.token, f.id, order, item, amount)).status }).toEqual({ item, amount, status: 400 });
    }
    for (const body of [{ title: '' }, { title: 'x'.repeat(81) }, { merchant: 'dmart' }, { merchant: undefined }]) {
      expect({ body, status: (await call(`/households/${f.id}/group-orders`, { token: f.asha.token, body: { title: 'T', merchant: 'zepto', ...body } })).status }).toEqual({ body, status: 400 });
    }
    for (const fee of [-1, 10_001, 2.5]) expect({ fee, status: (await place(f.asha.token, f.id, order, fee)).status }).toEqual({ fee, status: 400 });
    for (let i = 3; i <= 100; i++) await addItem(f.ravi.token, f.id, order, `Item ${i}`, 10);
    const full = await addItem(f.kiran.token, f.id, order, 'One too many', 10);
    expect(full.status).toBe(409);
    expect(full.body.message).toBe('An order holds at most 100 items');
    const placed = await place(f.asha.token, f.id, order, 10_000);
    expect(placed.body.order).toMatchObject({ total: 1 + 50_000 + 98 * 10 + 10_000, deliveryFee: 10_000 });
    expect(placed.body.order.items).toHaveLength(100);
  });

  test('two places at once make one expense; an item added while placing either lands in the expense or is refused', async () => {
    const f = await flat();
    const order = await openOrder(f.asha.token, f.id);
    await addItem(f.ravi.token, f.id, order, 'Milk', 120);
    const before = await expenseCount();
    const both = await Promise.all([place(f.asha.token, f.id, order, 20), place(f.asha.token, f.id, order, 20)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await expenseCount()).toBe(before + 1);

    const race = await openOrder(f.asha.token, f.id);
    await addItem(f.asha.token, f.id, race, 'Atta', 300);
    const [placed, added] = await Promise.all([place(f.asha.token, f.id, race, 0), addItem(f.kiran.token, f.id, race, 'Eggs', 90)]);
    expect(placed.status).toBe(200);
    expect([201, 409]).toContain(added.status);
    const [row] = await getDb().select().from(schema.householdExpenses).where(eq(schema.householdExpenses.id, placed.body.expenseId));
    const stored = await getDb().select().from(schema.householdGroupOrderItems).where(eq(schema.householdGroupOrderItems.orderId, race));
    expect(row!.amount).toBe(stored.reduce((n, i) => n + i.amount, 0));
    expect(placed.body.order.items).toHaveLength(stored.length);
  });

  test('every route refuses outsiders, a member who left and the signed out, and finds no order of another household', async () => {
    const f = await flat();
    const order = await openOrder(f.asha.token, f.id);
    const item = (await addItem(f.asha.token, f.id, order, 'Milk', 60)).body.items[0].id;
    const price = (await note(f.asha.token, f.id, {})).body.id;
    const other = await newTenant('Other Person');
    const otherHome = (await call('/households', { token: other.token, body: { name: 'Other flat', kind: 'flat' } })).body.id;
    const foreignOrder = await openOrder(other.token, otherHome);
    expect((await call(`/households/${f.id}/leave`, { token: f.kiran.token, method: 'POST' })).status).toBe(200);
    const routes: [string, string, unknown][] = [
      ['PUT', `/households/${f.id}/budgets/food`, { amount: 100 }],
      ['DELETE', `/households/${f.id}/budgets/food`, undefined],
      ['GET', `/households/${f.id}/insights`, undefined],
      ['GET', `/households/${f.id}/prices`, undefined],
      ['POST', `/households/${f.id}/prices`, { item: 'Soap', merchant: 'zepto', price: 10, delivery: 'instant' }],
      ['DELETE', `/households/${f.id}/prices/${price}`, undefined],
      ['GET', `/households/${f.id}/group-orders`, undefined],
      ['POST', `/households/${f.id}/group-orders`, { title: 'T', merchant: 'zepto' }],
      ['POST', `/households/${f.id}/group-orders/${order}/items`, { item: 'Eggs', amount: 10 }],
      ['DELETE', `/households/${f.id}/group-orders/${order}/items/${item}`, undefined],
      ['POST', `/households/${f.id}/group-orders/${order}/place`, { deliveryFee: 0 }],
      ['POST', `/households/${f.id}/group-orders/${order}/cancel`, undefined],
    ];
    for (const [method, path, body] of routes) {
      for (const [who, token, status] of [['outsider', other.token, 404], ['left', f.kiran.token, 404], ['signed out', undefined, 401]] as const) {
        expect({ who, method, path, status: (await call(path, { token, method, body })).status }).toEqual({ who, method, path, status });
      }
    }
    expect((await addItem(f.asha.token, f.id, foreignOrder, 'Eggs', 10)).status).toBe(404);
    expect((await place(f.asha.token, f.id, foreignOrder, 0)).status).toBe(404);
    expect((await call(`/households/${f.id}/group-orders/${order}/items/goi_missing`, { token: f.asha.token, method: 'DELETE' })).status).toBe(404);
    expect((await call('/households/hh_missing/group-orders', { token: f.asha.token })).status).toBe(404);
  });

  test('leaving takes my items out of open orders and cancels the ones I opened; placing refuses an item of someone who left', async () => {
    const f = await flat();
    const ashas = await openOrder(f.asha.token, f.id);
    await addItem(f.asha.token, f.id, ashas, 'Atta', 300);
    await addItem(f.kiran.token, f.id, ashas, 'Eggs', 90);
    const kirans = await openOrder(f.kiran.token, f.id, { title: 'Snacks' });
    expect((await call(`/households/${f.id}/leave`, { token: f.kiran.token, method: 'POST' })).status).toBe(200);
    const listed = (await call(`/households/${f.id}/group-orders`, { token: f.asha.token })).body as { id: string; status: string; items: { item: string }[] }[];
    expect(listed.find((o) => o.id === ashas)!.items.map((i) => i.item)).toEqual(['Atta']);
    expect(listed.find((o) => o.id === kirans)!.status).toBe('cancelled');

    // An item that reached the order after its member left is caught when placing, and nothing is recorded.
    await getDb().insert(schema.householdGroupOrderItems).values({ id: 'goi_lateitem0000001', orderId: ashas, memberId: f.m.kiran, item: 'Late', amount: 10 });
    const before = await expenseCount();
    expect((await place(f.asha.token, f.id, ashas, 0)).status).toBe(409);
    expect(await expenseCount()).toBe(before);
    expect((await call(`/households/${f.id}/group-orders`, { token: f.asha.token })).body.find((o: { id: string }) => o.id === ashas).status).toBe('open');
  });

  test('the list shows the 20 most recently opened orders', async () => {
    const f = await flat();
    for (let i = 1; i <= 21; i++) await openOrder(f.asha.token, f.id, { title: `Order ${String(i).padStart(2, '0')}` });
    const titles = ((await call(`/households/${f.id}/group-orders`, { token: f.ravi.token })).body as { title: string }[]).map((o) => o.title);
    expect(titles).toHaveLength(20);
    expect(titles[0]).toBe('Order 21');
    expect(titles).not.toContain('Order 01');
  });
});

describe('privacy', () => {
  test('my export has the prices I noted and my order items; deleting my account releases my open orders', async () => {
    const f = await flat();
    const ashas = await openOrder(f.asha.token, f.id);
    await addItem(f.kiran.token, f.id, ashas, 'Eggs', 90);
    await note(f.kiran.token, f.id, { item: 'Bread' });
    const kirans = await openOrder(f.kiran.token, f.id, { title: 'Snacks' });
    const exported = (await call('/me/export', { token: f.kiran.token })).body;
    expect(exported.householdPricesNoted.map((p: { item: string }) => p.item)).toEqual(['Bread']);
    expect(exported.householdOrderItems.map((i: { item: string }) => i.item)).toEqual(['Eggs']);

    await call('/auth/otp', { body: { phone: f.kiran.phone } });
    expect((await call('/me/delete', { token: f.kiran.token, body: { confirm: 'DELETE', otp: '123456' } })).body).toEqual({ ok: true });
    const listed = (await call(`/households/${f.id}/group-orders`, { token: f.asha.token })).body as { id: string; status: string; items: unknown[] }[];
    expect(listed.find((o) => o.id === ashas)!.items).toEqual([]);
    expect(listed.find((o) => o.id === kirans)!.status).toBe('cancelled');
    expect((await board(f.asha.token, f.id)).map((i: { item: string }) => i.item)).toEqual(['Bread']);
  });
});
