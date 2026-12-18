import { istDate, monthLabel, monthOf, rupees } from '@hostels/shared';
import { expect, test } from '@playwright/test';
import { answerConfirm, logIn, OTP, PHONE, pageErrors, requestsTo } from './helpers';

// Screens that load per choice act only on the latest one: a slow answer for an earlier choice never takes over.

const API = process.env.E2E_API_URL!;
const RESIDENT = '9555500921';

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

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('while another month loads, the rent rows of the month that was on screen cannot be acted on', async ({ page }) => {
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
  const today = istDate();
  const month = monthOf(today);
  const [year, mon] = month.split('-').map(Number) as [number, number];
  const earlier = mon === 1 ? `${year - 1}-12` : `${year}-${String(mon - 1).padStart(2, '0')}`;
  const added = await call(`/owner/hostels/${hostel.id}/residents`, { token: owner, body: { phone: RESIDENT, name: 'Meera Iyer', monthlyRent: 8000, startDate: today } });
  await call(`/me/residencies/${added.id}/accept`, { token: await token(RESIDENT), method: 'POST' });

  await logIn(page, PHONE.owner);
  await page.goto(`/owner/hostels/${hostel.id}/rent`);
  await expect(page.getByText('Meera Iyer')).toBeVisible();

  const held: string[] = [];
  await page.route(
    (url) => url.pathname === `/owner/hostels/${hostel.id}/rent` && url.searchParams.get('month') === earlier,
    async (route) => {
      held.push(route.request().url());
      await wait(2000);
      await route.continue();
    },
  );
  await page.getByRole('button', { name: '‹ Prev' }).click();
  await expect.poll(() => held.length).toBe(1);
  // The earlier sheet is still on its way, so this month's row is already gone rather than shown under the new month.
  expect(await page.getByText('Meera Iyer').count()).toBe(0);
  await expect(page.getByText(`Due in ${monthLabel(earlier)}`)).toBeVisible();
  await expect(page.getByText('Meera Iyer')).toHaveCount(0);

  await page.getByRole('button', { name: 'Next ›' }).click();
  await expect(page.getByText(`Due in ${monthLabel(month)}`)).toBeVisible();
  await expect(page.getByText('Meera Iyer')).toBeVisible();
  expect(held).toHaveLength(1);
  expect(errors).toEqual([]);
});

const shiftMonth = (m: string, by: number) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

const MONTH_SCREENS = [
  { name: 'money', phone: PHONE.owner, page: (id: string) => `/owner/hostels/${id}/money`, data: (id: string) => `/owner/hostels/${id}/profit`, back: 0 },
  { name: 'dashboard', phone: PHONE.owner, page: (id: string) => `/owner/hostels/${id}/dashboard`, data: (id: string) => `/owner/hostels/${id}/insights`, back: 0 },
  { name: 'payouts', phone: PHONE.admin, page: () => '/admin/payouts', data: () => '/admin/payouts', back: -1 },
];

for (const screen of MONTH_SCREENS) {
  test(`the ${screen.name} screen shows a month's figures only once that month has loaded`, async ({ page }) => {
    const errors = pageErrors(page);
    const owner = await token(PHONE.owner);
    const hostels: { id: string; status: string }[] = await call('/owner/hostels', { token: owner });
    let id = '';
    for (const h of hostels.filter((x) => x.status === 'live')) {
      if ((await call(`/owner/hostels/${h.id}`, { token: owner })).plan.effective !== 'free') {
        id = h.id;
        break;
      }
    }
    const shown = shiftMonth(monthOf(istDate()), screen.back);
    const earlier = shiftMonth(shown, -1);

    await logIn(page, screen.phone);
    await page.goto(screen.page(id));
    await expect(page.getByText(monthLabel(shown), { exact: true })).toBeVisible();
    const held: string[] = [];
    await page.route(
      (url) => url.pathname === screen.data(id) && url.searchParams.get('month') === earlier,
      async (route) => {
        held.push(route.request().url());
        await wait(2000);
        await route.continue();
      },
    );
    await page.getByRole('button', { name: '‹ Prev' }).click();
    await expect.poll(() => held.length).toBe(1);
    // While the earlier month loads, neither the old figures nor the new month's label is on screen.
    expect(await page.getByText(monthLabel(shown), { exact: true }).count()).toBe(0);
    expect(await page.getByText(monthLabel(earlier), { exact: true }).count()).toBe(0);
    await expect(page.getByText(monthLabel(earlier), { exact: true })).toBeVisible();
    expect(held).toHaveLength(1);
    expect(errors).toEqual([]);
  });
}

