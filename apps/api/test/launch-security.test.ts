import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { productionConfigProblems } from '../src/lib/config-check';
import { loggedMessages, useDriverForTests } from '../src/lib/notify-drivers';
import { EMAIL_CODE_MAX_SENDS_PER_HOUR } from '../src/services/email-proof';
import { sendsInFlight } from '../src/services/notification-dispatch';
import { resetRateLimits } from '../src/services/request-limits';
import { admin, newOwner, newTenant, nextPhone } from './fixtures';
import { app, call, login, resetDb } from './helpers';

// The launch security fixes, re-checked from outside (reviews G, H and J of 2026-12-28): who the API believes a client
// is behind a proxy, the address report, the job trigger's refusals, the email code caps and taking an account back.

const TRIGGER = 'j'.repeat(48);
const ENV_KEYS = ['TRUST_PROXY', 'CLIENT_IP_HEADER', 'JOBS_TRIGGER_SECRET', 'WEB_FORWARD_SECRET'] as const;
const savedFactor = process.env.RATE_LIMIT_FACTOR;
const EDGE = '10.0.0.1';
const REAL = '198.51.100.7';

beforeEach(async () => {
  await resetDb();
  await resetRateLimits();
  loggedMessages.length = 0;
  process.env.RATE_LIMIT_FACTOR = '1';
});

afterEach(async () => {
  await sendsInFlight();
  setClock(null);
  useDriverForTests('email', undefined);
  for (const key of ENV_KEYS) Reflect.deleteProperty(process.env, key);
  process.env.RATE_LIMIT_FACTOR = savedFactor;
  await resetRateLimits();
});

const setEmail = (token: string, email: string | null) => call('/me', { token, method: 'PATCH', body: { email } });
async function send(token: string) {
  const r = await call('/me/email/code', { token, method: 'POST' });
  await sendsInFlight();
  return r;
}

/** /client-address with the trigger secret, raw Headers so a header can be repeated. */
async function seen(pairs: [string, string][]) {
  process.env.JOBS_TRIGGER_SECRET = TRIGGER;
  const headers = new Headers(pairs);
  headers.set('Authorization', `Bearer ${TRIGGER}`);
  const res = await app.request('/client-address', { headers }, { requestIP: () => ({ address: EDGE, family: 'IPv4', port: 1 }) });
  expect(res.status).toBe(200);
  return (await res.json()) as { address: string; source: string; forwardedHeaders: string[]; forwardedForEntries: number };
}

