import { expect, test } from '@playwright/test';
import { logIn, OTP, PHONE, pageErrors, requestsTo } from './helpers';

// PRP-18 in the app: an offer an admin added shows up, and "Get code" reveals the code.

const API = process.env.E2E_API_URL!;
const post = async (path: string, body: unknown, token?: string) => {
  const res = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return res.json();
};

test('a resident gets the code of an offer an admin added', async ({ page }) => {
  const errors = pageErrors(page);
  await post('/auth/otp', { phone: PHONE.admin });
  const { token } = await post('/auth/verify', { phone: PHONE.admin, otp: OTP });
  const brand = await post('/admin/brands', { name: 'App Test Brand', link: 'https://example.com' }, token);
  await post('/admin/offers', { brandId: brand.id, title: 'Free delivery', code: 'APPFREE', startsOn: '2026-01-01', endsOn: '2099-12-31', audience: 'everyone' }, token);

  await logIn(page, PHONE.tenant);
  await page.goto('/offers');
  await expect(page.getByText('Free delivery')).toBeVisible();
  await page.getByRole('button', { name: 'Get the code for App Test Brand: Free delivery' }).click();
  await expect(page.getByText('Your code: APPFREE')).toBeVisible();
  expect(errors).toEqual([]);
});

test('an offer with only a link reads as claimed, and a double tap claims it once', async ({ page }) => {
  const errors = pageErrors(page);
  await post('/auth/otp', { phone: PHONE.admin });
  const { token } = await post('/auth/verify', { phone: PHONE.admin, otp: OTP });
  const brand = await post('/admin/brands', { name: 'Link Only Brand', link: 'https://example.com' }, token);
  await post('/admin/offers', { brandId: brand.id, title: 'Student pricing', link: 'https://example.com/students', startsOn: '2026-01-01', endsOn: '2099-12-31', audience: 'everyone' }, token);

  await logIn(page, PHONE.tenant);
  await page.goto('/offers');
  const claims = requestsTo(page, 'POST', /^\/offers\/[^/]+\/claim$/);
  await page.getByRole('button', { name: 'Get the code for Link Only Brand: Student pricing' }).dblclick();
  const claimed = page.getByText('Claimed. Open Link Only Brand to use it.');
  await expect(claimed).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Get the code for Link Only Brand: Student pricing' })).toHaveCount(0);
  expect(claims).toHaveLength(1);
  await page.reload();
  await expect(claimed).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Open Link Only Brand' })).toBeVisible();
  expect(errors).toEqual([]);
});
