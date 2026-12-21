import { z } from 'zod';
import { rupees } from './format';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABEL,
  EXPENSE_MERCHANTS,
  type ExpenseCategory,
  type ExpenseMerchant,
  equalShares,
  MERCHANT_LABEL,
  type Share,
} from './household';
import type { OfferView } from './offers';

// PRP-25: household budgets, spending nudges, a price board and group orders. Records only; money never moves here.

export const DELIVERY_SPEEDS = ['instant', 'same_day', 'next_day', 'later'] as const;
export type DeliverySpeed = (typeof DELIVERY_SPEEDS)[number];
export const DELIVERY_LABEL: Record<DeliverySpeed, string> = { instant: 'In minutes', same_day: 'Today', next_day: 'Tomorrow', later: 'In a few days' };

export const GROUP_ORDER_STATUSES = ['open', 'placed', 'cancelled'] as const;
export type GroupOrderStatus = (typeof GROUP_ORDER_STATUSES)[number];
export const GROUP_ORDER_MAX_ITEMS = 100;

/** Nudge thresholds, in whole numbers so the comparisons stay exact. */
export const NUDGE_RULES = {
  nearBudgetPercent: 80,
  categoryUpPercent: 125,
  categoryUpMinimum: 500,
  oneShopAmount: 2000,
  oneShopOrders: 5,
  pacePercent: 120,
  paceFromDay: 7,
} as const;

/** The same item however it is typed: case, repeated spaces and Unicode width are ignored. */
export const itemKey = (item: string) => item.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** Food delivery apps record as food orders; every other shop records as groceries. */
export const groupOrderCategory = (merchant: ExpenseMerchant): ExpenseCategory => (merchant === 'swiggy' || merchant === 'zomato' ? 'food' : 'groceries');

/** Two capital letters for a shop's mark: the first letter of each word, or the first two of a one-word name. */
export function merchantInitials(merchant: ExpenseMerchant): string {
  const words = MERCHANT_LABEL[merchant].split(' ');
  return (words.length > 1 ? words.map((w) => w[0]).join('') : words[0]!.slice(0, 2)).toUpperCase();
}

export type PriceQuote = { id: string; merchant: ExpenseMerchant; price: number; delivery: DeliverySpeed; notedOn: string; notedBy: string };
export type PriceComparison = { quotes: PriceQuote[]; cheapest: PriceQuote; cheapestNow: PriceQuote | null; waitSaving: number };
export type PriceBoardItem = PriceComparison & { item: string; key: string };

const speedRank = (d: DeliverySpeed) => DELIVERY_SPEEDS.indexOf(d);

/** Quotes cheapest first, faster first on a tie; the saving is what waiting beats the cheapest quote in minutes by. */
export function comparePrices(quotes: PriceQuote[]): PriceComparison | null {
  if (quotes.length === 0) return null;
  const sorted = [...quotes].sort(
    (a, b) => a.price - b.price || speedRank(a.delivery) - speedRank(b.delivery) || a.merchant.localeCompare(b.merchant) || a.id.localeCompare(b.id),
  );
  const cheapest = sorted[0]!;
  const cheapestNow = sorted.find((q) => q.delivery === 'instant') ?? null;
  return { quotes: sorted, cheapest, cheapestNow, waitSaving: cheapestNow ? cheapestNow.price - cheapest.price : 0 };
}

export type GroupOrderItem = { id: string; memberId: string; item: string; amount: number };
export type GroupOrder = {
  id: string;
  title: string;
  merchant: ExpenseMerchant;
  status: GroupOrderStatus;
  deliveryFee: number;
  createdBy: string;
  expenseId: string | null;
  createdAt: string;
  placedAt: string | null;
  items: GroupOrderItem[];
  total: number;
  /** Each person's items plus an equal share of the delivery fee; adds up to the total. */
  split: Share[];
  /** The fee the others would each have paid ordering alone with the same fee. */
  deliverySaving: number;
};

/** Each person's items plus an equal share of the fee, people in the order they first added an item. */
export function groupOrderSplit(items: { memberId: string; amount: number }[], deliveryFee: number): Share[] {
  const totals = new Map<string, number>();
  for (const i of items) totals.set(i.memberId, (totals.get(i.memberId) ?? 0) + i.amount);
  const members = [...totals.keys()];
  if (deliveryFee > 0 && members.length > 0) for (const s of equalShares(deliveryFee, members)) totals.set(s.memberId, totals.get(s.memberId)! + s.amount);
  return members.map((memberId) => ({ memberId, amount: totals.get(memberId)! }));
}

export const deliverySaving = (people: number, deliveryFee: number) => (people > 1 ? deliveryFee * (people - 1) : 0);

export type HouseholdBudget = { category: ExpenseCategory; amount: number };
export type CategorySpend = { category: ExpenseCategory; amount: number; lastMonth: number; budget: number | null };
export type MerchantSpend = { merchant: ExpenseMerchant; amount: number; orders: number };
export type Nudge =
  | { kind: 'over_budget'; category: ExpenseCategory; spent: number; budget: number }
  | { kind: 'near_budget'; category: ExpenseCategory; spent: number; budget: number }
  | { kind: 'category_up'; category: ExpenseCategory; spent: number; lastMonth: number }
  | { kind: 'one_shop'; merchant: ExpenseMerchant; spent: number; orders: number }
  | { kind: 'month_pace'; projected: number; lastMonth: number };
