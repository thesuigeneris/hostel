import { roommatePauseSchema, roommateProfileSchema, roommateReportSchema, roommateRequestSchema } from '@hostels/shared';
import { Hono } from 'hono';
import { parseBody } from '../lib/validate';
import { type AppEnv, requireAuth } from '../middleware/auth';
import {
  answerRoommateRequest,
  blockRoommate,
  browseRoommates,
  deleteRoommateProfile,
  myRoommateProfile,
  myRoommateRequests,
  pauseRoommateProfile,
  reportRoommate,
  requestRoommate,
  saveRoommateProfile,
} from '../services/roommates';

// PRP-16: finding a roommate. Admin moderation of reports is under /admin (routes/admin.ts).

export const roommateRoutes = new Hono<AppEnv>()
  // '/roommates/*' also matches '/roommates' itself, so one guard covers both.
  .use('/roommates/*', requireAuth())
  .get('/roommates', async (c) => c.json(await browseRoommates(c.get('user'))))
  .get('/roommates/me', async (c) => c.json(await myRoommateProfile(c.get('user'))))
  .put('/roommates/me', async (c) => c.json(await saveRoommateProfile(c.get('user'), await parseBody(c, roommateProfileSchema))))
  .delete('/roommates/me', async (c) => c.json(await deleteRoommateProfile(c.get('user'))))
  .post('/roommates/me/pause', async (c) => c.json(await pauseRoommateProfile(c.get('user'), (await parseBody(c, roommatePauseSchema)).paused)))
  .get('/roommates/requests', async (c) => c.json(await myRoommateRequests(c.get('user'))))
  .post('/roommates/requests/:id/accept', async (c) => c.json(await answerRoommateRequest(c.get('user'), c.req.param('id'), true)))
  .post('/roommates/requests/:id/decline', async (c) => c.json(await answerRoommateRequest(c.get('user'), c.req.param('id'), false)))
  .post('/roommates/:profileId/request', async (c) =>
    c.json(await requestRoommate(c.get('user'), c.req.param('profileId'), (await parseBody(c, roommateRequestSchema)).note), 201),
  )
  .post('/roommates/:profileId/block', async (c) => c.json(await blockRoommate(c.get('user'), c.req.param('profileId'))))
  .post('/roommates/:profileId/report', async (c) =>
    c.json(await reportRoommate(c.get('user'), c.req.param('profileId'), (await parseBody(c, roommateReportSchema)).reason), 201),
  );
