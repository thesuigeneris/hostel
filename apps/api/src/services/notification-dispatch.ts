import { newId } from '@hostels/shared';
import { and, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { loggable } from '../lib/db-errors';
import { redactProviderError } from '../lib/log-redact';
import { emailDriver, smsDriver } from '../lib/notify-drivers';
import { staleReason } from './notification-checks';
import { forgetCode } from './notification-messages';
import { type Recipient, skipReason } from './notifications';

// Sends what the outbox holds. Any number of dispatchers may run at once (each API instance's jobs, the admin "run
// jobs" button): a row is taken by one, held by a lease, and re-taken by another only once that lease has run out.

type Row = typeof schema.notifications.$inferSelect;

/** Tries per message, and the wait after each failed one. A try counts from the moment it starts, so a dispatcher
 * that dies mid-send has used one. */
export const MAX_ATTEMPTS = 5;
export const RETRY_AFTER_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000] as const;
/** How long a dispatcher holds the rows it took and has not started on. */
export const CLAIM_MS = 5 * 60_000;
/** How long a row whose send has started is held. Far above SEND_TIMEOUT_MS, so a live send never outlasts it; a
 * dispatcher that died mid-send leaves its row this long before another tries it. */
export const SENDING_MS = 15 * 60_000;
/** A provider that has not answered by then has failed this try (the drivers' own timeouts are shorter). */
export const SEND_TIMEOUT_MS = 2 * 60_000;
/** A run starts no new send after this long (well inside CLAIM_MS) and gives back what it took and did not reach. */
export const DISPATCH_BUDGET_MS = 2 * 60_000;
export const BATCH = 50;

/**
 * Takes up to BATCH due rows. The ids are chosen once, in a materialised CTE: as `IN (subquery … LIMIT)` the planner may
 * re-run the subquery for every row (a nested-loop semi-join) and take them all. Rows another dispatcher holds are
 * passed over, never waited for. Taking a row is not a try; starting its send is (startSending).
 */
async function claim(claimId: string, now: Date, only?: readonly string[]): Promise<Row[]> {
  const db = getDb();
  const at = now.toISOString();
  const until = new Date(now.getTime() + CLAIM_MS).toISOString();
  const taken = (await db.execute(sql`
    with due as materialized (
      select id from notifications
      where status = 'queued' and next_attempt_at <= ${at}::timestamptz and attempts < ${MAX_ATTEMPTS}
        and (claimed_until is null or claimed_until < ${at}::timestamptz)
        ${only ? sql`and id in (${sql.join(only.map((id) => sql`${id}`), sql`, `)})` : sql``}
      order by next_attempt_at, created_at, dedupe_key, channel
      limit ${BATCH}
      for update skip locked
    )
    update notifications n
    set claim_id = ${claimId}, claimed_until = ${until}::timestamptz, updated_at = ${at}::timestamptz
    from due
    where n.id = due.id and n.status = 'queued'
    returning n.id`)) as unknown as { id: string }[];
  if (!taken.length) return [];
  const n = schema.notifications;
  return db
    .select()
    .from(n)
    .where(and(inArray(n.id, taken.map((t) => t.id)), eq(n.claimId, claimId)))
    .orderBy(n.nextAttemptAt, n.createdAt, n.dedupeKey, n.channel);
}

/**
 * Re-asserts the hold right before sending and counts the try. Null when another dispatcher has the row (this one's
 * claim ran out and it was re-taken) or it is settled: then this one must not send it.
 */
async function startSending(row: Row, claimId: string): Promise<number | null> {
  const n = schema.notifications;
  const now = clock.now();
  const [held] = await getDb()
    .update(n)
    .set({ claimedUntil: new Date(now.getTime() + SENDING_MS), attempts: sql`${n.attempts} + 1`, updatedAt: now })
    .where(and(eq(n.id, row.id), eq(n.claimId, claimId), eq(n.status, 'queued')))
    .returning({ attempts: n.attempts });
  return held?.attempts ?? null;
}

/**
 * Records the outcome, only if this dispatcher still holds the row. A message carrying an email code is kept without
 * its code once it is settled (sent, skipped or given up), so the outbox never holds a code that could still work.
 */
async function settle(row: Row, claimId: string, set: Partial<typeof schema.notifications.$inferInsert>) {
  const n = schema.notifications;
  const done = set.status && row.kind === 'email_verify' ? { body: forgetCode(row.body) } : {};
  const [held] = await getDb()
    .update(n)
    .set({ ...set, ...done, claimId: null, claimedUntil: null, updatedAt: clock.now() })
    .where(and(eq(n.id, row.id), eq(n.claimId, claimId), eq(n.status, 'queued')))
    .returning({ id: n.id });
  return !!held;
}

/** Gives back the rows this dispatcher took and did not reach, for the next run. Their tries are untouched. */
async function release(claimId: string) {
  const n = schema.notifications;
  await getDb()
    .update(n)
    .set({ claimId: null, claimedUntil: null, updatedAt: clock.now() })
    .where(and(eq(n.claimId, claimId), eq(n.status, 'queued')));
}

