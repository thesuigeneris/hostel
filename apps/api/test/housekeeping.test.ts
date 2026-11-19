import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { runJobs } from '../src/services/jobs';
import { newTenant } from './fixtures';
import { call, resetDb } from './helpers';

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-09T06:00:00Z');
});
afterEach(() => setClock(null));

describe('housekeeping', () => {
  test('expired sessions and spent hand-off codes are deleted; live ones are kept', async () => {
    const { token } = await newTenant('Keep Me');
    const me = (await call('/me', { token })).body as { id: string };
    const db = getDb();
    // Sessions and codes expire on wall-clock time, so these are relative to now, not the pinned clock.
    const past = new Date(Date.now() - 24 * 3600 * 1000);
    const future = new Date(Date.now() + 24 * 3600 * 1000);
    await db.insert(schema.sessions).values({ tokenHash: 'expired-session', userId: me.id, expiresAt: past });
    await db.insert(schema.loginHandoffs).values([
      { codeHash: 'used-code', userId: me.id, expiresAt: future, usedAt: past },
      { codeHash: 'stale-code', userId: me.id, expiresAt: past },
      { codeHash: 'fresh-code', userId: me.id, expiresAt: future },
    ]);

    await runJobs();

    // Only the sign-in session is left, and it still works.
    const sessions = await db.select({ key: schema.sessions.tokenHash }).from(schema.sessions).where(eq(schema.sessions.userId, me.id));
    expect(sessions.map((s) => s.key)).not.toContain('expired-session');
    expect(sessions).toHaveLength(1);
    expect((await call('/me', { token })).status).toBe(200);
    const codes = await db.select({ key: schema.loginHandoffs.codeHash }).from(schema.loginHandoffs).where(eq(schema.loginHandoffs.userId, me.id));
    expect(codes.map((c) => c.key)).toEqual(['fresh-code']);
  });
});
