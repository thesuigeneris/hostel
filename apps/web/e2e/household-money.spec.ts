import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { setApiClock } from './a11y';
import { ADMIN, DEMO_TENANT, signIn } from './helpers';

// PRP-25: a shared home's budgets, price board and group order, end to end between two members.

const HOUSEMATE = '9555500202';

async function noSeriousAxe(page: Page) {
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
}

test.beforeAll(async () => {
  await setApiClock(0);
});

test('a budget nudges, the price board shows what waiting saves, and a group order splits into who owes whom', async ({ browser }) => {
  const asha = await signIn(browser, DEMO_TENANT, { next: '/households' });
  await asha.goto('/households');
  await asha.getByLabel('Name', { exact: true }).fill('Flat 404');
  await asha.getByRole('button', { name: 'Create' }).click();
  await expect(asha.getByRole('heading', { name: 'Flat 404', exact: true })).toBeVisible();
  const home = asha.url().split('?')[0]!;
  await asha.getByLabel('Their name').fill('Meena Rao');
  await asha.getByLabel('Their mobile number').fill(HOUSEMATE);
  await asha.getByRole('button', { name: 'Invite' }).click();
  await expect(asha.getByText(/^Invited\./)).toBeVisible();

  const meena = await signIn(browser, HOUSEMATE, { name: 'Meena Rao', next: '/households' });
  await meena.goto('/households');
  await meena.getByRole('button', { name: 'Join Flat 404' }).click();
  await expect(meena.getByRole('heading', { name: 'Flat 404', exact: true })).toBeVisible();

  // An expense records the shop it was bought from.
  await asha.goto(home);
  await asha.getByLabel('What was it').fill('Weekly groceries');
  await asha.getByLabel('Amount (₹)').fill('900');
  await asha.getByLabel('Where').selectOption('zepto');
  await asha.getByRole('button', { name: 'Add expense' }).click();
  await expect(asha.getByText('Expense added')).toBeVisible();

  // Spending: a budget at 90% shows a near-budget nudge, and the shop shows with its order count.
  await asha.getByRole('link', { name: 'Spending', exact: true }).click();
  await expect(asha.getByText('Nothing stands out this month.')).toBeVisible();
  await asha.getByLabel('Kind').selectOption('groceries');
  await asha.getByLabel('Budget for a month (₹)').fill('1000');
  await asha.getByRole('button', { name: 'Save budget' }).click();
  await expect(asha.getByText('Budget saved')).toBeVisible();
  await expect(asha.getByText('Groceries is at ₹900 of its ₹1,000 budget.')).toBeVisible();
  await expect(asha.getByText('1 order', { exact: true })).toBeVisible();
  await noSeriousAxe(asha);

  // Prices: the same item typed two ways lines up as one, and waiting a day shows its saving.
  await asha.getByRole('link', { name: 'Prices', exact: true }).click();
  await expect(asha.getByText('No prices yet')).toBeVisible();
  await asha.getByLabel('Item', { exact: true }).fill('Toned milk 1 litre');
  await asha.getByLabel('Price (₹)').fill('62');
  await asha.getByRole('button', { name: 'Note price' }).click();
  await expect(asha.getByText('Price noted')).toBeVisible();
  await asha.getByLabel('Item', { exact: true }).fill('Toned Milk 1 Litre');
  await asha.getByLabel('Shop').selectOption('amazon');
  await asha.getByLabel('Price (₹)').fill('48');
  await asha.getByLabel('Delivery').selectOption('next_day');
  await asha.getByRole('button', { name: 'Note price' }).click();
  await expect(asha.getByText('Need it now: Zepto at ₹62. Can wait: Amazon tomorrow saves ₹14.')).toBeVisible();
  await expect(asha.getByText('Cheapest', { exact: true })).toBeVisible();
  await asha.getByLabel('Search items').fill('MILK');
  await asha.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(asha.getByText(/^Need it now: Zepto/)).toBeVisible();
  // A wildcard is searched as the character itself, so it matches nothing here.
  await asha.getByLabel('Search items').fill('%');
  await asha.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(asha.getByText('No item matches "%"')).toBeVisible();
  await noSeriousAxe(asha);

  // Only the member who noted a price can remove it.
  await meena.goto(`${home}/prices`);
  await expect(meena.getByText(/^Need it now: Zepto/)).toBeVisible();
  await expect(meena.getByRole('button', { name: /^Remove the / })).toHaveCount(0);
  await asha.goto(`${home}/prices`);
  await asha.getByRole('button', { name: 'Remove the Amazon price for Toned Milk 1 Litre' }).click();
  await expect(asha.getByText('Price removed')).toBeVisible();
  await expect(asha.getByText(/^Need it now/)).toHaveCount(0);

  // A group order: each adds an item, only the one who started it records it.
  await asha.getByRole('link', { name: 'Group orders', exact: true }).click();
  await asha.getByLabel('What for').fill('Weekend groceries');
  await asha.getByLabel('Shop').selectOption('blinkit');
  await asha.getByRole('button', { name: 'Start order' }).click();
  await expect(asha.getByText('Order started. Everyone can add their items now.')).toBeVisible();
  await asha.getByLabel('Your item').fill('Bread');
  await asha.getByLabel('Its price (₹)').fill('40');
  await asha.getByRole('button', { name: 'Add item' }).click();
  await expect(asha.getByText('Item added')).toBeVisible();

  await meena.goto(`${home}/orders`);
  await expect(meena.getByText('Demo Tenant places this order and records it once it is paid.')).toBeVisible();
  await expect(meena.getByRole('button', { name: 'Record and split' })).toHaveCount(0);
  await meena.getByLabel('Your item').fill('Eggs');
  await meena.getByLabel('Its price (₹)').fill('90');
  await meena.getByRole('button', { name: 'Add item' }).click();
  await expect(meena.getByText('Item added')).toBeVisible();
  await expect(meena.getByRole('button', { name: 'Remove Bread' })).toHaveCount(0);
  await expect(meena.getByRole('button', { name: 'Remove Eggs' })).toBeVisible();
  await noSeriousAxe(meena);

  await asha.goto(`${home}/orders`);
  await expect(asha.getByText('So far ₹130')).toBeVisible();
  await asha.getByLabel('Delivery fee (₹)').fill('30');
  const asked: string[] = [];
  asha.once('dialog', (d) => {
    asked.push(d.message());
    void d.accept();
  });
  await asha.getByRole('button', { name: 'Record and split' }).click();
  await expect.poll(() => asked).toEqual(["Record this order and split it? Each person's share goes into who owes whom."]);
  await expect(asha.getByText('Order recorded and split. It shows in who owes whom.')).toBeVisible();
  await expect(asha.getByText('Demo Tenant ₹55 · Meena Rao ₹105')).toBeVisible();
  await expect(asha.getByText('One delivery instead of 2 saved ₹30 in fees.')).toBeVisible();

  // The order's shares land in the ledger: half the groceries plus her order share.
  await meena.goto(home);
  await expect(meena.getByRole('button', { name: 'Record Meena Rao paid Demo Tenant ₹555' })).toBeVisible();

  // The order counts as groceries at its shop, which takes the month over budget; clearing the budget clears the nudge.
  await asha.goto(`${home}/insights`);
  await expect(asha.getByText('Groceries is at ₹1,060, over its ₹1,000 budget.')).toBeVisible();
  await expect(asha.getByText('Blinkit', { exact: true })).toBeVisible();
  await asha.getByRole('button', { name: 'Clear the Groceries budget' }).click();
  await expect(asha.getByText('Budget cleared')).toBeVisible();
  await expect(asha.getByText('Nothing stands out this month.')).toBeVisible();
});

