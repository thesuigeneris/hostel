import type { EmailCodeSent, User } from '@hostels/shared';
import { newId } from '@hostels/shared';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { getDb, schema } from '../db';
import { clock } from '../lib/clock';
import { emailFingerprint, hmacHex, normalizeEmail, randomOtp, safeEqual } from '../lib/crypto';
import { env } from '../lib/env';
import { AppError } from '../lib/errors';
import { limitKey } from '../lib/rate-limit';
import { emailDriver, emailDriverName } from '../lib/notify-drivers';
import { toUser } from './mappers';
import { sendSoon } from './notification-dispatch';
import { emailCode } from './notification-messages';
import { enqueue } from './notifications';

// Proving an email address. Notification mail goes only to a proved address (notifications.ts `skipReason`), because
// an address typed with one letter wrong is someone else's inbox, and bills name a hostel and an amount. The person
// asks for a code, we mail it through the outbox, and entering it while signed in proves the address. A code, not a
// link: a stranger who gets the mail by mistake cannot prove the address by clicking; only the account holder can enter
// it. Kept like phone codes (auth.ts): hashed with the server's pepper, short-lived, a few tries, a few sends an hour.

export const EMAIL_CODE_TTL_MINUTES = 15;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
/** Per account, and separately per inbox (every account that names it together), in any rolling hour. */
export const EMAIL_CODE_MAX_SENDS_PER_HOUR = 5;
const HOUR_MS = 60 * 60_000;

/**
 * Counts one code mail to this inbox in the shared limits table, inside the send's transaction, and reports whether it
 * was within the hour's cap. The key is an HMAC of the normalised address (lib/rate-limit.ts `limitKey`, keyed from
 * OTP_PEPPER), so no address is stored; it outlives address changes and account deletions, so neither resets it.
 */
async function countSendToInbox(tx: Pick<ReturnType<typeof getDb>, 'insert'>, email: string, now: Date): Promise<boolean> {
  const w = schema.rateLimitWindows;
  const expired = sql`${w.resetAt} <= ${now.toISOString()}::timestamptz`;
  const counted = await tx
    .insert(w)
    .values({ key: limitKey('email-send', normalizeEmail(email)), count: 1, resetAt: new Date(now.getTime() + HOUR_MS) })
    .onConflictDoUpdate({
      target: w.key,
      set: { count: sql`case when ${expired} then 1 else ${w.count} + 1 end`, resetAt: sql`case when ${expired} then excluded.reset_at else ${w.resetAt} end` },
      setWhere: sql`${expired} or ${w.count} < ${EMAIL_CODE_MAX_SENDS_PER_HOUR}`,
    })
    .returning({ key: w.key });
  return counted.length > 0;
}

/** Bound to the account and the exact address, so a code can prove nothing else. */
const hashCode = (userId: string, email: string, code: string) => hmacHex(env.otpPepper, `email:${userId}:${email}:${code}`);

const invalid = () => new AppError('otp_invalid', 'That code is wrong or has expired. Send a new one.', 400, [{ path: 'code', message: 'Wrong or expired code' }]);

/**
 * Mails a fresh code to the signed-in person's address (replacing any earlier one) and sends it right away. Refused
 * when there is no address, it is already proved, or this server sends no mail (nothing would arrive).
 */