describe('n-th from the right parsing', () => {
  test('malformed entries in the trusted slot fall back to the connection, never to a client-written entry', async () => {
    process.env.TRUST_PROXY = '1';
    for (const xff of ['garbage', '192.0.2.1, garbage', '192.0.2.1, 999.1.1.1', '192.0.2.1, 1.2.3.4 5.6.7.8', ',,,', '192.0.2.1, 1.2.3.4;rm', '192.0.2.1, "1.2.3.4"']) {
      expect(await seen([['X-Forwarded-For', xff]])).toMatchObject({ address: EDGE, source: 'connection' });
    }
  });

  test('empty entries and spacing a client adds cannot shift which entry is believed', async () => {
    process.env.TRUST_PROXY = '1';
    expect((await seen([['X-Forwarded-For', `192.0.2.1,, ,\t, ${REAL}`]])).address).toBe(REAL);
    expect((await seen([['X-Forwarded-For', `192.0.2.1 ,${REAL}  `]])).address).toBe(REAL);
    process.env.TRUST_PROXY = '2';
    // Client wrote "192.0.2.1, , ", edge appended REAL, inner balancer appended 10.9.9.9.
    expect((await seen([['X-Forwarded-For', `192.0.2.1, , , ${REAL}, 10.9.9.9`]])).address).toBe(REAL);
  });

  test('ports, IPv6 brackets, IPv4-mapped and /64 folding', async () => {
    process.env.TRUST_PROXY = '1';
    expect((await seen([['X-Forwarded-For', '192.0.2.1, 203.0.113.5:8443']])).address).toBe('203.0.113.5');
    expect((await seen([['X-Forwarded-For', '192.0.2.1, [2001:db8:1:2::5]:443']])).address).toBe('2001:db8:1:2::/64');
    expect((await seen([['X-Forwarded-For', '192.0.2.1, 2001:DB8:0001:0002:3:4:5:6']])).address).toBe('2001:db8:1:2::/64');
    expect((await seen([['X-Forwarded-For', '192.0.2.1, ::ffff:203.0.113.5']])).address).toBe('203.0.113.5');
    // Two IPv6 addresses in one /64 share a key; another /64 does not.
    expect((await seen([['X-Forwarded-For', '2001:db8:1:2::1']])).address).toBe((await seen([['X-Forwarded-For', '2001:db8:1:2:ffff::9']])).address);
  });

  test('a repeated X-Forwarded-For header is read in order, so the rightmost value still wins', async () => {
    process.env.TRUST_PROXY = '1';
    const r = await seen([
      ['X-Forwarded-For', '192.0.2.1, 192.0.2.2'],
      ['X-Forwarded-For', REAL],
    ]);
    expect(r).toMatchObject({ address: REAL, forwardedForEntries: 3 });
  });

  test('more hops than entries: nothing believed; exactly n entries: the leftmost is believed (it is the outermost proxy\'s)', async () => {
    process.env.TRUST_PROXY = '9';
    const eight = Array.from({ length: 8 }, (_, i) => `10.1.0.${i + 1}`).join(', ');
    expect(await seen([['X-Forwarded-For', eight]])).toMatchObject({ address: EDGE, source: 'connection' });
    expect((await seen([['X-Forwarded-For', `${REAL}, ${eight}`]])).address).toBe(REAL);
  });

  test('TRUST_PROXY spellings outside production: only a bare digit counts', async () => {
    for (const v of ['first', 'FIRST', '01', '1;', '1,2', 'true', '-1', '10']) {
      process.env.TRUST_PROXY = v;
      expect(await seen([['X-Forwarded-For', `192.0.2.1, ${REAL}`]])).toMatchObject({ address: EDGE, source: 'connection' });
    }
    process.env.TRUST_PROXY = ' 1 ';
    expect((await seen([['X-Forwarded-For', `192.0.2.1, ${REAL}`]])).address).toBe(REAL);
  });

  test('CLIENT_IP_HEADER can never be pointed at a list header, in any spelling, even outside production', async () => {
    process.env.TRUST_PROXY = '0';
    for (const h of ['X-Forwarded-For', ' x-forwarded-for ', 'FORWARDED']) {
      process.env.CLIENT_IP_HEADER = h;
      expect(await seen([['X-Forwarded-For', '192.0.2.1'], ['Forwarded', 'for=192.0.2.1']])).toMatchObject({ address: EDGE, source: 'connection' });
    }
  });

  test('a named header sent twice (client copy plus edge copy) is not believed', async () => {
    process.env.CLIENT_IP_HEADER = 'true-client-ip';
    const r = await seen([
      ['True-Client-IP', '192.0.2.1'],
      ['True-Client-IP', REAL],
    ]);
    expect(r).toMatchObject({ address: EDGE, source: 'connection' });
  });

  test('production refuses every spelling of first, and hop counts above 9', () => {
    const base = {
      NODE_ENV: 'production',
      OTP_PEPPER: 'p'.repeat(40),
      UPLOAD_SIGNING_SECRET: 'u'.repeat(40),
      DATABASE_URL: 'postgres://x',
      API_PUBLIC_URL: 'https://api.example.in',
      WEB_URL: 'https://example.in',
      CORS_ORIGINS: 'https://example.in',
    };
    for (const v of ['first', ' first ', 'First', 'FIRST', '01', '10']) {
      expect(productionConfigProblems({ ...base, TRUST_PROXY: v }).some((p) => p.includes('TRUST_PROXY'))).toBe(true);
    }
    // A short trigger secret is refused, so counting only wrong guesses (below) doesn't make guessing feasible.
    expect(productionConfigProblems({ ...base, JOBS_TRIGGER_SECRET: 'short' }).some((p) => p.includes('JOBS_TRIGGER_SECRET'))).toBe(true);
  });

  test('CLIENT_IP_HEADER can never name the website\'s own headers, which are believed only with WEB_FORWARD_SECRET', async () => {
    const base = {
      NODE_ENV: 'production',
      OTP_PEPPER: 'p'.repeat(40),
      UPLOAD_SIGNING_SECRET: 'u'.repeat(40),
      DATABASE_URL: 'postgres://x',
      API_PUBLIC_URL: 'https://api.example.in',
      WEB_URL: 'https://example.in',
      CORS_ORIGINS: 'https://example.in',
    };
    for (const name of ['x-hostels-visitor', 'X-Hostels-Visitor', 'x-hostels-web-secret']) {
      expect(productionConfigProblems({ ...base, CLIENT_IP_HEADER: name }).join(' ')).toContain('CLIENT_IP_HEADER');
    }
    process.env.CLIENT_IP_HEADER = 'x-hostels-visitor';
    expect(await seen([['X-Hostels-Visitor', '192.0.2.77']])).toMatchObject({ address: EDGE, source: 'connection' });
  });
});

