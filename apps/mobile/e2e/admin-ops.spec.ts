import { expect, test } from '@playwright/test';
import { answerConfirm, logIn, OTP, PHONE, pageErrors, requestsTo } from './helpers';

// Admin console screens: results that land after the admin moved on, actions that ask first, and lists that match their filter.

const API = process.env.E2E_API_URL!;
/** Matches only calls to the API, since several app pages share a path with the API route they load. */
const onApi = (url: URL) => url.origin === new URL(API).origin;

async function call(path: string, opts: { body?: unknown; token?: string; method?: string } = {}) {
  const res = await fetch(`${API}${path}`, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) throw new Error(`${path} ${res.status} ${await res.text()}`);
  return res.json();
}

async function token(phone: string, name?: string): Promise<string> {
  await call('/auth/otp', { body: { phone } });
  return (await call('/auth/verify', { body: { phone, otp: OTP, name } })).token;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** A promise the test resolves itself, to hold a response until the screen has moved on. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((r) => { open = r; });
  return { opened, open };
}

test('payouts generated for one month never show under the month the admin stepped to meanwhile', async ({ page }) => {
  const errors = pageErrors(page);
  const hold = gate();
  await page.route((url) => onApi(url) && url.pathname === '/admin/payouts/generate', async (route) => {
    const { month } = route.request().postDataJSON();
    await hold.opened;
    await route.fulfill({ json: [{ id: 'pay_fake000000001', ownerId: 'usr_fake', hostelId: 'hst_fake', periodMonth: month, grossAmount: 5000, platformFee: 500, netAmount: 4500, status: 'pending', paidAt: null, hostelName: 'Generated Test Hostel' }] });
  });
  await logIn(page, PHONE.admin);
  await page.goto('/admin/payouts');
  const generate = page.getByRole('button', { name: /^Generate for / });
  const asked = await generate.textContent();
  await generate.click();
  await page.getByRole('button', { name: '‹ Prev' }).click();
  await expect(generate).not.toHaveText(asked!);
  hold.open();
  await expect(page.getByText(/^1 payout for /)).toBeVisible();
  await expect(page.getByText('Generated Test Hostel')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('older audit entries asked for before a new search never join the new list', async ({ page }) => {
  const errors = pageErrors(page);
  const event = (n: number, label: string) => ({ id: `aud_fake${String(n).padStart(12, '0')}`, action: 'listing.approve', targetType: 'hostel', targetId: 'hst_fake', summary: `${label} ${n}`, actor: null, createdAt: new Date(Date.UTC(2026, 10, 30) - n * 60_000).toISOString() });
  const hold = gate();
  await page.route((url) => onApi(url) && url.pathname === '/admin/audit', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('before')) {
      await hold.opened;
      return route.fulfill({ json: Array.from({ length: 10 }, (_, i) => event(i + 51, 'Older event')) });
    }
    if (params.get('q')) return route.fulfill({ json: [] });
    return route.fulfill({ json: Array.from({ length: 50 }, (_, i) => event(i + 1, 'Recent event')) });
  });
  await logIn(page, PHONE.admin);
  await page.goto('/admin/audit');
  await expect(page.getByText('Recent event 50', { exact: true })).toBeVisible();

  const older = page.waitForResponse((r) => onApi(new URL(r.url())) && new URL(r.url()).searchParams.has('before'));
  await page.getByRole('button', { name: 'Older entries' }).click();
  await page.getByRole('textbox', { name: 'Search' }).fill('nothing matches this');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText('Nothing logged yet')).toBeVisible();
  hold.open();
  await older;
  await pause(300);
  await expect(page.getByText('Older event 51', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Nothing logged yet')).toBeVisible();

  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByText('Recent event 50', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Older entries' }).click();
  await expect(page.getByText('Older event 60', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Older entries' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the Refunds due count opens the refunds tab, and marking one refunded says so', async ({ page }) => {
  const errors = pageErrors(page);
  const due = {
    id: 'pex_fake000000001', billKind: 'tenant', billId: 'inv_fake', userId: 'usr_fake', amount: 6500, paymentMode: 'razorpay_test', reason: 'bed_taken', status: 'refund_due',
    razorpayOrderId: 'order_fake', razorpayPaymentId: 'pay_fake', createdAt: '2026-12-01T10:00:00.000Z', refundedAt: null, refundNote: null,
    hostelName: 'Sunrise Residency', payer: { id: 'usr_fake', name: 'Test Payer', phone: '9123450030' },
  };
  const done = { ...due, status: 'refunded', refundedAt: '2026-12-12T10:00:00.000Z', refundNote: 'rfnd_test_1' };
  let refunded = false;
  await page.route((url) => onApi(url) && url.pathname.startsWith('/admin/payment-exceptions'), async (route) => {
    if (route.request().method() === 'POST') {
      refunded = true;
      return route.fulfill({ json: done });
    }
    await route.fulfill({ json: [refunded ? done : due] });
  });
  await logIn(page, PHONE.admin);
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Refunds due' }).click();
  await page.getByLabel('Refund reference').fill('rfnd_test_1');
  await answerConfirm(page, page.getByRole('button', { name: 'Mark refunded' }), 'Record this payment as refunded?', true);
  await expect(page.getByText('Marked as refunded')).toBeVisible();
  await expect(page.getByLabel('Refund reference')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('taking down, dismissing and rejecting a live flat ask first; cancelling sends nothing', async ({ page }) => {
  const errors = pageErrors(page);
  const admin = await token(PHONE.admin);
  const title = 'Private room near Kondapur metro';
  const room = { kind: 'room', roomType: 'private', roomFor: 'anyone', title, area: 'Kondapur', address: 'Flat 2A, Botanical Garden Road', rent: 9000, furnishing: 'full', availableFrom: today() };
  const { id } = await call('/flats', { token: await token('9123450020', 'Sana Mirza'), body: room });
  await call(`/admin/flats/${id}/approve`, { token: admin, method: 'POST' });
  await call(`/flats/${id}/report`, { token: await token('9123450021', 'Asha Rao'), body: { reason: 'The photos are from another flat.' } });
  const takedowns = requestsTo(page, 'POST', /\/takedown$/);
  const dismissals = requestsTo(page, 'POST', /\/dismiss$/);
  const rejects = requestsTo(page, 'POST', /^\/admin\/flats\/[^/]+\/reject$/);
  await logIn(page, PHONE.admin);
  await page.goto('/admin/flats');

  await answerConfirm(page, page.getByRole('button', { name: `Take down ${title}` }), `Take down ${title}? It leaves search at once and the lister sees the report as the reason.`, false);
  await answerConfirm(page, page.getByRole('button', { name: `Dismiss the report about ${title}` }), `Dismiss the report about ${title}? The listing stays up.`, true);
  await expect(page.getByText('Report dismissed')).toBeVisible();
  expect(takedowns).toHaveLength(0);
  expect(dismissals).toHaveLength(1);

  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await page.getByLabel(`Why ${title} is refused`).fill('Photos do not match the address.');
  const reject = page.getByRole('button', { name: `Reject ${title}` });
  const question = `Reject ${title}? It leaves search at once and the lister sees why.`;
  await answerConfirm(page, reject, question, false);
  await pause(300);
  expect(rejects).toHaveLength(0);
  await answerConfirm(page, reject, question, true);
  await expect(page.getByText('Rejected. The lister sees why.')).toBeVisible();
  expect(rejects).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('a listing status picked while another loads shows loading, never the previous status cards', async ({ page }) => {
  const errors = pageErrors(page);
  await page.route((url) => onApi(url) && url.pathname === '/admin/listing-queue', async (route) => {
    if (new URL(route.request().url()).searchParams.get('status') === 'live') await pause(1500);
    await route.continue();
  });
  await logIn(page, PHONE.admin);
  await page.goto('/admin/listings');
  await expect(page.getByRole('button', { name: 'Approve' }).or(page.getByText('No pending listings')).first()).toBeVisible();
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await expect(page.getByText('No pending listings')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Public page' }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('two quick partner toggles both stay, and a double tap on Add creates one partner', async ({ page }) => {
  const errors = pageErrors(page);
  const admin = await token(PHONE.admin);
  await page.route((url) => onApi(url) && /^\/admin\/food-partners\/[^/]+$/.test(url.pathname), async (route) => {
    if (route.request().method() === 'PATCH') await pause(1000);
    await route.continue();
  });
  const patched: string[] = [];
  page.on('response', (r) => {
    if (r.request().method() === 'PATCH' && /\/admin\/food-partners\//.test(r.url())) patched.push(r.url());
  });
  await logIn(page, PHONE.admin);
  await page.goto('/admin/food');
  await page.getByRole('button', { name: 'Deactivate EatSure' }).click();
  await page.getByRole('button', { name: 'Deactivate FreshMenu' }).click();
  await expect.poll(() => patched.length).toBe(2);
  await expect(page.getByRole('button', { name: 'Activate EatSure' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Activate FreshMenu' })).toBeVisible();
  for (const name of ['EatSure', 'FreshMenu']) {
    await page.getByRole('button', { name: `Activate ${name}` }).click();
    await expect(page.getByRole('button', { name: `Deactivate ${name}` })).toBeVisible();
  }

  const adds = requestsTo(page, 'POST', /^\/admin\/food-partners$/);
  await page.getByLabel('Name').fill('Spice Route Kitchen');
  await page.getByLabel('Cuisine').fill('Hyderabadi meals');
  await page.getByRole('button', { name: 'Add', exact: true }).dblclick();
  await expect(page.getByText('Food partner added')).toBeVisible();
  await expect(page.getByText('Spice Route Kitchen', { exact: true })).toHaveCount(1);
  expect(adds).toHaveLength(1);
  const added = (await call('/admin/food-partners', { token: admin })).find((p: { name: string }) => p.name === 'Spice Route Kitchen');
  await call(`/admin/food-partners/${added.id}`, { token: admin, method: 'PATCH', body: { active: false } });
  expect(errors).toEqual([]);
});
