import {
  type BudgetInput,
  budgetInputSchema,
  type DeliverySpeed,
  type ExpenseCategory,
  type ExpenseMerchant,
  type GroupOrderCreateInput,
  type GroupOrderItemInput,
  groupOrderCreateSchema,
  groupOrderItemSchema,
  groupOrderPlaceSchema,
  type PriceInput,
  priceInputSchema,
} from '@hostels/shared';

// PRP-25: household money forms, checked with the schemas the API uses so mistakes show before sending.

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

const FIELD_LABEL: Record<string, string> = { amount: 'Amount', item: 'Item', price: 'Price', deliveryFee: 'Delivery fee', title: 'What for' };

function firstIssue(issues: readonly { path: readonly PropertyKey[]; message: string }[]): string {
  const i = issues[0];
  if (!i) return 'Check the form';
  const label = FIELD_LABEL[String(i.path[0])];
  return label ? `${label}: ${i.message}` : i.message;
}

const notWhole = (label: string): Checked<never> => ({ ok: false, error: `${label}: enter a whole number of rupees` });

/** A typed amount in whole rupees, or null when the text is not digits alone. */
export function parseRupees(v: string): number | null {
  const t = v.trim();
  return /^\d+$/.test(t) ? Number(t) : null;
}

export function checkBudget(category: ExpenseCategory, amount: string): Checked<BudgetInput> {
  const n = parseRupees(amount);
  if (n === null) return notWhole('Amount');
  const r = budgetInputSchema.safeParse({ category, amount: n });
  return r.success ? { ok: true, value: r.data } : { ok: false, error: firstIssue(r.error.issues) };
}

export function checkPrice(d: { item: string; merchant: ExpenseMerchant; price: string; delivery: DeliverySpeed }): Checked<PriceInput> {
  const price = parseRupees(d.price);
  if (price === null) return notWhole('Price');
  const r = priceInputSchema.safeParse({ item: d.item, merchant: d.merchant, price, delivery: d.delivery });
  return r.success ? { ok: true, value: r.data } : { ok: false, error: firstIssue(r.error.issues) };
}

export function checkOrderStart(title: string, merchant: ExpenseMerchant): Checked<GroupOrderCreateInput> {
  const r = groupOrderCreateSchema.safeParse({ title, merchant });
  return r.success ? { ok: true, value: r.data } : { ok: false, error: firstIssue(r.error.issues) };
}

export function checkOrderItem(item: string, amount: string): Checked<GroupOrderItemInput> {
  const n = parseRupees(amount);
  if (n === null) return notWhole('Amount');
  const r = groupOrderItemSchema.safeParse({ item, amount: n });
  return r.success ? { ok: true, value: r.data } : { ok: false, error: firstIssue(r.error.issues) };
}

/** The delivery fee for placing an order; an empty field means no fee. */
export function checkDeliveryFee(fee: string): Checked<number> {
  const n = fee.trim() === '' ? 0 : parseRupees(fee);
  if (n === null) return notWhole('Delivery fee');
  const r = groupOrderPlaceSchema.safeParse({ deliveryFee: n });
  return r.success ? { ok: true, value: r.data.deliveryFee } : { ok: false, error: firstIssue(r.error.issues) };
}
