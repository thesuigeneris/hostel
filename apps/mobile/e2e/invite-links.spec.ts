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

test('logging in from an invite link returns to that link once, so Back leaves it', async ({ page }) => {
  const errors = pageErrors(page);
  const owner = await token(PHONE.owner);
  const hostels: { id: string; status: string; name: string }[] = await call('/owner/hostels', { token: owner });
  const hostel = hostels.find((h) => h.status === 'live')!;
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const added = await call(`/owner/hostels/${hostel.id}/residents`, { token: owner, body: { phone: '9555500913', name: 'Arjun Mehta', monthlyRent: 7200, startDate: today } });
  const link = await call(`/owner/hostels/${hostel.id}/residents/${added.id}/invite-link`, { token: owner, method: 'POST' });

  await page.goto('/');
  await page.goto(new URL(link.url).pathname);
  await page.getByRole('button', { name: 'Log in to join' }).click();
  await page.getByLabel('Mobile number').fill('9555500913');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code', { exact: true }).fill(OTP);
  const name = page.getByLabel('Your name');
  if (await name.isVisible()) await name.fill('Arjun Mehta');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByText(`${hostel.name} added you as a resident`)).toBeVisible();
  await page.goBack();
  await expect(page).not.toHaveURL(/\/join\//);
  expect(errors).toEqual([]);
});

test('a failed invite lookup offers a retry instead of calling the link expired', async ({ page }) => {
  const errors = pageErrors(page);
  const owner = await token(PHONE.owner);
  const hostels: { id: string; status: string; name: string }[] = await call('/owner/hostels', { token: owner });
  const hostel = hostels.find((h) => h.status === 'live')!;
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const added = await call(`/owner/hostels/${hostel.id}/residents`, { token: owner, body: { phone: '9555500922', name: 'Divya Nair', monthlyRent: 7000, startDate: today } });
  const link = await call(`/owner/hostels/${hostel.id}/residents/${added.id}/invite-link`, { token: owner, method: 'POST' });
  await page.addInitScript((t) => localStorage.setItem('hostels.session', t), await token('9555500922'));

  const path = new URL(link.url).pathname;
  let failures = 1;
  await page.route(
    (url) => url.pathname === `/invites/${path.split('/').pop()}`,
    async (route) => {
      if (failures-- > 0) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable', message: 'Service unavailable' }) });
      return route.continue();
    },
  );
  await page.goto(path);
  await expect(page.getByText("Couldn't load this")).toBeVisible();
  await expect(page.getByText(/expired/i)).toHaveCount(0);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(`${hostel.name} added you as a resident`)).toBeVisible();
  expect(errors).toEqual([]);
});