test('the move screen fills the room list only from the latest hostel picked', async ({ page }) => {
  const errors = pageErrors(page);
  const tenant = await token(PHONE.tenant);
  const mine = await call('/me/subscription', { token: tenant });
  const { items }: { items: { slug: string; name: string; area: string }[] } = await call('/hostels?verified=true&limit=50');
  const choices: { slug: string; name: string; area: string; rooms: string[] }[] = [];
  for (const h of items.filter((x) => x.slug !== mine.hostel.slug)) {
    const detail: { roomTypes: { id: string; monthlyRent: number; bedsAvailable: number }[] } = await call(`/hostels/${h.slug}`);
    const rooms = detail.roomTypes.filter((x) => x.id !== mine.roomType.id && x.bedsAvailable > 0).map((r) => `${rupees(r.monthlyRent)} /month · ${r.bedsAvailable} free`);
    if (rooms.length > 0) choices.push({ ...h, rooms });
  }
  const slow = choices[0]!;
  const fast = choices.find((h) => h.slug !== slow.slug && !h.rooms.includes(slow.rooms[0]!))!;
  const fastRoom = page.getByText(fast.rooms[0]!, { exact: true });
  const slowRoom = page.getByText(slow.rooms[0]!, { exact: true });

  await logIn(page, PHONE.tenant);
  await page.goto('/move');
  await expect(page.getByRole('button', { name: `${fast.name} · ${fast.area}` })).toBeVisible();
  await page.route(
    (url) => url.pathname === `/hostels/${slow.slug}`,
    async (route) => {
      await wait(2000);
      await route.continue();
    },
  );
  const slowArrived = page.waitForResponse((r) => new URL(r.url()).pathname === `/hostels/${slow.slug}`);
  await page.getByRole('button', { name: `${slow.name} · ${slow.area}` }).click();
  await page.getByRole('button', { name: `${fast.name} · ${fast.area}` }).click();
  await expect(fastRoom).toBeVisible();

  await slowArrived;
  await wait(300);
  // The answer for the hostel picked first arrived last and leaves the room list of the hostel picked second.
  await expect(fastRoom).toBeVisible();
  expect(await slowRoom.count()).toBe(0);
  expect(errors).toEqual([]);
});

test('changing week with unsaved menu edits asks first: Cancel keeps them, Discard loads the other week', async ({ page }) => {
  const errors = pageErrors(page);
  const owner = await token(PHONE.owner);
  const hostels: { id: string; status: string }[] = await call('/owner/hostels', { token: owner });
  let id = '';
  for (const h of hostels.filter((x) => x.status === 'live')) {
    if ((await call(`/owner/hostels/${h.id}`, { token: owner })).plan.effective === 'partner') {
      id = h.id;
      break;
    }
  }

  await logIn(page, PHONE.owner);
  await page.goto(`/owner/hostels/${id}/menu`);
  const theme = page.getByLabel('Theme');
  const thisWeek = page.getByText(/^Week of .* \(this week\)$/);
  await expect(thisWeek).toBeVisible();
  await theme.fill('Andhra week');
  const loads = requestsTo(page, 'GET', new RegExp(`^/owner/hostels/${id}/menus/`));
  const next = page.getByRole('button', { name: 'Next ›' });
  const question = 'Discard the unsaved changes to this week?';

  await answerConfirm(page, next, question, false);
  await expect(thisWeek).toBeVisible();
  await expect(theme).toHaveValue('Andhra week');
  await answerConfirm(page, next, question, true);
  await expect(thisWeek).toHaveCount(0);
  await expect(page.getByText(/^Week of /)).toBeVisible();
  await expect(theme).not.toHaveValue('Andhra week');
  expect(loads).toHaveLength(1);
  expect(errors).toEqual([]);
});
