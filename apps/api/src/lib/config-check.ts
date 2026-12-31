import { phoneSchema } from '@hostels/shared';
import { clientIpHeaderAllowed, DEV_SECRETS } from './env';
import { emailDriverName, MSG91_TEMPLATE_SETTINGS, SMTP_SETTINGS, smsDriverName } from './notify-drivers';
import { rateLimitConfigProblems } from './rate-limit';
import { S3_SETTINGS } from './storage';

type Env = Record<string, string | undefined>;

const MIN_SECRET_LENGTH = 32;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

const isSet = (v: string | undefined): v is string => !!v && v.trim().length > 0;

/**
 * The marker that the settings templates (deploy/.env.prod.example) put in every value the owner still has to supply.
 * Any setting that still holds it stops production, so a copied template can never go live half filled in.
 */
export const PLACEHOLDER = 'REPLACE_ME';
/**
 * The stand-in that deploy/free-tier/api.env.example gives the secrets Render generates itself, so that the file can be
 * checked. Pasted into Render, it would replace a real random secret with a public one, so production refuses it too.
 */
export const HOST_MADE = 'MADE_BY_RENDER';
const PLACEHOLDER_PATTERN = /replace[_-]me/i;
const HOST_MADE_PATTERN = /made[_-]by[_-]render/i;

/** Settings that still hold the template's marker, by name, in the order given. */
export function placeholderSettings(e: Env): string[] {
  const names = Object.keys(e).filter((name) => PLACEHOLDER_PATTERN.test(e[name] ?? ''));
  // deploy/compose.prod.yml builds DATABASE_URL from POSTGRES_PASSWORD: report the one the owner fills in, once.
  return names.includes('POSTGRES_PASSWORD') ? names.filter((n) => n !== 'DATABASE_URL') : names;
}

/** Settings that still hold the free-tier template's stand-in for a secret the host generates. */
export function hostMadeStandIns(e: Env): string[] {
  return Object.keys(e).filter((name) => HOST_MADE_PATTERN.test(e[name] ?? ''));
}

/** A public link must be https, except on this machine (running the production build locally to test it). */
function linkProblem(name: string, value: string | undefined): string | null {
  if (!isSet(value)) return `${name} is not set. Set it to the public https address.`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return `${name} is not a valid link: "${value}".`;
  }
  if (url.protocol !== 'https:' && !LOCAL_HOSTS.has(url.hostname)) return `${name} must use https (got ${url.origin}).`;
  return null;
}

function secretProblem(name: keyof typeof DEV_SECRETS, value: string | undefined): string | null {
  if (!isSet(value)) return `${name} is not set. Set it to a random value of at least ${MIN_SECRET_LENGTH} characters.`;
  if (value === DEV_SECRETS[name]) return `${name} is the public development value. Set a random value of at least ${MIN_SECRET_LENGTH} characters.`;
  if (value.length < MIN_SECRET_LENGTH) return `${name} is too short (${value.length} characters; at least ${MIN_SECRET_LENGTH}).`;
  return null;
}

function pairProblem(a: string, b: string, e: Env): string | null {
  return isSet(e[a]) !== isSet(e[b]) ? `${a} and ${b} must be set together, or both left empty.` : null;
}

const are = (names: readonly string[]) => `${names.join(', ')} ${names.length === 1 ? 'is' : 'are'}`;
const EMAIL_ADDRESS = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const MSG91_TEMPLATE_ID = /^[A-Za-z0-9_-]{6,64}$/;

/**
 * Email and text message settings. A chosen driver needs all of its settings, and a provider's settings without its
 * driver are refused too: either way the operator believes messages go out and none do. A demo instance never sends,
 * so it is not checked.
 */
