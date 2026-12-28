import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { asc, eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { clock, setClock } from '../src/lib/clock';
import { type Driver, type EmailMessage, loggedMessages, type SmsMessage, useDriverForTests } from '../src/lib/notify-drivers';
import { runJobs } from '../src/services/jobs';
import { notifyBillIssued, notifyRentRise } from '../src/services/notification-events';
import { dispatchNotifications, MAX_ATTEMPTS } from '../src/services/notification-dispatch';
import { enqueue } from '../src/services/notifications';
import { activeSubscriber, admin, liveHostel, liveSubscriber, newOwner, newTenant, payByCheckout, setEmail, withRazorpay } from './fixtures';
import { call, resetDb } from './helpers';

/**
 * Residents hear of what changes their stay outside the app: a new bill, a bill gone overdue, a rent rise, a plan ended
 * for unpaid bills, a move we cancelled, money owed back. Every message is written to the outbox with its change, once
 * per event, and sent by the jobs through the configured driver; here the `log` driver, which records and sends nothing.
 * Plans start on 9 Nov 2026, so bills start on the 9th, are made on the 4th and are overdue from the 17th.
 */

let ownerToken: string;
let adminToken: string;
let home: { hostel: { id: string }; rooms: { id: string }[] };

beforeEach(async () => {
  await resetDb();
  loggedMessages.length = 0;
  setClock('2026-11-09T06:00:00Z');
  ownerToken = await newOwner();
  adminToken = await admin();
  home = await liveHostel(ownerToken, adminToken, { partner: true, name: 'Green Nest', rooms: [{ sharing: '2-sharing', monthlyRent: 10_000, totalBeds: 12, bedsAvailable: 10 }] });
  // The owner's own Partner bills are told too (owner-notices.test.ts); here they would only add to the counts.
  await call('/me', { token: ownerToken, method: 'PATCH', body: { smsReminders: false } });
});

afterEach(() => {
  setClock(null);
  useDriverForTests('email', undefined);
  useDriverForTests('sms', undefined);
  Reflect.deleteProperty(process.env, 'APP_MODE');
});

/** A resident with an email address and a proved phone (signed in by code), on a plan without food at ₹10,000. */
async function resident(opts: { email?: string | null } = {}) {
  const t = await newTenant('Asha Rao');
  await setEmail(t.token, opts.email === undefined ? 'asha@hostels.example' : opts.email);
  const me = (await call('/me', { token: t.token })).body as { id: string };
  const { subscription } = await activeSubscriber(t.token, home.hostel.id, home.rooms[0]!.id, 'none');
  return { ...t, userId: me.id, subscriptionId: subscription.id };
}

const outbox = async (userId?: string) => {
  const n = schema.notifications;
  return getDb().select().from(n).where(userId ? eq(n.userId, userId) : undefined).orderBy(asc(n.kind), asc(n.channel));
};
const ofKind = async (kind: string, userId?: string) => (await outbox(userId)).filter((r) => r.kind === kind);
const on = async (day: string) => {
  setClock(`${day}T06:00:00Z`);
  return runJobs();
};

describe('each event is written once and sent', () => {
  test('a new bill: email and text with the amount and due date; the job running again adds nothing', async () => {
    const r = await resident();
    expect(await outbox(r.userId)).toEqual([]); // the first bill is paid at checkout, nothing to tell
    const run = await on('2026-12-04');
    expect(run).toMatchObject({ tenantInvoices: 1, notificationsSent: 2 });
    const rows = await ofKind('bill_issued', r.userId);
    expect(rows.map((x) => [x.channel, x.status, x.attempts])).toEqual([['email', 'sent', 1], ['sms', 'sent', 1]]);
    expect(rows[0]!.subject).toBe('Your bill of ₹10,000 is due on 9 Dec 2026');
    expect(rows[0]!.body).toContain('Your bill at Green Nest for 9 Dec 2026 to 8 Jan 2027 is ready: ₹10,000.');
    expect(rows[1]!.smsVars).toEqual(['₹10,000', 'Green Nest', '9 Dec 2026']);
    expect(loggedMessages).toEqual([
      { channel: 'email', kind: 'bill_issued', to: 'asha@hostels.example', subject: rows[0]!.subject, text: rows[0]!.body },
      { channel: 'sms', kind: 'bill_issued', to: r.phone, vars: rows[1]!.smsVars, text: rows[1]!.body },
    ]);
    await on('2026-12-04');
    await on('2026-12-05');
    expect(await ofKind('bill_issued', r.userId)).toHaveLength(2);
    expect(loggedMessages).toHaveLength(2);
  });

  test('an overdue bill: told the day it turns overdue, once', async () => {
    const r = await resident();
    await on('2026-12-04');
    await on('2026-12-16'); // seven days late: not overdue yet
    expect(await ofKind('bill_overdue', r.userId)).toEqual([]);
    // Two for the resident; the owner's own overdue Partner bill adds its two.
    expect((await on('2026-12-17')).overdueNotices).toBe(4);
    const rows = await ofKind('bill_overdue', r.userId);
    expect(rows.map((x) => x.status)).toEqual(['sent', 'sent']);
    expect(rows[0]!.subject).toBe('Your bill of ₹10,000 due 9 Dec 2026 is overdue');
    expect((await on('2026-12-18')).overdueNotices).toBe(0);
    expect(await ofKind('bill_overdue', r.userId)).toHaveLength(2);
  });

  test('a bill paid in time is never told as overdue, and an old overdue bill is no backlog', async () => {
    const r = await resident();
    await on('2026-12-04');
    const bill = ((await call('/me/invoices', { token: r.token })).body as { id: string; status: string }[]).find((b) => b.status === 'due')!;
    await call(`/payments/${bill.id}/simulate`, { token: r.token, method: 'POST' });
    await on('2026-12-17');
    expect(await ofKind('bill_overdue', r.userId)).toEqual([]);
    // A bill overdue for weeks when notices began (the jobs were down, or the feature is new) is not told late.
    const late = await resident();
    await getDb().update(schema.invoices).set({ dueDate: '2026-10-01' }).where(eq(schema.invoices.userId, late.userId));
    await getDb().update(schema.invoices).set({ status: 'due', paymentMode: null, paidAt: null }).where(eq(schema.invoices.userId, late.userId));
    await on('2026-12-18');
    expect(await ofKind('bill_overdue', late.userId)).toEqual([]);
  });

  test('a rent rise: each resident there is told the rise and the first bill it reaches, once; a cut tells nobody', async () => {
    const r = await resident();
    const other = await resident({ email: null });
    setClock('2026-12-03T06:00:00Z');
    const raise = await call(`/owner/rooms/${home.rooms[0]!.id}`, { token: ownerToken, method: 'PATCH', body: { monthlyRent: 12_000 } });
    expect(raise.status).toBe(200);
    const rows = await ofKind('rent_rise', r.userId);
    expect(rows.map((x) => [x.channel, x.status])).toEqual([['email', 'queued'], ['sms', 'queued']]);
    expect(rows[0]!.subject).toBe('Rent notice: your rent at Green Nest goes up to ₹12,000 from 9 Jan 2027');
    expect(rows[0]!.body).toContain('from ₹10,000 to ₹12,000 a month');
    expect(rows[1]!.smsVars).toEqual(['Green Nest', '₹10,000', '₹12,000', '9 Jan 2027']);
    expect(await ofKind('rent_rise', other.userId)).toHaveLength(2);
    // The same change told again adds nothing.
    const [change] = await getDb().select().from(schema.rentChanges);
    expect(await getDb().transaction((tx) => notifyRentRise(tx, change!))).toBe(0);
    // A cut reaches the next bill by itself and is good news: no notice.
    await call(`/owner/rooms/${home.rooms[0]!.id}`, { token: ownerToken, method: 'PATCH', body: { monthlyRent: 9_000 } });
    expect(await ofKind('rent_rise')).toHaveLength(4);
  });

  test('a plan ended for unpaid bills: the last day and the amount that keeps it, once', async () => {
    const r = await resident();
    for (const day of ['2026-12-04', '2027-01-04', '2027-01-17']) await on(day);
    const ended = await call(`/owner/hostels/${home.hostel.id}/subscribers/${r.subscriptionId}/end-unpaid`, { token: ownerToken, method: 'POST' });
    expect(ended.status).toBe(200);
    const rows = await ofKind('plan_ended_unpaid', r.userId);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.subject).toBe('Your plan at Green Nest ends on 8 Feb 2027 for unpaid bills');
    expect(rows[0]!.body).toContain('because 2 bills (₹20,000 in all) are overdue. Your last day there is 8 Feb 2027.');
    expect(rows[0]!.body).toContain('To keep your plan, pay what is overdue by 8 Feb 2027');
    const again = await call(`/owner/hostels/${home.hostel.id}/subscribers/${r.subscriptionId}/end-unpaid`, { token: ownerToken, method: 'POST' });
    expect(again.status).toBe(409);
    expect(await ofKind('plan_ended_unpaid', r.userId)).toHaveLength(2);
  });

  test('a move we cancelled, and the money paid for it owed back: each told once', async () => {
    const dest = await liveHostel(ownerToken, adminToken, { partner: true, area: 'Madhapur', name: 'Blue Door', rooms: [{ sharing: 'private', monthlyRent: 15_000, totalBeds: 3, bedsAvailable: 2 }] });
    const t = await newTenant('Ravi K');
    await setEmail(t.token, 'ravi@hostels.example');
    const me = (await call('/me', { token: t.token })).body as { id: string };
    await liveSubscriber(t.token, home.hostel.id, home.rooms[0]!.id, 'none');
    await on('2026-12-05');
    const move = await call('/me/moves', { token: t.token, body: { toRoomTypeId: dest.rooms[0]!.id, moveDate: '2026-12-09' } });
    expect(move.status).toBe(201);
    const bill = (await call('/me/invoices', { token: t.token })).body.find((b: { status: string }) => b.status === 'due');
    await withRazorpay('live', () => payByCheckout(t.token, bill.id));
    await getDb().update(schema.hostels).set({ status: 'draft' }).where(eq(schema.hostels.id, dest.hostel.id));
    expect((await on('2026-12-09')).cancelledMoves).toBe(1);

    const moved = await ofKind('move_cancelled', me.id);
    expect(moved.map((x) => x.status)).toEqual(['sent', 'sent']);
    expect(moved[0]!.subject).toBe('Your move to Blue Door on 9 Dec 2026 was cancelled');
    expect(moved[0]!.body).toContain('because Blue Door is no longer listed on Hostels.');
    const refund = await ofKind('refund_due', me.id);
    expect(refund.map((x) => x.status)).toEqual(['sent', 'sent']);
    expect(refund[0]!.subject).toBe('₹5,000 is owed back to you');
    expect(refund[0]!.body).toContain('within 7 days');
    await on('2026-12-09');
    expect(await ofKind('move_cancelled', me.id)).toHaveLength(2);
    expect(await ofKind('refund_due', me.id)).toHaveLength(2);
  });

  test('a change that rolls back tells nobody', async () => {
    await resident();
    await on('2026-12-04');
    const [bill] = await getDb().select().from(schema.invoices).where(eq(schema.invoices.periodStart, '2026-12-09'));
    const before = (await outbox()).length;
    const attempt = getDb().transaction(async (tx) => {
      await tx.update(schema.invoices).set({ status: 'void' }).where(eq(schema.invoices.id, bill!.id));
      const [again] = await tx.insert(schema.invoices).values({ ...bill!, id: 'inv_rolledback00000', periodStart: '2027-01-09', periodEnd: '2027-02-08', dueDate: '2027-01-09' }).returning();
      expect(await notifyBillIssued(tx, again!)).toBe(2);
      throw new Error('the change failed');
    });
    await expect(attempt).rejects.toThrow('the change failed');
    expect((await outbox()).length).toBe(before);
    expect((await getDb().select().from(schema.invoices).where(eq(schema.invoices.id, bill!.id)))[0]!.status).toBe('due');
  });
});

