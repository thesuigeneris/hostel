import { expect, test } from '@playwright/test';
import { PHONE, pageErrors, requestsTo } from './helpers';

// Sign-in views in the app: each view starts without the last error, and one tap sends one code.

test('switching sign-in views clears the last error and the old code; a double tap sends one code', async ({ page }) => {
  const errors = pageErrors(page);
  await page.goto('/login');
  await page.getByLabel('Mobile number').fill(PHONE.tenant);
  const sent = requestsTo(page, 'POST', /^\/auth\/otp$/);
  await page.getByRole('button', { name: 'Send code' }).dblclick();
  const code = page.getByLabel('Code', { exact: true });
  await expect(code).toBeVisible();
  expect(sent).toHaveLength(1);

  await code.fill('000000');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  const wrongCode = page.getByText('That OTP is wrong or has expired. Request a new one.');
  await expect(wrongCode).toBeVisible();
  await page.getByRole('button', { name: 'Use a different number' }).click();
  await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
  await expect(wrongCode).toHaveCount(0);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(code).toBeVisible();
  await expect(code).not.toHaveValue('000000');
  expect(sent).toHaveLength(2);

  await page.getByRole('button', { name: 'Use a different number' }).click();
  await page.getByRole('button', { name: 'Log in with a password' }).click();
  await page.getByLabel('Mobile number').fill(PHONE.tenant);
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  const wrongPassword = page.getByText('Phone number or password is wrong.');
  await expect(wrongPassword).toBeVisible();
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByLabel('Your name')).toBeVisible();
  await expect(wrongPassword).toHaveCount(0);
  await page.getByRole('button', { name: 'I already have an account' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect(wrongPassword).toHaveCount(0);
  await page.getByRole('button', { name: 'Text me a code instead' }).click();
  await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
  expect(errors).toEqual([]);
});
