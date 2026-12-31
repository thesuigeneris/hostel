import { expect, type Page, test } from '@playwright/test';
import { logIn, OTP, PHONE, pageErrors, requestsTo } from './helpers';

// Owner workspace screens: results that land while other work is in flight, shares that were closed, and errors on every view.

const API = process.env.E2E_API_URL!;
/** Matches only calls to the API, since several app pages share a path with the API route they load. */
const onApi = (url: URL) => url.origin === new URL(API).origin;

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

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const hostelIdOf = async (slug: string): Promise<string> => (await call(`/hostels/${slug}`)).id;
const OFFLINE = "Can't reach the server. Check your connection.";
const SHARED = 'Invite link made. It works once, for 7 days.';

/** Replaces the browser share sheet with one the test answers: closed by the person, or sent. */
async function stubShare(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { shareCalls: number; shareCancel: boolean };
    w.shareCalls = 0;
    w.shareCancel = true;
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: () => {
        w.shareCalls += 1;
        return w.shareCancel ? Promise.reject(new DOMException('Share canceled', 'AbortError')) : Promise.resolve();
      },
    });
  });
}

const shareCalls = (page: Page) => page.evaluate(() => (window as unknown as { shareCalls: number }).shareCalls);
const sendShares = (page: Page) => page.evaluate(() => { (window as unknown as { shareCancel: boolean }).shareCancel = false; });

/** Taps a share control twice: closing the sheet shows nothing, sending it shows the notice. */
async function checkShare(page: Page, control: string, linkPath: RegExp) {
  const links = requestsTo(page, 'POST', linkPath);
  await page.getByRole('button', { name: control }).click();
  await expect.poll(() => shareCalls(page)).toBe(1);
  await expect.poll(() => links.length).toBe(1);
  await pause(300);
  await expect(page.getByText(SHARED)).toHaveCount(0);
  await sendShares(page);
  await page.getByRole('button', { name: control }).click();
  await expect(page.getByText(SHARED)).toBeVisible();
  expect(await shareCalls(page)).toBe(2);
}

