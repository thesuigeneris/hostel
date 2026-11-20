import type { Page } from '@playwright/test';

/** Seeded demo people (apps/api/src/db/seed-data.ts); outside production every phone's code is 123456. */
export const PHONE = { admin: '9000000001', owner: '9000000002', tenant: '9000000003', staff: '9000000006' } as const;
export const OTP = '123456';

/** Collects uncaught errors on the page; each test ends by expecting none. */
export function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
  return errors;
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
