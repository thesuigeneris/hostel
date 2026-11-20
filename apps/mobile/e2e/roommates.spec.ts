import { expect, test } from '@playwright/test';
import { logIn, OTP, PHONE, pageErrors } from './helpers';

// PRP-16 in the app: make a profile, find a match, ask to connect; their number shows only once they accept.

const API = process.env.E2E_API_URL!;
const KAVYA = '9555500401';

async function call(path: string, opts: { body?: unknown; token?: string; method?: string } = {}) {
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return res.json();
}

test('a resident makes a roommate profile, asks a match to connect, and sees their number once accepted', async ({ page }) => {
  const errors = pageErrors(page);
  await call('/auth/otp', { body: { phone: KAVYA } });
  const { token } = await call('/auth/verify', { body: { phone: KAVYA, otp: OTP, name: 'Kavya Reddy' } });
  const profile = { gender: 'woman', sameGenderOnly: false, areas: ['Madhapur'], budget: 12000, moveIn: '2026-12', food: 'veg', smoking: 'no', sleep: 'early', occupation: 'working', languages: ['Telugu'], note: 'Quiet, works from office' };
  await call('/roommates/me', { method: 'PUT', token, body: profile });

  await logIn(page, PHONE.tenant);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Find a roommate' }).click();
  await page.getByRole('button', { name: 'Woman', exact: true }).click();
  await page.getByRole('button', { name: 'Madhapur', exact: true }).click();
  await page.getByLabel('Your share of the rent (₹ a month)').fill('12000');
  await page.getByLabel('Moving in (YYYY-MM)').fill('2026-12');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Profile saved')).toBeVisible();
  await expect(page.getByText('Kavya R.', { exact: true })).toBeVisible();
  await expect(page.getByText(KAVYA)).toHaveCount(0);
  await page.getByLabel('A note for Kavya R.').fill('Hi! I move in December too.');
  await page.getByRole('button', { name: 'Ask Kavya R. to connect' }).click();
  await expect(page.getByText('Request sent')).toBeVisible();

  const [request] = await call('/roommates/requests', { token });
  await call(`/roommates/requests/${request.id}/accept`, { method: 'POST', token });
  await page.reload();
  await expect(page.getByText(`+91 ${KAVYA}`)).toBeVisible();
  expect(errors).toEqual([]);
});
