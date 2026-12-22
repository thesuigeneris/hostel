'use server';

import type { DeliverySpeed, ExpenseCategory, ExpenseMerchant } from '@hostels/shared';
import { num, run, str } from '@/lib/actions';
import { api } from '@/lib/api';

// PRP-25: budgets, prices and group orders. Each action posts back to its page with `?ok=` or `?error=`.

const page = (form: FormData, tab: 'insights' | 'prices' | 'orders') => `/households/${encodeURIComponent(str(form, 'householdId'))}/${tab}`;

export async function setBudgetAction(form: FormData) {
  // Clearing is its own button: a typed value that is not a number must be refused, never read as "clear".
  const clear = str(form, 'clear') === '1';
  const typed = Number(str(form, 'amount'));
  const id = str(form, 'householdId');
  const category = str(form, 'category') as ExpenseCategory;
  await run(
    page(form, 'insights'),
    async () => {
      const households = (await api()).households;
      return clear ? households.removeBudget(id, category) : households.setBudget(id, category, { amount: Number.isFinite(typed) ? typed : 0 });
    },
    { ok: clear ? 'Budget cleared' : 'Budget saved' },
  );
}

export async function notePriceAction(form: FormData) {
  await run(
    page(form, 'prices'),
    async () =>
      (await api()).households.notePrice(str(form, 'householdId'), {
        item: str(form, 'item'),
        merchant: str(form, 'merchant') as ExpenseMerchant,
        price: num(form, 'price'),
        delivery: str(form, 'delivery') as DeliverySpeed,
      }),
    { ok: 'Price noted' },
  );
}

export async function removePriceAction(form: FormData) {
  await run(page(form, 'prices'), async () => (await api()).households.removePrice(str(form, 'householdId'), str(form, 'priceId')), { ok: 'Price removed' });
}

export async function openOrderAction(form: FormData) {
  await run(
    page(form, 'orders'),
    async () => (await api()).households.openGroupOrder(str(form, 'householdId'), { title: str(form, 'title'), merchant: str(form, 'merchant') as ExpenseMerchant }),
    { ok: 'Order started. Everyone can add their items now.' },
  );
}

export async function addOrderItemAction(form: FormData) {
  await run(
    page(form, 'orders'),
    async () => (await api()).households.addOrderItem(str(form, 'householdId'), str(form, 'orderId'), { item: str(form, 'item'), amount: num(form, 'amount') }),
    { ok: 'Item added' },
  );
}

export async function removeOrderItemAction(form: FormData) {
  await run(page(form, 'orders'), async () => (await api()).households.removeOrderItem(str(form, 'householdId'), str(form, 'orderId'), str(form, 'itemId')), {
    ok: 'Item removed',
  });
}

export async function placeOrderAction(form: FormData) {
  await run(page(form, 'orders'), async () => (await api()).households.placeGroupOrder(str(form, 'householdId'), str(form, 'orderId'), num(form, 'deliveryFee')), {
    ok: 'Order recorded and split. It shows in who owes whom.',
  });
}

export async function cancelOrderAction(form: FormData) {
  await run(page(form, 'orders'), async () => (await api()).households.cancelGroupOrder(str(form, 'householdId'), str(form, 'orderId')), { ok: 'Order cancelled' });
}
