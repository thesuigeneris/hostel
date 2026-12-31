import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { ADMIN, DEMO_TENANT, signIn } from './helpers';

// PRP-18: no partner is seeded. People see "No offers yet" until an admin adds a signed brand and its offer.

async function noSeriousAxe(page: Page) {
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
}

test('no offers until an admin adds a brand and an offer; a resident then gets the code', async ({ browser }) => {
  const tenant = await signIn(browser, DEMO_TENANT, { next: '/offers' });
  await tenant.goto('/offers');
  await expect(tenant.getByText('No offers yet')).toBeVisible();

  const admin = await signIn(browser, ADMIN, { next: '/admin/offers' });
  await admin.goto('/admin/offers');
  await admin.getByLabel('Brand name').fill('Test Kitchen');
  await admin.getByLabel('Website or app link').fill('https://example.com');
  await admin.getByRole('button', { name: 'Add brand' }).click();
  await expect(admin.getByText('Brand added')).toBeVisible();
  await admin.getByLabel('Title').fill('₹50 off your first order');
  await admin.getByLabel('Coupon code').fill('HOSTELS50');
  await admin.getByLabel('Ends', { exact: true }).fill('2099-12-31');
  await admin.getByRole('button', { name: 'Add offer' }).click();
  await expect(admin.getByText('Offer added')).toBeVisible();
  await expect(admin.getByRole('cell', { name: /^₹50 off your first order/ })).toBeVisible();
  await noSeriousAxe(admin);

  await tenant.goto('/offers');
  await expect(tenant.getByText('HOSTELS50')).toHaveCount(0);
  await tenant.getByRole('button', { name: 'Get the code for Test Kitchen: ₹50 off your first order' }).click();
  await expect(tenant.getByText('HOSTELS50')).toBeVisible();
  await noSeriousAxe(tenant);
});

test('an offer with only a link reads as claimed once taken', async ({ browser }) => {
  const admin = await signIn(browser, ADMIN, { next: '/admin/offers' });
  await admin.goto('/admin/offers');
  await admin.getByLabel('Brand name').fill('Link Only Kitchen');
  await admin.getByLabel('Website or app link').fill('https://example.com');
  await admin.getByRole('button', { name: 'Add brand' }).click();
  await expect(admin.getByText('Brand added')).toBeVisible();
  const offerForm = admin.locator('form').filter({ has: admin.getByRole('button', { name: 'Add offer' }) });
  await offerForm.getByLabel('Brand').selectOption({ label: 'Link Only Kitchen' });
  await admin.getByLabel('Title').fill('Student pricing');
  await admin.getByLabel('Offer link').fill('https://example.com/students');
  await admin.getByLabel('Ends', { exact: true }).fill('2099-12-31');
  await admin.getByRole('button', { name: 'Add offer' }).click();
  await expect(admin.getByText('Offer added')).toBeVisible();

  const tenant = await signIn(browser, DEMO_TENANT, { next: '/offers' });
  await tenant.goto('/offers');
  await tenant.getByRole('button', { name: 'Get the code for Link Only Kitchen: Student pricing' }).click();
  await expect(tenant.getByText('Claimed. Open the brand to use it.')).toBeVisible();
  await expect(tenant.getByText('Claimed. Open Link Only Kitchen to use it.')).toBeVisible();
  await expect(tenant.getByRole('button', { name: 'Get the code for Link Only Kitchen: Student pricing' })).toHaveCount(0);
  await noSeriousAxe(tenant);
});
