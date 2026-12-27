import { isOptionalNotification, NOTIFICATION_CHANNELS, type NotificationKind, newId } from '@hostels/shared';
import { and, asc, eq, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { getDb, schema, type Tx } from '../db';
import { clock } from '../lib/clock';
import { env } from '../lib/env';
import { redactProviderError } from '../lib/log-redact';
import { emailDriver, smsDriver } from '../lib/notify-drivers';
import type { Message } from './notification-messages';

// The notification outbox. A change writes its message here in its own transaction (enqueue); the jobs send what is
// queued (dispatchNotifications), a batch at a time, with a few tries spaced further apart each time.

type Row = typeof schema.notifications.$inferSelect;

/** Tries per message, and the wait after each failed one. */
export const MAX_ATTEMPTS = 5;
export const RETRY_AFTER_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000] as const;
/** How long a dispatcher owns the rows it took; after that another may take them (the first one died mid-send). */
const CLAIM_MS = 5 * 60_000;
const BATCH = 50;
/** Sent, skipped and failed rows are kept this long for support questions, then deleted. */
export const KEEP_DAYS = 180;

/**
 * Writes one event's message for one person, once per channel. `event` names the event (`bill_issued:inv_…`): writing
 * it again, from a job that runs twice or a retried request, adds nothing. Call it inside the transaction of the change,
 * so a change that rolls back tells nobody. Returns how many rows were new.
 */
export async function enqueue(tx: Tx, n: { userId: string; kind: NotificationKind; event: string; message: Message }) {
  const now = clock.now();
  const rows = await tx
    .insert(schema.notifications)
    .values(
      NOTIFICATION_CHANNELS.map((channel) => ({
        id: newId('ntf'),
        userId: n.userId,
        channel,
        kind: n.kind,
        dedupeKey: n.event,
        subject: n.message.subject,
        body: channel === 'email' ? n.message.text : n.message.smsText,
        smsVars: channel === 'sms' ? n.message.smsVars : [],
        nextAttemptAt: now,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoNothing({ target: [schema.notifications.dedupeKey, schema.notifications.channel] })
    .returning({ id: schema.notifications.id });
  return rows.length;
}

type Recipient = Pick<typeof schema.users.$inferSelect, 'email' | 'phone' | 'phoneVerifiedAt' | 'deletedAt' | 'isDemo' | 'emailReminders' | 'smsReminders'>;

/** Why this message must not go, or null when it may. Read at send time: an address can change or vanish after the event. */
export function skipReason(row: Pick<Row, 'channel' | 'kind'>, user: Recipient | undefined): string | null {
  if (env.appMode === 'demo') return 'demo instance: never sends';
  if (!user || user.deletedAt) return 'account deleted';
  if (user.isDemo) return 'demo account';
  const optional = isOptionalNotification(row.kind);
  if (row.channel === 'email') {
    if (!user.email) return 'no email address';
    if (optional && !user.emailReminders) return 'bill reminders by email turned off';
    return emailDriver() ? null : 'email is off on this server';
  }
  // A number someone typed but never proved may be another person's.
  if (!user.phoneVerifiedAt) return 'phone not proved';
  if (optional && !user.smsReminders) return 'bill reminders by text turned off';
  return smsDriver() ? null : 'text messages are off on this server';
}

/** Takes up to a batch of due rows for this dispatcher. Rows another dispatcher holds are passed over, never waited for. */
async function claim(claimId: string, now: Date): Promise<Row[]> {
  const db = getDb();
  const n = schema.notifications;
  const due = db
    .select({ id: n.id })
    .from(n)
    .where(and(eq(n.status, 'queued'), lte(n.nextAttemptAt, now), or(isNull(n.claimedUntil), lt(n.claimedUntil, now))))
    .orderBy(asc(n.nextAttemptAt), asc(n.id))
    .limit(BATCH)
    .for('update', { skipLocked: true });
  return db
    .update(n)
    .set({ claimId, claimedUntil: new Date(now.getTime() + CLAIM_MS), attempts: sql`${n.attempts} + 1`, updatedAt: now })
    .where(and(inArray(n.id, due), eq(n.status, 'queued')))
    .returning();
}

/** Records the outcome, only if this dispatcher still holds the row. */
async function settle(row: Row, claimId: string, set: Partial<typeof schema.notifications.$inferInsert>) {
  const n = schema.notifications;
  const [done] = await getDb()
    .update(n)
    .set({ ...set, claimId: null, claimedUntil: null, updatedAt: clock.now() })
    .where(and(eq(n.id, row.id), eq(n.claimId, claimId), eq(n.status, 'queued')))
    .returning({ id: n.id });
  return !!done;
}

async function send(row: Row, user: Recipient) {
  if (row.channel === 'email') await emailDriver()!.send({ kind: row.kind, to: user.email!, subject: row.subject, text: row.body });
  else await smsDriver()!.send({ kind: row.kind, to: user.phone, vars: row.smsVars, text: row.body });
}

/** Sends what is due. Safe with two dispatchers at once: each row is taken by one, and only its taker records how it went. */
export async function dispatchNotifications(now = clock.now()) {
  const claimId = newId('ntf');
  const rows = await claim(claimId, now);
  const result = { sent: 0, retried: 0, failed: 0, skipped: 0 };
  if (!rows.length) return result;
  const users = await getDb()
    .select({ id: schema.users.id, email: schema.users.email, phone: schema.users.phone, phoneVerifiedAt: schema.users.phoneVerifiedAt, deletedAt: schema.users.deletedAt, isDemo: schema.users.isDemo, emailReminders: schema.users.emailReminders, smsReminders: schema.users.smsReminders })
    .from(schema.users)
    .where(inArray(schema.users.id, [...new Set(rows.map((r) => r.userId))]));
  const byId = new Map(users.map((u) => [u.id, u]));
  for (const row of rows) {
    const user = byId.get(row.userId);
    const reason = skipReason(row, user);
    if (reason) {
      if (await settle(row, claimId, { status: 'skipped', lastError: reason })) result.skipped++;
      continue;
    }
    try {
      await send(row, user!);
      if (await settle(row, claimId, { status: 'sent', sentAt: clock.now(), lastError: null })) result.sent++;
    } catch (e) {
      const lastError = redactProviderError(e instanceof Error ? e.message : String(e));
      if (row.attempts >= MAX_ATTEMPTS) {
        if (await settle(row, claimId, { status: 'failed', lastError })) result.failed++;
      } else {
        const wait = RETRY_AFTER_MS[Math.min(row.attempts, RETRY_AFTER_MS.length) - 1]!;
        if (await settle(row, claimId, { lastError, nextAttemptAt: new Date(now.getTime() + wait) })) result.retried++;
      }
      // The id and kind only: the error was already redacted, and the address and text never reach the log.
      console.warn(`[notify] ${row.channel} ${row.kind} ${row.id} try ${row.attempts} failed: ${lastError}`);
    }
  }
  return result;
}

/** Deletes finished rows older than KEEP_DAYS, so the outbox holds no message longer than support needs it. */
export async function pruneNotifications(now = clock.now()) {
  const n = schema.notifications;
  const before = new Date(now.getTime() - KEEP_DAYS * 24 * 60 * 60_000);
  const gone = await getDb()
    .delete(n)
    .where(and(inArray(n.status, ['sent', 'skipped', 'failed']), lt(n.updatedAt, before)))
    .returning({ id: n.id });
  return gone.length;
}
