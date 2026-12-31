import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { API, apiGet, apiToken, DEMO_OWNER, signIn } from './helpers';

// PRP-19: an owner writes a private note, plans a call-back, finds it under "Call back today", and closes it as joined.

const SEEKER = '9555500701';
const MESSAGE = `Can I see a 2-sharing room? ${Date.now()}`;

type Owned = { id: string; status: string; partnerStatus: string };

test('an owner keeps a private note, plans a call-back, and closes the enquiry as joined', async ({ browser }) => {
  const hostels = await apiGet<Owned[]>(DEMO_OWNER, '/owner/hostels');
  const partner = hostels.find((h) => h.status === 'live' && h.partnerStatus === 'verified')!;
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const asked = await fetch(`${API}/hostels/${partner.id}/visits`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await apiToken(SEEKER)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ preferredDate: tomorrow, message: MESSAGE }),
  });
  expect(asked.status).toBe(201);

  const owner = await signIn(browser, DEMO_OWNER, { next: '/owner/visits' });
  await owner.goto('/owner/visits');
  const card = owner.locator('div.rounded-2xl', { hasText: MESSAGE });
  await card.getByText('Add a note or a call-back').click();
  await card.getByLabel(/^Note about/).fill('Wants a lower bunk. Call after 6 pm.');
  const today = await card.getByLabel('Call back on').getAttribute('min');
  await card.getByLabel('Call back on').fill(today!);
  await card.getByRole('button', { name: 'Save note' }).click();
  await expect(owner.getByText(/Saved\. Call back on/)).toBeVisible();

  await owner.getByRole('link', { name: /Call back today \(\d+\)/ }).click();
  const due = owner.locator('div.rounded-2xl', { hasText: MESSAGE });
  await expect(due.getByText('Wants a lower bunk. Call after 6 pm.')).toBeVisible();
  const axe = await new AxeBuilder({ page: owner }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

  await due.getByLabel(/How the request from .* ended/).selectOption('joined');
  // Closing asks first: Cancel keeps the request open, OK closes it.
  const questions: string[] = [];
  owner.once('dialog', (d) => { questions.push(d.message()); void d.dismiss(); });
  await due.getByRole('button', { name: 'Close' }).click();
  await expect.poll(() => questions.length).toBe(1);
  expect(questions[0]).toMatch(/^Close .+'s request\? A closed request stays closed; they can send a new one\.$/);
  await expect(owner.getByText('Closed: joined')).toHaveCount(0);
  owner.once('dialog', (d) => void d.accept());
  await due.getByRole('button', { name: 'Close' }).click();
  await expect(owner.getByText('Closed: joined')).toBeVisible();
  await owner.goto('/owner/visits?status=closed');
  await expect(owner.locator('div.rounded-2xl', { hasText: MESSAGE })).toContainText('Joined');

  // The seeker never sees the owner's note.
  const mine = await apiGet<unknown[]>(SEEKER, '/me/visits');
  expect(JSON.stringify(mine)).not.toContain('lower bunk');
});
