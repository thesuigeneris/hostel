import { expect, test } from '@playwright/test';
import { pageErrors } from './helpers';

// The seeker in the app: browse, open a hostel, and be asked to log in before subscribing.

test('a seeker browses hostels, opens a partner hostel, and is asked to log in to subscribe', async ({ page }) => {
  const errors = pageErrors(page);
  // The first result is a verified partner in the seed, so it offers Subscribe.
  const { items } = (await (await fetch(`${process.env.E2E_API_URL}/hostels?limit=1&verified=true`)).json()) as { items: { name: string }[] };
  const hostel = items[0]!;

  await page.goto('/');
  await page.getByRole('link', { name: hostel.name, exact: true }).first().click();
  // The name heads the screen twice: in the navigation bar and on the page.
  await expect(page.getByRole('heading', { name: hostel.name }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible();
  await page.getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.getByRole('heading', { name: 'Log in with your phone' })).toBeVisible();
  expect(errors).toEqual([]);
});
