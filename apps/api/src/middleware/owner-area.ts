import { teamAllows } from '@hostels/shared';
import { createMiddleware } from 'hono/factory';
import { matchedRoutes } from 'hono/route';
import { AppError } from '../lib/errors';
import { setTeamArea } from '../lib/request-context';
import { myTeamRows } from '../services/access';
import { TEAM_ROUTES } from '../services/hostel-team';
import type { AppEnv } from './auth';

const refused = () => new AppError('forbidden', 'Your account cannot do this');

/**
 * After `requireAuth()` on `/owner/*`: owners and admins pass as before. Anyone else passes only on a `TEAM_ROUTES`
 * route their hostel team role grants (PRP-23); `ownedHostel` then checks that hostel's team.
 */
export const ownerArea = createMiddleware<AppEnv>(async (c, next) => {
  const user = c.get('user');
  // The last match with this method is the route's own handler.
  const route = matchedRoutes(c)
    .filter((r) => r.method === c.req.method)
    .pop();
  const area = route ? TEAM_ROUTES.get(`${route.method} ${route.path}`) : undefined;
  if (area) setTeamArea(area);
  if (user.role === 'owner' || user.role === 'admin') return next();
  if (user.role === 'staff' || !area) throw refused();
  if (!(await myTeamRows(user)).some((r) => teamAllows(r.role, area))) throw refused();
  await next();
});