describe('who gets what', () => {
  test('a phone never proved gets no text, and nobody without an email gets mail', async () => {
    const r = await resident({ email: null });
    await getDb().update(schema.users).set({ phoneVerifiedAt: null }).where(eq(schema.users.id, r.userId));
    await on('2026-12-04');
    const rows = await ofKind('bill_issued', r.userId);
    expect(rows.map((x) => [x.channel, x.status, x.lastError])).toEqual([
      ['email', 'skipped', 'no email address'],
      ['sms', 'skipped', 'phone not proved'],
    ]);
    expect(loggedMessages).toEqual([]);
  });

  test('bill reminders can be turned off per channel; a rent rise still goes', async () => {
    const r = await resident();
    const saved = await call('/me', { token: r.token, method: 'PATCH', body: { smsReminders: false } });
    expect(saved.body).toMatchObject({ emailReminders: true, smsReminders: false });
    await on('2026-12-03');
    await call(`/owner/rooms/${home.rooms[0]!.id}`, { token: ownerToken, method: 'PATCH', body: { monthlyRent: 12_000 } });
    await on('2026-12-04');
    expect((await ofKind('bill_issued', r.userId)).map((x) => [x.channel, x.status])).toEqual([['email', 'sent'], ['sms', 'skipped']]);
    expect((await ofKind('rent_rise', r.userId)).map((x) => [x.channel, x.status])).toEqual([['email', 'sent'], ['sms', 'sent']]);
    expect(loggedMessages.filter((m) => m.channel === 'sms').map((m) => m.kind)).toEqual(['rent_rise']);
  });

  test('a demo instance sends nothing, whatever is queued', async () => {
    const r = await resident();
    process.env.APP_MODE = 'demo';
    await on('2026-12-04');
    expect((await ofKind('bill_issued', r.userId)).map((x) => [x.status, x.lastError])).toEqual([
      ['skipped', 'demo instance: never sends'],
      ['skipped', 'demo instance: never sends'],
    ]);
    expect(loggedMessages).toEqual([]);
  });

  test('seeded demo people and deleted accounts are never sent to', async () => {
    const r = await resident();
    await getDb().update(schema.users).set({ isDemo: true }).where(eq(schema.users.id, r.userId));
    await on('2026-12-04');
    expect((await ofKind('bill_issued', r.userId)).map((x) => x.lastError)).toEqual(['demo account', 'demo account']);
    const gone = await resident();
    await getDb().transaction((tx) => enqueue(tx, { userId: gone.userId, kind: 'refund_due', event: 'refund_due:pay_test', message: { subject: 's', text: 't', smsVars: [], smsText: 't' } }));
    await getDb().update(schema.users).set({ deletedAt: clock.now() }).where(eq(schema.users.id, gone.userId));
    await dispatchNotifications();
    expect((await ofKind('refund_due', gone.userId)).map((x) => x.lastError)).toEqual(['account deleted', 'account deleted']);
    expect(loggedMessages).toEqual([]);
  });
});

