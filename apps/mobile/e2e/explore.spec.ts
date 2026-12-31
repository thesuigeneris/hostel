import { expect, type Page, test } from '@playwright/test';
import { logIn, OTP, pageErrors } from './helpers';

// Explore and the hostel page in the app: paging, links into Explore, suggestions, and refreshes.

const API = process.env.E2E_API_URL!;
type Summary = { id: string; slug: string; name: string };

async function call(path: string, opts: { body?: unknown; token?: string; method?: string } = {}) {
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) throw new Error(`${path} ${res.status} ${await res.text()}`);
  return res.json();
}

async function token(phone: string, name?: string): Promise<string> {
  await call('/auth/otp', { body: { phone } });
  return (await call('/auth/verify', { body: { phone, otp: OTP, name } })).token;
}

const search = (query: string): Promise<{ items: Summary[]; total: number }> => call(`/hostels?${query}`);
const countText = (n: number) => `${n} hostel${n === 1 ? '' : 's'}`;

/** Leaves the hostel page for the login screen and comes back, so the page loads its data again on focus. */
async function leaveAndReturn(page: Page) {
  await page.getByRole('button', { name: /^(Subscribe|Log in to request a visit)$/ }).click();
  await expect(page.getByRole('heading', { name: 'Log in with your phone' })).toBeVisible();
  await page.goBack();
}

test('Show more waits while changed filters load, adds pages of the search on screen only, and works on the map', async ({ page }) => {
  const errors = pageErrors(page);
  const all = await search('limit=20');
  const food = await search('food=true&limit=10');
  const noFood = all.items.find((h) => !food.items.some((f) => f.id === h.id))!;
  const sent: string[] = [];
  // Five to a page instead of twenty, so the twelve seeded hostels take several pages; the Food search answers late.
  await page.route((url) => url.pathname === '/hostels', async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('limit') === '20') url.searchParams.set('limit', '5');
    sent.push(url.search);
    if (url.searchParams.get('food') === 'true' && !url.searchParams.has('page')) await new Promise((r) => setTimeout(r, 1500));
    await route.continue({ url: url.toString() });
  });

  await page.goto('/');
  await expect(page.getByText(countText(all.total), { exact: true })).toBeVisible();
  const more = page.getByRole('button', { name: /^Show more/ });
  await expect(more).toHaveText(`Show more (${all.total - 5} left)`);
  await page.getByRole('button', { name: 'Food', exact: true }).click();
  await expect(more).toHaveCount(0);
  await expect(page.getByText(countText(food.total), { exact: true })).toBeVisible();
  await expect(more).toHaveText(`Show more (${food.total - 5} left)`);
  await more.click();
  await expect(more).toHaveText(`Show more (${food.total - 10} left)`);
  for (const h of food.items) await expect(page.getByRole('link', { name: h.name, exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: noFood.name, exact: true })).toHaveCount(0);
  expect(sent.filter((s) => s.includes('page=2'))).toEqual([expect.stringContaining('food=true')]);

  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page.getByText(`The map shows 10 of ${food.total} hostels.`)).toBeVisible();
  await more.click();
  await expect(more).toHaveCount(0);
  await expect(page.getByText(/^The map shows/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a link that opens Explore with a filter applies it each time it is followed', async ({ page }) => {
  const errors = pageErrors(page);
  const phone = '9123450001';
  await token(phone, 'Kiran Rao');
  const verified = (await search('verified=true&limit=1')).total;
  const all = (await search('limit=1')).total;
  await logIn(page, phone);
  await page.goto('/stay');
  const chip = page.getByRole('button', { name: 'Verified, no advance' });
  expect(verified).toBeLessThan(all);
  for (const round of [1, 2]) {
    await page.getByRole('button', { name: 'Browse verified hostels' }).click();
    await expect(page.getByText(countText(verified), { exact: true }), `round ${round}`).toBeVisible();
    await chip.click();
    await expect(page.getByText(countText(all), { exact: true })).toBeVisible();
    await page.getByRole('tab', { name: /My Stay/ }).click();
  }
  expect(errors).toEqual([]);
});

