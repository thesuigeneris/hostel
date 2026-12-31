import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import nodemailer from 'nodemailer';
import { getDb, schema } from '../src/db';
import { clock, setClock } from '../src/lib/clock';
import { productionConfigProblems } from '../src/lib/config-check';
import { type Driver, type EmailMessage, loggedMessages, type SmsMessage, smtpDriver, useDriverForTests } from '../src/lib/notify-drivers';
import { generateUpcomingInvoices } from '../src/services/billing-jobs';
import { runJobs } from '../src/services/jobs';
import { BATCH, dispatchNotifications, MAX_ATTEMPTS } from '../src/services/notification-dispatch';
import { RENT_RISE_HOLD_MS } from '../src/services/notification-events';
import { enqueue } from '../src/services/notifications';
import { activeSubscriber, admin, liveHostel, newOwner, newTenant, setEmail } from './fixtures';
import { call, resetDb } from './helpers';

/**
 * The cases an independent review of notifications raised: rent rises for people moving into a room or out of it, a
 * mistyped rent put right, a dispatcher whose batch outlasts its claim, messages that stopped being true before they
 * went, overdue bills found late, and settings that can never work. Plans start on 9 Nov 2026; bills are made on the
 * 4th and are overdue from the 17th.
 */

let ownerToken: string;
let adminToken: string;
let home: { hostel: { id: string }; rooms: { id: string }[] };
let other: typeof home;

beforeEach(async () => {
  await resetDb();
  loggedMessages.length = 0;
  setClock('2026-11-09T06:00:00Z');
  ownerToken = await newOwner();
  adminToken = await admin();
  home = await liveHostel(ownerToken, adminToken, { partner: true, name: 'Green Nest', rooms: [{ sharing: '2-sharing', monthlyRent: 10_000, totalBeds: 80, bedsAvailable: 79 }] });
  other = await liveHostel(ownerToken, adminToken, { partner: true, name: 'Blue Door', area: 'Madhapur', rooms: [{ sharing: '2-sharing', monthlyRent: 10_000, totalBeds: 10, bedsAvailable: 9 }] });
  // The owner's own Partner bills are told too (owner-notices.test.ts); here they would only add to the counts.
  await call('/me', { token: ownerToken, method: 'PATCH', body: { smsReminders: false } });
});

afterEach(() => {
  setClock(null);
  useDriverForTests('email', undefined);
  useDriverForTests('sms', undefined);
});

async function resident(email = 'asha@hostels.example', name = 'Asha Rao') {
  const t = await newTenant(name);
  await setEmail(t.token, email);
  const me = (await call('/me', { token: t.token })).body as { id: string };
  const { subscription } = await activeSubscriber(t.token, home.hostel.id, home.rooms[0]!.id, 'none');
  return { ...t, userId: me.id, subscriptionId: subscription.id };
}
const ofKind = async (kind: string, userId?: string) => {
  const n = schema.notifications;
  return (await getDb().select().from(n).where(userId ? eq(n.userId, userId) : undefined).orderBy(asc(n.createdAt), asc(n.channel))).filter((r) => r.kind === kind);
};
const plan = async (token: string) => (await call('/me/subscription', { token })).body;
const setRent = (roomId: string, monthlyRent: number) => call(`/owner/rooms/${roomId}`, { token: ownerToken, method: 'PATCH', body: { monthlyRent } });
const later = (ms: number) => setClock(new Date(clock.now().getTime() + ms));
const down = () => {
  useDriverForTests('email', { name: 'down', send: async () => Promise.reject(new Error('421 try later')) });
  useDriverForTests('sms', { name: 'down', send: async () => Promise.reject(new Error('503')) });
};
const up = () => {
  useDriverForTests('email', undefined);
  useDriverForTests('sms', undefined);
};

