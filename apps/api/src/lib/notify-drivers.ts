import { type NotificationKind, SMS_NOTIFICATION_KINDS } from '@hostels/shared';
import nodemailer, { type Transporter } from 'nodemailer';
import { maskEmail, maskPhone } from './log-redact';

// How email and text messages leave the API. Which driver runs is a setting, so nothing is sent (and nothing is spent)
// until an operator chooses a provider and gives its account: `log` only records, `off` drops the message.

type Env = Record<string, string | undefined>;

export type EmailMessage = { kind: NotificationKind; to: string; subject: string; text: string };
/** `to` is a 10-digit Indian mobile number. `vars` fill the kind's registered (DLT) template, in order. */
export type SmsMessage = { kind: NotificationKind; to: string; vars: string[]; text: string };
export type Driver<M> = { name: string; send(message: M): Promise<void> };

export const EMAIL_DRIVERS = ['off', 'log', 'smtp'] as const;
export const SMS_DRIVERS = ['off', 'log', 'msg91'] as const;
export type EmailDriverName = (typeof EMAIL_DRIVERS)[number];
export type SmsDriverName = (typeof SMS_DRIVERS)[number];

const isSet = (v: string | undefined): v is string => !!v && v.trim().length > 0;

/**
 * The driver a setting names. Unset means `log` outside production (development and tests record, never send) and `off`
 * in production, where a message that only went to a log would look sent. `null` is a value that names no driver.
 */
function chosen<T extends string>(value: string | undefined, allowed: readonly T[], e: Env): T | null {
  if (!isSet(value)) return (e.NODE_ENV === 'production' ? 'off' : 'log') as T;
  const v = value.trim().toLowerCase();
  return (allowed as readonly string[]).includes(v) ? (v as T) : null;
}

export const emailDriverName = (e: Env = process.env) => chosen(e.NOTIFY_EMAIL_DRIVER, EMAIL_DRIVERS, e);
export const smsDriverName = (e: Env = process.env) => chosen(e.NOTIFY_SMS_DRIVER, SMS_DRIVERS, e);

/** SMTP settings. `SMTP_USER` and `SMTP_PASS` come as a pair (a relay that trusts the server's address needs neither). */
export const SMTP_SETTINGS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_FROM', 'SMTP_USER', 'SMTP_PASS', 'SMTP_SECURE'] as const;
export const MSG91_TEMPLATE_PREFIX = 'MSG91_NOTIFY_TEMPLATE_';
/** The setting that holds the MSG91 flow (DLT-registered) template for one kind, e.g. `MSG91_NOTIFY_TEMPLATE_BILL_ISSUED`. */
export const msg91TemplateSetting = (kind: NotificationKind) => `${MSG91_TEMPLATE_PREFIX}${kind.toUpperCase()}`;
/** One per kind that may go by text; email-only kinds (the email code) need none. */
export const MSG91_TEMPLATE_SETTINGS = SMS_NOTIFICATION_KINDS.map(msg91TemplateSetting);

const LOG_LIMIT = 500;
/** What the log driver recorded, newest last. Tests read it; nothing else does. */
export const loggedMessages: ({ channel: 'email' } & EmailMessage | { channel: 'sms' } & SmsMessage)[] = [];

function record(entry: (typeof loggedMessages)[number]) {
  loggedMessages.push(entry);
  if (loggedMessages.length > LOG_LIMIT) loggedMessages.splice(0, loggedMessages.length - LOG_LIMIT);
  // Never the address in full, never the text: the log is read by more people than the message was meant for.
  if (process.env.NODE_ENV !== 'test') {
    const to = entry.channel === 'email' ? maskEmail(entry.to) : maskPhone(entry.to);
    console.log(`[notify:log] ${entry.channel} ${entry.kind} to ${to} (${entry.text.length} characters, not sent)`);
  }
}

