import { flatInputSchema, flatReportSchema, flatSearchSchema, flatUpdateSchema, visitRequestSchemaOn } from '@hostels/shared';
import { Hono } from 'hono';
import { clock } from '../lib/clock';
import { parseBody, parseQuery } from '../lib/validate';
import { type AppEnv, requireAuth } from '../middleware/auth';
import {
  answerFlatRequest,
  createFlat,
  myFlats,
  publicFlat,
  renewFlat,
  reportFlat,
  requestFlatVisit,
  searchFlats,
  updateFlat,
  withdrawFlat,
} from '../services/flats';

// PRP-17: flats and rooms to rent. Search and the public page need no sign-in; review is under /admin.

const signedIn = requireAuth();

export const flatRoutes = new Hono<AppEnv>()
  .get('/flats', async (c) => c.json(await searchFlats(parseQuery(c, flatSearchSchema))))
  // Before '/flats/:id', so "mine" is never read as an id.
  .get('/flats/mine', signedIn, async (c) => c.json(await myFlats(c.get('user'))))
  .get('/flats/:id', async (c) => c.json(await publicFlat(c.req.param('id'))))
  .post('/flats', signedIn, async (c) => c.json(await createFlat(c.get('user'), await parseBody(c, flatInputSchema)), 201))
  .put('/flats/:id', signedIn, async (c) => c.json(await updateFlat(c.get('user'), c.req.param('id'), await parseBody(c, flatUpdateSchema))))
  .post('/flats/:id/renew', signedIn, async (c) => c.json(await renewFlat(c.get('user'), c.req.param('id'))))
  .post('/flats/:id/withdraw', signedIn, async (c) => c.json(await withdrawFlat(c.get('user'), c.req.param('id'))))
  .post('/flats/:id/requests', signedIn, async (c) =>
    c.json(await requestFlatVisit(c.get('user'), c.req.param('id'), await parseBody(c, visitRequestSchemaOn(() => clock.today()))), 201),
  )
  .post('/flats/requests/:id/accept', signedIn, async (c) => c.json(await answerFlatRequest(c.get('user'), c.req.param('id'), true)))
  .post('/flats/requests/:id/decline', signedIn, async (c) => c.json(await answerFlatRequest(c.get('user'), c.req.param('id'), false)))
  .post('/flats/:id/report', signedIn, async (c) =>
    c.json(await reportFlat(c.get('user'), c.req.param('id'), (await parseBody(c, flatReportSchema)).reason), 201),
  );