test('tapping a suggestion applies its area, and tapping a hostel suggestion opens it', async ({ page }) => {
  const errors = pageErrors(page);
  const area = (await call('/suggest?q=Madha')).items.find((s: { kind: string }) => s.kind === 'area');
  const hostel = (await call('/suggest?q=CityNest')).items.find((s: { kind: string }) => s.kind === 'hostel');
  const inArea = (await search(`area=${encodeURIComponent(area.label)}&limit=1`)).total;
  await page.goto('/');
  const box = page.getByLabel('Search');
  await box.fill('Madha');
  await page.getByRole('button', { name: new RegExp(`^${area.label}, `) }).click();
  await expect(page.getByText(`${countText(inArea)} in ${area.label}`, { exact: true })).toBeVisible();
  await expect(box).toHaveValue('');
  await box.fill('CityNest');
  await page.getByRole('button', { name: new RegExp(`^${hostel.label}, `) }).click();
  await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible();
  await expect(page.getByRole('heading', { name: hostel.label }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('More reviews pages until a short page, through repeated reviews, and starts again after the page reloads', async ({ page }) => {
  const errors = pageErrors(page);
  const slug = 'citynest-madhapur';
  const [template] = await call(`/hostels/${slug}/reviews`);
  const review = (n: number) => ({ ...template, id: `rev_page${String(n).padStart(4, '0')}`, body: `Review number ${n}`, ownerReply: null });
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => review(from + i));
  // The second page repeats five reviews of the first, as happens when a review is added between requests.
  const pages: Record<number, unknown[]> = { 1: range(1, 20), 2: range(16, 35), 3: range(36, 38) };
  const asked: number[] = [];
  await page.route((url) => url.pathname === `/hostels/${slug}/reviews`, async (route) => {
    const n = Number(new URL(route.request().url()).searchParams.get('page') ?? '1');
    asked.push(n);
    await route.fulfill({ json: pages[n] ?? [] });
  });

  await page.goto(`/hostel/${slug}`);
  const more = page.getByRole('button', { name: 'More reviews' });
  const bodies = page.getByText(/^Review number \d+$/);
  await expect(page.getByText('Review number 20', { exact: true })).toBeVisible();
  await more.click();
  await expect(page.getByText('Review number 35', { exact: true })).toBeVisible();
  await expect(more).toBeVisible();
  await more.click();
  await expect(page.getByText('Review number 38', { exact: true })).toBeVisible();
  await expect(more).toHaveCount(0);
  await expect(bodies).toHaveCount(38);
  expect(asked).toEqual([1, 2, 3]);

  await leaveAndReturn(page);
  await expect(bodies).toHaveCount(20);
  await more.click();
  await expect(bodies).toHaveCount(35);
  expect(asked.slice(3)).toEqual([1, 2]);
  expect(errors).toEqual([]);
});

test('a failed reload of the hostel page says so and keeps the page; the photo counter stays within fewer photos', async ({ page }) => {
  const errors = pageErrors(page);
  const slug = 'sai-krupa-hostel-ameerpet';
  const owner = await token('9000000005');
  const hostel = (await call('/owner/hostels', { token: owner })).find((h: { slug: string }) => h.slug === slug);
  const photos: { id: string }[] = (await call(`/owner/hostels/${hostel.id}`, { token: owner })).photos;
  expect(photos.length).toBe(3);
  let failNext = false;
  await page.route((url) => url.pathname === `/hostels/${slug}`, async (route) => {
    if (!failNext) return route.continue();
    failNext = false;
    await route.abort('failed');
  });

  await page.goto(`/hostel/${slug}`);
  await expect(page.getByText('1 / 3', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /, photo 3 of 3$/ }).scrollIntoViewIfNeeded();
  await expect(page.getByText('3 / 3', { exact: true })).toBeVisible();

  failNext = true;
  await leaveAndReturn(page);
  await expect(page.getByText("Can't reach the server. Check your connection.")).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible();

  for (const p of photos.slice(1)) await call(`/owner/hostels/${hostel.id}/photos/${p.id}`, { token: owner, method: 'DELETE' });
  await leaveAndReturn(page);
  await expect(page.getByText('1 / 1', { exact: true })).toBeVisible();
  await expect(page.getByText("Can't reach the server. Check your connection.")).toHaveCount(0);
  expect(errors).toEqual([]);
});
