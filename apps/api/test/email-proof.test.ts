import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { asc, eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { clock, setClock } from '../src/lib/clock';
import { type Driver, type EmailMessage, loggedMessages, useDriverForTests } from '../src/lib/notify-drivers';
import { runJobs } from '../src/services/jobs';
import { dispatchNotifications, sendsInFlight } from '../src/services/notification-dispatch';
import { activeSubscriber, admin, liveHostel, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';

/**
 * Mail goes only to an address its holder proved. A mistyped address may be a stranger's inbox, so until the person
 * enters the code we mailed there, bill notices skip it (texts already go only to a proved phone). The code goes
 * through the outbox like any message, by email only, whatever the reminder settings; it is stored hashed, expires,
 * allows a few tries and a few sends an hour, and the copy kept in the outbox loses the code once it has gone.
 */

const at = (day: string) => setClock(`${day}T06:00:00Z`);
type Sent = { ok: true; expiresInSeconds: number; devCode?: string };

beforeEach(async () => {
  await resetDb();
  loggedMessages.length = 0;
  at('2026-11-09');
});

afterEach(async () => {
  await sendsInFlight();
  setClock(null);
  useDriverForTests('email', undefined);
  useDriverForTests('sms', undefined);
  Reflect.deleteProperty(process.env, 'APP_MODE');
});

async function person(email: string | null = 'asha@hostels.example') {
  const t = await newTenant('Asha Rao');
  if (email) await call('/me', { token: t.token, method: 'PATCH', body: { email } });
  const me = (await call('/me', { token: t.token })).body as { id: string };
  return { ...t, userId: me.id };
}

/** Asks for a code and waits for the outbox to send it, as the website's button does. */
async function sendCode(token: string) {
  const res = await call('/me/email/code', { token, method: 'POST' });
  await sendsInFlight();
  return res as { status: number; body: Sent & { error?: string } };
}

const verify = (token: string, code: string) => call('/me/email/verify', { token, body: { code } });
const outbox = async (userId: string, kind?: string) => {
  const n = schema.notifications;
  return (await getDb().select().from(n).where(eq(n.userId, userId)).orderBy(asc(n.createdAt), asc(n.channel))).filter((r) => !kind || r.kind === kind);
};
const me = async (token: string) => (await call('/me', { token })).body as { email: string | null; emailVerified: boolean };

describe('mail goes only to a proved address', () => {
  test('a bill notice skips an address nobody proved; the text to the proved phone still goes', async () => {
    const owner = await newOwner();
    const home = await liveHostel(owner, await admin(), { partner: true, name: 'Green Nest', rooms: [{ sharing: '2-sharing', monthlyRent: 10_000, totalBeds: 12, bedsAvailable: 10 }] });
    const r = await person();
    await activeSubscriber(r.token, home.hostel.id, home.rooms[0]!.id, 'none');
    at('2026-12-04');
    await runJobs();
    const rows = await outbox(r.userId, 'bill_issued');
    expect(rows.map((x) => [x.channel, x.status, x.lastError])).toEqual([
      ['email', 'skipped', 'email not proved'],
      ['sms', 'sent', null],
    ]);
    expect(loggedMessages.filter((m) => m.channel === 'email')).toEqual([]);
  });
});

describe('proving an address', () => {
  test('the code goes by email only, through the outbox, even with reminders off; entering it proves the address', async () => {
    const p = await person();
    await call('/me', { token: p.token, method: 'PATCH', body: { emailReminders: false } });
    expect(await me(p.token)).toMatchObject({ email: 'asha@hostels.example', emailVerified: false });

    const sent = await sendCode(p.token);
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ ok: true, expiresInSeconds: 15 * 60 });
    const code = sent.body.devCode!;
    expect(code).toMatch(/^\d{6}$/);
    // Sent straight away, not at the next jobs run, and by email only (no text template is needed for it).
    const rows = await outbox(p.userId);
    expect(rows.map((x) => [x.kind, x.channel, x.status])).toEqual([['email_verify', 'email', 'sent']]);
    expect(loggedMessages).toHaveLength(1);
    expect(loggedMessages[0]).toMatchObject({ channel: 'email', kind: 'email_verify', to: 'asha@hostels.example', subject: 'Confirm your email address for Hostels' });
    expect((loggedMessages[0] as EmailMessage).text).toContain(`Your code is ${code}`);
    // The outbox keeps the message for support questions, but not a code that still works; the code itself is hashed.
    expect(rows[0]!.body).not.toContain(code);
    expect(rows[0]!.body).toContain('Your code is ******');
    const [stored] = await getDb().select().from(schema.emailCodes).where(eq(schema.emailCodes.userId, p.userId));
    expect(stored!.codeHash).not.toContain(code);
    expect(stored!.codeHash).toHaveLength(64);

    const wrong = await verify(p.token, code === '000000' ? '111111' : '000000');
    expect(wrong).toMatchObject({ status: 400, body: { error: 'otp_invalid' } });
    const ok = await verify(p.token, code);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ email: 'asha@hostels.example', emailVerified: true });
    // Used once.
    expect((await verify(p.token, code)).status).toBe(400);
    expect(await me(p.token)).toMatchObject({ emailVerified: true });
  });

  test('changing the address drops its proof and voids any code sent to the old one; saving the same address keeps it', async () => {
    const p = await person();
    await verify(p.token, (await sendCode(p.token)).body.devCode!);
    expect((await call('/me', { token: p.token, method: 'PATCH', body: { name: 'Asha R', email: 'asha@hostels.example' } })).body).toMatchObject({ emailVerified: true });
    const changed = await call('/me', { token: p.token, method: 'PATCH', body: { email: 'asha.rao@hostels.example' } });
    expect(changed.body).toMatchObject({ email: 'asha.rao@hostels.example', emailVerified: false });

    // A code sent to one address cannot prove another typed in after it.
    const code = (await sendCode(p.token)).body.devCode!;
    await call('/me', { token: p.token, method: 'PATCH', body: { email: 'asha.r@hostels.example' } });
    // The code is voided; the row stays only to keep the hour's send count (email-code-limits.test.ts).
    const [voided] = await getDb().select().from(schema.emailCodes).where(eq(schema.emailCodes.userId, p.userId));
    expect(voided).toMatchObject({ email: 'asha.r@hostels.example', codeHash: '', sendCount: 1 });
    expect(voided!.expiresAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect((await verify(p.token, code)).status).toBe(400);
    expect(await me(p.token)).toMatchObject({ emailVerified: false });
    // Taking the address away entirely leaves nothing proved either.
    await call('/me', { token: p.token, method: 'PATCH', body: { email: null } });
    expect(await me(p.token)).toMatchObject({ email: null, emailVerified: false });
  });

  test('a code still queued when the address changes is not sent to the new address', async () => {
    const p = await person();
    let tries = 0;
    const downOnce: Driver<EmailMessage> = {
      name: 'down-once',
      async send(m) {
        tries++;
        if (tries === 1) throw new Error('421 try again later');
        loggedMessages.push({ channel: 'email', ...m });
      },
    };
    useDriverForTests('email', downOnce);
    expect((await sendCode(p.token)).status).toBe(200);
    expect((await outbox(p.userId, 'email_verify')).map((x) => x.status)).toEqual(['queued']);
    await call('/me', { token: p.token, method: 'PATCH', body: { email: 'someone.else@hostels.example' } });
    setClock(new Date(clock.now().getTime() + 60_000));
    await dispatchNotifications();
    const [row] = await outbox(p.userId, 'email_verify');
    expect(row).toMatchObject({ status: 'skipped', lastError: 'the email address changed' });
    expect(row!.body).not.toMatch(/\d{6}/);
    expect(loggedMessages).toEqual([]);
    // A newer code replaces an older one still waiting: only the newest is sent.
    tries = 0;
    const tick = () => setClock(new Date(clock.now().getTime() + 1000));
    tick();
    await sendCode(p.token);
    tick();
    await sendCode(p.token);
    setClock(new Date(clock.now().getTime() + 60_000));
    await dispatchNotifications();
    expect((await outbox(p.userId, 'email_verify')).slice(1).map((x) => [x.status, x.lastError])).toEqual([
      ['skipped', 'a newer code was sent'],
      ['sent', null],
    ]);
  });

  test('wrong codes are limited, codes expire, and only a few are sent an hour', async () => {
    const p = await person();
    const code = (await sendCode(p.token)).body.devCode!;
    const other = code === '123456' ? '654321' : '123456';
    for (let i = 0; i < 5; i++) expect((await verify(p.token, other)).status).toBe(400);
    // Five wrong tries used the code up, even for the right one.
    expect((await verify(p.token, code)).status).toBe(400);

    const late = (await sendCode(p.token)).body.devCode!;
    setClock(new Date(clock.now().getTime() + 15 * 60_000 + 1000));
    expect((await verify(p.token, late)).status).toBe(400);

    for (let i = 0; i < 3; i++) expect((await sendCode(p.token)).status).toBe(200);
    const sixth = await sendCode(p.token);
    expect(sixth).toMatchObject({ status: 429, body: { error: 'otp_rate_limited' } });
    setClock(new Date(clock.now().getTime() + 61 * 60_000));
    const fresh = await sendCode(p.token);
    expect(fresh.status).toBe(200);
    expect((await verify(p.token, fresh.body.devCode!)).body).toMatchObject({ emailVerified: true });
  });

  test('refused when there is no address, it is already proved, or this server cannot send mail', async () => {
    const none = await person(null);
    expect(await sendCode(none.token)).toMatchObject({ status: 409, body: { error: 'invalid_state' } });
    const p = await person();
    useDriverForTests('email', null);
    expect(await sendCode(p.token)).toMatchObject({ status: 409, body: { error: 'method_disabled' } });
    useDriverForTests('email', undefined);
    // A seeded demo person is never mailed, so there is nothing to prove.
    await getDb().update(schema.users).set({ isDemo: true }).where(eq(schema.users.id, p.userId));
    expect(await sendCode(p.token)).toMatchObject({ status: 409, body: { error: 'method_disabled' } });
    await getDb().update(schema.users).set({ isDemo: false }).where(eq(schema.users.id, p.userId));
    await verify(p.token, (await sendCode(p.token)).body.devCode!);
    expect(await sendCode(p.token)).toMatchObject({ status: 409, body: { error: 'invalid_state' } });
    expect(await outbox(none.userId)).toEqual([]);
  });

  test('deleting the account forgets the proof and any code', async () => {
    const p = await person();
    await verify(p.token, (await sendCode(p.token)).body.devCode!);
    await sendCode(p.token).catch(() => {});
    await call('/me', { token: p.token, method: 'PATCH', body: { email: 'asha2@hostels.example' } });
    await sendCode(p.token);
    await call('/auth/otp', { body: { phone: p.phone } });
    expect((await call('/me/delete', { token: p.token, body: { confirm: 'DELETE', otp: '123456' } })).status).toBe(200);
    const [gone] = await getDb().select().from(schema.users).where(eq(schema.users.id, p.userId));
    expect(gone).toMatchObject({ email: null, emailVerifiedAt: null });
    expect(await getDb().select().from(schema.emailCodes).where(eq(schema.emailCodes.userId, p.userId))).toEqual([]);
  });
});
