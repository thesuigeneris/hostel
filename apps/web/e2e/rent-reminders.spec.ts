import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { API, apiGet, apiToken, DEMO_OWNER, signIn } from './helpers';

// PRP-22: the owner reminds a resident in the app; the resident sees it in the menu and on their stay and says "Got it".

const RESIDENT = '9555500901';

type Owned = { id: string; status: string };
type Detail = { plan: { effective: string } };

async function post(path: string, token: string, body?: unknown) {
  const res = await fetch(`${API}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
}

test('an owner reminds a resident in the app; the resident acknowledges it and the owner sees it seen', async ({ browser }) => {
  const owner = await apiToken(DEMO_OWNER);
  const hostels = await apiGet<Owned[]>(DEMO_OWNER, '/owner/hostels');
  let hostelId = '';
  for (const h of hostels.filter((x) => x.status === 'live')) {
    if ((await apiGet<Detail>(DEMO_OWNER, `/owner/hostels/${h.id}`)).plan.effective !== 'free') {
      hostelId = h.id;
      break;
    }
  }
  expect(hostelId).not.toBe('');
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const added = await post(`/owner/hostels/${hostelId}/residents`, owner, { phone: RESIDENT, name: 'Meera Pillai', monthlyRent: 8000, startDate: today });
  expect(added.status).toBe(201);
  expect((await post(`/me/residencies/${added.body.id}/accept`, await apiToken(RESIDENT))).status).toBe(200);

  const page = await signIn(browser, DEMO_OWNER, { next: `/owner/hostels/${hostelId}/rent` });
  await page.goto(`/owner/hostels/${hostelId}/rent`);
  await page.getByRole('button', { name: 'Remind Meera Pillai in the app' }).click();
  await expect(page.getByText('Reminder sent in the app')).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: 'Meera Pillai' });
  await expect(row.getByText(/^Reminded .* · not seen yet$/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remind Meera Pillai in the app' })).toHaveCount(0);
  await expect(row.getByRole('link', { name: 'Remind Meera Pillai on WhatsApp (opens in a new tab)' })).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

  const resident = await signIn(browser, RESIDENT, { next: '/stay' });
  await resident.goto('/stay');
  const nav = resident.getByRole('navigation', { name: 'Main' }).first();
  await expect(nav.getByRole('link', { name: 'My hostel (1 rent reminder)' })).toBeVisible();
  await resident.getByRole('link', { name: /^Rent reminder from / }).click();
  await expect(resident.getByRole('heading', { name: 'Rent due' })).toBeVisible();
  await expect(resident.getByText(/^Rent for .*: ₹8,000 still due$/)).toBeVisible();
  await expect(resident.getByText(/₹8,000 due, nothing recorded as paid yet\. Reminder from the hostel on /)).toBeVisible();
  await resident.getByRole('button', { name: 'Got it' }).click();
  await expect(resident.getByText('Thanks. The hostel can see you have seen it.')).toBeVisible();
  await expect(resident.getByRole('button', { name: 'Got it' })).toHaveCount(0);
  await resident.reload();
  await expect(resident.getByRole('navigation', { name: 'Main' }).first().getByRole('link', { name: 'My hostel', exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: 'Meera Pillai' }).getByText(/^Reminded .* · seen /)).toBeVisible();
  await page.getByLabel('Note to residents (optional)').fill('Please pay by the 5th');
  await page.getByRole('button', { name: 'Remind all unpaid in the app' }).click();
  await expect(page.getByText(/^Reminded \d+ residents? in the app\./)).toBeVisible();
});
