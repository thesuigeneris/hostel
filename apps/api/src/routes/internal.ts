import { Hono } from 'hono';
import { clientAddressReport, clientIp } from '../lib/client-ip';
import { AppError } from '../lib/errors';
import { jobsTriggerSecretMatches, triggerRefused } from '../lib/jobs-trigger';
import { rateLimited } from '../lib/rate-limit';
import { type AppEnv, bearerToken } from '../middleware/auth';
import { getSessionUser } from '../services/auth';
import { changedCounts, runScheduledJobs } from '../services/jobs';
import { take } from '../services/request-limits';

/** Routes for the operator's own tools rather than for people: an outside scheduler and a deploy check. */
export const internalRoutes = new Hono<AppEnv>()
  // Runs the background jobs for a scheduler outside the API, for hosts that put an idle service to sleep and so stop
  // its in-process timer (docs/DEPLOY-FREE.md). The same lock as the timer, so the two never run the jobs at once.
  // A failure answers 500, which the scheduler reports.
  .post('/internal/jobs/run', async (c) => {
    // The secret first, and only wrong ones count (per address): schedulers share egress addresses, so counting every
    // call would let anyone lock the real scheduler out with 20 guesses. The secret is random and 32+ characters
    // (config-check), so the count is there to cut noise, not to make guessing feasible or not.
    if (!jobsTriggerSecretMatches(c.req.header('Authorization'))) {
      const over = await take('jobs', `ip:${clientIp(c)}`);
      if (over) throw rateLimited(c, 'jobs', over.retryAfterSeconds);
      throw triggerRefused();
    }
    const result = await runScheduledJobs();
    if (!result) return c.json({ ran: false as const, reason: 'Another run holds the jobs lock' });
    const changed = changedCounts(result);
    if (Object.keys(changed).length) console.log(`[jobs] trigger ${Object.entries(changed).map(([k, n]) => `${k}=${n}`).join(' ')}`);
    return c.json({ ran: true as const, changed });
  })
  // The caller's own address as the rate limits count it, how it was found and which forwarding headers arrived: a
  // deploy check that the proxy settings (CLIENT_IP_HEADER, TRUST_PROXY, WEB_FORWARD_SECRET) give each visitor their own
  // limits and ignore a forged X-Forwarded-For (docs/DEPLOY-FREE.md, step 7). Only for an admin's session or the job
  // trigger secret, so it is no tool for a stranger to test whether a forged header would be believed.
  .get('/client-address', async (c) => {
    const authorization = c.req.header('Authorization');
    if (!jobsTriggerSecretMatches(authorization)) {
      const token = bearerToken(authorization);
      const user = token ? await getSessionUser(token) : null;
      if (user?.role !== 'admin') throw new AppError('unauthorized', 'Sign in as an admin, or send the job trigger secret as a bearer token');
    }
    return c.json(clientAddressReport(c));
  });
