import { isValidDate, searchSchema, suggestSchema } from '@hostels/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { clientIp } from '../lib/client-ip';
import { parseQuery } from '../lib/validate';
import { type AppEnv, bearerToken } from '../middleware/auth';
import { listFoodPartners, publicMenu } from '../services/food';
import { getSessionUser } from '../services/auth';
import { health, readiness } from '../services/health';
import { listAreas, liveHostelRow, liveSlugs, publicHostelBySlug } from '../services/listings';
import { recordView } from '../services/insights';
import { hostelReviews } from '../services/residents';
import { searchHostels, suggest } from '../services/search';
import { inviteInfo } from '../services/invite-links';

export const publicRoutes = new Hono<AppEnv>()
  .get('/', async (c) => c.json(await health()))
  // Readiness for deploy and uptime checks: 503 while the database is unreachable.
  .get('/ready', async (c) => {
    const ready = await readiness();
    return c.json(ready, ready.ok ? 200 : 503);
  })
  .get('/hostels', async (c) => c.json(await searchHostels(parseQuery(c, searchSchema))))
  // Not under /hostels/: a hostel could be called "suggest".
  .get('/suggest', async (c) => c.json(await suggest(parseQuery(c, suggestSchema))))
  .get('/areas', async (c) => c.json(await listAreas()))
  // What an invite link is for, before signing in to claim it (PRP-24).
  .get('/invites/:token', async (c) => c.json(await inviteInfo(c.req.param('token'))))
  .get('/sitemap-data', async (c) => c.json({ hostels: await liveSlugs(), areas: await listAreas() }))
  .get('/food-partners', async (c) => c.json(await listFoodPartners(true)))
  .get('/hostels/:slug', async (c) => c.json(await publicHostelBySlug(c.req.param('slug'))))
  .post('/hostels/:slug/view', async (c) => {
    // Signed in or not; a session only helps tell visitors apart (and the owner from a visitor).
    const token = bearerToken(c.req.header('Authorization'));
    const user = token ? await getSessionUser(token) : null;
    await recordView(c.req.param('slug'), { userId: user?.id ?? null, ip: clientIp(c) });
    return c.json({ ok: true as const });
  })
  .get('/hostels/:slug/reviews', async (c) => {
    const { page } = parseQuery(c, z.object({ page: z.coerce.number().int().min(1).max(100).default(1) }));
    const h = await liveHostelRow(c.req.param('slug'));
    return c.json(await hostelReviews(h.id, { page }));
  })
  .get('/hostels/:slug/menu', async (c) => {
    const { date } = parseQuery(c, z.object({ date: z.string().refine(isValidDate, 'Use a YYYY-MM-DD date').optional() }));
    const h = await liveHostelRow(c.req.param('slug'));
    if (h.partnerStatus !== 'verified') return c.json(null);
    return c.json(await publicMenu(h.id, date));
  });
