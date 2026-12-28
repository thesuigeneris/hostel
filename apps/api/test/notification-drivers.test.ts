import { describe, expect, test } from 'bun:test';
import { NOTIFICATION_KINDS } from '@hostels/shared';
import nodemailer from 'nodemailer';
import { productionConfigProblems } from '../src/lib/config-check';
import { maskEmail, maskPhone, redactProviderError } from '../src/lib/log-redact';
import { otpMode } from '../src/lib/msg91';
import { emailDriver, emailDriverName, msg91Driver, msg91TemplateSetting, smsDriver, smsDriverName, smtpDriver } from '../src/lib/notify-drivers';

/** No real provider is ever reached here: SMTP goes to nodemailer's in-memory stream, MSG91 to a fake fetch. */

const secret = (c: string) => c.repeat(40);
const good = {
  NODE_ENV: 'production',
  OTP_PEPPER: secret('p'),
  UPLOAD_SIGNING_SECRET: secret('u'),
  DATABASE_URL: 'postgres://app:pw@db:5432/hostels',
  API_PUBLIC_URL: 'https://api.example.in',
  WEB_URL: 'https://example.in',
  CORS_ORIGINS: 'https://example.in',
};
const problems = (overrides: Record<string, string | undefined>) => productionConfigProblems({ ...good, ...overrides });
const templates = Object.fromEntries(NOTIFICATION_KINDS.map((k, i) => [msg91TemplateSetting(k), `64a1b2c3d4e5f6a7b8c9d0e${i}`]));
const smtp = { NOTIFY_EMAIL_DRIVER: 'smtp', SMTP_HOST: 'smtp.mail.example', SMTP_PORT: '587', SMTP_FROM: 'Hostels <bills@hostels.example>', SMTP_USER: 'bills', SMTP_PASS: 'app-password' };
// Notices only: no MSG91_TEMPLATE_ID, so code login stays off.
const msg91 = { NOTIFY_SMS_DRIVER: 'msg91', MSG91_AUTH_KEY: 'k', ...templates };

describe('which driver runs', () => {
  test('unset: log in development and tests (records, never sends), off in production', () => {
    expect([emailDriverName({}), smsDriverName({ NODE_ENV: 'test' })]).toEqual(['log', 'log']);
    expect([emailDriverName({ NODE_ENV: 'production' }), smsDriverName({ NODE_ENV: 'production' })]).toEqual(['off', 'off']);
    expect(emailDriver({ NODE_ENV: 'production' })).toBeNull();
    expect(smsDriver({ NOTIFY_SMS_DRIVER: 'off' })).toBeNull();
    expect(emailDriverName({ NOTIFY_EMAIL_DRIVER: 'sendgrid' })).toBeNull();
    expect(emailDriver({ NOTIFY_EMAIL_DRIVER: 'sendgrid' })).toBeNull();
  });
});

describe('production refuses half-set notification settings', () => {
  test('nothing chosen starts, with email and texts off', () => {
    expect(problems({})).toEqual([]);
  });

  test('SMTP: every setting it needs, valid, and the login as a pair', () => {
    expect(problems(smtp)).toEqual([]);
    expect(problems({ ...smtp, SMTP_USER: undefined, SMTP_PASS: undefined })).toEqual([]);
    expect(problems({ ...smtp, SMTP_HOST: undefined })).toEqual(['NOTIFY_EMAIL_DRIVER is smtp but SMTP_HOST is not set.']);
    expect(problems({ ...smtp, SMTP_FROM: '' })).toEqual([expect.stringContaining('SMTP_FROM is not set')]);
    expect(problems({ ...smtp, SMTP_FROM: 'Hostels billing' })).toEqual(['SMTP_FROM is not an email address: "Hostels billing".']);
    expect(problems({ ...smtp, SMTP_PASS: undefined })).toEqual(['SMTP_USER and SMTP_PASS must be set together, or both left empty.']);
    expect(problems({ ...smtp, SMTP_PORT: '99999' })).toEqual(['SMTP_PORT must be a port number (got "99999").']);
    expect(problems({ ...smtp, SMTP_SECURE: 'yes' })).toEqual([expect.stringContaining('SMTP_SECURE must be 1')]);
  });

  test('SMTP settings without the smtp driver, an unknown driver, or the log driver are refused', () => {
    expect(problems({ SMTP_HOST: 'smtp.mail.example', SMTP_FROM: 'bills@hostels.example' })).toEqual([
      'SMTP_HOST, SMTP_FROM are set but NOTIFY_EMAIL_DRIVER is not smtp, so no email would be sent.',
    ]);
    expect(problems({ NOTIFY_EMAIL_DRIVER: 'sendgrid' })).toEqual(['NOTIFY_EMAIL_DRIVER must be off, log or smtp (got "sendgrid").']);
    expect(problems({ NOTIFY_EMAIL_DRIVER: 'log' })).toEqual([expect.stringContaining('NOTIFY_EMAIL_DRIVER is log, which only records messages')]);
    expect(problems({ NOTIFY_EMAIL_DRIVER: 'off' })).toEqual([]);
  });

  test('MSG91: the auth key and one DLT template id per message', () => {
    expect(problems(msg91)).toEqual([]);
    expect(problems({ ...msg91, MSG91_AUTH_KEY: undefined })).toEqual(['NOTIFY_SMS_DRIVER is msg91 but MSG91_AUTH_KEY is not set.']);
    // Code login can be added with its own template, and is never required for notices.
    expect(problems({ ...msg91, MSG91_TEMPLATE_ID: '64a1b2c3d4e5f6a7b8c9d0ff' })).toEqual([]);
    expect(problems({ ...msg91, MSG91_NOTIFY_TEMPLATE_REFUND_DUE: '' })).toEqual([
      'NOTIFY_SMS_DRIVER is msg91 but MSG91_NOTIFY_TEMPLATE_REFUND_DUE is not set (one DLT template per message).',
    ]);
    expect(problems({ ...msg91, MSG91_NOTIFY_TEMPLATE_BILL_ISSUED: 'not a template!' })).toEqual([
      'MSG91_NOTIFY_TEMPLATE_BILL_ISSUED is not a template id: "not a template!".',
    ]);
    expect(problems({ MSG91_NOTIFY_TEMPLATE_BILL_ISSUED: 'abc123def' })).toEqual([
      'MSG91_NOTIFY_TEMPLATE_BILL_ISSUED is set but NOTIFY_SMS_DRIVER is not msg91, so no text would be sent.',
    ]);
    expect(problems({ NOTIFY_SMS_DRIVER: 'twilio' })).toEqual(['NOTIFY_SMS_DRIVER must be off, log or msg91 (got "twilio").']);
  });

  test('MSG91 for notices alone leaves code login off; its own template turns it on', () => {
    const vars: Record<string, string | undefined> = { NODE_ENV: 'production', APP_MODE: undefined, ...msg91, MSG91_TEMPLATE_ID: undefined };
    const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
    const put = (v: Record<string, string | undefined>) => {
      for (const [k, x] of Object.entries(v)) {
        if (x === undefined) delete process.env[k];
        else process.env[k] = x;
      }
    };
    try {
      put(vars);
      expect(otpMode()).toBe('off');
      put({ MSG91_TEMPLATE_ID: '64a1b2c3d4e5f6a7b8c9d0ff' });
      expect(otpMode()).toBe('live');
    } finally {
      put(saved);
    }
  });

  test('a demo instance never sends, so its notification settings are not checked', () => {
    expect(problems({ APP_MODE: 'demo', NOTIFY_EMAIL_DRIVER: 'smtp' })).toEqual([]);
  });
});