describe('/client-address access', () => {
  test('owner, tenant, wrong-case secret prefix tricks and an extra token all get 401; an admin gets 200', async () => {
    process.env.TRUST_PROXY = '1';
    process.env.JOBS_TRIGGER_SECRET = TRIGGER;
    expect((await call('/client-address', { token: await newOwner() })).status).toBe(401);
    expect((await call('/client-address', { token: (await newTenant()).token })).status).toBe(401);
    for (const a of [`Bearer ${TRIGGER}x`, `Bearer ${TRIGGER} ${TRIGGER}`, `Basic ${TRIGGER}`, TRIGGER, `Bearer ${TRIGGER.slice(1)}`]) {
      expect((await call('/client-address', { headers: { Authorization: a } })).status).toBe(401);
    }
    expect((await call('/client-address', { headers: { Authorization: `bearer ${TRIGGER}` } })).status).toBe(200);
    expect((await call('/client-address', { token: await admin() })).status).toBe(200);
  });

  test('the report never echoes a forged header value', async () => {
    process.env.TRUST_PROXY = '1';
    const r = await call('/client-address', { ip: EDGE, token: await admin(), headers: { 'X-Forwarded-For': `192.0.2.123, ${REAL}`, 'X-Real-IP': '192.0.2.124', Forwarded: 'for=192.0.2.125' } });
    expect(r.status).toBe(200);
    const text = JSON.stringify(r.body);
    for (const forged of ['192.0.2.123', '192.0.2.124', '192.0.2.125']) expect(text).not.toContain(forged);
  });
});

describe('job trigger', () => {
  const run = (authorization: string | undefined, ip = EDGE) =>
    call('/internal/jobs/run', { method: 'POST', ip, headers: authorization ? { Authorization: authorization } : {} });

  test('refusals are identical with the secret set or unset, including the 429 after 20 wrong tries', async () => {
    const collect = async () => {
      const out: { status: number; body: unknown; retry: string | null }[] = [];
      for (let i = 0; i < 21; i++) {
        const r = await run(i % 2 ? 'Bearer nope' : undefined);
        out.push({ status: r.status, body: r.body, retry: r.headers.get('retry-after') ? 'set' : null });
      }
      return out;
    };
    const off = await collect();
    await resetRateLimits();
    process.env.JOBS_TRIGGER_SECRET = TRIGGER;
    const on = await collect();
    expect(on).toEqual(off);
    expect(off.filter((r) => r.status === 401)).toHaveLength(20);
    expect(off.at(-1)!.status).toBe(429);
  });

  test('wrong guesses from one address do not touch another address, and the right secret is never counted', async () => {
    process.env.TRUST_PROXY = '0';
    process.env.JOBS_TRIGGER_SECRET = TRIGGER;
    const logged = spyOn(console, 'log').mockImplementation(() => {});
    try {
      for (let i = 0; i < 30; i++) expect((await run(`Bearer ${TRIGGER}`, '203.0.113.1')).status).toBe(200);
      for (let i = 0; i < 20; i++) expect((await run('Bearer nope', '203.0.113.1')).status).toBe(401);
      expect((await run('Bearer nope', '203.0.113.1')).status).toBe(429);
      expect((await run('Bearer nope', '203.0.113.2')).status).toBe(401);
    } finally {
      logged.mockRestore();
    }
  });

});

