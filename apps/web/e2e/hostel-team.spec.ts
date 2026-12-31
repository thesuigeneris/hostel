import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { API, apiGet, apiToken, DEMO_OWNER, signIn } from './helpers';

// PRP-23: the owner adds a manager; the manager signs in with their own phone, sees only their tabs, and records rent.

const MANAGER = '9555500903';
const RESIDENT = '9555500904';

type Owned = { id: string; status: string; name: string };
type Detail = { plan: { effective: string } };

async function post(path: string, token: string, body?: unknown) {
  const res = await fetch(`${API}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
}

test('an owner adds a manager, who signs in, sees only their tabs and records rent, until removed', async ({ browser }) => {
  const owner = await apiToken(DEMO_OWNER);
  const hostels = await apiGet<Owned[]>(DEMO_OWNER, '/owner/hostels');
  let hostel: Owned | undefined;
  for (const h of hostels.filter((x) => x.status === 'live')) {
    if ((await apiGet<Detail>(DEMO_OWNER, `/owner/hostels/${h.id}`)).plan.effective !== 'free') {
      hostel = h;
      break;
    }
  }
  expect(hostel).toBeDefined();
  const id = hostel!.id;
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const added = await post(`/owner/hostels/${id}/residents`, owner, { phone: RESIDENT, name: 'Sana Shaikh', monthlyRent: 7500, startDate: today });
  expect(added.status).toBe(201);
  expect((await post(`/me/residencies/${added.body.id}/accept`, await apiToken(RESIDENT))).status).toBe(200);

  const page = await signIn(browser, DEMO_OWNER, { next: `/owner/hostels/${id}/team` });
  await page.goto(`/owner/hostels/${id}/team`);
  await page.getByLabel('Phone').fill(MANAGER);
  await page.getByLabel('Name').fill('Farhan Ali');
  await page.getByLabel('Role').selectOption('manager');
  await page.getByRole('button', { name: 'Add to team' }).click();
  await expect(page.getByText('Added to the team. They sign in with this number.')).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'Farhan Ali' }).getByText('Not signed in yet')).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

  const manager = await signIn(browser, MANAGER, { name: 'Farhan Ali', next: '/owner' });
  await manager.goto('/owner');
  await expect(manager.getByRole('heading', { name: 'Hostels you help run' })).toBeVisible();
  await expect(manager.getByRole('navigation', { name: 'Main' }).first().getByRole('link', { name: 'Hostel team' })).toBeVisible();
  await manager.getByRole('link', { name: `${hostel!.name}, as manager` }).click();
  const tabs = manager.getByRole('navigation', { name: 'Hostel sections' });
  await expect(tabs.getByRole('link', { name: 'Rent' })).toBeVisible();
  await expect(tabs.getByRole('link', { name: 'Residents' })).toBeVisible();
  for (const ownerOnly of ['Dashboard', 'Listing', 'Expenses & profit', 'Plan & billing', 'Team']) {
    await expect(tabs.getByRole('link', { name: ownerOnly, exact: true })).toHaveCount(0);
  }
  await tabs.getByRole('link', { name: 'Rent' }).click();
  const row = manager.getByRole('row').filter({ hasText: 'Sana Shaikh' });
  await row.getByLabel('Amount paid').fill('7500');
  await row.getByRole('button', { name: 'Save' }).click();
  await expect(manager.getByText('Rent recorded')).toBeVisible();
  const missing = await manager.goto(`/owner/hostels/${id}/plan`);
  expect(missing?.status()).toBe(404);

  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: 'Farhan Ali' }).getByText('Signed in')).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Remove Farhan Ali from the team' }).click();
  await expect(page.getByText('Removed from the team')).toBeVisible();
  await manager.goto(`/owner/hostels/${id}/rent`);
  await expect(manager).toHaveURL(/\/login/);
});

test('a warden leaves a hostel team themselves, and the owner area closes to them', async ({ browser }) => {
  const WARDEN = '9555500909';
  const owner = await apiToken(DEMO_OWNER);
  const live = (await apiGet<Owned[]>(DEMO_OWNER, '/owner/hostels')).filter((x) => x.status === 'live');
  const plans = await Promise.all(live.map((h) => apiGet<Detail>(DEMO_OWNER, `/owner/hostels/${h.id}`)));
  const hostel = live.find((_, i) => plans[i]!.plan.effective !== 'free')!;
  expect((await post(`/owner/hostels/${hostel.id}/team`, owner, { phone: WARDEN, name: 'Imran Khan', role: 'warden' })).status).toBe(201);

  const warden = await signIn(browser, WARDEN, { name: 'Imran Khan', next: '/owner' });
  await warden.goto('/owner');
  warden.once('dialog', (d) => d.accept());
  await warden.getByRole('button', { name: `Leave this team at ${hostel.name}` }).click();
  await expect(warden).toHaveURL(/\/account/);
  await expect(warden.getByRole('status')).toContainText(`You left the team at ${hostel.name}.`);
  // With no hostel left to help run, the owner area sends them to log in as an owner.
  await warden.goto('/owner');
  await expect(warden).toHaveURL(/\/login/);
});

test('a dismissed leave keeps the hostel, and a leave already made in another tab is refused on the account page', async ({ browser }) => {
  const HELPER = '9555500912';
  const owner = await apiToken(DEMO_OWNER);
  const live = (await apiGet<Owned[]>(DEMO_OWNER, '/owner/hostels')).filter((x) => x.status === 'live');
  const plans = await Promise.all(live.map((h) => apiGet<Detail>(DEMO_OWNER, `/owner/hostels/${h.id}`)));
  const hostel = live.find((_, i) => plans[i]!.plan.effective !== 'free')!;
  expect((await post(`/owner/hostels/${hostel.id}/team`, owner, { phone: HELPER, name: 'Farah Begum', role: 'manager' })).status).toBe(201);

  const page = await signIn(browser, HELPER, { name: 'Farah Begum', next: '/owner' });
  await page.goto('/owner');
  const actions: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.headers()['next-action']) actions.push(r.url());
  });
  const card = page.getByRole('link', { name: `${hostel.name}, as manager` });
  const leave = page.getByRole('button', { name: `Leave this team at ${hostel.name}` });
  let asked = false;
  page.once('dialog', async (d) => {
    asked = true;
    await d.dismiss();
  });
  await leave.click();
  await expect.poll(() => asked).toBe(true);
  await expect(card).toBeVisible();
  await expect(page).toHaveURL(/\/owner$/);
  expect(actions).toEqual([]);

  const other = await page.context().newPage();
  await other.goto('/owner');
  other.once('dialog', (d) => d.accept());
  await other.getByRole('button', { name: `Leave this team at ${hostel.name}` }).click();
  await expect(other.getByRole('status')).toContainText(`You left the team at ${hostel.name}.`);

  page.once('dialog', (d) => d.accept());
  await leave.click();
  await expect(page).toHaveURL(/\/account/);
  await expect(page.getByRole('alert').filter({ hasText: 'You are not a member of this team.' })).toBeVisible();
  expect(actions).toHaveLength(1);
});