export async function sendEmailCode(user: User): Promise<EmailCodeSent> {
  if (env.appMode === 'demo' || user.isDemo) throw new AppError('method_disabled', 'Demo accounts receive no email.');
  if (!emailDriver()) throw new AppError('method_disabled', 'This server does not send email, so an address cannot be confirmed here.');
  const db = getDb();
  const [row] = await db.select({ email: schema.users.email, emailVerifiedAt: schema.users.emailVerifiedAt }).from(schema.users).where(eq(schema.users.id, user.id));
  const email = row?.email;
  if (!email) throw new AppError('invalid_state', 'Add an email address to your profile first.');
  if (row.emailVerifiedAt) throw new AppError('invalid_state', 'This email address is already confirmed.');

  const now = clock.now();
  const code = randomOtp();
  const sendId = newId('evc');
  const codeHash = hashCode(user.id, email, code);
  const expiresAt = new Date(now.getTime() + EMAIL_CODE_TTL_MINUTES * 60_000);
  const t = schema.emailCodes;
  const windowExpired = sql`${t.sendWindowStart} <= ${new Date(now.getTime() - HOUR_MS).toISOString()}::timestamptz`;
  const event = `email_verify:${sendId}:${emailFingerprint(env.otpPepper, email)}`;
  const ids = await db.transaction(async (tx) => {
    // One conditional upsert, as for phone codes: a new code resets the tries; once the hour's sends are used up the
    // WHERE fails and nothing comes back.
    const saved = await tx
      .insert(t)
      .values({ userId: user.id, email, codeHash, sendId, expiresAt, attempts: 0, sendWindowStart: now, sendCount: 1 })
      .onConflictDoUpdate({
        target: t.userId,
        set: {
          email,
          codeHash,
          sendId,
          expiresAt,
          attempts: 0,
          sendWindowStart: sql`case when ${windowExpired} then ${now.toISOString()}::timestamptz else ${t.sendWindowStart} end`,
          sendCount: sql`case when ${windowExpired} then 1 else ${t.sendCount} + 1 end`,
        },
        setWhere: sql`${windowExpired} or ${t.sendCount} < ${EMAIL_CODE_MAX_SENDS_PER_HOUR}`,
      })
      .returning({ userId: t.userId });
    if (!saved.length) throw new AppError('otp_rate_limited', 'Too many codes sent from this account. Try again in an hour.');
    // Then the inbox's own cap; refusing here rolls the account's count back too.
    if (!(await countSendToInbox(tx, email, now))) throw new AppError('otp_rate_limited', 'Too many codes sent to this address. Try again in an hour.');
    await enqueue(tx, { userId: user.id, kind: 'email_verify', event, message: emailCode(code, EMAIL_CODE_TTL_MINUTES) });
    const n = schema.notifications;
    return (await tx.select({ id: n.id }).from(n).where(eq(n.dedupeKey, event))).map((r) => r.id);
  });
  sendSoon(ids);
  // Where mail is only recorded (development, tests), the code is shown, as the phone code is without MSG91.
  const shown = emailDriverName() === 'log' && process.env.NODE_ENV !== 'production';
  return { ok: true, expiresInSeconds: EMAIL_CODE_TTL_MINUTES * 60, ...(shown ? { devCode: code } : {}) };
}

/** Proves the address with the code mailed to it. Each try is counted first, so parallel guesses can't pass the limit. */
export async function verifyEmailCode(user: User, code: string): Promise<User> {
  const db = getDb();
  const t = schema.emailCodes;
  const now = clock.now();
  const [row] = await db
    .update(t)
    .set({ attempts: sql`${t.attempts} + 1` })
    .where(and(eq(t.userId, user.id), gt(t.expiresAt, now), lt(t.attempts, EMAIL_CODE_MAX_ATTEMPTS)))
    .returning({ codeHash: t.codeHash, email: t.email });
  if (!row || !safeEqual(row.codeHash, hashCode(user.id, row.email, code))) throw invalid();
  // Single use: only the request that deletes the code may act on it.
  const used = await db.delete(t).where(and(eq(t.userId, user.id), eq(t.codeHash, row.codeHash))).returning({ userId: t.userId });
  if (!used.length) throw invalid();
  // Proves the address the code was mailed to, and only while it is still the one on the account.
  const u = schema.users;
  const [proved] = await db
    .update(u)
    .set({ emailVerifiedAt: now })
    .where(and(eq(u.id, user.id), eq(u.email, row.email), isNull(u.deletedAt)))
    .returning();
  if (!proved) throw invalid();
  return { ...toUser(proved), role: user.role };
}