describe('email code caps', () => {
  const VICTIM = 'victim@hostels.example';

  test('the inbox cap survives the sending accounts being emptied of their address, and outlasts account rows', async () => {
    setClock('2026-11-09T06:00:00Z');
    const a = await newTenant('A');
    await setEmail(a.token, ` ${VICTIM} `);
    for (let i = 0; i < EMAIL_CODE_MAX_SENDS_PER_HOUR; i++) expect((await send(a.token)).status).toBe(200);
    // Wipe every email_codes row (as an account deletion or takeover does): the inbox count is elsewhere.
    await getDb().delete(schema.emailCodes);
    const b = await newTenant('B');
    await setEmail(b.token, VICTIM);
    expect((await send(b.token)).status).toBe(429);
    // The hour is rolling from the first send: one minute after it ends, the inbox can be mailed again.
    setClock('2026-11-09T07:01:00Z');
    expect((await send(b.token)).status).toBe(200);
  });

  test('the account cap refusing rolls nothing into the inbox count', async () => {
    setClock('2026-11-09T06:00:00Z');
    const a = await newTenant('A');
    await setEmail(a.token, 'one@hostels.example');
    for (let i = 0; i < EMAIL_CODE_MAX_SENDS_PER_HOUR; i++) expect((await send(a.token)).status).toBe(200);
    await setEmail(a.token, VICTIM);
    for (let i = 0; i < 3; i++) expect((await send(a.token)).status).toBe(429);
    const b = await newTenant('B');
    await setEmail(b.token, VICTIM);
    for (let i = 0; i < EMAIL_CODE_MAX_SENDS_PER_HOUR; i++) expect((await send(b.token)).status).toBe(200);
  });

  test('a voided code row (address changed, or cleared) can never verify', async () => {
    setClock('2026-11-09T06:00:00Z');
    const a = await newTenant();
    await setEmail(a.token, VICTIM);
    const sent = await send(a.token);
    await setEmail(a.token, null);
    for (const code of [sent.body.devCode, '000000', '']) {
      expect((await call('/me/email/verify', { token: a.token, body: { code } })).status).toBe(400);
    }
    const [row] = await getDb().select().from(schema.emailCodes);
    expect(row).toMatchObject({ email: '', codeHash: '' });
  });

});

describe('H1 takeover', () => {
  test('a hand-off code the squatter minted before the takeover no longer opens the account after it', async () => {
    const phone = nextPhone();
    const reg = await call('/auth/register', { body: { phone, password: 'a quiet room near the lake', name: 'Squatter' } });
    expect(reg.status).toBe(201);
    const squatter = reg.body.token as string;
    const handoff = await call('/auth/handoff', { token: squatter, method: 'POST' });
    expect(handoff.status).toBe(201);

    await login(phone);
    expect((await call('/me', { token: squatter })).status).toBe(401);
    const back = await call('/auth/handoff/redeem', { body: { code: handoff.body.code } });
    expect(back.status).toBeGreaterThanOrEqual(400);
    expect(back.body?.token).toBeUndefined();
    const [row] = await getDb().select().from(schema.users).where(eq(schema.users.phone, phone));
    expect(row?.email ?? null).toBeNull();
  });

  test('a phone holder who already proved the phone keeps their own proved address on a later OTP login', async () => {
    const phone = nextPhone();
    const token = await login(phone);
    await setEmail(token, 'holder@hostels.example');
    const sent = await send(token);
    expect((await call('/me/email/verify', { token, body: { code: sent.body.devCode } })).status).toBe(200);
    const again = await login(phone);
    expect((await call('/me', { token: again })).body).toMatchObject({ email: 'holder@hostels.example', emailVerified: true });
  });
});
