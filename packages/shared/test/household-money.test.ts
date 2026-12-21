import { describe, expect, test } from 'bun:test';
import {
  budgetInputSchema,
  budgetStatus,
  type CategorySpend,
  comparePrices,
  deliverySaving,
  groupOrderCategory,
  groupOrderItemSchema,
  groupOrderPlaceSchema,
  groupOrderSplit,
  householdNudges,
  itemKey,
  merchantInitials,
  type NudgeInput,
  nudgeText,
  type PriceQuote,
  priceInputSchema,
  priceSearchSchema,
} from '../src/household-money';
import { EXPENSE_MERCHANTS } from '../src/household';

// PRP-25: price comparison, group order splits and spending nudges, all pure.

/** A small, repeatable random source, so a failing case can be replayed. */
function random(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s % n;
  };
}

const quote = (id: string, merchant: PriceQuote['merchant'], price: number, delivery: PriceQuote['delivery']): PriceQuote => ({
  id,
  merchant,
  price,
  delivery,
  notedOn: '2026-12-21',
  notedBy: 'mem_a',
});

describe('comparing prices', () => {
  test('the cheapest overall, the cheapest in minutes, and what waiting saves', () => {
    const c = comparePrices([quote('1', 'zepto', 62, 'instant'), quote('2', 'amazon', 48, 'next_day'), quote('3', 'blinkit', 58, 'instant')])!;
    expect(c.cheapest.merchant).toBe('amazon');
    expect(c.cheapestNow?.merchant).toBe('blinkit');
    expect(c.waitSaving).toBe(10);
    expect(c.quotes.map((q) => q.id)).toEqual(['2', '3', '1']);
  });

  test('a tie on price goes to the faster delivery, then the shop name', () => {
    const c = comparePrices([quote('1', 'amazon', 50, 'next_day'), quote('2', 'zepto', 50, 'instant'), quote('3', 'blinkit', 50, 'instant')])!;
    expect(c.quotes.map((q) => q.merchant)).toEqual(['blinkit', 'zepto', 'amazon']);
    expect(c.waitSaving).toBe(0);
  });

  test('no quote in minutes means nothing to compare against; one quote and no quotes', () => {
    const slow = comparePrices([quote('1', 'amazon', 40, 'next_day'), quote('2', 'bigbasket', 45, 'same_day')])!;
    expect(slow.cheapestNow).toBeNull();
    expect(slow.waitSaving).toBe(0);
    expect(comparePrices([quote('1', 'zepto', 30, 'instant')])).toMatchObject({ waitSaving: 0, cheapest: { id: '1' }, cheapestNow: { id: '1' } });
    expect(comparePrices([])).toBeNull();
  });

  test('the same item matches however it is typed', () => {
    expect(itemKey('  Dove   Soap 100G ')).toBe('dove soap 100g');
    expect(itemKey('ＤＯＶＥ soap')).toBe('dove soap');
    expect(itemKey('Dove\tsoap\n')).toBe('dove soap');
  });
});

