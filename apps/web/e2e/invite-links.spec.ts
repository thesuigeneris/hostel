import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { API, apiGet, apiToken, DEMO_OWNER, signIn, WEB } from './helpers';

// PRP-24: an owner shares a private link; a resident who signed up with a password only claims and accepts the stay.

const RESIDENT = '9555500907';

type Owned = { id: string; status: string; name: string };
type Detail = { plan: { effective: string } };

async function post(path: string, body: unknown, token?: string) {
  const res = await fetch(`${API}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

test('an owner shares an invite link; a resident with only a password claims and accepts the stay', async ({ browser }) => {
  const owner = await apiToken(DEMO_OWNER);
  const hostels = await apiGet<Owned[]>(DEMO_OWNER, '/owner/hostels');
  let hostel: Owned | undefined;
  for (const h of hostels.filter((x) => x.status === 'live')) {
    if ((await apiGet<Detail>(DEMO_OWNER, `/owner/hostels/${h.id}`)).plan.effective !== 'free') {
      hostel = h;
      break;
    }
  }
  const id = hostel!.id;
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  expect((await post(`/owner/hostels/${id}/residents`, { phone: RESIDENT, name: 'Kiran Mehta', monthlyRent: 6500, startDate: today }, owner)).status).toBe(201);

  const page = await signIn(browser, DEMO_OWNER, { next: `/owner/hostels/${id}/residents` });
  await page.goto(`/owner/hostels/${id}/residents`);
  await page.getByRole('button', { name: 'Share an invite link with Kiran Mehta' }).click();
  await expect(page.getByRole('heading', { name: 'Invite link for Kiran Mehta' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Send on WhatsApp' })).toBeVisible();
  const url = await page.getByLabel('Invite link', { exact: true }).inputValue();
  const token = url.split('/join/')[1]!;
  expect(token).toMatch(/^[A-Za-z0-9_-]{16,64}$/);

  // Signed up with a password: the phone was never proved with a code, so only the link can join the stay.
  const reg = await post('/auth/register', { phone: RESIDENT, password: 'a quiet room near the lake', name: 'Kiran Mehta' });
  expect(reg.status).toBe(201);
  const context = await browser.newContext();
  await context.addCookies([{ name: 'hostels_session', value: reg.body.token, url: WEB }]);
  const resident = await context.newPage();
  await resident.goto(`/join/${token}`);
  await expect(resident.getByRole('heading', { name: `${hostel!.name} added you as a resident` })).toBeVisible();
  await expect(resident.getByText(new RegExp(`This invite is for the number ending ${RESIDENT.slice(-4)}`))).toBeVisible();
  const axe = await new AxeBuilder({ page: resident }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  await resident.getByRole('button', { name: 'Join' }).click();
  await expect(resident).toHaveURL(/\/stay/);
  await expect(resident.getByText('Invite claimed. Accept it below to join your hostel.')).toBeVisible();
  await resident.getByRole('button', { name: `Accept: join ${hostel!.name}` }).click();
  await expect(resident.getByText('Welcome! You can now see your hostel community.')).toBeVisible();

  await resident.goto(`/join/${token}`);
  await expect(resident.getByText('This link no longer works')).toBeVisible();
});
