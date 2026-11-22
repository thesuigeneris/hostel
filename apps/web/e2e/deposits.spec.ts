import { expect, test } from '@playwright/test';
import { API, apiGet, apiToken, DEMO_OWNER, signIn } from './helpers';

// PRP-20: the owner records a deposit and a refund with a deduction; the resident sees the same record.

const RESIDENT = '9555500801';

type Owned = { id: string; status: string };
type Detail = { plan: { effective: string } };

async function post(path: string, token: string, body?: unknown) {
  const res = await fetch(`${API}${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json() };
}

test('an owner records a deposit and refunds it with a deduction; the resident sees every rupee', async ({ browser }) => {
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
  const added = await post(`/owner/hostels/${hostelId}/residents`, owner, { phone: RESIDENT, name: 'Deepa Nair', monthlyRent: 8000, startDate: today });
  expect(added.status).toBe(201);
  expect((await post(`/me/residencies/${added.body.id}/accept`, await apiToken(RESIDENT))).status).toBe(200);

  const page = await signIn(browser, DEMO_OWNER, { next: `/owner/hostels/${hostelId}/residents` });
  await page.goto(`/owner/hostels/${hostelId}/residents`);
  const card = page.locator('div.rounded-2xl', { hasText: 'Deepa Nair' }).filter({ hasText: 'No deposit recorded' });
  await card.getByLabel('Deposit from Deepa Nair (₹)').fill('16000');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Deposit saved')).toBeVisible();

  const held = page.locator('div.rounded-2xl', { hasText: 'Deepa Nair' }).filter({ hasText: 'held since' });
  await held.getByText('Refund at move-out').click();
  await held.getByLabel('Deduction 1 reason').fill('Broken cupboard lock');
  await held.getByLabel('Deduction 1 (₹)').fill('900');
  page.once('dialog', (d) => d.accept());
  await held.getByRole('button', { name: 'Record refund' }).click();
  await expect(page.getByText('Refund recorded')).toBeVisible();
  await expect(page.locator('div.rounded-2xl', { hasText: 'Deepa Nair' }).filter({ hasText: 'Refunded ₹15,100' })).toBeVisible();

  const resident = await signIn(browser, RESIDENT, { next: `/stay/${hostelId}` });
  await resident.goto(`/stay/${hostelId}`);
  await expect(resident.getByRole('heading', { name: 'Your deposit' })).toBeVisible();
  await expect(resident.getByText(/₹16,000 received on .* by UPI/)).toBeVisible();
  await expect(resident.getByText(/Refunded ₹15,100 on .* Kept: ₹900 for Broken cupboard lock\./)).toBeVisible();
});
