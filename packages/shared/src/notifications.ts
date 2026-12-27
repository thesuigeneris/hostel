/**
 * Email and text messages that tell people about their stay outside the app. Each is written once to the
 * `notifications` outbox (one row per channel) and sent by the API's jobs; see apps/api/src/services/notifications.ts.
 */

export const NOTIFICATION_CHANNELS = ['email', 'sms'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_KINDS = [
  /** A monthly bill was made, with its due date. */
  'bill_issued',
  /** A bill is still unpaid after the grace days and now shows as overdue. */
  'bill_overdue',
  /** The owner raised the rent of the resident's room; it reaches them only after the notice days. */
  'rent_rise',
  /** The hostel ended the plan for unpaid bills: its last day, and how to keep it. */
  'plan_ended_unpaid',
  /** We cancelled a scheduled move for the resident, with the reason. */
  'move_cancelled',
  /** A payment could not be used, so it is owed back. */
  'refund_due',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** `queued` waits for its next try; `skipped` was never sent on purpose (no address, turned off, demo); `failed` ran out of tries. */
export const NOTIFICATION_STATUSES = ['queued', 'sent', 'failed', 'skipped'] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

/**
 * Reminders a person may turn off per channel (`emailReminders`, `smsReminders`): the app shows the same bills. Every
 * other kind changes what they pay or where they live, so it is sent whatever those settings say.
 */
export const OPTIONAL_NOTIFICATION_KINDS = ['bill_issued', 'bill_overdue'] as const satisfies readonly NotificationKind[];

export function isOptionalNotification(kind: NotificationKind): boolean {
  return (OPTIONAL_NOTIFICATION_KINDS as readonly NotificationKind[]).includes(kind);
}