describe('rent rises around a booked move', () => {
  test('a resident booked to move into the room is told the rise there, by email and text, once the hold is over', async () => {
    const r = await resident();
    expect((await call('/me/moves', { token: r.token, body: { toRoomTypeId: other.rooms[0]!.id, moveDate: '2027-02-09' } })).status).toBe(201);
    setClock('2026-11-20T06:00:00Z');
    expect((await setRent(other.rooms[0]!.id, 13_000)).status).toBe(200);
    // The app's own outlook says the rise reaches them in the new room (and the bill charges it).
    expect((await plan(r.token)).rentChanges).toEqual([{ was: 10_000, rent: 13_000, from: '2027-02-09', room: 'new' }]);
    const rows = await ofKind('rent_rise', r.userId);
    expect(rows.map((x) => [x.channel, x.status])).toEqual([['email', 'queued'], ['sms', 'queued']]);
    expect(rows[0]!.subject).toBe('Rent notice: your rent at Blue Door goes up to ₹13,000 from 9 Feb 2027');
    expect(rows[0]!.body).toContain('Blue Door has raised the rent for the room you are moving into from ₹10,000 to ₹13,000 a month.');
    expect(rows[1]!.smsVars).toEqual(['Blue Door', '₹10,000', '₹13,000', '9 Feb 2027']);
    later(RENT_RISE_HOLD_MS);
    expect((await dispatchNotifications()).sent).toBe(2);
  });

  test('a rise that applies only if their move falls through says so, and goes by email only', async () => {
    const r = await resident();
    expect((await call('/me/moves', { token: r.token, body: { toRoomTypeId: other.rooms[0]!.id, moveDate: '2027-01-09' } })).status).toBe(201);
    setClock('2026-12-05T06:00:00Z');
    await setRent(home.rooms[0]!.id, 14_000);
    expect((await plan(r.token)).rentChanges).toEqual([{ was: 10_000, rent: 14_000, from: '2027-01-09', room: 'if_staying' }]);
    const rows = await ofKind('rent_rise', r.userId);
    // The registered text template states a rise as certain, so no text goes.
    expect(rows.map((x) => x.channel)).toEqual(['email']);
    expect(rows[0]!.subject).toBe('Rent notice: if you stay at Green Nest, your rent goes up to ₹14,000 from 9 Jan 2027');
    expect(rows[0]!.body).toMatch(/(move|if you stay)/i);
    expect(rows[0]!.body).toContain('if your move to Blue Door on 9 Jan 2027 goes ahead, nothing changes for you');
    later(RENT_RISE_HOLD_MS);
    expect((await dispatchNotifications()).sent).toBe(1);
  });
});

describe('a rent put right before the notice goes', () => {
  test('a rise corrected a minute later is never sent; the held notice is skipped as superseded', async () => {
    const r = await resident();
    setClock('2026-12-03T06:00:00Z');
    await setRent(home.rooms[0]!.id, 100_000);
    setClock('2026-12-03T06:01:00Z');
    await setRent(home.rooms[0]!.id, 10_000);
    expect((await plan(r.token)).rentChanges).toEqual([]); // the app: nothing changes for them
    setClock('2026-12-03T06:15:00Z');
    await runJobs();
    expect((await ofKind('rent_rise', r.userId)).filter((x) => x.status === 'sent').map((x) => x.subject)).toEqual([]);
    setClock('2026-12-03T07:00:00Z');
    await runJobs();
    const rows = await ofKind('rent_rise', r.userId);
    expect(rows.map((x) => [x.status, x.lastError])).toEqual([
      ['skipped', 'superseded by a later rent change'],
      ['skipped', 'superseded by a later rent change'],
    ]);
    expect(loggedMessages.filter((m) => m.kind === 'rent_rise')).toEqual([]);
  });

  test('a rise taken part of the way back tells the smaller rise only', async () => {
    const r = await resident();
    setClock('2026-12-03T06:00:00Z');
    await setRent(home.rooms[0]!.id, 12_000);
    setClock('2026-12-03T06:10:00Z');
    await setRent(home.rooms[0]!.id, 11_000);
    expect((await plan(r.token)).rentChanges).toEqual([{ was: 10_000, rent: 11_000, from: '2027-01-09', room: 'this' }]);
    setClock('2026-12-03T07:00:00Z');
    await runJobs();
    const rows = await ofKind('rent_rise', r.userId);
    expect(rows.map((x) => [x.status, x.subject])).toEqual([
      ['skipped', 'Rent notice: your rent at Green Nest goes up to ₹12,000 from 9 Jan 2027'],
      ['skipped', 'Rent notice: your rent at Green Nest goes up to ₹12,000 from 9 Jan 2027'],
      ['sent', 'Rent notice: your rent at Green Nest goes up to ₹11,000 from 9 Jan 2027'],
      ['sent', 'Rent notice: your rent at Green Nest goes up to ₹11,000 from 9 Jan 2027'],
    ]);
  });
});

