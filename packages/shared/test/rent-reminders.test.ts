import { describe, expect, test } from 'bun:test';
import { canRemindInApp, remindAllText, reminderStatusLabel, rentDueSummary, rentReminderSchema } from '../src/rent-reminders';

// PRP-22: the words both apps show for a rent reminder, and when the owner may send one.

describe('rent reminders', () => {
  test('the resident card says what is still due, what was recorded, and when the hostel reminded', () => {
    const due = { month: '2026-11', amountDue: 7000, amountPaid: 2000, remindedOn: '2026-11-20', reminders: 1, message: '', seen: false };
    expect(rentDueSummary(due)).toEqual({
      title: 'Rent for Nov 2026: ₹5,000 still due',
      amounts: '₹7,000 due, ₹2,000 recorded as paid.',
      reminded: 'Reminder from the hostel on 20 Nov 2026.',
    });
    expect(rentDueSummary({ ...due, amountPaid: 0, reminders: 3 })).toMatchObject({
      amounts: '₹7,000 due, nothing recorded as paid yet.',
      reminded: 'Reminder from the hostel on 20 Nov 2026 (3 this month).',
    });
  });

  test('the owner line counts reminders and shows when the latest was seen, as an IST date', () => {
    expect(reminderStatusLabel({ count: 1, lastOn: '2026-11-20', seenAt: null })).toBe('Reminded 20 Nov 2026 · not seen yet');
    // 20:00 UTC on the 22nd is 01:30 IST on the 23rd.
    expect(reminderStatusLabel({ count: 2, lastOn: '2026-11-22', seenAt: '2026-11-22T20:00:00.000Z' })).toBe('Reminded 22 Nov 2026 (2) · seen 23 Nov 2026');
  });

  test('an in-app reminder needs money due, a resident on Hostels, a month that has come, and none sent today', () => {
    const row = { status: 'unpaid' as const, inApp: true, reminder: null };
    expect(canRemindInApp(row, '2026-11', '2026-11-20')).toBe(true);
    expect(canRemindInApp({ ...row, status: 'paid' }, '2026-11', '2026-11-20')).toBe(false);
    expect(canRemindInApp({ ...row, inApp: false }, '2026-11', '2026-11-20')).toBe(false);
    expect(canRemindInApp(row, '2026-12', '2026-11-20')).toBe(false);
    expect(canRemindInApp({ ...row, reminder: { count: 1, lastOn: '2026-11-20', seenAt: null } }, '2026-11', '2026-11-20')).toBe(false);
    expect(canRemindInApp({ ...row, status: 'partial', reminder: { count: 1, lastOn: '2026-11-19', seenAt: null } }, '2026-11', '2026-11-20')).toBe(true);
  });

  test('remind all says how many it reached and why the rest were not', () => {
    expect(remindAllText({ reminded: 0, skipped: 0 })).toBe('Nobody to remind: everyone has paid in full.');
    expect(remindAllText({ reminded: 1, skipped: 0 })).toBe('Reminded 1 resident in the app.');
    expect(remindAllText({ reminded: 2, skipped: 1 })).toBe('Reminded 2 residents in the app. 1 not reminded: not on Hostels yet (use WhatsApp) or already reminded today.');
  });

  test('the message is optional, trimmed and at most 200 characters', () => {
    expect(rentReminderSchema.parse({ month: '2026-11' })).toEqual({ month: '2026-11', message: '' });
    expect(rentReminderSchema.parse({ month: '2026-11', message: '  Pay by the 25th ' }).message).toBe('Pay by the 25th');
    expect(rentReminderSchema.safeParse({ month: '2026-11', message: 'x'.repeat(201) }).success).toBe(false);
    expect(rentReminderSchema.safeParse({ month: '2026-13' }).success).toBe(false);
  });
});
