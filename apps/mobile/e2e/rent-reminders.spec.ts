import { expect, test } from '@playwright/test';
import { closeContexts, logIn, newPage, OTP, PHONE, pageErrors } from './helpers';

// PRP-22 in the app: the owner reminds a resident from the rent tracker; the resident sees it on My Stay and says "Got it".

const API = process.env.E2E_API_URL!;
const RESIDENT = '9555500902';

async function call(path: string, opts: { body?: unknown; token?: string; method?: string } = {}) {
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return res.json();
}

async function token(phone: string): Promise<string> {
  await call('/auth/otp', { body: { phone } });
  return (await call('/auth/verify', { body: { phone, otp: OTP } })).token;
}

test.afterEach(closeContexts);

test('an owner reminds a resident in the app; the resident sees it on My Stay and acknowledges it', async ({ browser }) => {
  const owner = await token(PHONE.owner);
  const hostels: { id: string; status: string; name: string }[] = await call('/owner/hostels', { token: owner });
  let hostel = { id: '', name: '' };
  for (const h of hostels.filter((x) => x.status === 'live')) {
    if ((await call(`/owner/hostels/${h.id}`, { token: owner })).plan.effective !== 'free') {
      hostel = h;
      break;
    }
  }
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const added = await call(`/owner/hostels/${hostel.id}/residents`, { token: owner, body: { phone: RESIDENT, name: 'Nikhil Rao', monthlyRent: 9000, startDate: today } });
  await call(`/me/residencies/${added.id}/accept`, { token: await token(RESIDENT), method: 'POST' });

  const ownerPage = await newPage(browser);
  const errors = pageErrors(ownerPage);
  await logIn(ownerPage, PHONE.owner);
  await ownerPage.goto(`/owner/hostels/${hostel.id}/rent`);
  // "Still unpaid" is the rupees outstanding (due less collected), as on the website.
  const sheet = await call(`/owner/hostels/${hostel.id}/rent`, { token: owner });
  const outstanding = `₹${(sheet.totals.due - sheet.totals.collected).toLocaleString('en-IN')}`;
  const unpaidStat = new RegExp(`^Still unpaid${outstanding.replace(/[₹,]/g, (c) => `\\${c}`)}\\d+ of \\d+ residents$`);
  await expect(ownerPage.locator('div', { hasText: unpaidStat }).filter({ visible: true }).first()).toBeVisible();
  await ownerPage.getByRole('button', { name: 'Remind Nikhil Rao in the app' }).click();
  await expect(ownerPage.getByText('Reminded Nikhil Rao in the app')).toBeVisible();
  await expect(ownerPage.getByText(/^Reminded .* · not seen yet$/)).toBeVisible();
  await expect(ownerPage.getByRole('button', { name: 'Remind Nikhil Rao in the app' })).toHaveCount(0);

  const residentPage = await newPage(browser);
  errors.push(...pageErrors(residentPage));
  await logIn(residentPage, RESIDENT);
  await residentPage.goto('/stay');
  await residentPage.getByRole('button', { name: `Rent reminder from ${hostel.name}` }).click();
  await expect(residentPage.getByText('Rent due')).toBeVisible();
  await expect(residentPage.getByText(/^Rent for .*: ₹9,000 still due$/)).toBeVisible();
  await residentPage.getByRole('button', { name: 'Got it' }).click();
  await expect(residentPage.getByText('Thanks. The hostel can see you have seen it.')).toBeVisible();
  await expect(residentPage.getByRole('button', { name: 'Got it' })).toHaveCount(0);

  await ownerPage.reload();
  await expect(ownerPage.getByText(/^Reminded .* · seen /)).toBeVisible();
  expect(errors).toEqual([]);
});
