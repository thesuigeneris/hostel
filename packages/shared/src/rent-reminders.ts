import { z } from 'zod';
import { dateLabel, monthLabel, rupees } from './format';
import { monthSchema } from './schemas';
import type { ISODate } from './time';

/** PRP-22: an owner's reminder about unpaid rent, seen by the resident inside Hostels. No push, SMS or e-mail. */

export const RENT_REMINDER_MESSAGE_MAX = 200;

export const rentReminderSchema = z.object({
  month: monthSchema,
  message: z.string().trim().max(RENT_REMINDER_MESSAGE_MAX, `Up to ${RENT_REMINDER_MESSAGE_MAX} characters`).default(''),
});
export type RentReminderInput = z.input<typeof rentReminderSchema>;

export type RentReminder = { id: string; residencyId: string; month: string; sentOn: ISODate; message: string; seenAt: string | null; createdAt: string };

/** A reminded month still not paid in full, as the resident sees it; the latest reminder's date and message. */
export type RentDue = { month: string; amountDue: number; amountPaid: number; remindedOn: ISODate; reminders: number; message: string; seen: boolean };

/** Reminders for one resident and month on the owner's rent sheet; `seenAt` belongs to the latest one. */
export type RentReminderStatus = { count: number; lastOn: ISODate; seenAt: string | null };

/** `skipped`: unpaid residents not reminded, because they are not on Hostels yet or were already reminded today. */
export type RemindAllResult = { reminded: number; skipped: number };

/** The resident's card in words. */
export function rentDueSummary(d: RentDue): { title: string; amounts: string; reminded: string } {
  const paid = d.amountPaid > 0 ? `${rupees(d.amountPaid)} recorded as paid` : 'nothing recorded as paid yet';
  return {
    title: `Rent for ${monthLabel(d.month)}: ${rupees(Math.max(0, d.amountDue - d.amountPaid))} still due`,
    amounts: `${rupees(d.amountDue)} due, ${paid}.`,
    reminded: `Reminder from the hostel on ${dateLabel(d.remindedOn)}${d.reminders > 1 ? ` (${d.reminders} this month)` : ''}.`,
  };
}

/** The owner's rent-sheet line, such as "Reminded 22 Nov 2026 (2) · seen 23 Nov 2026". */
export function reminderStatusLabel(s: RentReminderStatus): string {
  return `Reminded ${dateLabel(s.lastOn)}${s.count > 1 ? ` (${s.count})` : ''} · ${s.seenAt ? `seen ${dateLabel(s.seenAt)}` : 'not seen yet'}`;
}

/** The owner's confirmation after "Remind all unpaid". */
export function remindAllText(r: RemindAllResult): string {
  if (r.reminded === 0 && r.skipped === 0) return 'Nobody to remind: everyone has paid in full.';
  const sent = `Reminded ${r.reminded} ${r.reminded === 1 ? 'resident' : 'residents'} in the app.`;
  return r.skipped ? `${sent} ${r.skipped} not reminded: not on Hostels yet (use WhatsApp) or already reminded today.` : sent;
}

/** Whether the owner can send an in-app reminder for this row today. */
export function canRemindInApp(row: { status: 'paid' | 'partial' | 'unpaid'; inApp: boolean; reminder: RentReminderStatus | null }, month: string, today: ISODate): boolean {
  return row.status !== 'paid' && row.inApp && month <= today.slice(0, 7) && row.reminder?.lastOn !== today;
}
