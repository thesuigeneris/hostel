import { expect, test } from '@playwright/test';
import { logIn, OTP, PHONE, pageErrors } from './helpers';

// PRP-21 in the app: the owner adds an expense and sees it in the month's money out and the profit line.

const API = process.env.E2E_API_URL!;

async function call(path: string, opts: { body?: unknown; token?: string } = {}) {
  const res = await fetch(`${API}${path}`, {
    method: opts.body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return res.json();
}

test('an owner adds an expense in the app and sees it in the month’s profit', async ({ page }) => {
  const errors = pageErrors(page);
  await call('/auth/otp', { body: { phone: PHONE.owner } });
  const { token } = await call('/auth/verify', { body: { phone: PHONE.owner, otp: OTP } });
  const hostels: { id: string; status: string }[] = await call('/owner/hostels', { token });
  let hostelId = '';
  for (const h of hostels.filter((x) => x.status === 'live')) {
    if ((await call(`/owner/hostels/${h.id}`, { token })).plan.effective !== 'free') {
      hostelId = h.id;
      break;
    }
  }

  await logIn(page, PHONE.owner);
  await page.goto(`/owner/hostels/${hostelId}`);
  await page.getByRole('link', { name: /^Expenses and profit/ }).click();
  await page.getByRole('button', { name: 'Staff', exact: true }).click();
  await page.getByLabel('Amount (₹)').fill('8000');
  await page.getByLabel('Note').fill('Warden salary');
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page.getByText('Expense added')).toBeVisible();
  await expect(page.getByText('Staff · ₹8,000')).toBeVisible();
  await expect(page.getByText(/^(Profit|Loss): ₹/)).toBeVisible();
  expect(errors).toEqual([]);
});