describe('the dispatcher', () => {
  test('one claim never takes more than a batch, even with the plan statistics of an empty table', async () => {
    // As on a new or quiet database: the statistics say the table is empty, which once made the planner re-run a
    // LIMIT inside IN (…) for every row (a nested-loop semi-join) and claim every due row at once.
    await getDb().execute(sql`analyze notifications`);
    for (let i = 0; i < 30; i++) await resident(`r${i}@hostels.example`);
    setClock('2026-12-04T06:00:00Z');
    expect(await generateUpcomingInvoices()).toBe(30);
    let mostHeld = 0;
    const counting = <M extends EmailMessage | SmsMessage>(): Driver<M> => ({
      name: 'counting',
      async send() {
        const n = schema.notifications;
        const [held] = await getDb().select({ n: sql<number>`count(*)::int` }).from(n).where(and(eq(n.status, 'queued'), isNotNull(n.claimId)));
        mostHeld = Math.max(mostHeld, held!.n);
      },
    });
    useDriverForTests('email', counting<EmailMessage>());
    useDriverForTests('sms', counting<SmsMessage>());
    const out = await dispatchNotifications();
    expect(mostHeld).toBeGreaterThan(0);
    expect(mostHeld).toBeLessThanOrEqual(BATCH);
    // ...and the run goes on to the next batch: all 60 go in one run.
    expect(out.sent).toBe(60);
  });

  test('four dispatchers racing over 120 rows, five rounds: every row is sent exactly once', async () => {
    for (let i = 0; i < 60; i++) await resident(`s${i}@hostels.example`);
    setClock('2026-12-04T06:00:00Z');
    expect(await generateUpcomingInvoices()).toBe(60);
    const sends: string[] = [];
    const quick = <M extends EmailMessage | SmsMessage>(): Driver<M> => ({
      name: 'quick',
      async send(m) {
        await Bun.sleep(1);
        sends.push(`${m.kind}:${m.to}`);
      },
    });
    useDriverForTests('email', quick<EmailMessage>());
    useDriverForTests('sms', quick<SmsMessage>());
    for (let round = 0; round < 5; round++) await Promise.all([dispatchNotifications(), dispatchNotifications(), dispatchNotifications(), dispatchNotifications()]);
    expect(sends.length).toBe(120);
    expect(new Set(sends).size).toBe(120);
  });

  test('a batch that outlasts its claim is not sent twice when another dispatcher takes over', async () => {
    for (let i = 0; i < 3; i++) await resident(`d${i}@hostels.example`);
    setClock('2026-12-04T06:00:00Z');
    await generateUpcomingInvoices();
    const sends: string[] = [];
    let second: Promise<unknown> | null = null;
    const slow = <M extends EmailMessage | SmsMessage>(): Driver<M> => ({
      name: 'slow',
      async send(m) {
        sends.push(`${m.kind}:${m.to}`);
        if (!second) {
          // The provider is slow: six minutes pass during the first send, past the claim on the rest of the batch, and
          // an admin presses "run jobs" (which dispatches without the jobs lock).
          later(6 * 60_000);
          second = dispatchNotifications();
          await second;
        }
      },
    });
    useDriverForTests('email', slow<EmailMessage>());
    useDriverForTests('sms', slow<SmsMessage>());
    await dispatchNotifications();
    expect(sends.length).toBe(6);
    expect(new Set(sends).size).toBe(sends.length);
    expect((await ofKind('bill_issued')).every((x) => x.status === 'sent' && x.attempts === 1)).toBe(true);
  });

  test('a row left mid-send by a crashed dispatcher is sent once its hold runs out', async () => {
    const r = await resident();
    setClock('2026-12-04T06:00:00Z');
    await generateUpcomingInvoices();
    const n = schema.notifications;
    await getDb().update(n).set({ claimId: 'ntf_dead', claimedUntil: new Date(clock.now().getTime() + 5 * 60_000), attempts: 1 }).where(eq(n.userId, r.userId));
    expect((await dispatchNotifications()).sent).toBe(0);
    later(5 * 60_000 + 1);
    expect((await dispatchNotifications()).sent).toBe(2);
    expect((await ofKind('bill_issued', r.userId)).map((x) => [x.status, x.attempts])).toEqual([['sent', 2], ['sent', 2]]);
  });

  test('tries a dispatcher started and never finished count: a row past the limit is failed, not tried again', async () => {
    const r = await resident();
    setClock('2026-12-04T06:00:00Z');
    await generateUpcomingInvoices();
    const n = schema.notifications;
    await getDb().update(n).set({ attempts: MAX_ATTEMPTS, claimId: 'ntf_dead', claimedUntil: new Date(clock.now().getTime() - 1) }).where(eq(n.userId, r.userId));
    expect(await dispatchNotifications()).toEqual({ sent: 0, retried: 0, failed: 2, skipped: 0 });
    expect((await ofKind('bill_issued', r.userId)).map((x) => [x.status, x.lastError, x.claimId])).toEqual([
      ['failed', `no outcome recorded after ${MAX_ATTEMPTS} tries`, null],
      ['failed', `no outcome recorded after ${MAX_ATTEMPTS} tries`, null],
    ]);
    expect(loggedMessages).toEqual([]);
  });
});

