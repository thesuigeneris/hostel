import { expenseInputSchema, householdCreateSchema, householdInviteSchema, householdPaymentSchema, monthSchema, upiIdSchema } from '@hostels/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { clock } from '../lib/clock';
import { parseBody, parseQuery } from '../lib/validate';
import { type AppEnv, requireAuth } from '../middleware/auth';
import { addExpense, householdMonth, recordPayment, removeExpense } from '../services/household-ledger';
import { answerInvite, createHousehold, householdDetail, inviteMember, leaveHousehold, myHouseholds, setUpiId } from '../services/households';

// PRP-15: shared homes. Only members see a household; everyone else gets 404.

const signedIn = requireAuth();

export const householdRoutes = new Hono<AppEnv>()
  // '/households/*' also matches '/households' itself, so one guard covers both.
  .use('/households/*', signedIn)
  .get('/households', async (c) => c.json(await myHouseholds(c.get('user'))))
  .post('/households', async (c) => c.json(await createHousehold(c.get('user'), await parseBody(c, householdCreateSchema)), 201))
  .post('/households/invites/:memberId/accept', async (c) => c.json(await answerInvite(c.get('user'), c.req.param('memberId'), true)))
  .post('/households/invites/:memberId/decline', async (c) => c.json(await answerInvite(c.get('user'), c.req.param('memberId'), false)))
  .get('/households/:id', async (c) => c.json(await householdDetail(c.get('user'), c.req.param('id'))))
  .post('/households/:id/members', async (c) =>
    c.json(await inviteMember(c.get('user'), c.req.param('id'), await parseBody(c, householdInviteSchema)), 201),
  )
  .post('/households/:id/leave', async (c) => c.json(await leaveHousehold(c.get('user'), c.req.param('id'))))
  .put('/households/:id/upi', async (c) => c.json(await setUpiId(c.get('user'), c.req.param('id'), (await parseBody(c, upiIdSchema)).upiId)))
  .post('/households/:id/expenses', async (c) =>
    c.json(await addExpense(c.get('user'), c.req.param('id'), await parseBody(c, expenseInputSchema)), 201),
  )
  .delete('/households/:id/expenses/:expenseId', async (c) => c.json(await removeExpense(c.get('user'), c.req.param('id'), c.req.param('expenseId'))))
  .post('/households/:id/payments', async (c) =>
    c.json(await recordPayment(c.get('user'), c.req.param('id'), await parseBody(c, householdPaymentSchema)), 201),
  )
  .get('/households/:id/month', async (c) => {
    const { month } = parseQuery(c, z.object({ month: monthSchema.optional() }));
    return c.json(await householdMonth(c.get('user'), c.req.param('id'), month ?? clock.today().slice(0, 7)));
  });
