import { expect, test } from '@playwright/test';
import { logIn, PHONE, pageErrors } from './helpers';

// The console in the app: admins see everything; staff (field reps) see work queues only (PRP-13).

test('an admin sees every console section, and fees on partners', async ({ page }) => {
  const errors = pageErrors(page);
  await logIn(page, PHONE.admin);
  await page.goto('/admin');
  for (const name of ['Listings to review', 'Flagged reviews', 'Refunds due']) await expect(page.getByRole('button', { name })).toBeVisible();
  await page.getByRole('button', { name: 'Run jobs now' }).click();
  await expect(page.getByText(/^Jobs ran\./)).toBeVisible();

  // The run just made is in the audit log, found by its action; a search that matches nothing says so.
  await page.getByText('Audit log', { exact: true }).click();
  await page.getByRole('button', { name: 'Filter by action' }).click();
  await page.getByRole('button', { name: 'Jobs Run' }).click();
  await expect(page.getByText('Jobs Run', { exact: true }).first()).toBeVisible();
  await page.getByRole('textbox', { name: 'Search' }).fill('no-such-entry-anywhere');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText('Nothing logged yet')).toBeVisible();

  // No test payment is real money, so generating last month says there is nothing to pay out.
  await page.goto('/admin/payouts');
  await page.getByRole('button', { name: /^Generate for / }).click();
  await expect(page.getByText(/^Nothing to pay out for \w{3} \d{4}: no bills were paid through live Razorpay that month\.$/)).toBeVisible();

  await page.goto('/admin/partners');
  await expect(page.getByRole('heading', { name: 'Verified partners' })).toBeVisible();
  await expect(page.getByLabel('Fee %').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('staff see work queues only: no fees, money, moderation or partner decisions', async ({ page }) => {
  const errors = pageErrors(page);
  await logIn(page, PHONE.staff);
  await page.goto('/admin');
  await expect(page.getByRole('button', { name: 'Listings to review' })).toBeVisible();
  for (const name of ['Flagged reviews', 'Refunds due', 'Overdue bills', 'Run jobs now']) await expect(page.getByRole('button', { name })).toHaveCount(0);
  for (const section of ['Payouts', 'Moderation', 'Food partners', 'Subscriptions and bills', 'Audit log']) await expect(page.getByText(section, { exact: true })).toHaveCount(0);

  await page.goto('/admin/partners');
  await expect(page.getByRole('heading', { name: 'Verified partners' })).toBeVisible();
  await expect(page.getByLabel(/fee/i)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Verify partner' })).toHaveCount(0);

  // A screen they can't use says so, even if they type its address.
  await page.goto('/admin/payouts');
  await expect(page.getByText('Admins only')).toBeVisible();
  await page.goto('/admin/audit');
  await expect(page.getByText('Admins only')).toBeVisible();

  await page.goto('/profile');
  await expect(page.getByRole('button', { name: 'Admin console' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Owner dashboard' })).toHaveCount(0);
  expect(errors).toEqual([]);
});
