import {
  budgetInputSchema,
  EXPENSE_CATEGORIES,
  expenseInputSchema,
  groupOrderCreateSchema,
  groupOrderItemSchema,
  groupOrderPlaceSchema,
  householdCreateSchema,
  householdInviteSchema,
  householdPaymentSchema,
  monthSchema,
  priceInputSchema,
  priceSearchSchema,
  upiIdSchema,
} from '@hostels/shared';
import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { clock } from '../lib/clock';
import { parse, parseBody, parseQuery } from '../lib/validate';
import { type AppEnv, requireAuth } from '../middleware/auth';
import { addOrderItem, cancelGroupOrder, groupOrders, openGroupOrder, placeGroupOrder, removeOrderItem } from '../services/household-group-orders';
import { householdInsights, removeBudget, setBudget } from '../services/household-insights';
import { addExpense, householdMonth, recordPayment, removeExpense } from '../services/household-ledger';
import { notePrice, priceBoard, removePrice } from '../services/household-prices';
import { answerInvite, createHousehold, householdDetail, inviteMember, leaveHousehold, myHouseholds, setUpiId } from '../services/households';

// PRP-15: shared homes. Only members see a household; everyone else gets 404.

const signedIn = requireAuth();
const categoryParam = (c: Context<AppEnv>) => parse(z.enum(EXPENSE_CATEGORIES), c.req.param('category'));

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
  })
  .put('/households/:id/budgets/:category', async (c) =>
    c.json(await setBudget(c.get('user'), c.req.param('id'), categoryParam(c), await parseBody(c, budgetInputSchema))),
  )
  .delete('/households/:id/budgets/:category', async (c) => c.json(await removeBudget(c.get('user'), c.req.param('id'), categoryParam(c))))
  .get('/households/:id/insights', async (c) => {
    const { month } = parseQuery(c, z.object({ month: monthSchema.optional() }));
    return c.json(await householdInsights(c.get('user'), c.req.param('id'), month ?? clock.today().slice(0, 7)));
  })
  .get('/households/:id/prices', async (c) => c.json(await priceBoard(c.get('user'), c.req.param('id'), parseQuery(c, priceSearchSchema).q)))
  .post('/households/:id/prices', async (c) => c.json(await notePrice(c.get('user'), c.req.param('id'), await parseBody(c, priceInputSchema)), 201))
  .delete('/households/:id/prices/:priceId', async (c) => c.json(await removePrice(c.get('user'), c.req.param('id'), c.req.param('priceId'))))
  .get('/households/:id/group-orders', async (c) => c.json(await groupOrders(c.get('user'), c.req.param('id'))))
  .post('/households/:id/group-orders', async (c) =>
    c.json(await openGroupOrder(c.get('user'), c.req.param('id'), await parseBody(c, groupOrderCreateSchema)), 201),
  )
  .post('/households/:id/group-orders/:orderId/items', async (c) =>
    c.json(await addOrderItem(c.get('user'), c.req.param('id'), c.req.param('orderId'), await parseBody(c, groupOrderItemSchema)), 201),
  )
  .delete('/households/:id/group-orders/:orderId/items/:itemId', async (c) =>
    c.json(await removeOrderItem(c.get('user'), c.req.param('id'), c.req.param('orderId'), c.req.param('itemId'))),
  )
  .post('/households/:id/group-orders/:orderId/place', async (c) => {
    const { deliveryFee } = await parseBody(c, groupOrderPlaceSchema);
    return c.json(await placeGroupOrder(c.get('user'), c.req.param('id'), c.req.param('orderId'), deliveryFee));
  })
  .post('/households/:id/group-orders/:orderId/cancel', async (c) =>
    c.json(await cancelGroupOrder(c.get('user'), c.req.param('id'), c.req.param('orderId'))),
  );
