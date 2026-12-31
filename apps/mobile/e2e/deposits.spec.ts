import { expect, test } from '@playwright/test';
import { closeContexts, logIn, newPage, OTP, PHONE, pageErrors } from './helpers';

// PRP-20 in the app: the owner records a deposit on the register; the resident sees it on their stay.

const API = process.env.E2E_API_URL!;
const RESIDENT = '9555500802';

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

test('an owner records a deposit in the app, and the resident sees it on their stay', async ({ browser }) => {
  const owner = await token(PHONE.owner);
  const hostels: { id: string; status: string }[] = await call('/owner/hostels', { token: owner });
  let hostelId = '';
  for (const h of hostels.filter((x) => x.status === 'live')) {
    if ((await call(`/owner/hostels/${h.id}`, { token: owner })).plan.effective !== 'free') {
      hostelId = h.id;
      break;
    }
  }
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const added = await call(`/owner/hostels/${hostelId}/residents`, { token: owner, body: { phone: RESIDENT, name: 'Imran Khan', monthlyRent: 8000, startDate: today } });
  await call(`/me/residencies/${added.id}/accept`, { token: await token(RESIDENT), method: 'POST' });

  const ownerPage = await newPage(browser);
  const errors = pageErrors(ownerPage);
  await logIn(ownerPage, PHONE.owner);
  await ownerPage.goto(`/owner/hostels/${hostelId}/residents`);
  await ownerPage.getByRole('button', { name: 'Record a deposit for Imran Khan' }).click();
  await ownerPage.getByLabel('Deposit from Imran Khan (₹)').fill('12000');
  await ownerPage.getByRole('button', { name: 'Save deposit' }).click();
  const saved = ownerPage.getByText('Deposit saved');
  await expect(saved).toBeVisible();
  await expect(ownerPage.getByText(/Deposit: ₹12,000 received on/)).toBeVisible();
  // The result shows in the resident's row on the register, not above the add form.
  const register = ownerPage.getByRole('heading', { name: 'Current residents' });
  expect((await saved.boundingBox())!.y).toBeGreaterThan((await register.boundingBox())!.y);

  // A later form check shows at the top and replaces the deposit result.
  await ownerPage.getByLabel('Phone', { exact: true }).fill('9555500899');
  await ownerPage.getByLabel('Rent', { exact: true }).fill('');
  await ownerPage.getByRole('button', { name: 'Add resident' }).click();
  const formCheck = ownerPage.getByText('Enter the monthly rent in rupees');
  await expect(formCheck).toBeVisible();
  expect((await formCheck.boundingBox())!.y).toBeLessThan((await register.boundingBox())!.y);
  await expect(saved).toHaveCount(0);

  const residentPage = await newPage(browser);
  await logIn(residentPage, RESIDENT);
  await residentPage.goto(`/home/${hostelId}`);
  await expect(residentPage.getByText('Your deposit')).toBeVisible();
  await expect(residentPage.getByText(/₹12,000 received on .* by UPI/)).toBeVisible();
  await expect(residentPage.getByText('Held by the hostel until you move out.')).toBeVisible();
  expect(errors).toEqual([]);
});
