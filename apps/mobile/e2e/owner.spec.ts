import { expect, test } from '@playwright/test';
import { logIn, PHONE, pageErrors } from './helpers';

// The owner in the app: their hostels, and the screens to run one.

test('an owner sees their hostels and opens one to manage it', async ({ page }) => {
  const errors = pageErrors(page);
  await logIn(page, PHONE.owner);
  await page.goto('/owner');
  await expect(page.getByRole('link', { name: 'Payouts' })).toBeVisible();
  const manage = page.getByRole('link', { name: /^Manage / }).first();
  await expect(manage).toBeVisible();
  await manage.click();
  await expect(page.getByRole('button', { name: 'View public page' })).toBeVisible();
  expect(errors).toEqual([]);
});
