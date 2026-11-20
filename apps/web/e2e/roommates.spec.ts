import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { ADMIN, API, OTP, signIn } from './helpers';

// PRP-16: two people find each other, connect, and only then see each other's number. Reports reach the admin.

const ASHA = '9555500301';
const MEENA = '9555500302';

async function noSeriousAxe(page: Page) {
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
}

async function makeProfile(page: Page) {
  await page.goto('/roommates');
  await page.getByLabel('Your gender').selectOption('woman');
  await page.getByLabel('Only live with someone of the same gender').check();
  await page.getByLabel('Madhapur').check();
  await page.getByLabel('Your share of the rent (₹ a month)').fill('12000');
  await page.getByLabel('Moving in').fill('2026-12');
  await page.getByLabel('Food').selectOption('veg');
  await page.getByLabel('Languages').fill('Telugu, Hindi');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Profile saved')).toBeVisible();
}

test('two people find each other, connect, and only then see each other’s number', async ({ browser }) => {
  const asha = await signIn(browser, ASHA, { name: 'Asha Rao', next: '/households' });
  await asha.goto('/households');
  await asha.getByRole('link', { name: 'Find a roommate' }).click();
  await expect(asha.getByRole('heading', { name: 'Find a roommate', exact: true })).toBeVisible();
  await makeProfile(asha);
  await expect(asha.getByText('No matches yet')).toBeVisible();
  await noSeriousAxe(asha);

  const meena = await signIn(browser, MEENA, { name: 'Meena Iyer', next: '/roommates' });
  await makeProfile(meena);
  await expect(meena.getByRole('heading', { name: 'Asha R.', exact: true })).toBeVisible();
  await expect(meena.getByText(ASHA)).toHaveCount(0);
  await meena.getByLabel('A note for Asha R.').fill('Looking near Madhapur from December');
  await meena.getByRole('button', { name: 'Ask Asha R. to connect' }).click();
  await expect(meena.getByText('Request sent')).toBeVisible();
  await noSeriousAxe(meena);

  await asha.goto('/roommates');
  await expect(asha.getByText('Looking near Madhapur from December')).toBeVisible();
  await asha.getByRole('button', { name: 'Accept Meena I.' }).click();
  await expect(asha.getByRole('link', { name: `+91 ${MEENA}` })).toBeVisible();
  await expect(asha.getByRole('link', { name: 'WhatsApp Meena I.' })).toBeVisible();

  await meena.goto('/roommates');
  await expect(meena.getByRole('link', { name: `+91 ${ASHA}` })).toBeVisible();
  await noSeriousAxe(meena);
});

/** A proven account with a roommate profile, made through the API. */
async function person(phone: string, name: string) {
  const post = (path: string, body: unknown, token?: string) =>
    fetch(`${API}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  await post('/auth/otp', { phone });
  const { token } = (await (await post('/auth/verify', { phone, otp: OTP, name })).json()) as { token: string };
  const profile = { gender: 'man', sameGenderOnly: false, areas: ['Kondapur'], budget: 9000, moveIn: '2027-01', food: 'any', smoking: 'no', sleep: 'late', occupation: 'student', languages: [], note: '' };
  const res = await fetch(`${API}/roommates/me`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(profile) });
  expect(res.status).toBe(200);
  return { token, post };
}

test('a report reaches the admin, who hides the profile from everyone', async ({ browser }) => {
  const ravi = await person('9555500303', 'Ravi Kumar');
  await person('9555500304', 'Sunil Varma');
  const cards = async () => (await (await fetch(`${API}/roommates`, { headers: { authorization: `Bearer ${ravi.token}` } })).json()) as { id: string; name: string }[];
  const [sunil] = await cards();
  expect(sunil?.name).toBe('Sunil V.');
  expect((await ravi.post(`/roommates/${sunil!.id}/report`, { reason: 'Asked for money before meeting' }, ravi.token)).status).toBe(201);

  const admin = await signIn(browser, ADMIN, { next: '/admin/roommates' });
  await admin.goto('/admin/roommates');
  await expect(admin.getByRole('heading', { name: 'Roommate reports', exact: true })).toBeVisible();
  await expect(admin.getByText('Asked for money before meeting')).toBeVisible();
  await noSeriousAxe(admin);
  await admin.getByRole('button', { name: 'Hide Sunil Varma' }).click();
  await expect(admin.getByText('Profile hidden')).toBeVisible();
  await expect(admin.getByText('No open reports')).toBeVisible();
  expect(await cards()).toEqual([]);
});
