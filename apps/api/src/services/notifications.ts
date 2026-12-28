import {
  EMAIL_ONLY_NOTIFICATION_KINDS,
  isOptionalNotification,
  NOTIFICATION_CHANNELS,
  type NotificationChannel,
  type NotificationKind,
  newId,
} from '@hostels/shared';
import { and, eq, inArray, lt } from 'drizzle-orm';
import { getDb, schema, type Tx } from '../db';
import { clock } from '../lib/clock';
import { env } from '../lib/env';
import { emailDriver, smsDriver } from '../lib/notify-drivers';
import type { Message } from './notification-messages';

// The notification outbox. A change writes its message here in its own transaction (enqueue); the jobs send what is
// queued (notification-dispatch.ts), a batch at a time, with a few tries spaced further apart each time.

type Row = typeof schema.notifications.$inferSelect;

/** Sent, skipped and failed rows are kept this long for support questions, then deleted. */
export const KEEP_DAYS = 180;

const channelsOf = (kind: NotificationKind): readonly NotificationChannel[] =>
  (EMAIL_ONLY_NOTIFICATION_KINDS as readonly NotificationKind[]).includes(kind) ? ['email'] : NOTIFICATION_CHANNELS;

/**
 * Writes one event's message for one person, once per channel. `event` names the event (`bill_issued:inv_…`): writing
 * it again, from a job that runs twice or a retried request, adds nothing. Call it inside the transaction of the change,
 * so a change that rolls back tells nobody. Returns how many rows were new.
 */
export async function enqueue(
  tx: Tx,
  n: {
    userId: string;
    kind: NotificationKind;
    event: string;
    message: Message;
    /** Both by default (email only for EMAIL_ONLY_NOTIFICATION_KINDS). A message with no registered text template goes by email only. */
    channels?: readonly NotificationChannel[];
    /** Held until then, so a change put right soon after (a mistyped rent) can still drop it before it goes. */
    notBefore?: Date;
  },
) {
  // A deleted account can never be sent to; a row for it would only keep its details (an amount, a hostel) for months.
  const [user] = await tx.select({ deletedAt: schema.users.deletedAt }).from(schema.users).where(eq(schema.users.id, n.userId));
  if (!user || user.deletedAt) return 0;
  const now = clock.now();
  const rows = await tx
    .insert(schema.notifications)
    .values(
      (n.channels ?? channelsOf(n.kind)).map((channel) => ({
        id: newId('ntf'),
        userId: n.userId,
        channel,
        kind: n.kind,
        dedupeKey: n.event,
        subject: n.message.subject,
        body: channel === 'email' ? n.message.text : n.message.smsText,
        smsVars: channel === 'sms' ? n.message.smsVars : [],
        nextAttemptAt: n.notBefore ?? now,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoNothing({ target: [schema.notifications.dedupeKey, schema.notifications.channel] })
    .returning({ id: schema.notifications.id });
  return rows.length;
}

export type Recipient = Pick<typeof schema.users.$inferSelect, 'email' | 'emailVerifiedAt' | 'phone' | 'phoneVerifiedAt' | 'deletedAt' | 'isDemo' | 'emailReminders' | 'smsReminders'>;

/** Why this message must not go, or null when it may. Read at send time: an address can change or vanish after the event. */
export function skipReason(row: Pick<Row, 'channel' | 'kind'>, user: Recipient | undefined): string | null {
  if (env.appMode === 'demo') return 'demo instance: never sends';
  if (!user || user.deletedAt) return 'account deleted';
  if (user.isDemo) return 'demo account';
  const optional = isOptionalNotification(row.kind);
  if (row.channel === 'email') {
    if (!user.email) return 'no email address';
    // An address someone typed but never proved may be a stranger's inbox; the code that proves it is the one exception.
    if (!user.emailVerifiedAt && row.kind !== 'email_verify') return 'email not proved';
    if (optional && !user.emailReminders) return 'bill reminders by email turned off';
    return emailDriver() ? null : 'email is off on this server';
  }
  // A number someone typed but never proved may be another person's.
  if (!user.phoneVerifiedAt) return 'phone not proved';
  if (optional && !user.smsReminders) return 'bill reminders by text turned off';
  return smsDriver() ? null : 'text messages are off on this server';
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
