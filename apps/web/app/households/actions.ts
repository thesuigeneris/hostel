'use server';

import type { ExpenseCategory, ExpenseMerchant, HouseholdKind, LedgerBucket } from '@hostels/shared';
import { num, run, str } from '@/lib/actions';
import { api } from '@/lib/api';

// PRP-15: shared homes. Each action posts back to its page with `?ok=` or `?error=`.

const home = (form: FormData) => `/households/${encodeURIComponent(str(form, 'householdId'))}`;

export async function createHouseholdAction(form: FormData) {
  await run('/households', async () => (await api()).households.create({ name: str(form, 'name'), kind: str(form, 'kind') as HouseholdKind }), {
    to: (h) => `/households/${h.id}?ok=${encodeURIComponent('Created. Invite the people you share with.')}`,
  });
}

export async function answerInviteAction(form: FormData) {
  const memberId = str(form, 'memberId');
  if (str(form, 'answer') === 'accept') {
    await run('/households', async () => (await api()).households.accept(memberId), { to: (h) => `/households/${h.id}` });
  }
  await run('/households', async () => (await api()).households.decline(memberId), { ok: 'Invite declined' });
}

export async function inviteAction(form: FormData) {
  await run(home(form), async () => (await api()).households.invite(str(form, 'householdId'), { phone: str(form, 'phone'), name: str(form, 'name') }), {
    ok: 'Invited. They join once they accept from their own phone.',
  });
}

export async function addExpenseAction(form: FormData) {
  const members = form.getAll('members').map(String);
  await run(
    home(form),
    async () =>
      (await api()).households.addExpense(str(form, 'householdId'), {
        description: str(form, 'description'),
        amount: num(form, 'amount'),
        category: str(form, 'category') as ExpenseCategory,
        spentOn: str(form, 'spentOn'),
        paidBy: str(form, 'paidBy'),
        merchant: (str(form, 'merchant') || null) as ExpenseMerchant | null,
        split: { type: 'equal', members },
      }),
    { ok: 'Expense added' },
  );
}

export async function removeExpenseAction(form: FormData) {
  await run(home(form), async () => (await api()).households.removeExpense(str(form, 'householdId'), str(form, 'expenseId')), { ok: 'Expense removed' });
}

export async function recordPaymentAction(form: FormData) {
  await run(
    home(form),
    async () =>
      (await api()).households.recordPayment(str(form, 'householdId'), {
        from: str(form, 'from'),
        to: str(form, 'to'),
        amount: num(form, 'amount'),
        bucket: str(form, 'bucket') as LedgerBucket,
        paidOn: str(form, 'paidOn'),
        note: str(form, 'note') || undefined,
      }),
    { ok: 'Payment recorded' },
  );
}

export async function setUpiAction(form: FormData) {
  await run(home(form), async () => (await api()).households.setUpi(str(form, 'householdId'), str(form, 'upiId') || null), { ok: 'UPI ID saved' });
}

export async function leaveAction(form: FormData) {
  await run(home(form), async () => (await api()).households.leave(str(form, 'householdId')), { to: '/households?ok=You%20left%20the%20household' });
}
