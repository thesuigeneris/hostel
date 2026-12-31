import { Hono } from 'hono';
import { type AppEnv, requireAuth } from '../middleware/auth';
import { claimOffer, myOffers } from '../services/offers';

// PRP-18: partner offers for signed-in people. Admins manage brands and offers under /admin (routes/admin.ts).

const signedIn = requireAuth();

export const offerRoutes = new Hono<AppEnv>()
  .get('/offers', signedIn, async (c) => c.json(await myOffers(c.get('user'))))
  .post('/offers/:id/claim', signedIn, async (c) => c.json(await claimOffer(c.get('user'), c.req.param('id'))));
