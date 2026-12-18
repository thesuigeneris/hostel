import { lt, sql } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { clearInMemoryWindows, effectiveRule, limitKey, RATE_LIMIT_RULES, type RateLimitRule, takeInMemory } from '../lib/rate-limit';

/** Counts one request in the shared table with one atomic upsert and returns the window after the count. */
async function takeShared(key: string, windowSeconds: number, now: Date): Promise<{ count: number; resetAt: Date }> {
  const w = schema.rateLimitWindows;
  const resetAt = new Date(now.getTime() + windowSeconds * 1000);
  const expired = sql`${w.resetAt} <= ${now.toISOString()}::timestamptz`;
  const [row] = await getDb()
    .insert(w)
    .values({ key, count: 1, resetAt })
    .onConflictDoUpdate({
      target: w.key,
      set: { count: sql`case when ${expired} then 1 else ${w.count} + 1 end`, resetAt: sql`case when ${expired} then excluded.reset_at else ${w.resetAt} end` },
    })
    .returning({ count: w.count, resetAt: w.resetAt });
  return row!;
}

/** Counts one request under the rule's store; returns how long to wait when over the limit, else null. */
export async function take(rule: RateLimitRule, subject: string): Promise<{ retryAfterSeconds: number } | null> {
  const { limit, windowSeconds } = effectiveRule(rule);
  const key = limitKey(rule, subject);
  const now = clock.now();
  if (RATE_LIMIT_RULES[rule].store === 'instance') return takeInMemory(key, limit, windowSeconds, now.getTime());
  const shared = await takeShared(key, windowSeconds, now);
  return shared.count > limit ? { retryAfterSeconds: Math.max(1, Math.ceil((shared.resetAt.getTime() - now.getTime()) / 1000)) } : null;
}

/** Records `subject` for `seconds` across every instance and reports whether it was already recorded and unexpired. */
export async function seenWithin(scope: string, subject: string, seconds: number): Promise<boolean> {
  const w = schema.rateLimitWindows;
  const now = clock.now();
  const [fresh] = await getDb()
    .insert(w)
    .values({ key: limitKey(scope, subject), count: 1, resetAt: new Date(now.getTime() + seconds * 1000) })
    .onConflictDoUpdate({ target: w.key, set: { count: 1, resetAt: sql`excluded.reset_at` }, setWhere: lt(w.resetAt, now) })
    .returning({ key: w.key });
  return !fresh;
}

/** Deletes expired shared windows and returns how many were removed. */
export async function pruneRateLimits(now: Date): Promise<number> {
  const w = schema.rateLimitWindows;
  const removed = await getDb().delete(w).where(lt(w.resetAt, now)).returning({ key: w.key });
  return removed.length;
}

/** Empties both stores so each test starts from fresh windows. */
export async function resetRateLimits() {
  clearInMemoryWindows();
  await getDb().delete(schema.rateLimitWindows);
}
