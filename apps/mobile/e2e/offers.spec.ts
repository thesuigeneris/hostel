import { expect, test } from '@playwright/test';
import { logIn, OTP, PHONE, pageErrors } from './helpers';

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
