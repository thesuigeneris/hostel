import { expect, type Page, test } from '@playwright/test';
import { answerConfirm, logIn, OTP, PHONE, pageErrors, requestsTo } from './helpers';

// Owner home, listing, rooms and plan screens: partial failures shown where they happen, and edits that survive reloads.

const API = process.env.E2E_API_URL!;
/** Matches only calls to the API, since several app pages share a path with the API route they load. */
const onApi = (url: URL) => url.origin === new URL(API).origin;
const OFFLINE = "Can't reach the server. Check your connection.";

async function call(path: string, opts: { body?: unknown; token?: string; method?: string } = {}) {
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) throw new Error(`${path} ${res.status} ${await res.text()}`);
  return res.json();
}

async function token(phone: string, name?: string, role?: 'owner'): Promise<string> {
  await call('/auth/otp', { body: { phone } });
  return (await call('/auth/verify', { body: { phone, otp: OTP, name, role } })).token;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hostelIdOf = async (slug: string): Promise<string> => (await call(`/hostels/${slug}`)).id;

/** Fails the next API call this predicate matches, once it is armed. */
async function failOnce(page: Page, match: (url: URL, method: string) => boolean) {
  const armed = { on: false };
  await page.route((url) => onApi(url), async (route) => {
    if (armed.on && match(new URL(route.request().url()), route.request().method())) {
      armed.on = false;
      return route.abort('failed');
    }
    await route.fallback();
  });
  return armed;
}

/** Hides then shows the page, which the app reads as leaving for the browser and coming back. */
async function leaveAndReturn(page: Page) {
  for (const state of ['hidden', 'visible']) {
    await page.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  }
}

test.describe('a new listing', () => {
  test.use({ geolocation: { latitude: 17.4401, longitude: 78.3489 }, permissions: ['geolocation'] });

  test('needs a placed pin, shows its creation notice once, and keeps room edits through reloads', async ({ page }) => {
    const errors = pageErrors(page);
    const phone = '9123450050';
    const owner = await token(phone, 'Lakshmi Prasad', 'owner');
    const creates = requestsTo(page, 'POST', /^\/owner\/hostels$/);
    await logIn(page, phone);
    await page.goto('/owner/hostels/new');
    await page.getByRole('textbox', { name: 'Hostel name' }).fill('Lotus Residency');
    await page.getByRole('textbox', { name: 'Area' }).fill('Gachibowli');
    await page.getByRole('textbox', { name: 'Street address' }).fill('Plot 4, Telecom Nagar');
    await page.getByRole('textbox', { name: 'Contact phone' }).fill(phone);
    await page.getByRole('button', { name: 'Create listing' }).click();
    await expect(page.getByText('Map pin: tap the map, drag the pin to your gate, or use your current location.')).toBeVisible();
    expect(creates).toHaveLength(0);

    await page.getByRole('button', { name: 'Use my current location' }).click();
    await expect(page.getByRole('textbox', { name: 'Latitude' })).toHaveValue('17.440100');
    await expect(page.getByRole('textbox', { name: 'Longitude' })).toHaveValue('78.348900');
    await page.getByRole('button', { name: 'Create listing' }).click();
    const created = page.getByText('Listing created. Add your rooms next.');
    await expect(created).toBeVisible();
    await expect(page).not.toHaveURL(/ok=/);
    const hostelId = new URL(page.url()).pathname.split('/')[3]!;
    await page.goto(`/owner/hostels/${hostelId}/listing`);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Add a room type' })).toBeVisible();
    await expect(created).toHaveCount(0);

    // A room added while the reload after it fails says so, instead of only reporting success.
    const fail = await failOnce(page, (url, method) => method === 'GET' && url.pathname === `/owner/hostels/${hostelId}`);
    let armedOnce = false;
    page.on('request', (r) => {
      if (!armedOnce && r.method() === 'POST' && new URL(r.url()).pathname === `/owner/hostels/${hostelId}/rooms`) {
        armedOnce = true;
        fail.on = true;
      }
    });
    const rent = page.getByRole('textbox', { name: 'Rent /month' });
    const total = page.getByRole('textbox', { name: 'Total beds' });
    const free = page.getByRole('textbox', { name: 'Beds free' });
    await rent.last().fill('9000');
    await total.last().fill('10');
    await free.last().fill('10');
    await page.getByRole('button', { name: 'Add room' }).click();
    await expect(page.getByText('Room added')).toBeVisible();
    await expect(page.getByText(OFFLINE)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Private room' })).toBeVisible();

    // An unsaved edit survives a reload that changed the counts and moved its card, and saving it keeps the bookings made meanwhile.
    const card = (title: string) => page.locator('div').filter({ has: page.getByRole('heading', { name: title, exact: true }) }).filter({ has: rent }).last();
    const privateRoom = card('Private room');
    await privateRoom.getByRole('textbox', { name: 'Rent /month' }).fill('9500');
    const [room] = (await call(`/owner/hostels/${hostelId}`, { token: owner })).roomTypes;
    await call(`/owner/rooms/${room.id}`, { token: owner, method: 'PATCH', body: { monthlyRent: 9000, advanceAmount: 0, totalBeds: 10, bedsAvailable: 7, totalBedsWas: 10, bedsAvailableWas: 10 } });
    await rent.last().fill('7000');
    await total.last().fill('6');
    await free.last().fill('6');
    await page.getByRole('button', { name: 'Add room' }).click();
    await expect(page.getByRole('heading', { name: '2 sharing' })).toBeVisible();
    await expect(rent.first()).toHaveValue('7000');
    await expect(privateRoom.getByRole('textbox', { name: 'Rent /month' })).toHaveValue('9500');
    await expect(privateRoom.getByRole('textbox', { name: 'Beds free' })).toHaveValue('10');
    await privateRoom.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Room updated')).toBeVisible();
    await expect(privateRoom.getByRole('textbox', { name: 'Beds free' })).toHaveValue('7');
    const saved = (await call(`/owner/hostels/${hostelId}`, { token: owner })).roomTypes.find((r: { id: string }) => r.id === room.id);
    expect([saved.monthlyRent, saved.bedsAvailable]).toEqual([9500, 7]);
    expect(errors).toEqual([]);
  });
});

test('photo changes wait for each other, a save keeps photos removed meanwhile, and each result shows once', async ({ page }) => {
  const errors = pageErrors(page);
  const hostelId = await hostelIdOf('royal-stay-kondapur');
  let holdSave = false;
  let releaseSave!: () => void;
  const saveHeld = new Promise<void>((r) => { releaseSave = r; });
  await page.route((url) => onApi(url), async (route) => {
    const { pathname } = new URL(route.request().url());
    const method = route.request().method();
    if (method === 'DELETE' && /\/photos\/[^/]+$/.test(pathname)) await pause(1000);
    if (method === 'PATCH' && pathname === `/owner/hostels/${hostelId}` && holdSave) await saveHeld;
    await route.fallback();
  });
  await logIn(page, '9000000005');
  await page.goto(`/owner/hostels/${hostelId}/listing`);
  const photos = page.getByRole('img', { name: /, view \d+$/ });
  await expect(photos).toHaveCount(3);

  await answerConfirm(page, page.getByRole('button', { name: 'Remove photo 3' }), 'Remove this photo from your listing?', true);
  await expect(page.getByRole('button', { name: 'Remove photo 2' })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('Photo removed')).toHaveCount(1);
  await expect(photos).toHaveCount(2);

  holdSave = true;
  await page.getByRole('button', { name: 'Save changes' }).click();
  await answerConfirm(page, page.getByRole('button', { name: 'Remove photo 2' }), 'Remove this photo from your listing?', true);
  await expect(photos).toHaveCount(1);
  releaseSave();
  await expect(page.getByText('Saved', { exact: true })).toHaveCount(1);
  await expect(photos).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a save that ends while a photo change is running keeps the photo buttons locked until it ends', async ({ page }) => {
  const errors = pageErrors(page);
  const hostelId = await hostelIdOf('techie-nest-hitech-city');
  let releaseCover!: () => void;
  const coverHeld = new Promise<void>((r) => { releaseCover = r; });
  await page.route((url) => onApi(url) && url.pathname === `/owner/hostels/${hostelId}/photos/order`, async (route) => {
    await coverHeld;
    await route.fallback();
  });
  await logIn(page, '9000000005');
  await page.goto(`/owner/hostels/${hostelId}/listing`);
  await expect(page.getByRole('img', { name: /, view \d+$/ })).toHaveCount(3);

  await page.getByRole('button', { name: 'Make photo 2 the cover' }).click();
  const other = page.getByRole('button', { name: 'Make photo 3 the cover' });
  await expect(other).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved', { exact: true })).toHaveCount(1);
  await expect(other).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('button', { name: 'Add a photo' })).toHaveAttribute('aria-disabled', 'true');

  releaseCover();
  await expect(page.getByText('Cover photo set')).toHaveCount(1);
  await expect(other).not.toHaveAttribute('aria-disabled', 'true');
  expect(errors).toEqual([]);
});

test('a plan change that went through shows even when the hostel reload after it fails', async ({ page }) => {
  const errors = pageErrors(page);
  const hostelId = await hostelIdOf('techie-nest-hitech-city');
  const real = await call(`/owner/hostels/${hostelId}/plan`, { token: await token('9000000005') });
  const pro = { ...real, plan: { id: 'opl_fake000000001', hostelId, plan: 'pro', pendingPlan: null, pendingPlanOn: null, startDate: '2026-12-12', trialEndsOn: null, suspended: false } };
  const fail = await failOnce(page, (url, method) => method === 'GET' && url.pathname === `/owner/hostels/${hostelId}`);
  await page.route((url) => onApi(url) && url.pathname === `/owner/hostels/${hostelId}/plan`, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    fail.on = true;
    await route.fulfill({ json: pro });
  });
  await logIn(page, '9000000005');
  await page.goto(`/owner/hostels/${hostelId}/plan`);
  await page.getByRole('button', { name: 'Switch to Pro' }).click();
  await expect(page.getByText(OFFLINE)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Switch to Pro' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Switch to Free' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the plan screen, My Stay and subscribe reload when the app comes back from the browser', async ({ page }) => {
  const errors = pageErrors(page);
  const hostelId = await hostelIdOf('sunrise-residency-gachibowli');
  const plans = requestsTo(page, 'GET', new RegExp(`^/owner/hostels/${hostelId}/plan$`));
  await logIn(page, PHONE.owner);
  await page.goto(`/owner/hostels/${hostelId}/plan`);
  await expect(page.getByText('How billing works')).toBeVisible();
  const before = plans.length;
  await leaveAndReturn(page);
  await expect.poll(() => plans.length).toBe(before + 1);

  const stays = requestsTo(page, 'GET', /^\/me\/invoices$/);
  await logIn(page, PHONE.tenant);
  await page.goto('/stay');
  await expect.poll(() => stays.length).toBeGreaterThan(0);
  const seen = stays.length;
  await leaveAndReturn(page);
  await expect.poll(() => stays.length).toBeGreaterThan(seen);

  const subs = requestsTo(page, 'GET', /^\/me\/subscription$/);
  await page.goto('/subscribe/sunrise-residency-gachibowli');
  await expect.poll(() => subs.length).toBeGreaterThan(0);
  const asked = subs.length;
  await leaveAndReturn(page);
  await expect.poll(() => subs.length).toBeGreaterThan(asked);
  expect(errors).toEqual([]);
});

type HomeRow = { hostel: { id: string }; detail: unknown; insights: unknown };

/** Rewrites the next owner home answer once it is armed, as if parts of it had failed to load on the server. */
async function degradeHomeOnce(page: Page, change: (rows: HomeRow[]) => void) {
  const armed = { on: false };
  await page.route((url) => onApi(url) && url.pathname === '/owner/home', async (route) => {
    if (!armed.on) return route.fallback();
    armed.on = false;
    const response = await route.fetch();
    const rows = (await response.json()) as HomeRow[];
    change(rows);
    await route.fulfill({ response, json: rows });
  });
  return armed;
}

test('one hostel that fails to load is marked on its own card; the rest of the home screen still shows', async ({ page }) => {
  const errors = pageErrors(page);
  const owned: { id: string }[] = await call('/owner/hostels', { token: await token(PHONE.owner) });
  const sunrise = await hostelIdOf('sunrise-residency-gachibowli');
  const blueroof = await hostelIdOf('blueroof-kondapur');
  const degraded = await degradeHomeOnce(page, (rows) => {
    for (const row of rows) {
      if (row.hostel.id === sunrise) row.detail = null;
      if (row.hostel.id === blueroof) row.insights = null;
    }
  });
  await logIn(page, PHONE.owner);
  degraded.on = true;
  const homeReads = requestsTo(page, 'GET', /^\/owner\/home$/);
  const hostelReads = requestsTo(page, 'GET', /^\/owner\/hostels\/[^/]+(\/insights)?$/);
  await page.goto('/owner');
  const partial = page.getByText('Some hostel details did not load, so the figures may be incomplete.');
  await expect(partial).toBeVisible();
  await expect(page.getByText(/· details did not load$/)).toHaveCount(1);
  await expect(page.getByText('The plan bill could not be checked just now.')).toHaveCount(1);
  await expect(page.getByRole('link', { name: /^Manage / })).toHaveCount(owned.length);
  // Every hostel arrives in one request; the home screen never reads hostels one at a time.
  expect(homeReads).toHaveLength(1);
  expect(hostelReads).toEqual([]);

  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(partial).toHaveCount(0);
  await expect(page.getByText(/· details did not load$/)).toHaveCount(0);
  await expect(page.getByText('The plan bill could not be checked just now.')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Manage / })).toHaveCount(owned.length);
  expect(homeReads).toHaveLength(2);
  expect(hostelReads).toEqual([]);
  expect(errors).toEqual([]);
});