describe('their data', () => {
  test('their messages are in their data export, and go when they delete their account', async () => {
    const t = await newTenant('Asha Rao');
    const me = (await call('/me', { token: t.token })).body as { id: string };
    const message = { subject: '₹5,000 is owed back to you', text: 'Hi Asha,', smsVars: ['₹5,000'], smsText: 'Hostels: …' };
    await getDb().transaction((tx) => enqueue(tx, { userId: me.id, kind: 'refund_due', event: 'refund_due:pay_export', message }));
    await dispatchNotifications();
    const exported = (await call('/me/export', { token: t.token })).body;
    // No such payment is owed back, so the send-time check skips both; skipped rows are theirs to see all the same.
    expect(exported.messages.map((m: Record<string, unknown>) => [m.channel, m.kind, m.status, m.subject])).toEqual(
      expect.arrayContaining([['email', 'refund_due', 'skipped', message.subject], ['sms', 'refund_due', 'skipped', message.subject]]),
    );
    expect(exported.messages[0]).not.toHaveProperty('claimId');
    await call('/auth/otp', { body: { phone: t.phone } });
    expect((await call('/me/delete', { token: t.token, body: { confirm: 'DELETE', otp: '123456' } })).status).toBe(200);
    expect(await outbox(me.id)).toEqual([]);
  });
});

