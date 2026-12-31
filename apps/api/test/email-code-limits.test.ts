import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq, like } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { sha256Hex } from '../src/lib/crypto';
import { loggedMessages, useDriverForTests } from '../src/lib/notify-drivers';
import { EMAIL_CODE_MAX_SENDS_PER_HOUR } from '../src/services/email-proof';
import { sendsInFlight } from '../src/services/notification-dispatch';
import { newTenant, nextPhone } from './fixtures';
import { call, login, resetDb } from './helpers';

// Security review G, MINOR-3 and NOTE-5, and review H, H1: how often one inbox can be sent a code, what the outbox
// keeps about the address, and who keeps a proved address when the phone's real holder takes an account back.

const VICTIM = 'victim@hostels.example';

beforeEach(async () => {
  await resetDb();
  loggedMessages.length = 0;
  setClock('2026-11-09T06:00:00Z');
});

afterEach(async () => {
  await sendsInFlight();
  setClock(null);
  useDriverForTests('email', undefined);
});

const setEmail = (token: string, email: string | null) => call('/me', { token, method: 'PATCH', body: { email } });
async function send(token: string) {
  const r = await call('/me/email/code', { token, method: 'POST' });
  await sendsInFlight();
  return r;
}
const mailsTo = (to: string) => loggedMessages.filter((m) => m.channel === 'email' && m.to === to).length;

describe('email code send limits', () => {
  test('changing the address away and back keeps the hourly count', async () => {
    const a = await newTenant('Attacker One');
    await setEmail(a.token, VICTIM);
    for (let i = 0; i < EMAIL_CODE_MAX_SENDS_PER_HOUR; i++) expect((await send(a.token)).status).toBe(200);
    expect((await send(a.token)).status).toBe(429);
    await setEmail(a.token, 'other@hostels.example');
    await setEmail(a.token, VICTIM);
    expect((await send(a.token)).status).toBe(429);
    // Clearing the address doesn't reset it either.
    await setEmail(a.token, null);
    await setEmail(a.token, 'third@hostels.example');
    expect((await send(a.token)).status).toBe(429);
    expect(mailsTo(VICTIM)).toBe(EMAIL_CODE_MAX_SENDS_PER_HOUR);
    // The hour ends: the account may send again.
    setClock('2026-11-09T07:00:01Z');
    expect((await send(a.token)).status).toBe(200);
  });

  test('a code mailed before the address changed can no longer prove anything', async () => {
    const a = await newTenant();
    await setEmail(a.token, VICTIM);
    const sent = await send(a.token);
    await setEmail(a.token, 'other@hostels.example');
    await setEmail(a.token, VICTIM);
    expect((await call('/me/email/verify', { token: a.token, body: { code: sent.body.devCode } })).status).toBe(400);
    expect((await call('/me', { token: a.token })).body.emailVerified).toBe(false);
  });

  test('one inbox gets at most the cap in an hour, however many accounts ask, and in any letter case', async () => {
    const accounts = await Promise.all([newTenant('One'), newTenant('Two'), newTenant('Three')]);
    const spellings = [VICTIM, VICTIM.toUpperCase(), 'Victim@Hostels.example'];
    for (const [i, acc] of accounts.entries()) await setEmail(acc.token, spellings[i]!);
    const statuses: number[] = [];
    for (const acc of accounts) for (let i = 0; i < EMAIL_CODE_MAX_SENDS_PER_HOUR; i++) statuses.push((await send(acc.token)).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(EMAIL_CODE_MAX_SENDS_PER_HOUR);
    expect(statuses.filter((s) => s === 429)).toHaveLength(2 * EMAIL_CODE_MAX_SENDS_PER_HOUR);
    // Another inbox is not affected.
    await setEmail(accounts[2]!.token, 'someone.else@hostels.example');
    expect((await send(accounts[2]!.token)).status).toBe(200);
  });

  test('the outbox key names the address only by a keyed hash, not a plain SHA-256 anyone can recompute', async () => {
    const a = await newTenant();
    await setEmail(a.token, VICTIM);
    expect((await send(a.token)).status).toBe(200);
    const rows = await getDb().select({ key: schema.notifications.dedupeKey }).from(schema.notifications).where(like(schema.notifications.dedupeKey, 'email_verify:%'));
    expect(rows).toHaveLength(1);
    const key = rows[0]!.key;
    expect(key).not.toContain(VICTIM);
    expect(key).not.toContain(sha256Hex(`email:${VICTIM}`).slice(0, 16));
    expect(key).not.toContain(sha256Hex(VICTIM).slice(0, 16));
  });
});

describe('taking an account back by proving the phone', () => {
  test('drops an email address the squatter proved, with its codes', async () => {
    const phone = nextPhone();
    const reg = await call('/auth/register', { body: { phone, password: 'a quiet room near the lake', name: 'Squatter' } });
    expect(reg.status).toBe(201);
    const squatter = reg.body.token as string;
    expect((await setEmail(squatter, 'squatter@evil.example')).status).toBe(200);
    const sent = await send(squatter);
    expect(sent.status).toBe(200);
    expect((await call('/me/email/verify', { token: squatter, body: { code: sent.body.devCode } })).status).toBe(200);
    // A second, unused code row as well: none may survive the takeover.
    await setEmail(squatter, 'squatter2@evil.example');
    expect((await send(squatter)).status).toBe(200);

    // The phone's real holder signs in by OTP: the password, the sessions and the squatter's address all go.
    const owner = await login(phone);
    expect((await call('/me', { token: squatter })).status).toBe(401);
    const me = (await call('/me', { token: owner })).body;
    expect(me).toMatchObject({ hasPassword: false, phoneVerified: true, email: null, emailVerified: false });
    const codes = await getDb().select().from(schema.emailCodes).where(eq(schema.emailCodes.userId, me.id));
    expect(codes).toEqual([]);
  });
});
