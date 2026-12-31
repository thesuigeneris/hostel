import { expect, test } from '@playwright/test';
import { answerConfirm, logIn, OTP, PHONE, pageErrors, requestsTo } from './helpers';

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

  // A sent report clears its reason, so the same report cannot go twice.
  const reason = page.getByLabel('Why you’re reporting Kavya R.');
  await reason.fill('Asked for money before any visit');
  await page.getByRole('button', { name: 'Report Kavya R.' }).click();
  await expect(page.getByText('Reported. Our team will look at it.')).toBeVisible();
  await expect(reason).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Report Kavya R.' })).toBeDisabled();

  // Blocking asks first: Cancel keeps the match, Block sends one request and the match is gone.
  const blocks = requestsTo(page, 'POST', /^\/roommates\/[^/]+\/block$/);
  const block = page.getByRole('button', { name: 'Block Kavya R.' });
  const blockQuestion = 'Block Kavya R.? You won’t see each other again.';
  await answerConfirm(page, block, blockQuestion, false);
  await expect(page.getByText('Kavya R.', { exact: true })).toBeVisible();
  expect(blocks).toHaveLength(0);
  await answerConfirm(page, block, blockQuestion, true);
  await expect(page.getByText('Blocked. You won’t see each other again.')).toBeVisible();
  await expect(page.getByText('Kavya R.', { exact: true })).toHaveCount(0);
  expect(blocks).toHaveLength(1);

  // Deleting the profile asks first: Cancel sends nothing, Delete sends one request and the profile is gone.
  await page.getByRole('button', { name: 'Edit profile' }).click();
  const rent = page.getByLabel('Your share of the rent (₹ a month)');
  await expect(rent).toHaveValue('12000');
  const deletes = requestsTo(page, 'DELETE', /^\/roommates\/me$/);
  const remove = page.getByRole('button', { name: 'Delete my roommate profile' });
  const question = 'Delete your roommate profile? Your requests and matches are removed with it.';
  await answerConfirm(page, remove, question, false);
  await expect(remove).toBeVisible();
  await answerConfirm(page, remove, question, true);
  await expect(page.getByText('Profile deleted')).toBeVisible();
  await expect(remove).toHaveCount(0);
  expect(deletes).toHaveLength(1);
  // The form that remains is a new, blank one, not the deleted profile's values.
  await expect(page.getByText('Make your roommate profile')).toBeVisible();
  await expect(rent).toHaveValue('');
  expect(errors).toEqual([]);
});
