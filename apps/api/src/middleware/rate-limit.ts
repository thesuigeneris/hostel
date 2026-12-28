import type { Context, Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { clientIp } from '../lib/client-ip';
import { type RateLimitRule, rateLimited } from '../lib/rate-limit';
import { take } from '../services/request-limits';
import { getSessionUser } from '../services/auth';
import { type AppEnv, bearerToken } from './auth';

type By = 'ip' | 'person';

/**
 * Who a request counts against: the signed-in person (`person` rules, when the request carries a live session), else
 * the client's network address. Sign-up and login are always per address: there is no person yet.
 */
async function subject(c: Context<AppEnv>, by: By) {
  if (by === 'person') {
    const known = c.get('user');
    if (known) return `user:${known.id}`;
    const token = bearerToken(c.req.header('Authorization'));
    const user = token ? await getSessionUser(token) : null;
    if (user) return `user:${user.id}`;
  }
  return `ip:${clientIp(c)}`;
}

export const rateLimit = (rule: RateLimitRule, by: By) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const over = await take(rule, await subject(c, by));
    if (over) throw rateLimited(c, rule, over.retryAfterSeconds);
    await next();
  });

/**
 * Every limited endpoint, in one table (M4): sign-up, login and OTP per address; writes, uploads, search and
 * suggestions per person (or address when signed out); page views per address. The job trigger counts only wrong
 * secrets, in its own route (routes/internal.ts). Applied in `createApp`, so the
 * production server, the browser-test server and the API tests all run behind the same limits.
 */
export const LIMITED: [method: 'GET' | 'POST' | 'PUT', path: string, rule: RateLimitRule, by: By][] = [
  ['POST', '/auth/register', 'signup', 'ip'],
  ['POST', '/auth/login', 'login', 'ip'],
  ['POST', '/auth/verify', 'login', 'ip'],
  ['POST', '/auth/demo', 'login', 'ip'],
  ['POST', '/auth/handoff/redeem', 'login', 'ip'],
  ['POST', '/me/password', 'login', 'person'],
  ['POST', '/auth/otp', 'otp', 'ip'],
  ['POST', '/me/email/code', 'otp', 'person'],
  ['POST', '/me/email/verify', 'login', 'person'],
  ['GET', '/hostels', 'search', 'person'],
  ['GET', '/suggest', 'suggest', 'person'],
  ['POST', '/hostels/:slug/view', 'view', 'ip'],
  ['POST', '/hostels/:id/visits', 'write', 'person'],
  ['POST', '/hostels/:id/issues', 'write', 'person'],
  ['POST', '/issues/:id/updates', 'write', 'person'],
  ['POST', '/hostels/:id/community', 'write', 'person'],
  ['POST', '/posts/:id/comments', 'write', 'person'],
  ['PUT', '/hostels/:id/review', 'write', 'person'],
  ['POST', '/reviews/:id/flag', 'write', 'person'],
  ['POST', '/posts/:id/report', 'write', 'person'],
  ['POST', '/comments/:id/report', 'write', 'person'],
  ['POST', '/uploads', 'upload', 'person'],
  ['POST', '/households', 'write', 'person'],
  ['POST', '/households/:id/members', 'write', 'person'],
  ['POST', '/households/:id/expenses', 'write', 'person'],
  ['POST', '/households/:id/payments', 'write', 'person'],
  ['POST', '/households/:id/prices', 'write', 'person'],
  ['POST', '/households/:id/group-orders', 'write', 'person'],
  ['POST', '/households/:id/group-orders/:orderId/items', 'write', 'person'],
  ['POST', '/offers/:id/claim', 'write', 'person'],
  ['PUT', '/roommates/me', 'write', 'person'],
  ['POST', '/roommates/:profileId/request', 'write', 'person'],
  ['POST', '/roommates/:profileId/report', 'write', 'person'],
  ['POST', '/roommates/:profileId/block', 'write', 'person'],
  ['GET', '/flats', 'search', 'person'],
  ['POST', '/flats', 'write', 'person'],
  ['PUT', '/flats/:id', 'write', 'person'],
  ['POST', '/flats/:id/requests', 'write', 'person'],
  ['POST', '/flats/:id/report', 'write', 'person'],
  ['PUT', '/owner/visits/:id/follow-up', 'write', 'person'],
  ['PUT', '/owner/hostels/:id/residents/:rid/deposit', 'write', 'person'],
  ['POST', '/owner/hostels/:id/residents/:rid/deposit/refund', 'write', 'person'],
  ['POST', '/owner/hostels/:id/expenses', 'write', 'person'],
  ['POST', '/owner/hostels/:id/rent/remind', 'write', 'person'],
  ['POST', '/owner/hostels/:id/rent/:rid/remind', 'write', 'person'],
  ['POST', '/me/residencies/:id/rent-reminders/seen', 'write', 'person'],
  ['POST', '/owner/hostels/:id/team', 'write', 'person'],
  ['GET', '/invites/:token', 'view', 'ip'],
  ['POST', '/invites/:token/claim', 'write', 'person'],
  ['POST', '/owner/hostels/:id/residents/:rid/invite-link', 'write', 'person'],
  ['POST', '/owner/hostels/:id/team/:mid/invite-link', 'write', 'person'],
  ['GET', '/uploads/:key', 'photo', 'ip'],
  ['GET', '/client-address', 'view', 'ip'],
];

export function applyRateLimits(app: Hono<AppEnv>) {
  for (const [method, path, rule, by] of LIMITED) app.on(method, path, rateLimit(rule, by));
}