describe('splitting a group order', () => {
  test('each person pays their items plus an equal share of the fee, first adders taking the odd rupee', () => {
    const items = [
      { memberId: 'a', amount: 120 },
      { memberId: 'b', amount: 80 },
      { memberId: 'a', amount: 30 },
      { memberId: 'c', amount: 200 },
    ];
    expect(groupOrderSplit(items, 40)).toEqual([
      { memberId: 'a', amount: 164 },
      { memberId: 'b', amount: 93 },
      { memberId: 'c', amount: 213 },
    ]);
    expect(groupOrderSplit(items, 0)).toEqual([
      { memberId: 'a', amount: 150 },
      { memberId: 'b', amount: 80 },
      { memberId: 'c', amount: 200 },
    ]);
    expect(groupOrderSplit([], 40)).toEqual([]);
  });

  test('property: for any items and fee, the shares add up to the items plus the fee, one share per person', () => {
    const next = random(25);
    for (let run = 0; run < 500; run++) {
      const people = ['a', 'b', 'c', 'd', 'e'].slice(0, 1 + next(5));
      const items = Array.from({ length: 1 + next(12) }, () => ({ memberId: people[next(people.length)]!, amount: 1 + next(50_000) }));
      const fee = next(10_001);
      const split = groupOrderSplit(items, fee);
      expect(split.reduce((n, s) => n + s.amount, 0)).toBe(items.reduce((n, i) => n + i.amount, 0) + fee);
      expect(new Set(split.map((s) => s.memberId)).size).toBe(split.length);
      expect(split.every((s) => Number.isInteger(s.amount) && s.amount > 0)).toBe(true);
    }
  });

  test('the delivery saving and the category the order records under', () => {
    expect(deliverySaving(3, 40)).toBe(80);
    expect(deliverySaving(1, 40)).toBe(0);
    expect(deliverySaving(0, 40)).toBe(0);
    expect(groupOrderCategory('swiggy')).toBe('food');
    expect(groupOrderCategory('zomato')).toBe('food');
    expect(groupOrderCategory('zepto')).toBe('groceries');
    expect(groupOrderCategory('local_shop')).toBe('groceries');
  });

  test("a shop's mark is two capital letters from its name", () => {
    expect(merchantInitials('zepto')).toBe('ZE');
    expect(merchantInitials('local_shop')).toBe('LS');
    expect(merchantInitials('other')).toBe('OS');
    expect(EXPENSE_MERCHANTS.every((m) => /^[A-Z]{2}$/.test(merchantInitials(m)))).toBe(true);
  });
});

describe('spending nudges', () => {
  const groceries = (amount: number, lastMonth: number, budget: number | null): CategorySpend => ({ category: 'groceries', amount, lastMonth, budget });
  const base: NudgeInput = { categories: [], merchants: [], total: 0, lastMonthTotal: 0, day: null, daysInMonth: 31 };
  const kinds = (input: Partial<NudgeInput>) => householdNudges({ ...base, ...input }).map((n) => n.kind);

  test('a budget: over at 100%, near from 80% up to just below it, nothing at 79%', () => {
    expect(kinds({ categories: [groceries(5000, 0, 5000)] })).toEqual(['over_budget']);
    expect(kinds({ categories: [groceries(4999, 0, 5000)] })).toEqual(['near_budget']);
    expect(kinds({ categories: [groceries(4000, 0, 5000)] })).toEqual(['near_budget']);
    expect(kinds({ categories: [groceries(3999, 0, 5000)] })).toEqual([]);
    expect(kinds({ categories: [groceries(3999, 0, null)] })).toEqual([]);
  });

  test('the budget status a bar shows follows the same thresholds as the nudges', () => {
    expect([5001, 5000, 4999, 4000, 3999, 0].map((n) => budgetStatus(n, 5000))).toEqual(['over', 'over', 'near', 'near', 'within', 'within']);
    expect(budgetStatus(1, 1)).toBe('over');
    expect(budgetStatus(0, 1)).toBe('within');
  });

  test('a rise: at least 125% of last month and at least ₹500 more; nothing without a last month', () => {
    expect(kinds({ categories: [groceries(2500, 2000, null)] })).toEqual(['category_up']);
    expect(kinds({ categories: [groceries(2499, 2000, null)] })).toEqual([]);
    expect(kinds({ categories: [groceries(1250, 1000, null)] })).toEqual([]);
    expect(kinds({ categories: [groceries(1500, 1000, null)] })).toEqual(['category_up']);
    expect(kinds({ categories: [groceries(9000, 0, null)] })).toEqual([]);
  });

  test('one shop: at least ₹2,000 in at least 5 orders', () => {
    expect(kinds({ merchants: [{ merchant: 'zepto', amount: 2000, orders: 5 }] })).toEqual(['one_shop']);
    expect(kinds({ merchants: [{ merchant: 'zepto', amount: 1999, orders: 9 }] })).toEqual([]);
    expect(kinds({ merchants: [{ merchant: 'zepto', amount: 9000, orders: 4 }] })).toEqual([]);
  });

  test('the month pace: from day 7 of the current month, when the projection beats last month by more than 20%', () => {
    // Day 10 of 30 with ₹4,100 spent projects ₹12,300 against ₹10,000 last month.
    expect(kinds({ total: 4100, lastMonthTotal: 10_000, day: 10, daysInMonth: 30 })).toEqual(['month_pace']);
    expect(kinds({ total: 4000, lastMonthTotal: 10_000, day: 10, daysInMonth: 30 })).toEqual([]);
    expect(kinds({ total: 4100, lastMonthTotal: 10_000, day: 6, daysInMonth: 30 })).toEqual([]);
    expect(kinds({ total: 4100, lastMonthTotal: 10_000, day: null, daysInMonth: 30 })).toEqual([]);
    expect(kinds({ total: 4100, lastMonthTotal: 0, day: 10, daysInMonth: 30 })).toEqual([]);
  });

  test('order: budgets over, then near, then rises, then shops, then pace; each nudge reads as one sentence', () => {
    const nudges = householdNudges({
      categories: [groceries(6000, 4000, 5000), { category: 'food', amount: 900, lastMonth: 0, budget: 1000 }],
      merchants: [{ merchant: 'blinkit', amount: 3000, orders: 6 }],
      total: 6900,
      lastMonthTotal: 4000,
      day: 15,
      daysInMonth: 31,
    });
    expect(nudges.map((n) => n.kind)).toEqual(['over_budget', 'near_budget', 'category_up', 'one_shop', 'month_pace']);
    expect(nudges.map(nudgeText)).toEqual([
      'Groceries is at ₹6,000, over its ₹5,000 budget.',
      'Food orders is at ₹900 of its ₹1,000 budget.',
      'Groceries is up from ₹4,000 last month to ₹6,000.',
      '6 orders on Blinkit came to ₹3,000. A group order puts them in one delivery.',
      'At this pace the month ends near ₹14,260, against ₹4,000 last month.',
    ]);
  });
});