describe('a message that stopped being true is not sent', () => {
  test('an overdue notice that failed once is skipped after the bill was paid', async () => {
    const r = await resident();
    setClock('2026-12-04T06:00:00Z');
    await runJobs();
    down();
    setClock('2026-12-17T06:00:00Z');
    // Two for the resident; the owner's two overdue Partner bills (one per hostel) add four.
    expect((await runJobs()).overdueNotices).toBe(6);
    const bill = ((await call('/me/invoices', { token: r.token })).body as { id: string; status: string }[]).find((b) => b.status === 'due')!;
    expect((await call(`/payments/${bill.id}/simulate`, { token: r.token, method: 'POST' })).status).toBe(200);
    up();
    setClock('2026-12-17T07:00:00Z');
    await dispatchNotifications();
    expect((await ofKind('bill_overdue', r.userId)).map((x) => [x.status, x.lastError])).toEqual([
      ['skipped', 'the bill was paid'],
      ['skipped', 'the bill was paid'],
    ]);
  });

  test('a plan-ending notice is skipped once the plan is kept by paying what was overdue', async () => {
    const r = await resident();
    for (const day of ['2026-12-04', '2027-01-04', '2027-01-17']) {
      setClock(`${day}T06:00:00Z`);
      await runJobs();
    }
    down();
    expect((await call(`/owner/hostels/${home.hostel.id}/subscribers/${r.subscriptionId}/end-unpaid`, { token: ownerToken, method: 'POST' })).status).toBe(200);
    await dispatchNotifications();
    for (const bill of (await call('/me/invoices', { token: r.token })).body as { id: string; status: string }[]) {
      if (bill.status === 'due') expect((await call(`/payments/${bill.id}/simulate`, { token: r.token, method: 'POST' })).status).toBe(200);
    }
    up();
    later(60 * 60_000);
    await dispatchNotifications();
    expect((await ofKind('plan_ended_unpaid', r.userId)).map((x) => [x.status, x.lastError])).toEqual([
      ['skipped', 'the plan is no longer ending for unpaid bills'],
      ['skipped', 'the plan is no longer ending for unpaid bills'],
    ]);
  });
});

describe('overdue bills found late', () => {
  test('a told bill that turned overdue while the jobs were down more than a week is still told, once', async () => {
    const r = await resident();
    setClock('2026-12-04T06:00:00Z');
    await runJobs(); // the 9 Dec bill is made and told
    setClock('2026-12-26T06:00:00Z'); // jobs down 4 Dec → 26 Dec; the bill turned overdue on 17 Dec
    // Two for the resident; the owner's two overdue Partner bills (one per hostel) add four.
    expect((await runJobs()).overdueNotices).toBe(6);
    expect((await ofKind('bill_overdue', r.userId)).map((x) => x.status)).toEqual(['sent', 'sent']);
    setClock('2026-12-27T06:00:00Z');
    expect((await runJobs()).overdueNotices).toBe(0);
  });
});

describe('deleted accounts', () => {
  test('no message is written for a deleted account', async () => {
    const r = await resident();
    await getDb().update(schema.users).set({ deletedAt: clock.now() }).where(eq(schema.users.id, r.userId));
    const written = await getDb().transaction((tx) => enqueue(tx, { userId: r.userId, kind: 'refund_due', event: 'refund_due:pay_gone', message: { subject: 's', text: 't', smsVars: [], smsText: 't' } }));
    expect(written).toBe(0);
    expect(await ofKind('refund_due', r.userId)).toEqual([]);
  });
});

