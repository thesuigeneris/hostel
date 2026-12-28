import { describe, expect, test } from 'bun:test';
import { call } from './helpers';

/** Run with some env vars set, restoring them afterwards (env is read lazily by the API). */
async function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const noKeys = { RAZORPAY_KEY_ID: undefined, RAZORPAY_KEY_SECRET: undefined, MSG91_AUTH_KEY: undefined, MSG91_TEMPLATE_ID: undefined };

// Operators read `GET /` to learn what an instance does. It must say what the instance will actually do.
describe('health report', () => {
  test('a production standard instance without keys takes no payments and is not in dev mode', async () => {
    await withEnv({ ...noKeys, NODE_ENV: 'production', APP_MODE: undefined }, async () => {
      const res = await call('/');
      expect(res.body).toMatchObject({ ok: true, razorpay: 'off', payments: 'off', msg91: 'off', devMode: false });
    });
  });

  test('development without keys still simulates, and says so', async () => {
    await withEnv({ ...noKeys, NODE_ENV: 'test', APP_MODE: undefined }, async () => {
      expect((await call('/')).body).toMatchObject({ razorpay: 'stub', payments: 'simulated', msg91: 'stub', devMode: true });
    });
  });

  test('a demo instance only simulates, whatever keys are set', async () => {
    await withEnv({ NODE_ENV: 'production', APP_MODE: 'demo', RAZORPAY_KEY_ID: 'rzp_live_x', RAZORPAY_KEY_SECRET: 's' }, async () => {
      expect((await call('/')).body).toMatchObject({ razorpay: 'stub', payments: 'simulated', msg91: 'off' });
    });
  });

  test('production with keys reports the key mode', async () => {
    await withEnv({ NODE_ENV: 'production', APP_MODE: undefined, RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: 's' }, async () => {
      expect((await call('/')).body).toMatchObject({ razorpay: 'live', payments: 'razorpay_test', devMode: false });
    });
  });
});