describe('drivers', () => {
  test('SMTP sends the subject and text from SMTP_FROM to the person', async () => {
    const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
    const sent: string[] = [];
    const original = transport.sendMail.bind(transport);
    transport.sendMail = (async (mail: Parameters<typeof original>[0]) => {
      const info = await original(mail);
      sent.push(String((info as unknown as { message: Buffer }).message));
      return info;
    }) as typeof transport.sendMail;
    await smtpDriver(smtp, transport).send({ kind: 'bill_issued', to: 'asha@hostels.example', subject: 'Your bill of ₹10,000 is due on 9 Dec 2026', text: 'Hi Asha,' });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('From: Hostels <bills@hostels.example>');
    expect(sent[0]).toContain('To: asha@hostels.example');
    expect(sent[0]).toContain('Subject: =?UTF-8?');
  });

  test("MSG91 sends the kind's DLT template with its values, and a refusal is an error", async () => {
    const requests: { url: string; init: RequestInit }[] = [];
    let reply = new Response(JSON.stringify({ type: 'success', message: '3763646c3058373530393831' }), { status: 200 });
    const fake = async (url: string, init: RequestInit) => {
      requests.push({ url, init });
      return reply;
    };
    const driver = msg91Driver(msg91, fake);
    await driver.send({ kind: 'rent_rise', to: '9876543210', vars: ['Green Nest', '₹10,000', '₹12,000', '9 Jan 2027'], text: 'Hostels: …' });
    expect(requests[0]!.url).toBe('https://control.msg91.com/api/v5/flow');
    expect(requests[0]!.init.headers).toMatchObject({ authkey: 'k' });
    expect(JSON.parse(String(requests[0]!.init.body))).toEqual({
      template_id: templates.MSG91_NOTIFY_TEMPLATE_RENT_RISE,
      short_url: '0',
      recipients: [{ mobiles: '919876543210', var1: 'Green Nest', var2: '₹10,000', var3: '₹12,000', var4: '9 Jan 2027' }],
    });
    // MSG91 can refuse with a 200.
    reply = new Response(JSON.stringify({ type: 'error', message: 'Template not approved' }), { status: 200 });
    await expect(driver.send({ kind: 'rent_rise', to: '9876543210', vars: [], text: '' })).rejects.toThrow('MSG91 refused the message (200)');
    reply = new Response('Unauthorized', { status: 401 });
    await expect(driver.send({ kind: 'rent_rise', to: '9876543210', vars: [], text: '' })).rejects.toThrow('(401)');
    await expect(msg91Driver({}, fake).send({ kind: 'refund_due', to: '9876543210', vars: [], text: '' })).rejects.toThrow('no MSG91 template is set for refund_due');
  });

  test('addresses, numbers and long errors are masked before they are stored or logged', () => {
    expect(maskPhone('9876543210')).toBe('********10');
    expect(maskEmail('asha.rao@hostels.example')).toBe('a***@***.example');
    expect(redactProviderError('550 5.1.1 <asha.rao@hostels.example>: no such user (ref 919876543210)\n')).toBe('550 5.1.1 <a***@***.example>: no such user (ref **********10)');
    expect(redactProviderError('x'.repeat(1000))).toHaveLength(300);
  });
});
