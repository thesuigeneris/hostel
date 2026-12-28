import type { UpdateMeInput, User } from '@hostels/shared';

export type ReminderKey = 'emailReminders' | 'smsReminders';

/** Bill reminders (new bill, overdue bill) per channel, as on the website's account page. Other notices always go. */
export const REMINDER_CHANNELS: readonly { key: ReminderKey; label: string }[] = [
  { key: 'emailReminders', label: 'By email' },
  { key: 'smsReminders', label: 'By text message' },
];

/**
 * Saves one switch. Only that field is sent, so a name or email typed above and not yet saved is left alone.
 * Returns what the server kept; a failure throws for the screen to show.
 */
export async function saveReminder(update: (input: UpdateMeInput) => Promise<User>, key: ReminderKey, on: boolean): Promise<boolean> {
  const user = await update({ [key]: on });
  return user[key];
}

/** Why a switch that is on would still send nothing: the API skips mail to an address missing or not proved, and texts to unverified phones. */
export function reminderHint(user: Pick<User, 'email' | 'emailVerified' | 'phoneVerified' | ReminderKey>, key: ReminderKey): string | null {
  if (!user[key]) return null;
  if (key === 'emailReminders' && !user.email) return 'Add your email above and save to get these.';
  if (key === 'emailReminders' && !user.emailVerified) return 'Mail goes only to an email proved with the code we send it.';
  if (key === 'smsReminders' && !user.phoneVerified) return 'Texts go only to a phone verified with a text-message code.';
  return null;
}