describe('privacy and safety', () => {
  test('the data export holds their own messages only, never a neighbour’s', async () => {
    const a = await resident('a@hostels.example', 'Asha Rao');
    const b = await resident('b@hostels.example', 'Bala Iyer');
    setClock('2026-12-04T06:00:00Z');
    await runJobs();
    const exp = (await call('/me/export', { token: a.token })).body as { messages: { userId: string; body: string; claimId?: unknown }[] };
    expect(exp.messages.length).toBe(2);
    expect(exp.messages.every((m) => m.userId === a.userId)).toBe(true);
    expect(JSON.stringify(exp.messages)).not.toContain('Bala');
    expect(exp.messages[0]).not.toHaveProperty('claimId');
    expect(b.userId).not.toBe(a.userId);
  });

  test('a hostel name with CR/LF cannot add a mail header', async () => {
    const name = 'Evil\r\nBcc: victim@evil.example\r\nX-Injected: 1 Inn';
    const made = await call('/owner/hostels', {
      token: ownerToken,
      body: { name, area: 'Gachibowli', lat: 17.44, lng: 78.35, genderType: 'coliving', contactPhone: '9876500000', foodAvailable: true, amenities: ['WiFi'] },
    });
    // Either the name is refused, or the mail is built without the injected header.
    expect([201, 400]).toContain(made.status);
    const raws: string[] = [];
    const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
    const orig = transport.sendMail.bind(transport);
    (transport as unknown as { sendMail: (m: object) => Promise<unknown> }).sendMail = async (m: object) => {
      const info = (await orig(m as never)) as { message: Buffer };
      raws.push(info.message.toString());
      return info;
    };
    const driver = smtpDriver({ SMTP_HOST: 'localhost', SMTP_FROM: 'Hostels <bills@hostels.example>' }, transport);
    await driver.send({ kind: 'rent_rise', to: 'asha@hostels.example', subject: `Rent notice: your rent at ${name} goes up`, text: 'Hi\r\nBcc: x@evil.example\r\n\r\nbody' });
    const headers = raws[0]!.split('\n\n')[0]!;
    expect(headers).not.toMatch(/^Bcc:/im);
    expect(headers).not.toMatch(/^X-Injected:/im);
  });

  const smtp = { NODE_ENV: 'production', NOTIFY_EMAIL_DRIVER: 'smtp', NOTIFY_SMS_DRIVER: 'off', SMTP_FROM: 'Hostels <bills@hostels.example>' };
  const smtpProblems = (e: Record<string, string>) => productionConfigProblems({ ...smtp, ...e }).filter((p) => /SMTP|EMAIL/.test(p));

  test('a relay on this machine may take a login without TLS (a local test inbox or relay); any other host needs TLS', () => {
    expect(smtpProblems({ SMTP_HOST: 'localhost', SMTP_PORT: '587', SMTP_USER: 'u', SMTP_PASS: 'p' })).toEqual([]);
  });

  test('TLS settings that can never connect are refused: TLS from the start on 587, or STARTTLS on 465', () => {
    expect(smtpProblems({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: '587', SMTP_SECURE: '1' })).toEqual([
      'SMTP_SECURE is 1 (TLS from the start) but SMTP_PORT is 587, which expects STARTTLS. Use port 465, or SMTP_SECURE=0.',
    ]);
    expect(smtpProblems({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: '465' })).toEqual([
      'SMTP_PORT is 465, which expects TLS from the start, but SMTP_SECURE is not 1. Set SMTP_SECURE=1, or use port 587.',
    ]);
    expect(smtpProblems({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: '465', SMTP_SECURE: '1' })).toEqual([]);
    expect(smtpProblems({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: '587', SMTP_SECURE: '0' })).toEqual([]);
  });

  test('PATCH /me rejects non-boolean reminder values and keeps them per user', async () => {
    const r = await resident();
    expect((await call('/me', { token: r.token, method: 'PATCH', body: { smsReminders: 'false' } })).status).toBe(400);
    expect((await call('/me', { token: r.token, method: 'PATCH', body: { smsReminders: false } })).body).toMatchObject({ smsReminders: false, emailReminders: true });
    expect((await call('/me', { token: r.token, method: 'PATCH', body: { phone: '9999999999', role: 'admin' } })).status).toBe(200);
    const [u] = await getDb().select().from(schema.users).where(eq(schema.users.id, r.userId));
    expect(u!.role).toBe('tenant');
    expect(u!.phone).toBe(r.phone);
  });
});