function notificationProblems(e: Env): (string | null)[] {
  if (e.APP_MODE === 'demo') return [];
  const problems: (string | null)[] = [];
  const email = emailDriverName(e);
  if (email === null) problems.push(`NOTIFY_EMAIL_DRIVER must be off, log or smtp (got "${e.NOTIFY_EMAIL_DRIVER}").`);
  if (email === 'log') problems.push('NOTIFY_EMAIL_DRIVER is log, which only records messages. Use smtp to send email, or off.');
  if (email === 'smtp') {
    if (!isSet(e.SMTP_HOST)) problems.push('NOTIFY_EMAIL_DRIVER is smtp but SMTP_HOST is not set.');
    const port = Number(e.SMTP_PORT);
    if (isSet(e.SMTP_PORT) && !(Number.isInteger(port) && port >= 1 && port <= 65535)) problems.push(`SMTP_PORT must be a port number (got "${e.SMTP_PORT}").`);
    const from = e.SMTP_FROM?.trim() ?? '';
    const address = /<([^>]*)>\s*$/.exec(from)?.[1] ?? from;
    if (!isSet(e.SMTP_FROM)) problems.push('NOTIFY_EMAIL_DRIVER is smtp but SMTP_FROM is not set (the address mail is sent from).');
    else if (!EMAIL_ADDRESS.test(address)) problems.push(`SMTP_FROM is not an email address: "${from}".`);
    problems.push(pairProblem('SMTP_USER', 'SMTP_PASS', e));
    if (isSet(e.SMTP_SECURE) && e.SMTP_SECURE !== '0' && e.SMTP_SECURE !== '1') problems.push(`SMTP_SECURE must be 1 (TLS from the start, port 465) or 0 (got "${e.SMTP_SECURE}").`);
    // TLS from the start on 587, or STARTTLS on 465, never gets past the first exchange: every message would fail.
    else if (e.SMTP_SECURE === '1' && port === 587) problems.push('SMTP_SECURE is 1 (TLS from the start) but SMTP_PORT is 587, which expects STARTTLS. Use port 465, or SMTP_SECURE=0.');
    else if (e.SMTP_SECURE !== '1' && port === 465) problems.push('SMTP_PORT is 465, which expects TLS from the start, but SMTP_SECURE is not 1. Set SMTP_SECURE=1, or use port 587.');
  } else {
    const stray = SMTP_SETTINGS.filter((name) => isSet(e[name]));
    if (stray.length) problems.push(`${are(stray)} set but NOTIFY_EMAIL_DRIVER is not smtp, so no email would be sent.`);
  }

  const sms = smsDriverName(e);
  if (sms === null) problems.push(`NOTIFY_SMS_DRIVER must be off, log or msg91 (got "${e.NOTIFY_SMS_DRIVER}").`);
  if (sms === 'log') problems.push('NOTIFY_SMS_DRIVER is log, which only records messages. Use msg91 to send texts, or off.');
  if (sms === 'msg91') {
    if (!isSet(e.MSG91_AUTH_KEY)) problems.push('NOTIFY_SMS_DRIVER is msg91 but MSG91_AUTH_KEY is not set.');
    const missing = MSG91_TEMPLATE_SETTINGS.filter((name) => !isSet(e[name]));
    if (missing.length) problems.push(`NOTIFY_SMS_DRIVER is msg91 but ${are(missing)} not set (one DLT template per message).`);
    for (const name of MSG91_TEMPLATE_SETTINGS) {
      const v = e[name]?.trim();
      if (v && !MSG91_TEMPLATE_ID.test(v)) problems.push(`${name} is not a template id: "${v}".`);
    }
  } else {
    const stray = MSG91_TEMPLATE_SETTINGS.filter((name) => isSet(e[name]));
    if (stray.length) problems.push(`${are(stray)} set but NOTIFY_SMS_DRIVER is not msg91, so no text would be sent.`);
  }
  return problems;
}

/** Secrets that turn on an optional feature: unset is fine, set means long, random and not shared with another. */
const OPTIONAL_SECRETS = ['JOBS_TRIGGER_SECRET', 'WEB_FORWARD_SECRET'] as const;