const logEmail: Driver<EmailMessage> = { name: 'log', send: async (m) => record({ channel: 'email', ...m }) };
const logSms: Driver<SmsMessage> = { name: 'log', send: async (m) => record({ channel: 'sms', ...m }) };

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/** Email through any SMTP relay (a mail provider's SMTP endpoint, or the company's own server). */
export function smtpDriver(e: Env = process.env, transport?: Transporter): Driver<EmailMessage> {
  let t = transport ?? null;
  const secure = e.SMTP_SECURE === '1';
  const host = e.SMTP_HOST?.trim() ?? '';
  const make = () =>
    nodemailer.createTransport({
      host,
      port: Number(e.SMTP_PORT || (secure ? 465 : 587)),
      secure,
      // On port 587 the connection must be upgraded to TLS before the password goes; only a relay on this machine
      // (a local test inbox) may skip it.
      requireTLS: !secure && !LOCAL_HOSTS.has(host),
      auth: isSet(e.SMTP_USER) ? { user: e.SMTP_USER, pass: e.SMTP_PASS ?? '' } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
  return {
    name: 'smtp',
    async send(m) {
      t ??= make();
      await t.sendMail({ from: e.SMTP_FROM, to: m.to, subject: m.subject, text: m.text });
    },
  };
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Text messages through MSG91's flow API. In India every business text must match a template registered on the DLT
 * platform, so each kind has its own template id and the message goes as that template's values (`var1`, `var2`, …).
 */
export function msg91Driver(e: Env = process.env, doFetch: Fetch = fetch): Driver<SmsMessage> {
  return {
    name: 'msg91',
    async send(m) {
      const templateId = e[msg91TemplateSetting(m.kind)];
      if (!isSet(templateId)) throw new Error(`no MSG91 template is set for ${m.kind}`);
      const recipient: Record<string, string> = { mobiles: `91${m.to}` };
      m.vars.forEach((v, i) => {
        recipient[`var${i + 1}`] = v;
      });
      const res = await doFetch('https://control.msg91.com/api/v5/flow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', accept: 'application/json', authkey: e.MSG91_AUTH_KEY ?? '' },
        body: JSON.stringify({ template_id: templateId.trim(), short_url: '0', recipients: [recipient] }),
        signal: AbortSignal.timeout(15_000),
      });
      const text = await res.text();
      let type: unknown;
      try {
        type = (JSON.parse(text) as { type?: unknown }).type;
      } catch {
        type = undefined;
      }
      // MSG91 can answer 200 with `"type": "error"`.
      if (!res.ok || type === 'error') throw new Error(`MSG91 refused the message (${res.status}): ${text}`);
    },
  };
}

const overrides: { email?: Driver<EmailMessage> | null; sms?: Driver<SmsMessage> | null } = {};
let smtp: Driver<EmailMessage> | null = null;

/** Tests swap in a driver of their own (one that fails, say); `undefined` goes back to the configured one. */
export function useDriverForTests(channel: 'email' | 'sms', driver: Driver<EmailMessage> | Driver<SmsMessage> | null | undefined) {
  if (channel === 'email') overrides.email = driver as Driver<EmailMessage> | null | undefined;
  else overrides.sms = driver as Driver<SmsMessage> | null | undefined;
}

/** The email driver in use, or null when email is off (or the setting names no driver). */
export function emailDriver(e: Env = process.env): Driver<EmailMessage> | null {
  if (overrides.email !== undefined) return overrides.email;
  const name = emailDriverName(e);
  if (name === 'log') return logEmail;
  if (name !== 'smtp') return null;
  smtp ??= smtpDriver(e);
  return smtp;
}

/** The text message driver in use, or null when texts are off (or the setting names no driver). */
export function smsDriver(e: Env = process.env): Driver<SmsMessage> | null {
  if (overrides.sms !== undefined) return overrides.sms;
  const name = smsDriverName(e);
  if (name === 'log') return logSms;
  if (name === 'msg91') return msg91Driver(e);
  return null;
}
