import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { RATE_LIMIT_RULES } from '../src/lib/rate-limit';
import { pruneRateLimits, resetRateLimits, seenWithin, take } from '../src/services/request-limits';
import { JOBS_LOCK_KEY, runScheduledJobs } from '../src/services/jobs';
import { resetDb } from './helpers';

const saved = process.env.RATE_LIMIT_FACTOR;
const windowRows = () => getDb().select().from(schema.rateLimitWindows);

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-09T06:00:00Z');
  process.env.RATE_LIMIT_FACTOR = '1';
  await resetRateLimits();
});

afterEach(async () => {
  setClock(null);
  process.env.RATE_LIMIT_FACTOR = saved;
  await resetRateLimits();
});

describe('shared request limits', () => {
  test('a concurrent burst against one subject admits exactly the limit, counted in one stored window', async () => {
    const { limit } = RATE_LIMIT_RULES.signup;
    const results = await Promise.all(Array.from({ length: limit * 3 }, () => take('signup', 'ip:198.51.100.7')));
    expect(results.filter((r) => r === null)).toHaveLength(limit);
    expect(results.filter((r) => r !== null).every((r) => r!.retryAfterSeconds === 3600)).toBe(true);
    const rows = await windowRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.count).toBe(limit * 3);
    expect(rows[0]!.key).not.toContain('198.51.100.7');
  });

  test('every shared rule stores its window and every instance rule stays out of the table', async () => {
    const rules = Object.keys(RATE_LIMIT_RULES) as (keyof typeof RATE_LIMIT_RULES)[];
    for (const rule of rules) await take(rule, 'ip:203.0.113.9');
    const shared = rules.filter((r) => RATE_LIMIT_RULES[r].store === 'shared');
    expect(shared.sort()).toEqual(['jobs', 'login', 'otp', 'signup', 'upload', 'write']);
    expect(await windowRows()).toHaveLength(shared.length);
  });

  test('a window restarts at one once it expires, and the wait reported shrinks as time passes', async () => {
    const { limit } = RATE_LIMIT_RULES.otp;
    for (let i = 0; i < limit; i++) expect(await take('otp', 'ip:192.0.2.1')).toBeNull();
    setClock('2026-11-09T06:30:00Z');
    expect(await take('otp', 'ip:192.0.2.1')).toEqual({ retryAfterSeconds: 1800 });
    setClock('2026-11-09T07:00:00Z');
    expect(await take('otp', 'ip:192.0.2.1')).toBeNull();
    expect((await windowRows())[0]!.count).toBe(1);
  });

  test('pruning removes only expired windows', async () => {
    await take('login', 'ip:192.0.2.2');
    await take('signup', 'ip:192.0.2.2');
    setClock('2026-11-09T06:20:00Z');
    expect(await pruneRateLimits(new Date('2026-11-09T06:20:00Z'))).toBe(1);
    expect((await windowRows()).map((r) => r.count)).toEqual([1]);
  });
});

describe('view counting across instances', () => {
  test('concurrent views from one visitor record exactly once until the window passes', async () => {
    const seen = await Promise.all(Array.from({ length: 20 }, () => seenWithin('view:h1', 'ip:192.0.2.3', 1800)));
    expect(seen.filter((s) => !s)).toHaveLength(1);
    setClock('2026-11-09T06:29:59Z');
    expect(await seenWithin('view:h1', 'ip:192.0.2.3', 1800)).toBe(true);
    setClock('2026-11-09T06:30:01Z');
    expect(await seenWithin('view:h1', 'ip:192.0.2.3', 1800)).toBe(false);
    expect(await seenWithin('view:h2', 'ip:192.0.2.3', 1800)).toBe(false);
  });
});

describe('scheduled jobs', () => {
  test('another holder of the jobs lock makes this instance skip the run; once released the run proceeds', async () => {
    const other = await getDb().$client.reserve();
    try {
      const [held] = await other<{ locked: boolean }[]>`select pg_try_advisory_lock(${JOBS_LOCK_KEY}) as locked`;
      expect(held!.locked).toBe(true);
      expect(await runScheduledJobs()).toBeNull();
      await other`select pg_advisory_unlock(${JOBS_LOCK_KEY})`;
    } finally {
      other.release();
    }
    const result = await runScheduledJobs();
    expect(result).not.toBeNull();
    expect(result!.prunedRateLimits).toBe(0);
  });

  test('concurrent runs on one database execute the jobs at least once and leave the lock free', async () => {
    const results = await Promise.all([runScheduledJobs(), runScheduledJobs(), runScheduledJobs()]);
    expect(results.filter((r) => r !== null).length).toBeGreaterThanOrEqual(1);
    const probe = await getDb().$client.reserve();
    try {
      const [free] = await probe<{ locked: boolean }[]>`select pg_try_advisory_lock(${JOBS_LOCK_KEY}) as locked`;
      expect(free!.locked).toBe(true);
      await probe`select pg_advisory_unlock(${JOBS_LOCK_KEY})`;
    } finally {
      probe.release();
    }
  });
});