export type MatchedOffer = OfferView & { category: ExpenseCategory };
export type HouseholdInsights = {
  month: string;
  total: number;
  lastMonthTotal: number;
  /** Every category with spending this month or last, or a budget; largest spend first. */
  categories: CategorySpend[];
  merchants: MerchantSpend[];
  nudges: Nudge[];
  offers: MatchedOffer[];
};

export type NudgeInput = {
  categories: CategorySpend[];
  merchants: MerchantSpend[];
  total: number;
  lastMonthTotal: number;
  /** Today's day of the month when the month is the current one; null for a past month. */
  day: number | null;
  daysInMonth: number;
};

export type BudgetStatus = 'over' | 'near' | 'within';

/** Where a month's spend stands against its budget, by the rule the nudges use. */
export function budgetStatus(amount: number, budget: number): BudgetStatus {
  if (amount >= budget) return 'over';
  return amount * 100 >= budget * NUDGE_RULES.nearBudgetPercent ? 'near' : 'within';
}

/** Nudges from a month's own records: budgets first, then rises, then one shop, then the month's pace. */
export function householdNudges(input: NudgeInput): Nudge[] {
  const r = NUDGE_RULES;
  const bySpend = [...input.categories].sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));
  const over: Nudge[] = [];
  const near: Nudge[] = [];
  for (const c of bySpend) {
    if (c.budget === null) continue;
    const status = budgetStatus(c.amount, c.budget);
    if (status === 'over') over.push({ kind: 'over_budget', category: c.category, spent: c.amount, budget: c.budget });
    else if (status === 'near') near.push({ kind: 'near_budget', category: c.category, spent: c.amount, budget: c.budget });
  }
  const out: Nudge[] = [...over, ...near];
  for (const c of bySpend) {
    if (c.lastMonth > 0 && c.amount * 100 >= c.lastMonth * r.categoryUpPercent && c.amount - c.lastMonth >= r.categoryUpMinimum) {
      out.push({ kind: 'category_up', category: c.category, spent: c.amount, lastMonth: c.lastMonth });
    }
  }
  const shops = [...input.merchants].sort((a, b) => b.amount - a.amount || a.merchant.localeCompare(b.merchant));
  for (const m of shops) {
    if (m.amount >= r.oneShopAmount && m.orders >= r.oneShopOrders) out.push({ kind: 'one_shop', merchant: m.merchant, spent: m.amount, orders: m.orders });
  }
  if (input.day !== null && input.day >= r.paceFromDay && input.lastMonthTotal > 0) {
    const projected = Math.round((input.total * input.daysInMonth) / input.day);
    if (projected * 100 > input.lastMonthTotal * r.pacePercent) out.push({ kind: 'month_pace', projected, lastMonth: input.lastMonthTotal });
  }
  return out;
}

/** One sentence per nudge, the same on the website and in the app. */
export function nudgeText(n: Nudge): string {
  switch (n.kind) {
    case 'over_budget':
      return `${EXPENSE_CATEGORY_LABEL[n.category]} is at ${rupees(n.spent)}, over its ${rupees(n.budget)} budget.`;
    case 'near_budget':
      return `${EXPENSE_CATEGORY_LABEL[n.category]} is at ${rupees(n.spent)} of its ${rupees(n.budget)} budget.`;
    case 'category_up':
      return `${EXPENSE_CATEGORY_LABEL[n.category]} is up from ${rupees(n.lastMonth)} last month to ${rupees(n.spent)}.`;
    case 'one_shop':
      return `${n.orders} orders on ${MERCHANT_LABEL[n.merchant]} came to ${rupees(n.spent)}. A group order puts them in one delivery.`;
    case 'month_pace':
      return `At this pace the month ends near ${rupees(n.projected)}, against ${rupees(n.lastMonth)} last month.`;
  }
}

const itemText = z.string().trim().min(1).max(80);

export const budgetInputSchema = z.object({ category: z.enum(EXPENSE_CATEGORIES), amount: z.number().int().min(1).max(10_000_000).nullable() });
export const priceInputSchema = z.object({
  item: itemText,
  merchant: z.enum(EXPENSE_MERCHANTS),
  price: z.number().int().min(1, 'Enter a price above zero').max(1_000_000),
  delivery: z.enum(DELIVERY_SPEEDS),
});
export const priceSearchSchema = z.object({
  q: z
    .string()
    .trim()
    .max(80)
    .refine((v) => !v.includes('\u0000'), 'Must not contain a null character')
    .optional(),
});
export const groupOrderCreateSchema = z.object({ title: z.string().trim().min(1).max(80), merchant: z.enum(EXPENSE_MERCHANTS) });
export const groupOrderItemSchema = z.object({ item: itemText, amount: z.number().int().min(1, 'Enter an amount above zero').max(50_000) });
export const groupOrderPlaceSchema = z.object({ deliveryFee: z.number().int().min(0).max(10_000) });

export type BudgetInput = z.input<typeof budgetInputSchema>;
export type PriceInput = z.input<typeof priceInputSchema>;
export type GroupOrderCreateInput = z.input<typeof groupOrderCreateSchema>;
export type GroupOrderItemInput = z.input<typeof groupOrderItemSchema>;
export type GroupOrderPlaced = { order: GroupOrder; expenseId: string };
