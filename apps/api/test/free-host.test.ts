import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { WEB_FORWARD_HEADERS } from '../src/lib/client-ip';
import { productionConfigProblems } from '../src/lib/config-check';
import { sha256Hex } from '../src/lib/crypto';
import { JOBS_LOCK_KEY } from '../src/services/jobs';
import { resetRateLimits } from '../src/services/request-limits';
import { newTenant, nextPhone } from './fixtures';
import { call, resetDb } from './helpers';

// What a free API host (docs/DEPLOY-FREE.md) needs from the API: an outside trigger for the jobs, because the host
// stops an idle service and with it the in-process timer; and the right client address behind a platform edge and a
// website on another host, because rate limits for signed-out people count per address.

const TRIGGER = 't'.repeat(48);
const FORWARD = 'w'.repeat(48);
const ENV_KEYS = ['JOBS_TRIGGER_SECRET', 'WEB_FORWARD_SECRET', 'TRUST_PROXY', 'APP_MODE'] as const;
const saved = { factor: process.env.RATE_LIMIT_FACTOR };

beforeEach(async () => {
  await resetDb();
  await resetRateLimits();
});

afterEach(async () => {
  for (const key of ENV_KEYS) Reflect.deleteProperty(process.env, key);
  process.env.RATE_LIMIT_FACTOR = saved.factor;
  await resetRateLimits();
});

const trigger = (authorization?: string, ip = '192.0.2.50') =>
  call('/internal/jobs/run', { method: 'POST', ip, headers: authorization === undefined ? {} : { Authorization: authorization } });

describe('the outside job trigger', () => {
  test('is off without JOBS_TRIGGER_SECRET, in every mode, whatever is sent', async () => {
    for (const mode of [undefined, 'demo']) {
      if (mode) process.env.APP_MODE = mode;
      expect(await trigger()).toMatchObject({ status: 401, body: { error: 'unauthorized', message: expect.stringContaining('JOBS_TRIGGER_SECRET is not set') } });
      expect((await trigger(`Bearer ${TRIGGER}`)).status).toBe(401);
      expect((await trigger('Bearer ')).status).toBe(401);
    }
  });

  test('refuses a missing, wrong, partial or non-bearer secret, and a session token', async () => {
    process.env.JOBS_TRIGGER_SECRET = TRIGGER;
    const { token } = await newTenant();
    for (const auth of [undefined, '', `Bearer ${TRIGGER.slice(1)}`, `Bearer ${TRIGGER}x`, `Basic ${TRIGGER}`, TRIGGER, `Bearer ${token}`]) {
      expect(await trigger(auth)).toMatchObject({ status: 401, body: { error: 'unauthorized' } });
    }
  });

  test('with the secret it runs the jobs and says what changed', async () => {
    process.env.JOBS_TRIGGER_SECRET = TRIGGER;
    // A session that has run out: the credential pruning job deletes it.
    const { token } = await newTenant();
    await getDb()
      .update(schema.sessions)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(schema.sessions.tokenHash, sha256Hex(token)));
    const logged = spyOn(console, 'log').mockImplementation(() => {});
    try {
      const res = await trigger(`Bearer ${TRIGGER}`);
      expect(res).toMatchObject({ status: 200, body: { ran: true, changed: { prunedCredentials: 1 } } });
      expect(Object.values(res.body.changed).every((n) => typeof n === 'number' && n > 0)).toBe(true);
      expect(logged.mock.calls.map((c) => String(c[0]))).toContain('[jobs] trigger prunedCredentials=1');
      // Nothing left to do: a second run changes nothing, and says so.
      expect(await trigger(`bearer ${TRIGGER}`)).toMatchObject({ status: 200, body: { ran: true, changed: {} } });
    } finally {
      logged.mockRestore();
    }
  });

  test('does not run while another instance or the timer holds the jobs lock', async () => {
    process.env.JOBS_TRIGGER_SECRET = TRIGGER;
    const conn = await getDb().$client.reserve();
    try {
      await conn`select pg_advisory_lock(${JOBS_LOCK_KEY})`;
      expect(await trigger(`Bearer ${TRIGGER}`)).toMatchObject({ status: 200, body: { ran: false } });
    } finally {
      await conn`select pg_advisory_unlock(${JOBS_LOCK_KEY})`;
      conn.release();
    }
    expect(await trigger(`Bearer ${TRIGGER}`)).toMatchObject({ status: 200, body: { ran: true } });
  });

  test('is rate limited per address, wrong guesses included, so the secret cannot be guessed at speed', async () => {
    process.env.JOBS_TRIGGER_SECRET = TRIGGER;
    process.env.RATE_LIMIT_FACTOR = '1';
    for (let i = 0; i < 20; i++) expect((await trigger('Bearer guess', '198.51.100.20')).status).toBe(401);
    const blocked = await trigger(`Bearer ${TRIGGER}`, '198.51.100.20');
    expect(blocked).toMatchObject({ status: 429, body: { error: 'rate_limited' } });
    expect(blocked.headers.get('Retry-After')).toBeTruthy();
    // The scheduler's own address is not affected by someone else's guesses.
    expect((await trigger(`Bearer ${TRIGGER}`, '198.51.100.21')).status).toBe(200);
  });
});