test('an offer matched to groceries shows beside a home that spends on groceries, until it is switched off', async ({ browser }) => {
  // The brand name sorts after the brands the offers spec adds, so its default brand choice is unchanged.
  const admin = await signIn(browser, ADMIN, { next: '/admin/offers' });
  await admin.goto('/admin/offers');
  await admin.getByLabel('Brand name').fill('Ward Grocers');
  await admin.getByLabel('Website or app link').fill('https://example.com');
  await admin.getByRole('button', { name: 'Add brand' }).click();
  await expect(admin.getByText('Brand added')).toBeVisible();
  const offerForm = admin.locator('form').filter({ has: admin.getByRole('button', { name: 'Add offer' }) });
  await offerForm.getByLabel('Brand').selectOption({ label: 'Ward Grocers' });
  await admin.getByLabel('Title').fill('₹75 off a grocery order');
  await admin.getByLabel('Coupon code').fill('WARD75');
  await admin.getByLabel('Ends', { exact: true }).fill('2099-12-31');
  await admin.getByLabel('Matches spending on').selectOption('groceries');
  await admin.getByRole('button', { name: 'Add offer' }).click();
  await expect(admin.getByText('Offer added')).toBeVisible();
  await expect(admin.getByText('Matches groceries spending')).toBeVisible();

  const asha = await signIn(browser, DEMO_TENANT, { next: '/households' });
  await asha.goto('/households');
  await asha.getByLabel('Name', { exact: true }).fill('Flat 505');
  await asha.getByRole('button', { name: 'Create' }).click();
  await expect(asha.getByRole('heading', { name: 'Flat 505', exact: true })).toBeVisible();
  const home = asha.url().split('?')[0]!;
  await asha.goto(`${home}/insights`);
  await expect(asha.getByText('Nothing recorded for this month or the one before.')).toBeVisible();
  await expect(asha.getByRole('heading', { name: 'Offers for what you spend on' })).toHaveCount(0);

  await asha.goto(home);
  await asha.getByLabel('What was it').fill('Vegetables');
  await asha.getByLabel('Amount (₹)').fill('400');
  await asha.getByRole('button', { name: 'Add expense' }).click();
  await expect(asha.getByText('Expense added')).toBeVisible();
  await asha.goto(`${home}/insights`);
  await expect(asha.getByText('Ward Grocers · matches your groceries spending')).toBeVisible();
  await expect(asha.getByRole('heading', { name: '₹75 off a grocery order' })).toBeVisible();
  await noSeriousAxe(asha);

  // The current month links only back; the month before has no spending, so it shows no offer.
  const month = asha.getByRole('navigation', { name: 'Month' });
  await expect(month.getByRole('link')).toHaveCount(1);
  await month.getByRole('link').click();
  await expect(asha.getByText('Nothing recorded for this month or the one before.')).toBeVisible();
  await expect(asha.getByRole('heading', { name: 'Offers for what you spend on' })).toHaveCount(0);
  await expect(month.getByRole('link')).toHaveCount(2);
  await month.getByRole('link').last().click();
  await expect(asha.getByRole('heading', { name: '₹75 off a grocery order' })).toBeVisible();

  await admin.getByRole('button', { name: 'Switch off ₹75 off a grocery order' }).click();
  await expect(admin.getByText('Offer updated')).toBeVisible();
  await asha.reload();
  await expect(asha.getByRole('heading', { name: 'Offers for what you spend on' })).toHaveCount(0);
  await asha.goto('/offers');
  await expect(asha.getByText('No offers yet')).toBeVisible();
});