function optionalSecretProblems(e: Env): string[] {
  const problems: string[] = [];
  for (const name of OPTIONAL_SECRETS) {
    const value = e[name]?.trim();
    if (!value) continue;
    if (value.length < MIN_SECRET_LENGTH) {
      problems.push(`${name} is too short (${value.length} characters; at least ${MIN_SECRET_LENGTH}), or leave it empty to turn it off.`);
      continue;
    }
    // A scheduler or a website host holds this one; it must not also unlock OTP hashes or photo links.
    const shared = (['OTP_PEPPER', 'UPLOAD_SIGNING_SECRET', ...OPTIONAL_SECRETS] as const).filter((other) => other !== name && e[other]?.trim() === value);
    if (shared.length) problems.push(`${name} must differ from ${shared.join(' and ')}.`);
  }
  return problems;
}

/**
 * MSG91 serves two things with one key: code login (`MSG91_TEMPLATE_ID`, the OTP template) and notices
 * (`NOTIFY_SMS_DRIVER=msg91`, one flow template per message, checked in `notificationProblems`). Either may run without
 * the other, so notices never switch on code login. A template without the key, or a key that neither uses, is refused.
 */
function msg91Problems(e: Env): (string | null)[] {
  const otpTemplate = e.MSG91_TEMPLATE_ID?.trim();
  if (otpTemplate) {
    if (!isSet(e.MSG91_AUTH_KEY)) return ['MSG91_TEMPLATE_ID is set (code login) but MSG91_AUTH_KEY is not, so no code could be sent.'];
    return [MSG91_TEMPLATE_ID.test(otpTemplate) ? null : `MSG91_TEMPLATE_ID is not a template id: "${otpTemplate}".`];
  }
  if (isSet(e.MSG91_AUTH_KEY) && smsDriverName(e) !== 'msg91') {
    return ['MSG91_AUTH_KEY is set but nothing uses it. Set MSG91_TEMPLATE_ID to turn on code login, or NOTIFY_SMS_DRIVER=msg91 to send notices.'];
  }
  return [];
}

/**
 * Where the client's address comes from (lib/client-ip.ts). Behind a proxy every request comes from the proxy, so
 * without a setting all visitors would share one limit; with a wrong one, a client picks its own address.
 */
function clientAddressProblems(e: Env): string[] {
  const problems: string[] = [];
  const hops = e.TRUST_PROXY?.trim();
  if (hops === 'first') {
    problems.push(
      'TRUST_PROXY=first is no longer accepted: the first X-Forwarded-For entry is whatever the client sent whenever the edge appends to the header, so anyone could spoof their address and escape the sign-in limits. Set TRUST_PROXY to the number of proxies that append to X-Forwarded-For (1 behind Caddy), or CLIENT_IP_HEADER to a header your platform overwrites, then run the spoof probe in docs/DEPLOY-FREE.md, step 7.',
    );
  } else if (isSet(hops) && !/^[0-9]$/.test(hops)) {
    problems.push(`TRUST_PROXY must be the number of proxies in front of the API that append to X-Forwarded-For, 0 to 9 (1 behind Caddy) (got "${hops}").`);
  }
  const header = e.CLIENT_IP_HEADER?.trim().toLowerCase();
  if (isSet(header) && !clientIpHeaderAllowed(header)) {
    problems.push(
      `CLIENT_IP_HEADER must name one header that your platform writes itself, such as cf-connecting-ip (got "${e.CLIENT_IP_HEADER}"). X-Forwarded-For and Forwarded carry lists a client can add to: use TRUST_PROXY for those.`,
    );
  }
  return problems;
}

/**
 * What stops this configuration from serving real users, in plain words. Empty means it may start.
 * Only production is checked: development runs on safe fallbacks, and tests set what they need.
 */
