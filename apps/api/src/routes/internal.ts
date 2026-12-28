import { Hono } from 'hono';
import { clientAddress } from '../lib/client-ip';
import { assertJobsTrigger } from '../lib/jobs-trigger';
import type { AppEnv } from '../middleware/auth';
import { changedCounts, runScheduledJobs } from '../services/jobs';

/** Routes for the operator's own tools rather than for people: an outside scheduler and a deploy check. */
export const internalRoutes = new Hono<AppEnv>()
  // Runs the background jobs for a scheduler outside the API, for hosts that put an idle service to sleep and so stop
  // its in-process timer (docs/DEPLOY-FREE.md). The same lock as the timer, so the two never run the jobs at once.
  // A failure answers 500, which the scheduler reports.
  .post('/internal/jobs/run', async (c) => {
    assertJobsTrigger(c.req.header('Authorization'));
    const result = await runScheduledJobs();
    if (!result) return c.json({ ran: false as const, reason: 'Another run holds the jobs lock' });
    const changed = changedCounts(result);
    if (Object.keys(changed).length) console.log(`[jobs] trigger ${Object.entries(changed).map(([k, n]) => `${k}=${n}`).join(' ')}`);
    return c.json({ ran: true as const, changed });
  })
  // The caller's own address as the rate limits count it, and how it was found: a deploy check that the proxy
  // settings (TRUST_PROXY, WEB_FORWARD_SECRET) give each visitor their own limits. It tells a caller only about itself.
  .get('/client-address', (c) => c.json(clientAddress(c)));