test('a reply saved while older reviews load keeps both the reply and the older page', async ({ page }) => {
  const errors = pageErrors(page);
  const owner = await token(PHONE.owner);
  const hostelId = await hostelIdOf('habitat-hitech-hitech-city');
  const [real] = await call(`/owner/hostels/${hostelId}/reviews`, { token: owner });
  expect(real.ownerReply).toBeNull();
  const fake = (n: number) => ({ ...real, id: `rev_fake${String(n).padStart(12, '0')}`, author: `Resident ${n}`, ownerReply: 'Thank you for the kind words.', ownerRepliedAt: real.createdAt });
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  await page.route((url) => onApi(url) && url.pathname === `/owner/hostels/${hostelId}/reviews`, async (route) => {
    const pageNo = Number(new URL(route.request().url()).searchParams.get('page') ?? '1');
    if (pageNo === 1) return route.fulfill({ json: [real, ...Array.from({ length: 19 }, (_, i) => fake(i + 1))] });
    await held;
    await route.fulfill({ json: [fake(21), fake(22), fake(23)] });
  });
  await logIn(page, PHONE.owner);
  await page.goto(`/owner/hostels/${hostelId}/reviews`);
  await expect(page.getByText('Resident 19', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Show older reviews' }).click();
  const reply = 'Thank you, the wifi on your floor is fixed now.';
  await page.getByLabel('Your public reply').fill(reply);
  await page.getByRole('button', { name: 'Reply', exact: true }).click();
  await expect(page.getByText('Reply posted')).toBeVisible();
  release();

  await expect(page.getByText('Resident 23', { exact: true })).toBeVisible();
  await expect(page.getByText(reply, { exact: true })).toBeVisible();
  await expect(page.getByLabel('Your public reply')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show older reviews' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('an owner moving an issue someone else just moved sees why, and where it stands now', async ({ page }) => {
  const errors = pageErrors(page);
  const hostelId = await hostelIdOf('sunrise-residency-gachibowli');
  const issue = await call(`/hostels/${hostelId}/issues`, { token: await token('9000000102'), body: { category: 'maintenance', title: 'Window latch loose in room 210', description: '' } });
  await logIn(page, PHONE.owner);
  await page.goto(`/owner/issue/${issue.id}`);
  const acknowledge = page.getByRole('button', { name: 'Acknowledge' });
  await expect(acknowledge).toBeVisible();

  await call(`/issues/${issue.id}/updates`, { token: await token(PHONE.owner), body: { status: 'acknowledged', from: 'open' } });
  const updates = requestsTo(page, 'POST', /^\/issues\/[^/]+\/updates$/);
  await acknowledge.click();
  await expect(page.getByText('This issue just changed. Refresh to see the latest.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start work' })).toBeVisible();
  await expect(acknowledge).toHaveCount(0);
  expect(updates).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('team invite shares: a closed share sheet shows nothing, a sent one says so; role chips wait for a change', async ({ page }) => {
  const errors = pageErrors(page);
  await stubShare(page);
  const owner = await token(PHONE.owner);
  const hostelId = await hostelIdOf('sunrise-residency-gachibowli');
  const member = await call(`/owner/hostels/${hostelId}/team`, { token: owner, body: { phone: '9123450011', name: 'Kiran Rao', role: 'warden' } });
  try {
    await logIn(page, PHONE.owner);
    await page.goto(`/owner/hostels/${hostelId}/team`);
    await expect(page.getByText('Kiran Rao', { exact: true })).toBeVisible();
    await checkShare(page, 'Share an invite link with Kiran Rao', /\/team\/[^/]+\/invite-link$/);

    const changes = requestsTo(page, 'PATCH', /\/team\/[^/]+$/);
    await page.route((url) => onApi(url) && url.pathname === `/owner/hostels/${hostelId}/team/${member.id}`, async (route) => {
      if (route.request().method() === 'PATCH') await pause(1500);
      await route.continue();
    });
    const manager = page.getByRole('button', { name: 'Manager', exact: true }).last();
    const warden = page.getByRole('button', { name: 'Warden', exact: true }).last();
    await manager.click();
    await expect(warden).toHaveAttribute('aria-disabled', 'true');
    await warden.click({ force: true });
    await expect(page.getByText('Role changed')).toBeVisible();
    await expect(warden).not.toHaveAttribute('aria-disabled', 'true');
    expect(changes).toHaveLength(1);
  } finally {
    await call(`/owner/hostels/${hostelId}/team/${member.id}`, { token: owner, method: 'DELETE' });
  }
  expect(errors).toEqual([]);
});

test('resident invite shares: a closed share sheet shows nothing, a sent one says so', async ({ page }) => {
  const errors = pageErrors(page);
  await stubShare(page);
  const owner = await token(PHONE.owner);
  const hostelId = await hostelIdOf('sunrise-residency-gachibowli');
  await call(`/owner/hostels/${hostelId}/residents`, { token: owner, body: { phone: '9123450012', name: 'Ravi Teja', monthlyRent: 8000, startDate: today() } });
  await logIn(page, PHONE.owner);
  await page.goto(`/owner/hostels/${hostelId}/residents`);
  await checkShare(page, 'Share an invite link with Ravi Teja', /\/residents\/[^/]+\/invite-link$/);
  expect(errors).toEqual([]);
});

test('a reply sent on one community post keeps the draft typed on another meanwhile', async ({ page }) => {
  const errors = pageErrors(page);
  const owner = await token(PHONE.owner);
  const hostelId = await hostelIdOf('sunrise-residency-gachibowli');
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  await page.route((url) => onApi(url) && /^\/posts\/[^/]+\/comments$/.test(url.pathname), async (route) => {
    if (route.request().method() === 'POST') await held;
    await route.continue();
  });
  await logIn(page, PHONE.owner);
  await page.goto(`/owner/hostels/${hostelId}/community`);
  await page.getByRole('tab', { name: 'Community board' }).click();
  const fields = page.getByRole('textbox', { name: 'Reply', exact: true });
  await expect(fields).toHaveCount(3);
  await fields.nth(0).fill('Water will be back by 6 pm.');
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && /\/posts\/[^/]+\/comments$/.test(new URL(r.url()).pathname));
  await page.getByRole('button', { name: 'Reply', exact: true }).nth(0).click();
  await fields.nth(1).fill('The plumber visits on Friday.');
  release();
  const comment = await (await sent).json();

  await expect(fields.nth(0)).toHaveValue('');
  await expect(page.getByText(/^Hostel Water will be back by 6 pm\. just now$/)).toBeVisible();
  await expect(fields.nth(1)).toHaveValue('The plumber visits on Friday.');
  await call(`/comments/${comment.id}`, { token: owner, method: 'DELETE' });
  expect(errors).toEqual([]);
});

test('the kitchen shows loading for another day, never the previous day under the new date', async ({ page }) => {
  const errors = pageErrors(page);
  const hostelId = await hostelIdOf('sunrise-residency-gachibowli');
  let first: string | null = null;
  await page.route((url) => onApi(url) && url.pathname === `/owner/hostels/${hostelId}/headcount`, async (route) => {
    const date = new URL(route.request().url()).searchParams.get('date') ?? '';
    first ??= date;
    const total = date === first ? 41 : 77;
    if (date !== first) await pause(1500);
    await route.fulfill({ json: { date, meals: [{ meal: 'lunch', total, veg: 20, nonVeg: total - 20, skipped: 0 }] } });
  });
  await logIn(page, PHONE.owner);
  await page.goto(`/owner/hostels/${hostelId}/kitchen`);
  await expect(page.getByText('41', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Next ›' }).click();
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expect(page.getByText('41', { exact: true })).toHaveCount(0);
  await expect(page.getByText('77', { exact: true })).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('turning on owner tools while signed in offers no other number; signed out it does', async ({ page }) => {
  const errors = pageErrors(page);
  await page.goto('/owner/join');
  await page.getByLabel('Mobile number').fill('9123450013');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByRole('button', { name: 'Use a different number' }).click();
  await expect(page.getByLabel('Code', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Mobile number')).toBeVisible();

  await logIn(page, '9123450014');
  await page.goto('/owner/join');
  await expect(page.getByText('Turn on owner tools for this account')).toBeVisible();
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByLabel('Code', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use a different number' })).toHaveCount(0);
  await expect(page.getByLabel('Mobile number')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a failed reload on a free plan screen shows the error next to the upgrade card', async ({ page }) => {
  const errors = pageErrors(page);
  const hostelId = await hostelIdOf('techie-nest-hitech-city');
  let failNext = false;
  await page.route((url) => onApi(url) && url.pathname === `/owner/hostels/${hostelId}`, async (route) => {
    if (!failNext) return route.continue();
    failNext = false;
    await route.abort('failed');
  });
  await logIn(page, '9000000005');
  for (const [screen, upsell] of [
    ['team', 'A team with its own logins is part of Pro'],
    ['kitchen', 'Subscriptions and kitchen headcount is part of Partner'],
    ['menu', 'Weekly menus is part of Partner'],
  ] as const) {
    await page.goto(`/owner/hostels/${hostelId}/${screen}`);
    await expect(page.getByText(upsell), screen).toBeVisible();
    await page.getByRole('button', { name: 'See plans' }).click();
    await expect(page.getByText('How billing works')).toBeVisible();
    failNext = true;
    await page.goBack();
    await expect(page.getByText(OFFLINE), screen).toBeVisible();
    await expect(page.getByText(upsell), screen).toBeVisible();
  }
  expect(errors).toEqual([]);
});
