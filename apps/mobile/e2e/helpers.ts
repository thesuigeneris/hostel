import { type Browser, type BrowserContext, expect, type Locator, type Page } from '@playwright/test';

/** Seeded demo people (apps/api/src/db/seed-data.ts); outside production every phone's code is 123456. */
export const PHONE = { admin: '9000000001', owner: '9000000002', tenant: '9000000003', staff: '9000000006' } as const;
export const OTP = '123456';

const opened: BrowserContext[] = [];

/** Opens a page in a fresh browser context, for a second person in one test; `closeContexts` closes it afterwards. */
export async function newPage(browser: Browser) {
  const context = await browser.newContext();
  opened.push(context);
  return context.newPage();
}

/** Closes every context `newPage` opened, so no page outlives its test or appears in a later test's trace. */
export async function closeContexts() {
  await Promise.all(opened.splice(0).map((context) => context.close()));
}

/** Collects uncaught errors on the page; each test ends by expecting none. */
export function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
  return errors;
}

/** Records each API request the page sends with this method to a path matching the pattern; page loads are not counted. */
export function requestsTo(page: Page, method: string, path: RegExp) {
  const api = process.env.E2E_API_URL!;
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.method() === method && r.url().startsWith(api) && path.test(new URL(r.url()).pathname)) sent.push(r.url());
  });
  return sent;
}

/** Taps a control that asks first, checks the question, and answers it. */
export async function answerConfirm(page: Page, control: Locator, question: string, accept: boolean) {
  let asked: string | null = null;
  page.once('dialog', async (dialog) => {
    asked = dialog.message();
    await (accept ? dialog.accept() : dialog.dismiss());
  });
  await control.click();
  await expect.poll(() => asked).toBe(question);
}

/** Signs in through the real phone-and-code screens, as a person does. */
export async function logIn(page: Page, phone: string) {
  await page.goto('/login');
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code', { exact: true }).fill(OTP);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  // Signed in once the app has saved the session (lib/token.ts); screens stay mounted, so wait on that instead.
  await page.waitForFunction(() => !!localStorage.getItem('hostels.session'));
}
