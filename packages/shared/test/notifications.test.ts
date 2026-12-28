import { describe, expect, test } from 'bun:test';
import { emailProofStatus, SMS_NOTIFICATION_KINDS } from '../src/notifications';

describe('the email address on an account', () => {
  test('says whether mail can go to it, and whether a code can be sent', () => {
    expect(emailProofStatus({ email: null, emailVerified: false })).toEqual({ state: 'none', label: 'No email address', canSendCode: false, hint: 'Add one to get bill emails.' });
    expect(emailProofStatus({ email: 'asha@hostels.example', emailVerified: false })).toEqual({
      state: 'unproved',
      label: 'Not confirmed',
      canSendCode: true,
      hint: 'We send no email until you enter the code we mail to this address.',
    });
    expect(emailProofStatus({ email: 'asha@hostels.example', emailVerified: true })).toEqual({ state: 'proved', label: 'Confirmed', canSendCode: false, hint: 'Bill emails go to this address.' });
  });

  test('the email code never needs a text template', () => {
    expect(SMS_NOTIFICATION_KINDS).not.toContain('email_verify');
    expect(SMS_NOTIFICATION_KINDS).toContain('owner_bill_overdue');
  });
});
