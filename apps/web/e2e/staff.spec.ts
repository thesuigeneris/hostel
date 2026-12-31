import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

// PRP-13: a field rep's console. Listings, partner checklists and re-checks; never fees, money or moderation.

const STAFF = '9000000006';

test('staff see only their sections, with no fees, revenue or partner decisions', async ({ browser }) => {
  const page = await signIn(browser, STAFF, { next: '/admin' });
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Admin' })).toBeVisible();

  const nav = page.getByRole('navigation', { name: 'Admin' });
  await expect(nav.getByRole('link')).toHaveText(['Overview', 'Listings', 'Recently changed', 'Partners', 'Flats and rooms']);
  await expect(page.getByText('Listings to review', { exact: true })).toBeVisible();
  for (const hidden of ['Our revenue', 'Refunds due', 'Flagged reviews', 'Run jobs now']) await expect(page.getByText(hidden)).toHaveCount(0);

  await page.goto('/admin/partners');
  await expect(page.getByRole('heading', { name: 'Partners', exact: true })).toBeVisible();
  for (const hidden of ['Verify', 'Decline']) await expect(page.getByRole('button', { name: hidden, exact: true })).toHaveCount(0);
  await expect(page.getByText('Platform fee')).toHaveCount(0);
  await expect(page.getByLabel(/fee/i)).toHaveCount(0);

  // Flats: reps review and visit; reports stay with admins.
  await page.goto('/admin/flats');
  await expect(page.getByRole('heading', { name: 'Flats and rooms', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Reports', exact: true })).toHaveCount(0);

  for (const path of ['/admin', '/admin/partners', '/admin/listings', '/admin/changes', '/admin/flats']) {
    await page.goto(path);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${path}: ${v.id}`)).toEqual([]);
  }
});

test('admin-only pages send staff back to their overview', async ({ browser }) => {
  const page = await signIn(browser, STAFF, { next: '/admin' });
  for (const path of ['/admin/billing', '/admin/payouts', '/admin/issues', '/admin/moderation', '/admin/food', '/admin/offers', '/admin/roommates', '/admin/audit']) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/admin$/);
  }
});
