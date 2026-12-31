import { expect, test } from '@playwright/test';
import { logIn, OTP, PHONE, pageErrors } from './helpers';

// The resident in the app: their plan and hostel, their data, and deleting an account that has no password.

test('a resident logs in with a code and sees their plan and hostel', async ({ page }) => {
  const errors = pageErrors(page);
  await logIn(page, PHONE.tenant);
  await page.goto('/stay');
  await expect(page.getByRole('button', { name: 'Change food plan' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Move hostel or room' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hostel community' })).toBeVisible();

  // Each paid bill has a receipt; the demo's bills were simulated, so it says no money changed hands.
  await page.getByRole('button', { name: /^Receipt for / }).first().click();
  await expect(page.getByRole('heading', { name: 'Payment receipt' })).toBeVisible();
  await expect(page.getByText(/^Not a real payment/)).toBeVisible();
  await expect(page.getByText('Total paid')).toBeVisible();
  // The seeded address already ends with the city, so the city is named once.
  await expect(page.getByText('For Sunrise Residency, Plot 21, Telecom Nagar, Gachibowli, Hyderabad', { exact: true })).toBeVisible();

  // A demo account can't export or delete itself, so its profile has no data section.
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Demo Tenant' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your data' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a result on My Stay is gone once the resident has been to another screen', async ({ page }) => {
  const errors = pageErrors(page);
  await logIn(page, PHONE.tenant);
  await page.goto('/stay');
  await page.getByRole('button', { name: 'Change food plan' }).click();
  await page.getByRole('radio', { name: /^Breakfast \+ dinner/ }).click();
  await page.getByRole('button', { name: 'Save change' }).click();
  await page.getByRole('button', { name: 'Keep my current plan' }).click();
  const result = page.getByText('Food plan change cancelled. Your plan stays as it is.');
  await expect(result).toBeVisible();

  // My Stay stays mounted under the move screen; coming back must not repeat the earlier result.
  await page.getByRole('button', { name: 'Move hostel or room' }).click();
  await expect(page.getByRole('heading', { name: 'Where to' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Move hostel or room' })).toBeVisible();
  await expect(result).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a new review starts unscored, and its button says what is missing', async ({ page }) => {
  const errors = pageErrors(page);
  await logIn(page, PHONE.tenant);
  await page.goto('/stay');
  await page.getByRole('button', { name: 'Hostel community' }).click();
  await page.getByText('Review', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Your review' }).fill('Clean rooms, quick WiFi fixes and good food.');
  const post = page.getByRole('button', { name: 'Post review' });
  await post.click();
  await expect(page.getByText('Choose a score for Overall')).toBeInViewport();

  // Overall, cleanliness, safety and owner response are required; food keeps "Didn't eat here".
  const fives = page.getByRole('button', { name: '★★★★★', exact: true });
  for (const i of [0, 1, 3, 4]) await fives.nth(i).click();
  await post.click();
  await expect(page.getByText('Thanks! Your review is live.')).toBeInViewport();
  expect(errors).toEqual([]);
});

test('an account without a password is deleted only with a fresh texted code', async ({ page }) => {
  const errors = pageErrors(page);
  await logIn(page, '9555500101');
  await page.goto('/profile');
  await expect(page.getByRole('button', { name: 'Download my data' })).toBeVisible();
  await page.goto('/delete-account');
  await page.getByLabel('Type DELETE to confirm').fill('DELETE');

  // No code yet: the app says what is missing instead of deleting.
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByText('Send a code to your phone and enter it.')).toBeVisible();

  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText(/Dev code: \d{6}/)).toBeVisible();
  await page.getByLabel('Code from the text message').fill(OTP);
  await page.getByRole('button', { name: 'Delete my account' }).click();

  // Signed out: the profile asks to log in again.
  await page.goto('/profile');
  await expect(page.getByText('Not logged in')).toBeVisible();
  expect(errors).toEqual([]);
});