describe('the dispatcher', () => {
  const failing = (calls: string[]): Driver<EmailMessage> => ({
    name: 'failing',
    async send(m) {
      calls.push(m.to);
      throw new Error(`550 mailbox unavailable for ${m.to}, callback 9876543210`);
    },
  });

  test('retries a failed send with growing waits, then marks it failed; the error is stored masked', async () => {
    const r = await resident();
    const calls: string[] = [];
    useDriverForTests('email', failing(calls));
    useDriverForTests('sms', null); // texts off on this server
    await on('2026-12-04');
    let [email, sms] = await ofKind('bill_issued', r.userId);
    expect(sms).toMatchObject({ status: 'skipped', lastError: 'text messages are off on this server' });
    expect(email).toMatchObject({ status: 'queued', attempts: 1, claimId: null });
    expect(email!.lastError).toBe('550 mailbox unavailable for a***@***.example, callback ********10');
    expect(email!.nextAttemptAt.getTime() - clock.now().getTime()).toBe(60_000);

    // Not due yet: nothing is tried.
    expect(await dispatchNotifications()).toEqual({ sent: 0, retried: 0, failed: 0, skipped: 0 });
    const waits: number[] = [];
    for (let i = 2; i <= MAX_ATTEMPTS; i++) {
      [email] = await ofKind('bill_issued', r.userId);
      setClock(email!.nextAttemptAt);
      const out = await dispatchNotifications();
      [email] = await ofKind('bill_issued', r.userId);
      if (i < MAX_ATTEMPTS) {
        expect(out.retried).toBe(1);
        waits.push(email!.nextAttemptAt.getTime() - clock.now().getTime());
      } else expect(out.failed).toBe(1);
    }
    expect(waits).toEqual([5 * 60_000, 30 * 60_000, 2 * 60 * 60_000]);
    expect(email).toMatchObject({ status: 'failed', attempts: MAX_ATTEMPTS, sentAt: null });
    expect(calls).toHaveLength(MAX_ATTEMPTS);
    setClock(new Date(clock.now().getTime() + 86_400_000));
    await dispatchNotifications();
    expect(calls).toHaveLength(MAX_ATTEMPTS);
  });

  test('a send that fails once goes on the next try', async () => {
    const r = await resident();
    const calls: string[] = [];
    useDriverForTests('email', failing(calls));
    await on('2026-12-04');
    useDriverForTests('email', undefined);
    setClock(new Date(clock.now().getTime() + 60_000));
    expect((await dispatchNotifications()).sent).toBe(1);
    const [email] = await ofKind('bill_issued', r.userId);
    expect(email).toMatchObject({ status: 'sent', attempts: 2, lastError: null });
    expect(email!.sentAt).not.toBeNull();
  });

  test('two dispatchers at once send each message once', async () => {
    for (let i = 0; i < 6; i++) await resident({ email: `r${i}@hostels.example` });
    const sends: string[] = [];
    const slow = <M extends EmailMessage | SmsMessage>(): Driver<M> => ({
      name: 'slow',
      async send(m) {
        await Bun.sleep(5);
        sends.push(`${m.kind}:${m.to}`);
      },
    });
    useDriverForTests('email', slow<EmailMessage>());
    useDriverForTests('sms', slow<SmsMessage>());
    setClock('2026-12-04T06:00:00Z');
    // Bills and their messages, but nothing sent yet: the dispatchers below race for them.
    const { generateUpcomingInvoices } = await import('../src/services/billing-jobs');
    expect(await generateUpcomingInvoices()).toBe(6);
    const [a, b] = await Promise.all([dispatchNotifications(), dispatchNotifications()]);
    expect(a.sent + b.sent).toBe(12);
    expect(sends).toHaveLength(12);
    expect(new Set(sends).size).toBe(12);
    expect((await outbox()).every((x) => x.status === 'sent')).toBe(true);
  });
});
