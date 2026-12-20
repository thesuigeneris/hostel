import { expect, test } from '@playwright/test';
import { answerConfirm, logIn, OTP, PHONE, pageErrors, requestsTo } from './helpers';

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

  // Taking it down asks first: Cancel sends nothing, Take down sends one request and the listing is withdrawn.
  const withdrawals = requestsTo(page, 'POST', /^\/flats\/[^/]+\/withdraw$/);
  const title = '1 BHK in Kondapur, near the bus stop';
  const down = page.getByRole('button', { name: `Take down ${title}` });
  const question = `Take down ${title}? It leaves search, and listing it again needs a fresh review.`;
  await answerConfirm(page, down, question, false);
  await expect(page.getByText('Waiting for review')).toBeVisible();
  await answerConfirm(page, down, question, true);
  await expect(page.getByText('Taken down.')).toBeVisible();
  await expect(down).toHaveCount(0);
  expect(withdrawals).toHaveLength(1);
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
  // A fresh open while signed in reads the flat once, after the session check rather than before it.
  const flatReads = requestsTo(page, 'GET', new RegExp(`^/flats/${id}$`));
  await page.reload();
  await expect(page.getByText(`+91 ${RAVI}`)).toBeVisible();
  expect(flatReads).toHaveLength(1);

  // A sent report clears its reason, so the same report cannot go twice.
  const reason = page.getByLabel('What’s wrong with this listing');
  await reason.fill('The photos are of a different building');
  await page.getByRole('button', { name: 'Report this listing' }).click();
  await expect(page.getByText('Reported. Our team will look at it.')).toBeVisible();
  await expect(reason).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Report this listing' })).toBeDisabled();
  expect(errors).toEqual([]);
});

test('the rent filter searches once typing pauses, and an edit link to a missing listing never opens a create form', async ({ page }) => {
  const errors = pageErrors(page);
  await logIn(page, PHONE.tenant);
  await page.goto('/flats');
  await expect(page.getByLabel('Rent up to (₹)')).toBeVisible();
  const searches = requestsTo(page, 'GET', /^\/flats$/);
  await page.getByLabel('Rent up to (₹)').pressSequentially('12000', { delay: 60 });
  await expect.poll(() => searches.filter((u) => u.includes('maxRent=')).length).toBe(1);
  await page.waitForTimeout(800);
  const byRent = searches.filter((u) => u.includes('maxRent='));
  expect(byRent).toHaveLength(1);
  expect(new URL(byRent[0]!).searchParams.get('maxRent')).toBe('12000');

  await page.goto('/flats/new?edit=flt_missing0000000');
  await expect(page.getByText('Listing not found')).toBeVisible();
  await expect(page.getByRole('button', { name: /Send for review/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'My listings' }).click();
  await page.waitForURL(/\/flats\/mine$/);
  expect(errors).toEqual([]);
});
