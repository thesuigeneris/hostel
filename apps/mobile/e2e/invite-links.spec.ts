import { expect, test } from '@playwright/test';
import { OTP, PHONE, pageErrors } from './helpers';

// PRP-24 in the app: a resident who signed up with a password only pastes the owner's link, joins, and accepts.

const API = process.env.E2E_API_URL!;
const RESIDENT = '9555500908';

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

test('a resident with only a password pastes an invite link in the app and joins the stay', async ({ page }) => {
  const errors = pageErrors(page);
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
  const added = await call(`/owner/hostels/${hostel.id}/residents`, { token: owner, body: { phone: RESIDENT, name: 'Pooja Iyer', monthlyRent: 6800, startDate: today } });
  const link = await call(`/owner/hostels/${hostel.id}/residents/${added.id}/invite-link`, { token: owner, method: 'POST' });
  const account = await call('/auth/register', { body: { phone: RESIDENT, password: 'a quiet room near the lake', name: 'Pooja Iyer' } });
  await page.addInitScript((t) => localStorage.setItem('hostels.session', t), account.token as string);

  await page.goto('/profile');
  await page.getByLabel('Invite link', { exact: true }).fill(link.url);
  await page.getByRole('button', { name: 'Open invite' }).click();
  await expect(page.getByText(`${hostel.name} added you as a resident`)).toBeVisible();
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await page.getByRole('button', { name: `Accept: join ${hostel.name}` }).click();
  await expect(page.getByText('Welcome! You can now see your hostel community.')).toBeVisible();
  expect(errors).toEqual([]);
});
