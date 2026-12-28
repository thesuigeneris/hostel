import { describe, expect, test } from 'bun:test';
import type { UpdateMeInput, User } from '@hostels/shared';
import { REMINDER_CHANNELS, reminderHint, saveReminder } from '../lib/reminders';

const person = (over: Partial<User> = {}) =>
  ({ id: 'usr_1', name: 'Asha', phone: '9876543210', email: 'asha@example.in', emailVerified: true, phoneVerified: true, emailReminders: true, smsReminders: true, ...over }) as User;

describe('bill reminder switches', () => {
  test('one switch per channel, in the order the website shows them', () => {
    expect(REMINDER_CHANNELS.map((c) => [c.key, c.label])).toEqual([
      ['emailReminders', 'By email'],
      ['smsReminders', 'By text message'],
    ]);
  });

  test('saving sends only that switch, so unsaved name or email typing is never sent with it', async () => {
    const sent: UpdateMeInput[] = [];
    const update = async (input: UpdateMeInput) => {
      sent.push(input);
      return person({ smsReminders: false });
    };
    const saved = await saveReminder(update, 'smsReminders', false);
    expect(sent).toEqual([{ smsReminders: false }]);
    // The screen shows what the server kept, not what was asked for.
    expect(saved).toBe(false);
  });

  test('a failed save throws, so the screen can put the switch back and say why', async () => {
    const update = async () => {
      throw new Error("Can't reach the server. Check your connection.");
    };
    await expect(saveReminder(update, 'emailReminders', false)).rejects.toThrow("Can't reach the server");
  });

  test('a switch that is on but cannot reach the person says what is missing', () => {
    expect(reminderHint(person(), 'emailReminders')).toBeNull();
    expect(reminderHint(person({ email: null }), 'emailReminders')).toBe('Add your email above and save to get these.');
    expect(reminderHint(person({ email: null, emailReminders: false }), 'emailReminders')).toBeNull();
    expect(reminderHint(person({ emailVerified: false }), 'emailReminders')).toBe('Mail goes only to an email proved with the code we send it.');
    expect(reminderHint(person({ phoneVerified: false }), 'smsReminders')).toBe('Texts go only to a phone verified with a text-message code.');
    expect(reminderHint(person({ phoneVerified: false, smsReminders: false }), 'smsReminders')).toBeNull();
  });
});
