import { expect, test } from '@playwright/test';
import { answerConfirm, logIn, OTP, PHONE, pageErrors, requestsTo } from './helpers';

// PRP-23 in the app: a warden signs in with their own phone, sees only their sections, and answers an issue as the hostel.

const API = process.env.E2E_API_URL!;
const WARDEN = '9555500905';
const RESIDENT = '9555500906';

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

test('a warden signs in, sees only their sections, and answers an issue as the hostel', async ({ page }) => {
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
  const added = await call(`/owner/hostels/${hostel.id}/residents`, { token: owner, body: { phone: RESIDENT, name: 'Lakshmi Devi', monthlyRent: 7000, startDate: today } });
  const resident = await token(RESIDENT);
  await call(`/me/residencies/${added.id}/accept`, { token: resident, method: 'POST' });
  await call(`/hostels/${hostel.id}/issues`, { token: resident, body: { category: 'water', title: 'No hot water in room 4', description: 'Since Monday' } });
  await call(`/owner/hostels/${hostel.id}/team`, { token: owner, body: { phone: WARDEN, name: 'Suresh Babu', role: 'warden' } });

  await logIn(page, WARDEN);
  await page.goto('/owner');
  await expect(page.getByText('Hostels you help run')).toBeVisible();
  await page.getByRole('link', { name: `${hostel.name}, as warden` }).click();
  await expect(page.getByRole('link', { name: /^Issues and community/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Rent tracker/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Plan and billing/ })).toHaveCount(0);

  await page.getByRole('link', { name: /^Issues and community/ }).click();
  await page.getByRole('link', { name: 'No hot water in room 4' }).click();
  await page.getByLabel('Note to the resident (optional)').fill('Plumber comes at 4');
  await page.getByRole('button', { name: 'Comment only' }).click();
  await expect(page.getByText('Hostel · Suresh')).toBeVisible();

  // The warden leaves the team themselves; the result shows where they left, and the hostel leaves their list.
  await page.goto('/owner');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: `Leave this team at ${hostel.name}` }).click();
  await expect(page.getByText(`You left the team at ${hostel.name}.`)).toBeVisible();
  await expect(page.getByText("You're not on a hostel team")).toBeVisible();
  await expect(page.getByRole('link', { name: `${hostel.name}, as warden` })).toHaveCount(0);
  expect(await call('/me/team', { token: await token(WARDEN) })).toEqual([]);
  expect(errors).toEqual([]);
});

test('a cancelled leave sends nothing, a failed one keeps the hostel and says why, and afterwards the app stops offering it', async ({ page }) => {
  const errors = pageErrors(page);
  const helper = '9555500911';
  const owner = await token(PHONE.owner);
  const hostel: { id: string; name: string } = await call('/hostels/sunrise-residency-gachibowli');
  await call(`/owner/hostels/${hostel.id}/team`, { token: owner, body: { phone: helper, name: 'Anil Kumar', role: 'manager' } });
  const leaves = requestsTo(page, 'POST', /^\/me\/team\/[^/]+\/leave$/);
  const question = `Leave the team at ${hostel.name}? You lose access to this hostel at once, and only its owner can add you back.`;

  await logIn(page, helper);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Hostels you help run' }).click();
  const row = page.getByRole('link', { name: `${hostel.name}, as manager` });
  const leave = page.getByRole('button', { name: `Leave this team at ${hostel.name}` });
  await expect(row).toBeVisible();

  await answerConfirm(page, leave, question, false);
  await expect(row).toBeVisible();
  expect(leaves).toHaveLength(0);

  await page.route((url) => url.origin === new URL(API).origin && /^\/me\/team\/[^/]+\/leave$/.test(url.pathname), (route) => route.abort('failed'), { times: 1 });
  await answerConfirm(page, leave, question, true);
  await expect(page.getByText("Can't reach the server. Check your connection.")).toBeVisible();
  await expect(row).toBeVisible();
  expect(leaves).toHaveLength(1);

  await answerConfirm(page, leave, question, true);
  await expect(page.getByText(`You left the team at ${hostel.name}.`)).toBeVisible();
  await expect(page.getByText("Can't reach the server. Check your connection.")).toHaveCount(0);
  await expect(row).toHaveCount(0);
  expect(leaves).toHaveLength(2);

  await page.goBack();
  await expect(page.getByRole('button', { name: 'Hostels you help run' })).toHaveCount(0);
  await page.goto(`/owner/hostels/${hostel.id}`);
  await expect(page.getByText('This is for hostel owners')).toBeVisible();
  expect(await call('/me/team', { token: await token(helper) })).toEqual([]);
  expect(errors).toEqual([]);
});
