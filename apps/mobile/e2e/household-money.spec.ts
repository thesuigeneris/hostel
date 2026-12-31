import { expect, type Page, test } from '@playwright/test';
import { answerConfirm, logIn, OTP, PHONE, pageErrors, requestsTo } from './helpers';

// PRP-25 in the app: a budget nudge, the price board, and a group order that splits into who owes whom.

const HOUSEMATE = '9555500302';
const API = process.env.E2E_API_URL!;

/** Sends one JSON request straight to the API, for setup an admin does on the website. */
async function send(method: string, path: string, body: unknown, token?: string) {
  const res = await fetch(`${API}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  return res.json();
}

/** Signs the current person out (the app keeps the session in local storage on the web build) and another in. */
async function switchTo(page: Page, phone: string) {
  await page.evaluate(() => localStorage.clear());
  await logIn(page, phone);
}

test('a housemate budgets, compares one item across apps, and records a group order the resident added to', async ({ page }) => {
  const errors = pageErrors(page);
  await logIn(page, PHONE.tenant);
  await page.goto('/households');
  await page.getByLabel('Name', { exact: true }).fill('Room 5C');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Who owes whom' })).toBeVisible();
  await page.waitForURL(/\/households\/hh_/);
  const home = new URL(page.url()).pathname;
  await page.getByLabel('Their name').fill('Meena Rao');
  await page.getByLabel('Their mobile number').fill(HOUSEMATE);
  await page.getByRole('button', { name: 'Invite', exact: true }).click();
  await expect(page.getByText(/^Invited\./)).toBeVisible();

  await switchTo(page, HOUSEMATE);
  await page.goto('/households');
  await page.getByRole('button', { name: 'Join Room 5C' }).click();
  await expect(page.getByRole('heading', { name: 'Who owes whom' })).toBeVisible();
  await page.getByLabel('What was it').fill('Milk and bread');
  await page.getByLabel('Amount (₹)').fill('300');
  await page.getByRole('button', { name: 'Zepto', exact: true }).click();
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page.getByText('Expense added')).toBeVisible();

  // Spending: a budget that is not a number is refused on the phone; a real one shows the near-budget nudge.
  await page.getByRole('link', { name: 'Spending', exact: true }).click();
  await page.waitForURL(/\/households\/insights\//);
  await expect(page.getByText('Nothing stands out this month.')).toBeVisible();
  const budgets = requestsTo(page, 'PUT', /^\/households\/[^/]+\/budgets\/groceries$/);
  await page.getByLabel('Budget for a month (₹)').fill('abc');
  await page.getByRole('button', { name: 'Save budget' }).click();
  await expect(page.getByText('Amount: enter a whole number of rupees')).toBeVisible();
  expect(budgets).toHaveLength(0);
  await page.getByLabel('Budget for a month (₹)').fill('350');
  await page.getByRole('button', { name: 'Save budget' }).click();
  await expect(page.getByText('Budget saved')).toBeVisible();
  expect(budgets).toHaveLength(1);
  await expect(page.getByText('Groceries is at ₹300 of its ₹350 budget.')).toBeVisible();
  await expect(page.getByText('1 order', { exact: true })).toBeVisible();

  // Prices: two quotes for one item show what waiting a day saves.
  await page.goto(home);
  await page.getByRole('link', { name: 'Prices', exact: true }).click();
  await page.waitForURL(/\/households\/prices\//);
  await expect(page.getByText('No prices yet')).toBeVisible();
  await page.getByLabel('Item', { exact: true }).fill('Toned milk 1 litre');
  await page.getByLabel('Price (₹)').fill('62');
  await page.getByRole('button', { name: 'Note price' }).click();
  await expect(page.getByText('Price noted')).toBeVisible();
  await page.getByLabel('Item', { exact: true }).fill('Toned milk 1 litre');
  await page.getByRole('button', { name: 'Amazon', exact: true }).click();
  await page.getByLabel('Price (₹)').fill('48');
  await page.getByRole('button', { name: 'Tomorrow', exact: true }).click();
  await page.getByRole('button', { name: 'Note price' }).click();
  await expect(page.getByText('Need it now: Zepto at ₹62. Can wait: Amazon tomorrow saves ₹14.')).toBeVisible();

  // A group order: the housemate starts it, the resident adds an item but cannot record it.
  await page.goto(home);
  await page.getByRole('link', { name: 'Group orders', exact: true }).click();
  await page.waitForURL(/\/households\/orders\//);
  const orders = new URL(page.url()).pathname;
  await page.getByLabel('What for').fill('Weekend groceries');
  await page.getByRole('button', { name: 'Blinkit', exact: true }).click();
  await page.getByRole('button', { name: 'Start order' }).click();
  await expect(page.getByText('Order started. Everyone can add their items now.')).toBeVisible();
  await page.getByLabel('Your item').fill('Bread');
  await page.getByLabel('Its price (₹)').fill('40');
  await page.getByRole('button', { name: 'Add an item to Weekend groceries' }).click();
  await expect(page.getByText('Item added')).toBeVisible();

  await switchTo(page, PHONE.tenant);
  await page.goto(orders);
  await expect(page.getByText('Meena Rao places this order and records it once it is paid.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Record and split Weekend groceries' })).toHaveCount(0);
  await page.getByLabel('Your item').fill('Eggs');
  await page.getByLabel('Its price (₹)').fill('90');
  await page.getByRole('button', { name: 'Add an item to Weekend groceries' }).click();
  await expect(page.getByText('Item added')).toBeVisible();

  // Recording asks first: Cancel sends nothing, Record sends one request and splits the order.
  await switchTo(page, HOUSEMATE);
  await page.goto(orders);
  await expect(page.getByText(/^So far ₹130/)).toBeVisible();
  await page.getByLabel('Delivery fee (₹)').fill('30');
  const places = requestsTo(page, 'POST', /^\/households\/[^/]+\/group-orders\/[^/]+\/place$/);
  const record = page.getByRole('button', { name: 'Record and split Weekend groceries' });
  const question = "Record this order and split it? Each person's share goes into who owes whom.";
  await answerConfirm(page, record, question, false);
  expect(places).toHaveLength(0);
  await answerConfirm(page, record, question, true);
  await expect(page.getByText('Order recorded and split. It shows in who owes whom.')).toBeVisible();
  expect(places).toHaveLength(1);
  await expect(page.getByText('₹160 · Meena Rao ₹55 · Demo Tenant ₹105')).toBeVisible();

  // The resident owes half the milk and bread plus their order share.
  await switchTo(page, PHONE.tenant);
  await page.goto(home);
  await expect(page.getByText('Demo Tenant pays Meena Rao ₹255')).toBeVisible();
  expect(errors).toEqual([]);
});

test('an offer matched to groceries shows on the spending screen of a home that buys groceries, until it is switched off', async ({ page }) => {
  const errors = pageErrors(page);
  await send('POST', '/auth/otp', { phone: PHONE.admin });
  const { token } = await send('POST', '/auth/verify', { phone: PHONE.admin, otp: OTP });
  const brand = await send('POST', '/admin/brands', { name: 'App Grocers', link: 'https://example.com' }, token);
  const offer = await send('POST', '/admin/offers', { brandId: brand.id, title: '₹75 off a grocery order', code: 'APP75', startsOn: '2026-01-01', endsOn: '2099-12-31', audience: 'everyone', spendCategory: 'groceries' }, token);

  await logIn(page, PHONE.tenant);
  await page.goto('/households');
  await page.getByLabel('Name', { exact: true }).fill('Room 6D');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Who owes whom' })).toBeVisible();
  await page.waitForURL(/\/households\/hh_/);
  await page.getByLabel('What was it').fill('Vegetables');
  await page.getByLabel('Amount (₹)').fill('400');
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page.getByText('Expense added')).toBeVisible();

  await page.getByRole('link', { name: 'Spending', exact: true }).click();
  await page.waitForURL(/\/households\/insights\//);
  const spending = new URL(page.url()).pathname;
  await expect(page.getByText('App Grocers · matches your groceries spending')).toBeVisible();

  // Next stays on the current month; the month before has no spending, so it shows no offer.
  const thisMonth = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 7);
  const [year, monthNo] = thisMonth.split('-').map(Number) as [number, number];
  const lastMonth = monthNo === 1 ? `${year - 1}-12` : `${year}-${String(monthNo - 1).padStart(2, '0')}`;
  const reads = requestsTo(page, 'GET', /^\/households\/[^/]+\/insights$/);
  await page.getByRole('button', { name: 'Next ›' }).click();
  await page.getByRole('button', { name: '‹ Prev' }).click();
  await expect(page.getByText('Nothing recorded for this month or the one before.')).toBeVisible();
  await expect(page.getByText('Offers for what you spend on')).toHaveCount(0);
  await page.getByRole('button', { name: 'Next ›' }).click();
  await expect(page.getByText('App Grocers · matches your groceries spending')).toBeVisible();
  expect(reads.map((u) => new URL(u).searchParams.get('month'))).toEqual([lastMonth, thisMonth]);

  await page.getByRole('button', { name: 'See the offer: ₹75 off a grocery order' }).click();
  await page.waitForURL(/\/offers$/);
  await expect(page.getByRole('button', { name: 'Get the code for App Grocers: ₹75 off a grocery order' })).toBeVisible();

  await send('PATCH', `/admin/offers/${offer.id}`, { active: false }, token);
  await page.goto(spending);
  await expect(page.getByText('What stands out')).toBeVisible();
  await expect(page.getByText('Offers for what you spend on')).toHaveCount(0);
  expect(errors).toEqual([]);
});
