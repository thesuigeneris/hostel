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
  /** A code that proves the person holds the email address on their account. Email only; mail goes only to proved addresses. */
  'email_verify',
  /** A hostel owner's own platform bill (Pro or Partner) was made, with its due date. */
  'owner_bill_issued',
  /** A hostel owner's platform bill is still unpaid after the grace days. */
  'owner_bill_overdue',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** `queued` waits for its next try; `skipped` was never sent on purpose (no address, turned off, demo); `failed` ran out of tries. */
export const NOTIFICATION_STATUSES = ['queued', 'sent', 'failed', 'skipped'] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

/**
 * Reminders a person may turn off per channel (`emailReminders`, `smsReminders`): the app shows the same bills. Every
 * other kind changes what they pay or where they live (or is the code they asked for), so it is sent whatever those
 * settings say. Owners' own platform bills are bill reminders too.
 */
export const OPTIONAL_NOTIFICATION_KINDS = ['bill_issued', 'bill_overdue', 'owner_bill_issued', 'owner_bill_overdue'] as const satisfies readonly NotificationKind[];

export function isOptionalNotification(kind: NotificationKind): boolean {
  return (OPTIONAL_NOTIFICATION_KINDS as readonly NotificationKind[]).includes(kind);
}

/** Kinds that only ever go by email, so they need no registered (DLT) text template. */
export const EMAIL_ONLY_NOTIFICATION_KINDS = ['email_verify'] as const satisfies readonly NotificationKind[];

/** Kinds that may go by text, each with its own registered template. */
export const SMS_NOTIFICATION_KINDS: readonly NotificationKind[] = NOTIFICATION_KINDS.filter(
  (k) => !(EMAIL_ONLY_NOTIFICATION_KINDS as readonly NotificationKind[]).includes(k),
);

export type EmailProofStatus = { state: 'none' | 'unproved' | 'proved'; label: string; canSendCode: boolean; hint: string };

/** How the website and the app describe the account's email address: mail goes only to a proved one. */
export function emailProofStatus(user: { email: string | null; emailVerified: boolean }): EmailProofStatus {
  if (!user.email) return { state: 'none', label: 'No email address', canSendCode: false, hint: 'Add one to get bill emails.' };
  if (user.emailVerified) return { state: 'proved', label: 'Confirmed', canSendCode: false, hint: 'Bill emails go to this address.' };
  return { state: 'unproved', label: 'Not confirmed', canSendCode: true, hint: 'We send no email until you enter the code we mail to this address.' };
}
