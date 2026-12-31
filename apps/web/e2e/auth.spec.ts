import { type BrowserContext, expect, test } from '@playwright/test';
import { API, DEMO_TENANT, OTP, WEB } from './helpers';

// PRP-01: sign-in without SMS, and demo accounts. Runs against the dev-mode API (OTP stub on, demo login on).
const stamp = Date.now().toString().slice(-7);
const PHONE = `97${stamp.padStart(8, '1')}`;
const FIRST = 'a quiet room near the lake';
const SECOND = 'sunlight on the old stairs';

test('password sign-up, log out, log in again, change password', async ({ page }) => {
  await page.goto('/login?view=signup');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.getByLabel('Your name').fill('Kiran Test');
  await page.locator('input[name=phone]').fill(PHONE);
  await page.getByLabel('Password').fill('too short');
  // The browser enforces the minimum length before the server is even asked.
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/view=signup/);
  await page.getByLabel('Password').fill(FIRST);
  await page.getByRole('button', { name: 'Create account' }).click();

  await page.waitForURL('**/account');
  await expect(page.getByText('not verified yet', { exact: false })).toBeVisible();

  await page.getByRole('button', { name: 'Log out' }).click();
  await page.goto('/login?view=password');
  await page.locator('input[name=phone]').fill(PHONE);
  await page.getByLabel('Password').fill('this is the wrong one');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByText('Phone number or password is wrong.')).toBeVisible();
  // The phone stays filled after a failed attempt.
  await expect(page.locator('input[name=phone]')).toHaveValue(PHONE);

  await page.getByLabel('Password').fill(FIRST);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.waitForURL('**/account');

  await page.getByLabel('Current password').fill(FIRST);
  await page.getByLabel('New password').fill(SECOND);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password saved. Other devices were signed out.')).toBeVisible();

  await page.getByRole('button', { name: 'Log out' }).click();
  await page.goto('/login?view=password');
  await page.locator('input[name=phone]').fill(PHONE);
  await page.getByLabel('Password').fill(SECOND);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.waitForURL('**/account');
});

test('demo accounts sign in with one tap in development', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Try a demo account' })).toBeVisible();
  await page.getByRole('button', { name: 'Demo tenant' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  await page.goto('/account');
  await expect(page.getByText(`+91 ${DEMO_TENANT}`, { exact: false })).toBeVisible();
  // Demo accounts can't set a password.
  await expect(page.getByRole('heading', { name: 'Password' })).toHaveCount(0);
});

test('a session cookie the API refuses is deleted after one page, while a live session is kept', async ({ browser }) => {
  const hasSession = async (context: BrowserContext) => (await context.cookies()).some((c) => c.name === 'hostels_session');
  const post = (path: string, body: unknown, token?: string) =>
    fetch(`${API}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  const phone = `95${stamp.padStart(8, '2')}`;
  await post('/auth/otp', { phone });
  const { token } = (await (await post('/auth/verify', { phone, otp: OTP })).json()) as { token: string };

  const live = await browser.newContext();
  await live.addCookies([{ name: 'hostels_session', value: token, url: WEB }]);
  const page = await live.newPage();
  await page.goto('/');
  await page.goto('/hostels');
  await page.waitForLoadState('networkidle');
  expect(await hasSession(live)).toBe(true);

  // Signing out through the app ends the session on the server while this browser still holds its cookie.
  expect((await post('/auth/logout', {}, token)).status).toBe(200);
  await page.goto('/');
  await expect.poll(() => hasSession(live)).toBe(false);
  await live.close();

  const stale = await browser.newContext();
  await stale.addCookies([{ name: 'hostels_session', value: 'not-a-session-token', url: WEB }]);
  await (await stale.newPage()).goto('/hostels');
  await expect.poll(() => hasSession(stale)).toBe(false);
  await stale.close();
});