describe('the client address behind a platform edge and a website on another host', () => {
  const seen = (headers: Record<string, string> = {}, ip = '10.1.2.3') => call('/client-address', { ip, headers }).then((r) => r.body);

  test('by default the connection counts and every header is ignored', async () => {
    expect(await seen({ 'X-Forwarded-For': '203.0.113.1', [WEB_FORWARD_HEADERS.visitor]: '203.0.113.2' })).toEqual({ address: '10.1.2.3', source: 'connection' });
  });

  test('TRUST_PROXY=first takes the entry the edge writes first; TRUST_PROXY=1 the one our proxy writes last', async () => {
    process.env.TRUST_PROXY = 'first';
    expect(await seen({ 'X-Forwarded-For': '203.0.113.1, 198.51.100.9, 10.0.0.1' })).toEqual({ address: '203.0.113.1', source: 'forwarded' });
    expect(await seen({ 'X-Forwarded-For': 'not-an-address, 203.0.113.1' })).toEqual({ address: '10.1.2.3', source: 'connection' });
    process.env.TRUST_PROXY = '1';
    expect(await seen({ 'X-Forwarded-For': '203.0.113.1, 198.51.100.9' })).toEqual({ address: '198.51.100.9', source: 'forwarded' });
  });

  test('the website names its visitor only with the shared secret; anyone else naming one is ignored', async () => {
    process.env.TRUST_PROXY = 'first';
    process.env.WEB_FORWARD_SECRET = FORWARD;
    // The edge records the website's server as the client; the website names the visitor it speaks for.
    const fromWebsite = { 'X-Forwarded-For': '198.51.100.9', [WEB_FORWARD_HEADERS.secret]: FORWARD, [WEB_FORWARD_HEADERS.visitor]: '203.0.113.7' };
    expect(await seen(fromWebsite)).toEqual({ address: '203.0.113.7', source: 'website' });
    expect(await seen({ ...fromWebsite, [WEB_FORWARD_HEADERS.visitor]: '2001:db8:1:2:3:4:5:6' })).toEqual({ address: '2001:db8:1:2::/64', source: 'website' });
    for (const secret of ['', FORWARD.slice(1), `${FORWARD}w`, 'guess']) {
      expect(await seen({ ...fromWebsite, [WEB_FORWARD_HEADERS.secret]: secret })).toEqual({ address: '198.51.100.9', source: 'forwarded' });
    }
    // A right secret with no usable visitor falls back to the edge's entry rather than trusting junk.
    expect(await seen({ ...fromWebsite, [WEB_FORWARD_HEADERS.visitor]: 'not-an-address' })).toEqual({ address: '198.51.100.9', source: 'forwarded' });
    // Without the setting, the website headers mean nothing.
    Reflect.deleteProperty(process.env, 'WEB_FORWARD_SECRET');
    expect(await seen(fromWebsite)).toEqual({ address: '198.51.100.9', source: 'forwarded' });
  });

  test('sign-in limits follow the visitor the website names, not the website server', async () => {
    process.env.TRUST_PROXY = 'first';
    process.env.WEB_FORWARD_SECRET = FORWARD;
    process.env.RATE_LIMIT_FACTOR = '1';
    const login = (visitor: string) =>
      call('/auth/login', {
        body: { phone: nextPhone(), password: 'wrong-password' },
        headers: { 'X-Forwarded-For': '198.51.100.9', [WEB_FORWARD_HEADERS.secret]: FORWARD, [WEB_FORWARD_HEADERS.visitor]: visitor },
      });
    for (let i = 0; i < 20; i++) expect((await login('203.0.113.7')).status).not.toBe(429);
    expect((await login('203.0.113.7')).status).toBe(429);
    expect((await login('203.0.113.8')).status).not.toBe(429);
  });

  test("the website's header names match the API's", () => {
    const web = readFileSync(new URL('../../web/lib/visitor.ts', import.meta.url), 'utf8');
    expect(web).toContain(`secret: '${WEB_FORWARD_HEADERS.secret}'`);
    expect(web).toContain(`visitor: '${WEB_FORWARD_HEADERS.visitor}'`);
  });
});

