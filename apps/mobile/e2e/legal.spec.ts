import { LEGAL_PAGES } from '@hostels/shared';
import { expect, type Page, test } from '@playwright/test';
import { logIn, PHONE, pageErrors } from './helpers';

/** Records every address the app asks the browser to open, instead of opening it. */
async function captureOpens(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __opened: string[] };
    w.__opened = [];
    window.open = (url?: string | URL) => {
      w.__opened.push(String(url));
      return null;
    };
  });
  return () => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
}

/** Taps each legal link and returns the paths of the website pages they open. */
async function openEachLegalLink(page: Page, opened: () => Promise<string[]>) {
  for (const p of LEGAL_PAGES) await page.getByRole('link', { name: p.title }).click();
  await expect.poll(async () => (await opened()).length).toBe(LEGAL_PAGES.length);
  return (await opened()).map((u) => new URL(u).pathname);
}

test('the sign-in screen links each legal page on the website', async ({ page }) => {
  const errors = pageErrors(page);
  const opened = await captureOpens(page);
  await page.goto('/login');
  expect(await openEachLegalLink(page, opened)).toEqual(LEGAL_PAGES.map((p) => p.path));
  expect(errors).toEqual([]);
});

test('the profile screen links each legal page on the website', async ({ page }) => {
  const errors = pageErrors(page);
  const opened = await captureOpens(page);
  await logIn(page, PHONE.tenant);
  await page.goto('/profile');
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
  expect(await openEachLegalLink(page, opened)).toEqual(LEGAL_PAGES.map((p) => p.path));
  expect(errors).toEqual([]);
});
