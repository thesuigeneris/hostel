import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { apiGet, DEMO_OWNER, signIn } from './helpers';

// PRP-21: an owner records expenses and sees the month's profit, line by line; a wrong entry is deleted.

type Owned = { id: string; status: string };
type Detail = { plan: { effective: string } };

test('an owner records expenses, sees them in the month’s money out, and deletes a wrong one', async ({ browser }) => {
  const hostels = await apiGet<Owned[]>(DEMO_OWNER, '/owner/hostels');
  let hostelId = '';
  for (const h of hostels.filter((x) => x.status === 'live')) {
    if ((await apiGet<Detail>(DEMO_OWNER, `/owner/hostels/${h.id}`)).plan.effective !== 'free') {
      hostelId = h.id;
      break;
    }
  }
  expect(hostelId).not.toBe('');

  const page = await signIn(browser, DEMO_OWNER, { next: `/owner/hostels/${hostelId}/money` });
  await page.goto(`/owner/hostels/${hostelId}`);
  await page.getByRole('navigation', { name: 'Hostel sections' }).getByRole('link', { name: 'Expenses & profit' }).click();
  await expect(page).toHaveURL(/\/money/);

  await page.getByLabel('What for').selectOption('repairs');
  await page.getByLabel('Amount (₹)').fill('2500');
  await page.getByLabel('Note').fill('Bathroom tap');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Expense added')).toBeVisible();
  await page.getByLabel('What for').selectOption('internet');
  await page.getByLabel('Amount (₹)').fill('999');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Expense added')).toBeVisible();

  const out = page.locator('div', { has: page.getByRole('heading', { name: 'Money out' }) }).last();
  await expect(out.getByText('Repairs')).toBeVisible();
  await expect(out.getByText('Internet')).toBeVisible();
  await expect(page.getByText(/^(Profit|Loss): ₹/)).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: /^Delete Internet ₹999/ }).click();
  await expect(page.getByText('Expense deleted')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Delete Internet ₹999/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Delete Repairs ₹2,500/ })).toBeVisible();
});
