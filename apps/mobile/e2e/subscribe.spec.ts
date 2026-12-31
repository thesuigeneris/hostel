import { expect, test } from '@playwright/test';
import { answerConfirm, OTP, pageErrors, requestsTo } from './helpers';

// The subscribe screen in the app for a person who already holds a bed: login, Pay and release.

const API = process.env.E2E_API_URL!;

async function call(path: string, opts: { body?: unknown; token?: string } = {}) {
  const res = await fetch(`${API}${path}`, {
    method: opts.body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) throw new Error(`${path} ${res.status} ${await res.text()}`);
  return res.json();
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('logging in on the subscribe screen never shows the purchase form to a person holding a bed; Pay sends one code; release asks first', async ({ page, context }) => {
  const errors = pageErrors(page);
  const phone = '9123450002';
  await call('/auth/otp', { body: { phone } });
  const { token } = await call('/auth/verify', { body: { phone, otp: OTP, name: 'Divya Menon' } });
  const [first] = (await call('/hostels?verified=true&limit=1')).items;
  const h = await call(`/hostels/${first.slug}`);
  const room = h.roomTypes.find((r: { bedsAvailable: number }) => r.bedsAvailable > 0);
  await call(`/hostels/${h.id}/subscribe`, { token, body: { roomTypeId: room.id, mealPlan: h.foodAvailable ? 'full' : 'none', diet: 'veg' } });
  context.on('page', (p) => void p.close());
  let slowPlan = true;
  await page.route((url) => url.pathname === '/me/subscription', async (route) => {
    if (slowPlan) await pause(1500);
    await route.continue();
  });

  await page.goto(`/subscribe/${h.slug}`);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code', { exact: true }).fill(OTP);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  const holding = page.getByText(`You’re holding a bed at ${h.name}`);
  const form = page.getByRole('button', { name: 'Continue to payment' });
  let formShown = false;
  await expect
    .poll(async () => {
      if (await form.count()) formShown = true;
      return holding.isVisible();
    }, { intervals: [50], timeout: 15000 })
    .toBe(true);
  expect(formShown).toBe(false);
  slowPlan = false;

  const handoffs = requestsTo(page, 'POST', /^\/auth\/handoff$/);
  await page.route((url) => url.pathname === '/auth/handoff', async (route) => {
    await pause(800);
    await route.continue();
  });
  const pay = page.getByRole('button', { name: /^Pay ₹/ });
  await pay.dblclick();
  await expect.poll(() => handoffs.length).toBe(1);
  await expect(pay).not.toHaveAttribute('aria-busy', 'true');
  expect(handoffs).toHaveLength(1);

  const cancels = requestsTo(page, 'POST', /^\/me\/subscription\/cancel$/);
  const release = page.getByRole('button', { name: 'Release the bed and choose again' });
  const question = 'Release the bed?\n\nSomeone else can take it, and you choose a room and food plan again.';
  await answerConfirm(page, release, question, false);
  await expect(holding).toBeVisible();
  expect(cancels).toHaveLength(0);
  await answerConfirm(page, release, question, true);
  await expect(page.getByText('The bed is released. Pick a room and food plan again.')).toBeVisible();
  await expect(form).toBeVisible();
  expect(cancels).toHaveLength(1);

  // A fresh open while signed in reads the hostel once, after the session check rather than before it.
  const hostelReads = requestsTo(page, 'GET', new RegExp(`^/hostels/${h.slug}$`));
  await page.reload();
  await expect(form).toBeVisible();
  expect(hostelReads).toHaveLength(1);
  expect(errors).toEqual([]);
});