describe('the contract', () => {
  test('prices, items, fees and budgets are whole rupees within their limits; a search term has no null character', () => {
    const price = { item: 'Dove soap', merchant: 'zepto', price: 62, delivery: 'instant' };
    expect(priceInputSchema.safeParse(price).success).toBe(true);
    for (const bad of [{ price: 0 }, { price: 1_000_001 }, { price: 6.5 }, { item: '   ' }, { item: 'x'.repeat(81) }, { merchant: 'dmart' }, { delivery: 'drone' }]) {
      expect({ bad, ok: priceInputSchema.safeParse({ ...price, ...bad }).success }).toEqual({ bad, ok: false });
    }
    expect(priceInputSchema.safeParse({ ...price, item: 'x'.repeat(80), price: 1_000_000 }).success).toBe(true);
    expect(groupOrderItemSchema.safeParse({ item: 'Milk', amount: 50_000 }).success).toBe(true);
    expect(groupOrderItemSchema.safeParse({ item: 'Milk', amount: 50_001 }).success).toBe(false);
    expect(groupOrderPlaceSchema.safeParse({ deliveryFee: 0 }).success).toBe(true);
    expect(groupOrderPlaceSchema.safeParse({ deliveryFee: 10_001 }).success).toBe(false);
    expect(groupOrderPlaceSchema.safeParse({ deliveryFee: -1 }).success).toBe(false);
    expect(budgetInputSchema.safeParse({ category: 'groceries', amount: null }).success).toBe(true);
    expect(budgetInputSchema.safeParse({ category: 'groceries', amount: 0 }).success).toBe(false);
    expect(budgetInputSchema.safeParse({ category: 'groceries' }).success).toBe(false);
    expect(budgetInputSchema.safeParse({ category: 'travel', amount: 100 }).success).toBe(false);
    expect(priceSearchSchema.safeParse({ q: 'soap\u0000' }).success).toBe(false);
    expect(priceSearchSchema.safeParse({}).success).toBe(true);
  });
});