/** Rows whose last try started and never reported back (the dispatcher died) once all tries are used: failed. */
async function giveUpAbandoned(now: Date) {
  const n = schema.notifications;
  const gone = await getDb()
    .update(n)
    .set({ status: 'failed', lastError: `no outcome recorded after ${MAX_ATTEMPTS} tries`, claimId: null, claimedUntil: null, updatedAt: now })
    .where(and(eq(n.status, 'queued'), gte(n.attempts, MAX_ATTEMPTS), or(isNull(n.claimedUntil), lt(n.claimedUntil, now))))
    .returning({ id: n.id });
  return gone.length;
}

async function send(row: Row, user: Recipient) {
  const sending =
    row.channel === 'email'
      ? emailDriver()!.send({ kind: row.kind, to: user.email!, subject: row.subject, text: row.body })
      : smsDriver()!.send({ kind: row.kind, to: user.phone, vars: row.smsVars, text: row.body });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer from the provider within ${SEND_TIMEOUT_MS / 1000} s`)), SEND_TIMEOUT_MS);
  });
  try {
    await Promise.race([sending, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

type Result = { sent: number; retried: number; failed: number; skipped: number };

async function handle(row: Row, user: Recipient | undefined, claimId: string, result: Result) {
  // Who it goes to, and whether what it says is still so, are read now: an address can go, a bill can be paid, a
  // mistyped rent can be put right between the event and the send.
  const reason = skipReason(row, user) ?? (await staleReason(row));
  if (reason) {
    if (await settle(row, claimId, { status: 'skipped', lastError: reason })) result.skipped++;
    return;
  }
  const attempts = await startSending(row, claimId);
  if (attempts === null) return;
  try {
    await send(row, user!);
    if (await settle(row, claimId, { status: 'sent', sentAt: clock.now(), lastError: null })) result.sent++;
  } catch (e) {
    const lastError = redactProviderError(e instanceof Error ? e.message : String(e));
    if (attempts >= MAX_ATTEMPTS) {
      if (await settle(row, claimId, { status: 'failed', lastError })) result.failed++;
    } else {
      const wait = RETRY_AFTER_MS[Math.min(attempts, RETRY_AFTER_MS.length) - 1]!;
      if (await settle(row, claimId, { lastError, nextAttemptAt: new Date(clock.now().getTime() + wait) })) result.retried++;
    }
    // The id and kind only: the error was already redacted, and the address and text never reach the log.
    console.warn(`[notify] ${row.channel} ${row.kind} ${row.id} try ${attempts} failed: ${lastError}`);
  }
}

/**
 * Sends what is due, a batch at a time, until nothing is due or DISPATCH_BUDGET_MS has passed. Safe with any number of
 * dispatchers at once: each row is taken by one, re-checked as still its own before each send, and only its holder
 * records how it went.
 */
export async function dispatchNotifications(only?: readonly string[]): Promise<Result> {
  const claimId = newId('ntf');
  const started = clock.now().getTime();
  const result: Result = { sent: 0, retried: 0, failed: only ? 0 : await giveUpAbandoned(clock.now()), skipped: 0 };
  if (only && !only.length) return result;
  for (;;) {
    const rows = await claim(claimId, clock.now(), only);
    if (!rows.length) return result;
    const users = await getDb()
      .select({ id: schema.users.id, email: schema.users.email, emailVerifiedAt: schema.users.emailVerifiedAt, phone: schema.users.phone, phoneVerifiedAt: schema.users.phoneVerifiedAt, deletedAt: schema.users.deletedAt, isDemo: schema.users.isDemo, emailReminders: schema.users.emailReminders, smsReminders: schema.users.smsReminders })
      .from(schema.users)
      .where(inArray(schema.users.id, [...new Set(rows.map((r) => r.userId))]));
    const byId = new Map(users.map((u) => [u.id, u]));
    for (const row of rows) {
      if (clock.now().getTime() - started > DISPATCH_BUDGET_MS) {
        await release(claimId);
        return result;
      }
      await handle(row, byId.get(row.userId), claimId, result);
    }
    if (rows.length < BATCH) return result;
  }
}

const inFlight = new Set<Promise<unknown>>();

/**
 * Sends these rows now, in the background, instead of at the next jobs run (up to 15 minutes away): for a message the
 * person is waiting for on screen, the email code. Goes through the same claim, checks and retries as any other send,
 * so a row the jobs are already sending is not sent twice; a failed try is retried by the jobs as usual.
 */
export function sendSoon(ids: readonly string[]) {
  const sending = dispatchNotifications(ids)
    .catch((e) => console.error('[notify] immediate send failed', loggable(e)))
    .finally(() => inFlight.delete(sending));
  inFlight.add(sending);
}

/** Resolves once every sendSoon started so far has finished. Tests wait on it; graceful shutdown could too. */
export async function sendsInFlight() {
  await Promise.all([...inFlight]);
}
