import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { DEMO_TENANT, signIn } from './helpers';

// PRP-15: a shared home between two people, end to end: create, invite, join, split, pay in UPI, record, settled.

const HOUSEMATE = '9555500201';

async function noSeriousAxe(page: Page) {
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
}

test('two housemates split groceries; the one who owes pays in UPI, records it, and the home is settled', async ({ browser }) => {
  const asha = await signIn(browser, DEMO_TENANT, { next: '/households' });
  await asha.goto('/households');
  await expect(asha.getByRole('heading', { name: 'Shared home', exact: true })).toBeVisible();
  await asha.getByLabel('Name', { exact: true }).fill('Flat 302');
  await asha.getByRole('button', { name: 'Create' }).click();
  await expect(asha.getByRole('heading', { name: 'Flat 302', exact: true })).toBeVisible();
  const home = asha.url().split('?')[0]!;

  await asha.getByLabel('UPI ID').fill('demo@okbank');
  await asha.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(asha.getByText('UPI ID saved')).toBeVisible();
  await asha.getByLabel('Their name').fill('Ravi Kumar');
  await asha.getByLabel('Their mobile number').fill(HOUSEMATE);
  await asha.getByRole('button', { name: 'Invite' }).click();
  await expect(asha.getByText(/^Invited\./)).toBeVisible();
  await noSeriousAxe(asha);

  const ravi = await signIn(browser, HOUSEMATE, { name: 'Ravi Kumar', next: '/households' });
  await ravi.goto('/households');
  await ravi.getByRole('button', { name: 'Join Flat 302' }).click();
  await expect(ravi.getByRole('heading', { name: 'Flat 302', exact: true })).toBeVisible();

  await asha.goto(home);
  await asha.getByLabel('What was it').fill('Groceries');
  await asha.getByLabel('Amount (₹)').fill('900');
  await asha.getByRole('button', { name: 'Add expense' }).click();
  await expect(asha.getByText('Expense added')).toBeVisible();

  await ravi.goto(home);
  await expect(ravi.getByText('Ravi Kumar pays Demo Tenant')).toBeVisible();
  const pay = ravi.getByRole('link', { name: 'Pay Demo Tenant in your UPI app' });
  await expect(pay).toHaveAttribute('href', /^upi:\/\/pay\?pa=demo%40okbank&pn=Demo%20Tenant&am=450\.00&cu=INR/);
  await noSeriousAxe(ravi);
  // Recording a payment asks first: Cancel keeps the debt, OK records it.
  const record = ravi.getByRole('button', { name: 'Record Ravi Kumar paid Demo Tenant ₹450' });
  const asked: string[] = [];
  ravi.once('dialog', (d) => { asked.push(d.message()); void d.dismiss(); });
  await record.click();
  await expect.poll(() => asked).toEqual(["Record that Ravi Kumar paid Demo Tenant ₹450? It can't be undone."]);
  await expect(ravi.getByText('Ravi Kumar pays Demo Tenant')).toBeVisible();
  await expect(ravi.getByText('Payment recorded')).toHaveCount(0);
  ravi.once('dialog', (d) => void d.accept());
  await record.click();
  await expect(ravi.getByText('Payment recorded')).toBeVisible();
  await expect(ravi.getByText('All settled.')).toHaveCount(2);
});
