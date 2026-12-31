import { expect, test } from '@playwright/test';
import { answerConfirm, logIn, OTP, PHONE, pageErrors, requestsTo } from './helpers';

// PRP-19 in the app: the owner keeps a note, plans a call-back for today, finds it under the due filter, closes it as joined.

const API = process.env.E2E_API_URL!;
const KIRAN = '9555500702';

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

test('an owner notes an enquiry, plans a call-back, and closes it as joined', async ({ page }) => {
  const errors = pageErrors(page);
  const seeker = await token(KIRAN, 'Kiran Shah');
  const owner = await token(PHONE.owner);
  const hostels: { id: string; status: string; partnerStatus: string }[] = await call('/owner/hostels', { token: owner });
  const partner = hostels.find((h) => h.status === 'live' && h.partnerStatus === 'verified')!;
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  await call(`/hostels/${partner.id}/visits`, { token: seeker, body: { preferredDate: tomorrow, message: 'Is a 2-sharing bed free?' } });

  await logIn(page, PHONE.owner);
  await page.goto('/owner/visits');
  await page.getByLabel('Note about Kiran Shah', { exact: true }).fill('Wants a lower bunk');
  await page.getByRole('radio', { name: /^Today,/ }).click();
  await page.getByRole('button', { name: 'Save the note about Kiran Shah' }).click();
  await expect(page.getByText(/Saved\. Call back on/)).toBeVisible();

  await page.getByRole('button', { name: /Call back today \(1\)/ }).click();
  await expect(page.getByLabel('Note about Kiran Shah', { exact: true })).toHaveValue('Wants a lower bunk');
  await page.getByRole('button', { name: 'Joined', exact: true }).click();
  // A note typed and not saved is kept when the request closes; closing asks first and Cancel sends nothing.
  await page.getByLabel('Note about Kiran Shah', { exact: true }).fill('Wants a lower bunk, ground floor');
  const closes = requestsTo(page, 'PATCH', /^\/owner\/visits\/[^/]+$/);
  const close = page.getByRole('button', { name: 'Close', exact: true });
  const question = "Close Kiran Shah's request? A closed request stays closed; they can send a new one.";
  await answerConfirm(page, close, question, false);
  await expect(close).toBeVisible();
  expect(closes).toHaveLength(0);
  await answerConfirm(page, close, question, true);
  await expect(page.getByText('Request closed')).toBeVisible();
  expect(closes).toHaveLength(1);

  const [closed] = await call('/owner/visits?status=closed', { token: owner });
  expect(closed).toMatchObject({ outcome: 'joined', followUpOn: null, note: 'Wants a lower bunk, ground floor' });
  expect(errors).toEqual([]);
});