describe('production settings for a free host', () => {
  const secret = (c: string) => c.repeat(40);
  /** The settings docs/DEPLOY-FREE.md has the owner paste into the API service (example values). */
  const freeHost = {
    NODE_ENV: 'production',
    APP_MODE: 'standard',
    OTP_PEPPER: secret('p'),
    UPLOAD_SIGNING_SECRET: secret('u'),
    JOBS_TRIGGER_SECRET: secret('j'),
    WEB_FORWARD_SECRET: secret('f'),
    DATABASE_URL: 'postgresql://postgres.abcdefghijklmnop:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres',
    API_PUBLIC_URL: 'https://api.hostels.example',
    WEB_URL: 'https://hostels.example',
    CORS_ORIGINS: 'https://hostels.example',
    TRUST_PROXY: 'first',
    EPHEMERAL_DISK: '1',
    STORAGE: 's3',
    S3_BUCKET: 'hostels-photos',
    S3_ENDPOINT: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com',
    S3_REGION: 'auto',
    S3_ACCESS_KEY_ID: 'example-access-key',
    S3_SECRET_ACCESS_KEY: 'example-secret-key',
    ADMIN_PHONES: '',
  };
  const problems = (overrides: Record<string, string | undefined>) => productionConfigProblems({ ...freeHost, ...overrides });

  test('the documented settings may start, with or without the optional secrets', () => {
    expect(productionConfigProblems(freeHost)).toEqual([]);
    expect(problems({ JOBS_TRIGGER_SECRET: undefined, WEB_FORWARD_SECRET: '' })).toEqual([]);
  });

  test('the optional secrets are long and not shared with another secret', () => {
    expect(problems({ JOBS_TRIGGER_SECRET: 'short' })).toEqual([expect.stringContaining('JOBS_TRIGGER_SECRET is too short (5 characters')]);
    expect(problems({ WEB_FORWARD_SECRET: secret('p') })).toEqual([expect.stringContaining('WEB_FORWARD_SECRET must differ from OTP_PEPPER')]);
    expect(problems({ JOBS_TRIGGER_SECRET: secret('f') })).toEqual([
      expect.stringContaining('JOBS_TRIGGER_SECRET must differ from WEB_FORWARD_SECRET'),
      expect.stringContaining('WEB_FORWARD_SECRET must differ from JOBS_TRIGGER_SECRET'),
    ]);
  });

  test('a disk wiped on restart needs photos in a bucket', () => {
    expect(problems({ STORAGE: undefined })).toEqual([expect.stringContaining('EPHEMERAL_DISK is 1')]);
    expect(problems({ STORAGE: 'local' })).toEqual([expect.stringContaining('uploaded photos would be lost')]);
    expect(problems({ EPHEMERAL_DISK: undefined, STORAGE: undefined })).toEqual([]);
  });

  test('TRUST_PROXY takes 0, 1 or first', () => {
    for (const v of ['0', '1', 'first', '']) expect(problems({ TRUST_PROXY: v })).toEqual([]);
    expect(problems({ TRUST_PROXY: 'last' })).toEqual([expect.stringContaining('TRUST_PROXY must be 1')]);
  });
});
