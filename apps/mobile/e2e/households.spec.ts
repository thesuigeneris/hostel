import { expect, type Page, test } from '@playwright/test';
import { logIn, PHONE, pageErrors } from './helpers';

// PRP-15 in the app: start a shared home, invite, join, split groceries, record the payment, all settled.

const HOUSEMATE = '9555500301';

/** Signs the current person out (the app keeps the session in local storage on the web build) and another in. */
async function switchTo(page: Page, phone: string) {
  await page.evaluate(() => localStorage.clear());
  await logIn(page, phone);
}

test('a resident starts a shared home; a housemate joins and adds groceries; the resident records paying them', async ({ page }) => {
  const errors = pageErrors(page);
  await logIn(page, PHONE.tenant);
  await page.goto('/households');
  await page.getByLabel('Name', { exact: true }).fill('Room 4B');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Who owes whom')).toBeVisible();
  // The router updates the address just after the screen shows; wait for it before keeping it.
  await page.waitForURL(/\/households\/hh_/);
  const home = new URL(page.url()).pathname;
  await page.getByLabel('Their name').fill('Ravi Kumar');
  await page.getByLabel('Their mobile number').fill(HOUSEMATE);
  await page.getByRole('button', { name: 'Invite', exact: true }).click();
  await expect(page.getByText(/^Invited\./)).toBeVisible();

  await switchTo(page, HOUSEMATE);
  await page.goto('/households');
  await page.getByRole('button', { name: 'Join Room 4B' }).click();
  await expect(page.getByText('Who owes whom')).toBeVisible();
  await page.getByLabel('What was it').fill('Groceries');
  await page.getByLabel('Amount (₹)').fill('900');
  await page.getByRole('button', { name: 'Add expense' }).click();
  await expect(page.getByText('Expense added')).toBeVisible();

  await switchTo(page, PHONE.tenant);
  await page.goto(home);
  await expect(page.getByText('Demo Tenant pays Ravi Kumar ₹450')).toBeVisible();
  await page.getByRole('button', { name: 'Record Demo Tenant paid Ravi Kumar ₹450' }).click();
  await expect(page.getByText('Payment recorded')).toBeVisible();
  await expect(page.getByText('All settled.')).toHaveCount(2);
  expect(errors).toEqual([]);
});
