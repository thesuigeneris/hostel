import { LEGAL_PAGES } from '@hostels/shared';
import { expect, test } from '@playwright/test';
import { pageProblems } from './a11y';

test('the footer links each legal page from the home page, and each page is excluded from search indexing', async ({ page }) => {
  for (const p of LEGAL_PAGES) {
    await page.goto('/');
    const legal = page.getByRole('navigation', { name: 'Legal' });
    await legal.getByRole('link', { name: p.title }).click();
    await expect(page).toHaveURL(new RegExp(`${p.path}$`));
    await expect(page.getByRole('heading', { level: 1, name: p.title })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    expect(await pageProblems(page)).toEqual([]);
  }
});

test('the footer carries the legal links on a search page and on the sign-in page', async ({ page }) => {
  for (const path of ['/hostels', '/login']) {
    await page.goto(path);
    const legal = page.getByRole('navigation', { name: 'Legal' });
    for (const p of LEGAL_PAGES) await expect(legal.getByRole('link', { name: p.title })).toHaveAttribute('href', p.path);
  }
});

test('a signed-out visit to a legal page stores no cookie and nothing in browser storage', async ({ page, context }) => {
  for (const p of LEGAL_PAGES) {
    await page.goto(p.path);
    await page.waitForLoadState('networkidle');
    expect(await context.cookies()).toEqual([]);
    const stored = await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }));
    expect(stored).toEqual({ local: 0, session: 0 });
  }
});
