import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { asc, eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { loggedMessages, MSG91_TEMPLATE_SETTINGS } from '../src/lib/notify-drivers';
import { runJobs } from '../src/services/jobs';
import { dispatchNotifications } from '../src/services/notification-dispatch';
import { generateOwnerInvoices } from '../src/services/plans';
import { admin, liveHostel, newOwner, setEmail } from './fixtures';
import { call, resetDb } from './helpers';

/**
 * Owners hear of their own platform bills the way residents hear of theirs: a new bill with its amount and due date,
 * and a bill gone overdue, once each, to the owner who is billed, by email (to a proved address) and text. Both are
 * bill reminders, so either channel can be turned off; a bill paid or dropped before its notice goes is not told.
 * Pro from 9 Nov 2026 is free until 9 Dec; the 9 Dec – 8 Jan bill (₹999) is made on 4 Dec and is overdue from 17 Dec.
 */

let ownerToken: string;
let ownerId: string;
let hostelId: string;

const at = (day: string) => setClock(`${day}T06:00:00Z`);
const on = async (day: string) => {
  at(day);
  return runJobs();
};
const outbox = async (kind: string) => {
  const n = schema.notifications;
  return (await getDb().select().from(n).where(eq(n.userId, ownerId)).orderBy(asc(n.channel))).filter((r) => r.kind === kind);
};
const bills = async () =>
  ((await call(`/owner/hostels/${hostelId}/plan`, { token: ownerToken })).body as { bills: { id: string; periodStart: string; status: string }[] }).bills;

beforeEach(async () => {
  await resetDb();
  loggedMessages.length = 0;
  at('2026-11-09');
  ownerToken = await newOwner();
  hostelId = (await liveHostel(ownerToken, await admin(), { name: 'Green Nest' })).hostel.id;
  await call('/me', { token: ownerToken, method: 'PATCH', body: { name: 'Meera Owner' } });
  // Proved: this file is about owner bills, not about proving addresses (email-proof.test.ts).
  await setEmail(ownerToken, 'owner@hostels.example');
  ownerId = ((await call('/me', { token: ownerToken })).body as { id: string }).id;
  expect((await call(`/owner/hostels/${hostelId}/plan`, { token: ownerToken, body: { plan: 'pro' } })).status).toBe(200);
});

afterEach(() => setClock(null));

describe('owner bill notices', () => {
  test('a new plan bill: the owner is told the plan, amount and due date by email and text, once', async () => {
    await on('2026-12-03');
    expect(await outbox('owner_bill_issued')).toEqual([]); // the free month: no bill yet
    const run = await on('2026-12-04');
    expect(run).toMatchObject({ ownerInvoices: 1, notificationsSent: 2 });
    const rows = await outbox('owner_bill_issued');
    expect(rows.map((x) => [x.channel, x.status])).toEqual([['email', 'sent'], ['sms', 'sent']]);
    expect(rows[0]!.subject).toBe('Your Hostels Pro bill of ₹999 for Green Nest is due on 9 Dec 2026');
    expect(rows[0]!.body).toContain('Hi Meera,');
    expect(rows[0]!.body).toContain('Your Hostels Pro plan bill for Green Nest, for 9 Dec 2026 to 8 Jan 2027, is ready: ₹999.');
    expect(rows[0]!.body).toContain(`/owner/hostels/${hostelId}/plan`);
    expect(rows[1]!.smsVars).toEqual(['₹999', 'Green Nest', '9 Dec 2026']);
    expect(loggedMessages.map((m) => [m.channel, m.kind, m.to])).toEqual([
      ['email', 'owner_bill_issued', 'owner@hostels.example'],
      ['sms', 'owner_bill_issued', expect.stringMatching(/^\d{10}$/)],
    ]);
    await on('2026-12-04');
    await on('2026-12-05');
    expect(await outbox('owner_bill_issued')).toHaveLength(2);
  });

  test('an unpaid plan bill is told overdue the day it turns overdue, once, with the pause it leads to', async () => {
    await on('2026-12-04');
    await on('2026-12-16');
    expect(await outbox('owner_bill_overdue')).toEqual([]);
    expect((await on('2026-12-17')).overdueNotices).toBe(2);
    const rows = await outbox('owner_bill_overdue');
    expect(rows.map((x) => x.status)).toEqual(['sent', 'sent']);
    expect(rows[0]!.subject).toBe('Your Hostels Pro bill of ₹999 for Green Nest is overdue');
    expect(rows[0]!.body).toContain('was due on 9 Dec 2026 and is still unpaid');
    expect(rows[0]!.body).toContain("more than 15 days after its due date, Green Nest's paid features are paused until it is paid");
    expect((await on('2026-12-18')).overdueNotices).toBe(0);
    expect(await outbox('owner_bill_overdue')).toHaveLength(2);
  });

  test('a bill paid in time is never told overdue; a bill paid or dropped before its notice goes is not sent', async () => {
    await on('2026-12-04');
    const dec = (await bills()).find((b) => b.periodStart === '2026-12-09')!;
    expect((await call(`/payments/${dec.id}/simulate`, { token: ownerToken, method: 'POST' })).status).toBe(200);
    await on('2026-12-17');
    expect(await outbox('owner_bill_overdue')).toEqual([]);

    // The January bill is made, then voided before the dispatcher reaches it.
    at('2027-01-04');
    expect(await generateOwnerInvoices()).toBe(1);
    const jan = (await bills()).find((b) => b.periodStart === '2027-01-09')!;
    await getDb().update(schema.ownerInvoices).set({ status: 'void' }).where(eq(schema.ownerInvoices.id, jan.id));
    await dispatchNotifications();
    const told = (await outbox('owner_bill_issued')).filter((x) => x.dedupeKey.endsWith(jan.id));
    expect(told.map((x) => [x.status, x.lastError])).toEqual([
      ['skipped', 'the bill was dropped'],
      ['skipped', 'the bill was dropped'],
    ]);
  });

  test('owner bill reminders can be turned off per channel, like a resident’s', async () => {
    await call('/me', { token: ownerToken, method: 'PATCH', body: { emailReminders: false } });
    await on('2026-12-04');
    expect((await outbox('owner_bill_issued')).map((x) => [x.channel, x.status, x.lastError])).toEqual([
      ['email', 'skipped', 'bill reminders by email turned off'],
      ['sms', 'sent', null],
    ]);
  });

  test('each owner bill notice needs its own text template; the email code needs none', () => {
    expect(MSG91_TEMPLATE_SETTINGS).toContain('MSG91_NOTIFY_TEMPLATE_OWNER_BILL_ISSUED');
    expect(MSG91_TEMPLATE_SETTINGS).toContain('MSG91_NOTIFY_TEMPLATE_OWNER_BILL_OVERDUE');
    expect(MSG91_TEMPLATE_SETTINGS).not.toContain('MSG91_NOTIFY_TEMPLATE_EMAIL_VERIFY');
  });
});
