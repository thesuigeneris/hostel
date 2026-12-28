import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { productionConfigProblems } from '../src/lib/config-check';
import { resetRateLimits } from '../src/services/request-limits';
import { admin, newTenant, nextPhone } from './fixtures';
import { call, resetDb } from './helpers';

// Security review G, MAJOR-1 and MINOR-2 (and H5). Most edges (Cloudflare, AWS ALB, nginx `proxy_add_x_forwarded_for`,
// Caddy) *append* the address they saw to whatever X-Forwarded-For the client sent, so every entry left of the ones
// our own proxies wrote is the client's own text. These tests model such an edge: the client writes `<anything>`, the
// edge adds `, <real address>`, and the API's connection comes from the edge.

const TRIGGER = 't'.repeat(48);
const ENV_KEYS = ['TRUST_PROXY', 'CLIENT_IP_HEADER', 'JOBS_TRIGGER_SECRET'] as const;
const saved = { factor: process.env.RATE_LIMIT_FACTOR };
const EDGE = '10.0.0.1'; // the connection the API sees: always the platform edge
const ATTACKER = '198.51.100.66';
const SCHEDULER = '203.0.113.200';

beforeEach(async () => {
  await resetDb();
  await resetRateLimits();
  process.env.RATE_LIMIT_FACTOR = '1';
});

afterEach(async () => {
  for (const key of ENV_KEYS) Reflect.deleteProperty(process.env, key);
  process.env.RATE_LIMIT_FACTOR = saved.factor;
  await resetRateLimits();
});

/** What an appending edge forwards when the client itself sent `X-Forwarded-For: claimed`. */
const viaAppendingEdge = (claimed: string | null, real: string) => ({ 'X-Forwarded-For': claimed ? `${claimed}, ${real}` : real });

/** The client address as an admin sees it on the deploy check. */
async function resolved(headers: Record<string, string>, token: string) {
  const r = await call('/client-address', { ip: EDGE, headers, token });
  expect(r.status).toBe(200);
  return r.body as { address: string; source: string };
}

describe('which forwarded entry is believed', () => {
  test('TRUST_PROXY=first is no longer believed: the client could write that entry itself', async () => {
    const token = await admin();
    process.env.TRUST_PROXY = 'first';
    expect(await resolved(viaAppendingEdge('192.0.2.123', ATTACKER), token)).toMatchObject({ address: EDGE, source: 'connection' });
  });

  test('TRUST_PROXY=<n> takes the n-th entry from the right, so what the client wrote left of it is ignored', async () => {
    const token = await admin();
    process.env.TRUST_PROXY = '1';
    expect(await resolved(viaAppendingEdge('192.0.2.123', ATTACKER), token)).toMatchObject({ address: ATTACKER, source: 'forwarded' });
    // Two proxies, each appending: the platform edge writes the client, the inner balancer writes the edge.
    process.env.TRUST_PROXY = '2';
    expect(await resolved({ 'X-Forwarded-For': `192.0.2.123, ${ATTACKER}, 10.9.8.7` }, token)).toMatchObject({ address: ATTACKER, source: 'forwarded' });
    // Fewer entries than proxies: the request did not come the expected way, so no entry is believed.
    expect(await resolved({ 'X-Forwarded-For': ATTACKER }, token)).toMatchObject({ address: EDGE, source: 'connection' });
  });

  test('CLIENT_IP_HEADER names a header the platform overwrites; X-Forwarded-For is then ignored', async () => {
    const token = await admin();
    process.env.CLIENT_IP_HEADER = 'cf-connecting-ip';
    process.env.TRUST_PROXY = '1';
    const headers = { ...viaAppendingEdge('192.0.2.123', '192.0.2.124'), 'CF-Connecting-IP': ATTACKER };
    expect(await resolved(headers, token)).toMatchObject({ address: ATTACKER, source: 'forwarded' });
    // Missing or junk: fall back to the hop count, never to a client-written entry.
    expect(await resolved({ ...headers, 'CF-Connecting-IP': 'not-an-address' }, token)).toMatchObject({ address: '192.0.2.124', source: 'forwarded' });
  });

  test('a new claimed address per request no longer escapes the per-address login limit', async () => {
    process.env.TRUST_PROXY = '1';
    let limited = 0;
    for (let i = 0; i < 40; i++) {
      const res = await call('/auth/login', { ip: EDGE, headers: viaAppendingEdge(`192.0.2.${i + 1}`, ATTACKER), body: { phone: nextPhone(), password: 'wrong-password-123' } });
      if (res.status === 429) limited++;
    }
    expect(limited).toBe(20);
  }, 120_000);
});

