import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { ADMIN, API, apiToken, publicGet, signIn } from './helpers';

// PRP-17: a flat is listed, reviewed, found and asked about. The address stays hidden; the lister's number shows on accept.

const LAKSHMI = '9555500501';
const ARJUN = '9555500502';
const KIRAN = '9555500503';
const NEHA = '9555500504';
const TITLE = '2 BHK near Inorbit Mall';

async function noSeriousAxe(page: Page) {
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
}

const liveTitles = async () => (await publicGet<{ title: string }[]>('/flats')).map((f) => f.title);

test('a flat is listed, approved, found and asked about; the number shows only once the lister accepts', async ({ browser }) => {
  const lister = await signIn(browser, LAKSHMI, { name: 'Lakshmi Devi', next: '/' });
  await lister.getByRole('contentinfo').getByRole('link', { name: 'Flats and rooms to rent' }).click();
  await expect(lister.getByRole('heading', { name: 'Flats and rooms to rent', exact: true })).toBeVisible();
  await lister.getByRole('link', { name: 'List a flat or room' }).first().click();
  await expect(lister.getByRole('heading', { name: 'List a flat or room', exact: true })).toBeVisible();
  await noSeriousAxe(lister);

  await lister.getByRole('radio', { name: 'Apartment (whole flat)' }).check();
  await lister.getByLabel('Layout').selectOption('2bhk');
  await lister.getByLabel('Title').fill(TITLE);
  await lister.getByLabel('Area', { exact: true }).fill('Madhapur');
  await lister.getByLabel('Address').fill('Flat 302, Sai Residency, Road 36, Madhapur');
  await lister.getByLabel('Rent (₹ a month)').fill('28000');
  await lister.getByLabel('Deposit (₹)').fill('56000');
  await lister.getByLabel('Maintenance (₹ a month)').fill('2500');
  await lister.getByLabel('Available from').fill('2026-12-15');
  await lister.getByLabel('Best for').selectOption('working');
  await lister.getByLabel('Wi-Fi').check();
  await lister.getByLabel('House rules').fill('No smoking inside.');
  await lister.locator('input[name=photos]').setInputFiles('e2e/fixtures/room.png');
  await lister.getByRole('button', { name: 'Send for review' }).click();
  await expect(lister).toHaveURL(/\/flats\/mine/);
  await expect(lister.getByText('Sent for review. It goes live once we approve it.')).toBeVisible();
  await expect(lister.getByText('Waiting for review')).toBeVisible();
  expect(await liveTitles()).not.toContain(TITLE);

  const admin = await signIn(browser, ADMIN, { next: '/admin/flats' });
  await admin.goto('/admin/flats');
  await expect(admin.getByText('Flat 302, Sai Residency, Road 36, Madhapur')).toBeVisible();
  await expect(admin.getByRole('link', { name: `+91 ${LAKSHMI}` })).toBeVisible();
  await noSeriousAxe(admin);
  await admin.getByRole('button', { name: `Approve ${TITLE}` }).click();
  await expect(admin.getByText('Approved: it shows in search for 30 days')).toBeVisible();

  const seeker = await signIn(browser, ARJUN, { name: 'Arjun Rao', next: '/flats' });
  await seeker.goto('/flats?area=madhapur');
  await seeker.getByRole('link', { name: TITLE }).click();
  await expect(seeker.getByRole('heading', { name: TITLE, exact: true })).toBeVisible();
  await expect(seeker.getByText('Lakshmi D.')).toBeVisible();
  await expect(seeker.getByText('Sai Residency')).toHaveCount(0);
  await expect(seeker.getByText(LAKSHMI)).toHaveCount(0);
  await noSeriousAxe(seeker);
  await seeker.getByLabel('Message').fill('Can I see it on Saturday morning?');
  await seeker.getByRole('button', { name: 'Ask to see it' }).click();
  await expect(seeker.getByText('Request sent.')).toBeVisible();
  await expect(seeker.getByText(/Waiting for Lakshmi D\. to answer/)).toBeVisible();

  await lister.goto('/flats/mine');
  await expect(lister.getByText('Can I see it on Saturday morning?')).toBeVisible();
  await expect(lister.getByRole('link', { name: `+91 ${ARJUN}` })).toBeVisible();
  await lister.getByRole('button', { name: 'Accept Arjun Rao' }).click();
  await expect(lister.getByText('Accepted. They can now see your number.')).toBeVisible();
  await noSeriousAxe(lister);

  await seeker.reload();
  await expect(seeker.getByRole('link', { name: `+91 ${LAKSHMI}` })).toBeVisible();
  await expect(seeker.getByRole('link', { name: 'WhatsApp Lakshmi D.' })).toBeVisible();
});

/** A live listing made and approved through the API. */
async function liveListing(phone: string, title: string) {
  const token = await apiToken(phone);
  const body = { kind: 'room', roomType: 'private', roomFor: 'women', title, area: 'Kondapur', address: 'House 12, Kondapur main road', rent: 9000, furnishing: 'full', availableFrom: '2027-01-01' };
  const res = await fetch(`${API}/flats`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  expect(res.status).toBe(201);
  const { id } = (await res.json()) as { id: string };
  const ok = await fetch(`${API}/admin/flats/${id}/approve`, { method: 'POST', headers: { authorization: `Bearer ${await apiToken(ADMIN)}` } });
  expect(ok.status).toBe(200);
  return id;
}

test('a visit earns the badge; a report reaches the admin, who takes the listing down', async ({ browser }) => {
  const title = 'Private room in a 3 BHK';
  const id = await liveListing(KIRAN, title);

  const admin = await signIn(browser, ADMIN, { next: '/admin/flats' });
  await admin.goto('/admin/flats?status=live');
  await admin.getByRole('button', { name: `Mark ${title} as visited` }).click();
  await expect(admin.getByText('Marked as visited')).toBeVisible();

  const seeker = await signIn(browser, NEHA, { name: 'Neha Shah', next: `/flats/${id}` });
  await seeker.goto(`/flats/${id}`);
  await expect(seeker.getByText(/Visited by Hostels/)).toBeVisible();
  await seeker.getByText('Report this listing').click();
  await seeker.getByLabel('What’s wrong with this listing').fill('Asked for a token amount before showing it');
  await seeker.getByRole('button', { name: 'Send report' }).click();
  await expect(seeker.getByText('Reported. Our team will look at it.')).toBeVisible();

  await admin.goto('/admin/flats');
  await expect(admin.getByText('Asked for a token amount before showing it')).toBeVisible();
  await admin.getByRole('button', { name: `Take down ${title}` }).click();
  await expect(admin.getByText('Taken down. The lister sees the report as the reason.')).toBeVisible();
  await expect(admin.getByText('No open reports')).toBeVisible();
  expect(await liveTitles()).not.toContain(title);
});
