import { expect, test } from '@playwright/test';
import { logIn, OTP, PHONE, pageErrors } from './helpers';

// PRP-17 in the app: list a flat for review; find an approved one, ask to see it, get the number once accepted.

const API = process.env.E2E_API_URL!;
const RAVI = '9555500601';

async function call(path: string, opts: { body?: unknown; token?: string; method?: string } = {}) {
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return res.json();
}

async function token(phone: string, name?: string): Promise<string> {
  await call('/auth/otp', { body: { phone } });
  return (await call('/auth/verify', { body: { phone, otp: OTP, name } })).token;
}

test('a resident lists a flat in the app, and it waits for review', async ({ page }) => {
  const errors = pageErrors(page);
  await logIn(page, PHONE.tenant);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Flats and rooms to rent' }).click();
  await page.getByRole('button', { name: 'List a flat or room' }).click();
  await page.getByRole('button', { name: '1 BHK', exact: true }).click();
  await page.getByLabel('Title').fill('1 BHK in Kondapur, near the bus stop');
  await page.getByRole('button', { name: 'Kondapur', exact: true }).click();
  await page.getByLabel('Address').fill('Plot 7, Kondapur main road');
  await page.getByLabel('Rent (₹ a month)').fill('15000');
  // The refusal shows above a long form, so the screen scrolls it into view instead of leaving the tap unanswered.
  await page.getByRole('button', { name: 'Send for review' }).click();
  await expect(page.getByText('Use a YYYY-MM-DD date')).toBeInViewport();
  await page.getByLabel('Available from (YYYY-MM-DD)').fill('2026-12-20');
  await page.getByRole('button', { name: 'Send for review' }).click();
  await expect(page.getByText('Waiting for review')).toBeVisible();
  await expect(page.getByText('1 BHK in Kondapur, near the bus stop')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a seeker finds an approved room, asks to see it, and gets the number once the lister accepts', async ({ page }) => {
  const errors = pageErrors(page);
  const lister = await token(RAVI, 'Ravi Kumar');
  const admin = await token(PHONE.admin);
  const room = { kind: 'room', roomType: 'private', roomFor: 'anyone', title: 'Private room near HiTech City', area: 'HiTech City', address: 'Flat 4B, Cyber Towers Road', rent: 11000, furnishing: 'full', availableFrom: '2026-12-01' };
  const { id } = await call('/flats', { token: lister, body: room });
  await call(`/admin/flats/${id}/approve`, { token: admin, method: 'POST' });

  await logIn(page, PHONE.tenant);
  await page.goto('/flats');
  await page.getByRole('button', { name: 'HiTech City', exact: true }).click();
  await page.getByRole('link', { name: 'Private room near HiTech City' }).click();
  await expect(page.getByText(/listed by Ravi K\./)).toBeVisible();
  await expect(page.getByText(/Cyber Towers/)).toHaveCount(0);
  await expect(page.getByText(RAVI)).toHaveCount(0);
  await page.getByLabel('Message').fill('Can I come on Sunday?');
  await page.getByRole('button', { name: 'Ask to see it' }).click();
  await expect(page.getByText(/Waiting for Ravi K\. to answer/)).toBeVisible();

  const { received } = await call('/flats/mine', { token: lister });
  await call(`/flats/requests/${received[0].id}/accept`, { token: lister, method: 'POST' });
  await page.reload();
  await expect(page.getByText(`+91 ${RAVI}`)).toBeVisible();
  expect(errors).toEqual([]);
});
