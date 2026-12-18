import { expect, type Page, test } from '@playwright/test';
import { answerConfirm, logIn, OTP, PHONE, pageErrors, requestsTo } from './helpers';

// Hostel life, issues and My Stay in the app: sign-in links, one change at a time, and screens that stay truthful.

const API = process.env.E2E_API_URL!;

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

/** The sunrise hostel's id, where the seeded tenant and three other residents live. */
async function sunrise(): Promise<string> {
  return (await call('/hostels/sunrise-residency-gachibowli')).id;
}

/** A hostel of the seeded owner on a paid plan, so it can add residents, and the owner's token. */
async function ownerHostel(): Promise<{ owner: string; hostelId: string; name: string }> {
  const owner = await token(PHONE.owner);
  const hostels: { id: string; name: string; status: string }[] = await call('/owner/hostels', { token: owner });
  for (const h of hostels.filter((x) => x.status === 'live')) {
    if ((await call(`/owner/hostels/${h.id}`, { token: owner })).plan.effective !== 'free') return { owner, hostelId: h.id, name: h.name };
  }
  throw new Error('no hostel on a paid plan');
}

/** Signs in through the login screen the app is already showing. */
async function logInHere(page: Page, phone: string) {
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code', { exact: true }).fill(OTP);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
}

test('screens opened from a link ask a signed-out person to log in, and come back there after', async ({ page }) => {
  const errors = pageErrors(page);
  const hostelId = await sunrise();
  const [issue] = await call(`/hostels/${hostelId}/issues`, { token: await token(PHONE.tenant) });
  for (const path of [`/home/${hostelId}`, `/issue/${issue.id}`, '/food-plan', '/move']) {
    await page.goto(path);
    await expect(page.getByText('Log in first'), path).toBeVisible();
  }
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await logInHere(page, PHONE.tenant);
  await expect(page.getByRole('heading', { name: 'Where to' })).toBeVisible();
  await expect(page.getByText('Log in first')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('My Stay shows loading, never an error, while a person who just logged in loads; one change runs at a time', async ({ page }) => {
  const errors = pageErrors(page);
  let slow = true;
  await page.route((url) => url.pathname === '/me/subscription', async (route) => {
    if (slow) await pause(1500);
    await route.continue();
  });
  await page.goto('/stay');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await logInHere(page, '9000000101');
  const retry = page.getByRole('button', { name: 'Try again' });
  const plan = page.getByRole('button', { name: 'Change food plan' });
  let retryShown = false;
  await expect
    .poll(async () => {
      if (await retry.count()) retryShown = true;
      return plan.isVisible();
    }, { intervals: [50], timeout: 15000 })
    .toBe(true);
  expect(retryShown).toBe(false);
  slow = false;

  const skips = requestsTo(page, 'POST', /^\/me\/skips$/);
  await page.route((url) => url.pathname === '/me/skips', async (route) => {
    await pause(1000);
    await route.continue();
  });
  const skip = page.getByRole('button', { name: /^Skip \(/ });
  const first = await skip.nth(0).getAttribute('aria-label');
  const second = await skip.nth(1).getAttribute('aria-label');
  await skip.nth(0).click();
  await page.getByRole('button', { name: second!, exact: true }).click({ force: true });
  await expect.poll(() => skips.length).toBe(1);
  await expect(page.getByRole('button', { name: first!.replace(/^Skip \([^)]*\)/, 'Undo skip') })).toBeVisible();
  await expect(page.getByRole('button', { name: second!, exact: true })).toBeEnabled();
  expect(skips).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('Me too keeps an unsent comment, a double tap reports one issue, and a failed reload says so', async ({ page }) => {
  const errors = pageErrors(page);
  const hostelId = await sunrise();
  const issues: { id: string; title: string }[] = await call(`/hostels/${hostelId}/issues`, { token: await token(PHONE.tenant) });
  const fan = issues.find((i) => i.title === 'Fan regulator broken in room 204')!;
  await logIn(page, PHONE.tenant);

  await page.goto(`/issue/${fan.id}`);
  const comment = page.getByRole('textbox', { name: 'Add a comment' });
  await comment.fill('Same in room 210');
  await page.getByRole('button', { name: 'Me too' }).click();
  await expect(page.getByRole('button', { name: 'Remove me-too' })).toBeVisible();
  await expect(comment).toHaveValue('Same in room 210');
  await page.getByRole('button', { name: 'Comment' }).click();
  await expect(page.getByText('Same in room 210', { exact: true })).toBeVisible();
  await expect(comment).toHaveValue('');

  await page.goto(`/home/${hostelId}`);
  await page.getByRole('tab', { name: 'Issues' }).click();
  const reported = requestsTo(page, 'POST', new RegExp(`^/hostels/${hostelId}/issues$`));
  await page.getByRole('textbox', { name: "What's wrong?" }).fill('Window latch broken in room 101');
  await page.getByRole('button', { name: 'Report issue' }).dblclick();
  await expect(page.getByRole('heading', { name: 'Window latch broken in room 101' })).toBeVisible();
  expect(reported).toHaveLength(1);

  await page.goto(`/home/${hostelId}`);
  await expect(page.getByRole('tab', { name: 'Issues' })).toBeVisible();
  let failNext = false;
  await page.route((url) => url.pathname === '/me/residencies', async (route) => {
    if (!failNext) return route.continue();
    failNext = false;
    await route.abort('failed');
  });
  await page.getByRole('link', { name: 'Public page' }).click();
  await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible();
  // The public page loads the same stays, so the failure is armed only for the reload on return.
  failNext = true;
  await page.goBack();
  await expect(page.getByText("Can't reach the server. Check your connection.")).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Issues' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Not me leaves for My Stay without showing an empty hostel screen first', async ({ page }) => {
  const errors = pageErrors(page);
  const { owner, hostelId, name } = await ownerHostel();
  const invited = '9123450003';
  await token(invited, 'Arjun Das');
  await call(`/owner/hostels/${hostelId}/residents`, { token: owner, body: { phone: invited, name: 'Arjun Das', monthlyRent: 8000, startDate: today() } });
  await logIn(page, invited);
  await page.goto(`/home/${hostelId}`);
  const declines = requestsTo(page, 'POST', /\/decline$/);
  await answerConfirm(page, page.getByRole('button', { name: `Not me: decline the invite from ${name}` }), `Decline the invite from ${name}?\n\nThey would have to add you again.`, true);
  const unlinked = page.getByText("You're not linked to this hostel");
  let unlinkedShown = false;
  await expect
    .poll(async () => {
      if (await unlinked.count()) unlinkedShown = true;
      return page.getByText("You're not linked to a hostel yet").isVisible();
    }, { intervals: [50], timeout: 15000 })
    .toBe(true);
  expect(unlinkedShown).toBe(false);
  expect(declines).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('a tab that is gone once the stay has ended falls back to one the stay still has', async ({ page }) => {
  const errors = pageErrors(page);
  const { owner, hostelId } = await ownerHostel();
  const resident = '9123450004';
  const residentToken = await token(resident, 'Meera Iyer');
  const added = await call(`/owner/hostels/${hostelId}/residents`, { token: owner, body: { phone: resident, name: 'Meera Iyer', monthlyRent: 8000, startDate: today() } });
  await call(`/me/residencies/${added.id}/accept`, { token: residentToken, method: 'POST' });
  await logIn(page, resident);
  await page.goto(`/home/${hostelId}`);
  await page.getByRole('tab', { name: 'People' }).click();
  await expect(page.getByRole('button', { name: 'Show me' })).toBeVisible();
  await call(`/owner/hostels/${hostelId}/residents/${added.id}/end`, { token: owner, body: { endDate: today() } });
  await page.getByRole('link', { name: 'Public page' }).click();
  await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible();
  await page.goBack();
  await expect(page.getByText('You cannot review this stay yet')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'People' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show me' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a review that fails its check after a post shows only the new error', async ({ page }) => {
  const errors = pageErrors(page);
  const hostelId = await sunrise();
  await logIn(page, '9000000100');
  await page.goto(`/home/${hostelId}`);
  await page.getByRole('tab', { name: 'Review' }).click();
  const fives = page.getByRole('button', { name: '★★★★★', exact: true });
  for (const i of [0, 1, 3, 4]) await fives.nth(i).click();
  const body = page.getByRole('textbox', { name: 'Your review' });
  await body.fill('Quiet floors, clean rooms and a caring warden.');
  await page.getByRole('button', { name: 'Post review' }).click();
  const posted = page.getByText('Thanks! Your review is live.');
  await expect(posted).toBeVisible();
  await body.fill('Too short');
  await page.getByRole('button', { name: 'Update review' }).click();
  await expect(page.getByText('Write at least 20 characters')).toBeVisible();
  await expect(posted).toHaveCount(0);
  expect(errors).toEqual([]);
});