test('a hostel manager who logs in reaches their hostels without being turned away first', async ({ page }) => {
  const errors = pageErrors(page);
  const owner = await token(PHONE.owner);
  const hostelId = await hostelIdOf('sunrise-residency-gachibowli');
  const phone = '9123450041';
  const member = await call(`/owner/hostels/${hostelId}/team`, { token: owner, body: { phone, name: 'Farhan Ali', role: 'manager' } });
  try {
    await page.route((url) => onApi(url) && url.pathname === '/me', async (route) => {
      await pause(1500);
      await route.fallback();
    });
    await page.goto('/login?next=/owner');
    await page.getByLabel('Mobile number').fill(phone);
    await page.getByRole('button', { name: 'Send code' }).click();
    await page.getByLabel('Code', { exact: true }).fill(OTP);
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    const refused = page.getByText('This is for hostel owners');
    let refusedShown = false;
    await expect
      .poll(async () => {
        if (await refused.count()) refusedShown = true;
        return page.getByText('Hostels you help run').isVisible();
      }, { intervals: [50], timeout: 15000 })
      .toBe(true);
    expect(refusedShown).toBe(false);
  } finally {
    await call(`/owner/hostels/${hostelId}/team/${member.id}`, { token: owner, method: 'DELETE' });
  }
  expect(errors).toEqual([]);
});
