import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { DEMO_OWNER, DEMO_TENANT, signIn } from './helpers';

// PRP-14: a receipt for every paid bill: printable, honest about test payments, and only for its payer.

test('a resident opens a receipt from their bills; it is printable, marks test money, and stays private', async ({ browser }) => {
  const page = await signIn(browser, DEMO_TENANT, { next: '/account' });
  await page.goto('/account');
  await page.getByRole('link', { name: /^Receipt for / }).first().click();

  await expect(page.getByRole('heading', { name: 'Payment receipt' })).toBeVisible();
  await expect(page.getByText('Paid through Hostels. Not a tax invoice.')).toBeVisible();
  // The demo's bills were paid in simulated mode, so the receipt says no money changed hands.
  await expect(page.getByText(/^Not a real payment/)).toBeVisible();
  // The seeded address already ends with the city, so the city is named once.
  await expect(page.getByText('Sunrise Residency, Plot 21, Telecom Nagar, Gachibowli, Hyderabad', { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Rent' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Total paid' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

  // Someone else opening the same address finds nothing there.
  const owner = await signIn(browser, DEMO_OWNER);
  const res = await owner.goto(page.url());
  expect(res?.status()).toBe(404);
});