describe('GET /client-address is a deploy check, not a spoofing oracle', () => {
  test('signed out, or signed in without admin, it answers nothing', async () => {
    process.env.TRUST_PROXY = '1';
    const anonymous = await call('/client-address', { ip: EDGE, headers: viaAppendingEdge('192.0.2.123', ATTACKER) });
    expect(anonymous.status).toBe(401);
    expect(JSON.stringify(anonymous.body)).not.toContain('192.0.2.123');
    const tenant = await newTenant();
    expect((await call('/client-address', { ip: EDGE, token: tenant.token })).status).toBe(401);
    // A wrong trigger secret is no better than none.
    process.env.JOBS_TRIGGER_SECRET = TRIGGER;
    expect((await call('/client-address', { ip: EDGE, headers: { Authorization: 'Bearer guess' } })).status).toBe(401);
  });

  test('for an admin, or with the job trigger secret, it reports what was resolved and which forwarding headers came in', async () => {
    process.env.TRUST_PROXY = '1';
    process.env.JOBS_TRIGGER_SECRET = TRIGGER;
    const forged = { ...viaAppendingEdge('192.0.2.123', ATTACKER), 'X-Real-IP': '192.0.2.9' };
    const expected = { address: ATTACKER, source: 'forwarded', forwardedHeaders: ['x-forwarded-for', 'x-real-ip'], forwardedForEntries: 2 };
    expect((await call('/client-address', { ip: EDGE, headers: { ...forged, Authorization: `Bearer ${TRIGGER}` } })).body).toEqual(expected);
    expect((await call('/client-address', { ip: EDGE, headers: forged, token: await admin() })).body).toEqual(expected);
    // Nothing forwarded at all: said so, which is what a directly exposed API should show.
    expect((await call('/client-address', { ip: EDGE, headers: { Authorization: `Bearer ${TRIGGER}` } })).body).toEqual({
      address: EDGE,
      source: 'connection',
      forwardedHeaders: [],
      forwardedForEntries: 0,
    });
  });
});

describe('production settings', () => {
  const base = {
    NODE_ENV: 'production',
    OTP_PEPPER: 'p'.repeat(40),
    UPLOAD_SIGNING_SECRET: 'u'.repeat(40),
    DATABASE_URL: 'postgres://x',
    API_PUBLIC_URL: 'https://api.example.in',
    WEB_URL: 'https://example.in',
    CORS_ORIGINS: 'https://example.in',
  };

  test('TRUST_PROXY=first is refused with a reason; a hop count or a named header is accepted', () => {
    const [problem, ...rest] = productionConfigProblems({ ...base, TRUST_PROXY: 'first' });
    expect(rest).toEqual([]);
    expect(problem).toContain('TRUST_PROXY=first');
    expect(problem).toContain('spoof');
    for (const v of ['0', '1', '2', '3', '']) expect(productionConfigProblems({ ...base, TRUST_PROXY: v })).toEqual([]);
    for (const h of ['cf-connecting-ip', 'true-client-ip', 'x-real-ip', 'Fly-Client-IP']) expect(productionConfigProblems({ ...base, CLIENT_IP_HEADER: h })).toEqual([]);
  });

  test('a header any client can write, or a hop count out of range, is refused', () => {
    for (const h of ['x-forwarded-for', 'Forwarded', 'not a header']) {
      expect(productionConfigProblems({ ...base, CLIENT_IP_HEADER: h })).toEqual([expect.stringContaining('CLIENT_IP_HEADER')]);
    }
    for (const v of ['last', '-1', '1.5', '10', 'yes']) expect(productionConfigProblems({ ...base, TRUST_PROXY: v })).toEqual([expect.stringContaining('TRUST_PROXY')]);
  });
});

describe('the job trigger', () => {
  const run = (authorization: string, headers: Record<string, string>) =>
    call('/internal/jobs/run', { method: 'POST', ip: EDGE, headers: { ...headers, Authorization: authorization } });

  test("other people's wrong guesses never lock out the scheduler that holds the secret", async () => {
    process.env.TRUST_PROXY = '1';
    process.env.JOBS_TRIGGER_SECRET = TRIGGER;
    const logged = spyOn(console, 'log').mockImplementation(() => {});
    try {
      // 20 wrong guesses from the scheduler's own address (a shared cron service egress), then 5 more.
      for (let i = 0; i < 20; i++) expect((await run('Bearer nope', viaAppendingEdge(null, SCHEDULER))).status).toBe(401);
      for (let i = 0; i < 5; i++) expect((await run('Bearer nope', viaAppendingEdge(null, SCHEDULER))).status).toBe(429);
      // The right secret is checked first and never counted, so the scheduler runs every time.
      for (let i = 0; i < 3; i++) expect((await run(`Bearer ${TRIGGER}`, viaAppendingEdge(null, SCHEDULER))).status).toBe(200);
    } finally {
      logged.mockRestore();
    }
  });

  test('the refusal is the same whether or not a secret is configured', async () => {
    const off = await run('Bearer nope', {});
    process.env.JOBS_TRIGGER_SECRET = TRIGGER;
    const on = await run('Bearer nope', {});
    expect(off).toEqual(on);
    expect(JSON.stringify(off.body)).not.toContain('JOBS_TRIGGER_SECRET');
  });
});