export function productionConfigProblems(e: Env = process.env): string[] {
  if (e.NODE_ENV !== 'production') return [];
  // A template value says nothing about the real one, so every other check on it would only add noise. Fill these first.
  const unfilled = [
    ...placeholderSettings(e).map(
      (name) => `${name} still holds the template's ${PLACEHOLDER} value. Put in the real one (an optional section can be left empty instead).`,
    ),
    ...hostMadeStandIns(e).map((name) => `${name} holds the template's ${HOST_MADE} stand-in. Delete it here and let Render generate the value.`),
  ];
  if (unfilled.length) return unfilled;
  const problems: (string | null)[] = [
    secretProblem('OTP_PEPPER', e.OTP_PEPPER),
    secretProblem('UPLOAD_SIGNING_SECRET', e.UPLOAD_SIGNING_SECRET),
    isSet(e.OTP_PEPPER) && e.OTP_PEPPER === e.UPLOAD_SIGNING_SECRET
      ? 'OTP_PEPPER and UPLOAD_SIGNING_SECRET must be different values.'
      : null,
    isSet(e.DATABASE_URL) ? null : 'DATABASE_URL is not set.',
    linkProblem('API_PUBLIC_URL', e.API_PUBLIC_URL),
    linkProblem('WEB_URL', e.WEB_URL),
    pairProblem('RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', e),
    ...msg91Problems(e),
    ...notificationProblems(e),
  ];

  if (!isSet(e.CORS_ORIGINS)) {
    problems.push('CORS_ORIGINS is not set. List the website origin(s) that call the API from the browser.');
  } else {
    for (const origin of e.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)) {
      problems.push(linkProblem('CORS_ORIGINS entry', origin));
    }
  }

  // A demo instance ignores Razorpay keys (it only simulates), so only a standard instance takes real payments.
  const razorpay = e.APP_MODE !== 'demo' && isSet(e.RAZORPAY_KEY_ID) && isSet(e.RAZORPAY_KEY_SECRET);
  // Without the webhook, a payment made in a tab that was then closed is never recorded.
  if (razorpay && !isSet(e.RAZORPAY_WEBHOOK_SECRET)) problems.push('RAZORPAY_WEBHOOK_SECRET is not set; payments from closed tabs would be lost.');
  // The reverse is worse: the webhook would verify a real payment and, with no keys to say
  // otherwise, record it as simulated, leaving it out of payouts and revenue for good.
  if (e.APP_MODE !== 'demo' && isSet(e.RAZORPAY_WEBHOOK_SECRET) && !razorpay) {
    problems.push('RAZORPAY_WEBHOOK_SECRET is set but RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not; live payments would be recorded as simulated.');
  }

  problems.push(...clientAddressProblems(e));
  problems.push(...optionalSecretProblems(e));

  // A disk wiped on every restart (free web services) would lose every photo uploaded since the last deploy.
  if (e.EPHEMERAL_DISK === '1' && e.STORAGE !== 's3') {
    problems.push('EPHEMERAL_DISK is 1 (this host wipes its disk on restart) but STORAGE is not s3, so uploaded photos would be lost. Set STORAGE=s3 and the S3_* settings.');
  }
  problems.push(...rateLimitConfigProblems(e));

  if (isSet(e.STORAGE) && e.STORAGE !== 'local' && e.STORAGE !== 's3') problems.push(`STORAGE must be local or s3 (got "${e.STORAGE}").`);
  if (e.STORAGE === 's3') {
    const missing = S3_SETTINGS.filter((name) => !isSet(e[name]));
    if (missing.length) problems.push(`STORAGE is s3 but ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not set.`);
  }

  for (const phone of (e.ADMIN_PHONES ?? '').split(',').map((p) => p.trim()).filter(Boolean)) {
    if (!phoneSchema.safeParse(phone).success) problems.push(`ADMIN_PHONES has an invalid phone number: "${phone}".`);
  }
  return problems.filter((p): p is string => p !== null);
}

/** Stops the process before it listens when production configuration is unsafe. */
export function assertProductionConfig(e: Env = process.env, exit: (code: number) => never = process.exit) {
  const problems = productionConfigProblems(e);
  if (!problems.length) return;
  console.error('hostels-api will not start in production with this configuration:');
  for (const p of problems) console.error(`  - ${p}`);
  console.error('See docs/RUN.md, "Production settings".');
  exit(1);
}
