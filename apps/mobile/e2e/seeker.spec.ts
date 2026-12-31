import { expect, test } from '@playwright/test';
import { pageErrors } from './helpers';

// The seeker in the app: browse, open a hostel, and be asked to log in before subscribing.

test('a seeker browses hostels, opens a partner hostel, and is asked to log in to subscribe', async ({ page }) => {
  const errors = pageErrors(page);
  // The first result is a verified partner in the seed, so it offers Subscribe.
  const { items } = (await (await fetch(`${process.env.E2E_API_URL}/hostels?limit=1&verified=true`)).json()) as { items: { name: string; slug: string }[] };
  const hostel = items[0]!;
  const views: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/view')) views.push(new URL(r.url()).pathname);
  });

  await page.goto('/');
  await page.getByRole('link', { name: hostel.name, exact: true }).first().click();
  // The name heads the screen twice: in the navigation bar and on the page.
  await expect(page.getByRole('heading', { name: hostel.name }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible();
  // Opening the page counts one view for the owner's insights, as the website does.
  await expect.poll(() => views).toEqual([`/hostels/${hostel.slug}/view`]);
  await page.getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.getByRole('heading', { name: 'Log in with your phone' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible();
  // Coming back to the page reloads its data but does not count a second view.
  expect(views).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('each hostel opened counts its own view, and a refused view leaves the page as it was', async ({ page }) => {
  const errors = pageErrors(page);
  const api = new URL(process.env.E2E_API_URL!);
  const { items } = (await (await fetch(`${api.href.replace(/\/$/, '')}/hostels?limit=2`)).json()) as { items: { name: string; slug: string }[] };
  const [first, second] = items as [{ name: string; slug: string }, { name: string; slug: string }];
  const views: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/view')) views.push(new URL(r.url()).pathname);
  });
  await page.route((url) => url.origin === api.origin && url.pathname === `/hostels/${second.slug}/view`, (route) =>
    route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'rate_limited', message: 'Too many page views in a short time. Please try again in a minute.' }) }),
  );

  await page.goto('/');
  await page.getByRole('link', { name: first.name, exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible();
  await expect.poll(() => views).toEqual([`/hostels/${first.slug}/view`]);
  await page.goBack();
  await page.getByRole('link', { name: second.name, exact: true }).first().click();
  await expect(page.getByRole('heading', { name: second.name }).first()).toBeVisible();
  await expect.poll(() => views).toEqual([`/hostels/${first.slug}/view`, `/hostels/${second.slug}/view`]);
  await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible();
  await expect(page.getByText('Too many page views', { exact: false })).toHaveCount(0);
  expect(errors).toEqual([]);
});
