import {
  endResidencySchema,
  hostelInputSchema,
  hostelUpdateSchema,
  isValidDate,
  menuWeekInputSchema,
  monthSchema,
  ownerPlanChangeSchema,
  ownerReplySchema,
  photoInputSchema,
  photoOrderSchema,
  depositInputSchema,
  depositRefundSchemaOn,
  hostelExpenseInputSchemaOn,
  rentRecordSchema,
  rentReminderSchema,
  residentInputSchema,
  roomTypeInputSchema,
  roomTypeUpdateSchema,
  teamMemberInputSchema,
  teamRoleSchema,
  VISIT_STATUSES,
  visitFollowUpSchemaOn,
  visitStatusSchema,
} from '@hostels/shared';
import { type Context, Hono } from 'hono';
import { z } from 'zod';
import { clock } from '../lib/clock';
import { parse, parseBody, parseQuery } from '../lib/validate';
import { type AppEnv, requireAuth } from '../middleware/auth';
import { ownerArea } from '../middleware/owner-area';
import { hostelIdsFor } from '../services/access';
import { openReports, ownerIssues } from '../services/community';
import { ownerIssueSummary } from '../services/issue-response';
import { ownerInsights } from '../services/insights';
import { ownerHome } from '../services/owner-home';
import { copyLastWeek, endSubscriberForUnpaid, headcount, ownerMenu, saveMenu, subscribers } from '../services/food';
import {
  addPhoto,
  addRoomType,
  applyForPartner,
  createHostel,
  deletePhoto,
  deleteRoomType,
  ownerHostelDetail,
  ownerHostels,
  reorderPhotos,
  submitHostel,
  updateHostel,
  updateRoomType,
} from '../services/listings';
import { brandKit, ownerPartnerInfo } from '../services/partners';
import { ownerPayouts } from '../services/payouts';
import { changePlan, getPlan } from '../services/plans';
import { addResident, editReviewReply, endResident, ownerReviews, recordRent, rentSheet, replyToReview, roster } from '../services/residents';
import { ownerVisits, setVisitFollowUp, setVisitStatus, visitSummary } from '../services/visits';
import { ownerDeposits, recordDeposit, refundDeposit } from '../services/deposits';
import { remindAllRent, remindRent } from '../services/rent-reminders';
import { addTeamMember, hostelTeam, removeTeamMember, setTeamRole } from '../services/hostel-team';
import { stayInviteLink, teamInviteLink } from '../services/invite-links';
import { addExpense, deleteExpense, listExpenses, monthProfit } from '../services/hostel-expenses';

const dateQuery = z.object({ date: z.string().refine(isValidDate).optional() });
/** The week in a menu path; a malformed one is a 400, not an error deep in the date code. */
const weekParam = (c: Context<AppEnv>) => parse(z.string().refine(isValidDate, 'Use a YYYY-MM-DD date'), c.req.param('weekStart'));

export const ownerRoutes = new Hono<AppEnv>()
  // Owners and admins; a hostel's manager or warden only on the routes their role grants (PRP-23).
  .use('/owner/*', requireAuth(), ownerArea)
  .get('/owner/hostels', async (c) => c.json(await ownerHostels(c.get('user'))))
  .get('/owner/home', async (c) => c.json(await ownerHome(c.get('user'))))
  .post('/owner/hostels', async (c) => c.json(await createHostel(c.get('user'), await parseBody(c, hostelInputSchema)), 201))
  .get('/owner/hostels/:id', async (c) => c.json(await ownerHostelDetail(c.get('user'), c.req.param('id'))))
  .patch('/owner/hostels/:id', async (c) =>
    c.json(await updateHostel(c.get('user'), c.req.param('id'), await parseBody(c, hostelUpdateSchema))),
  )
  .post('/owner/hostels/:id/submit', async (c) => c.json(await submitHostel(c.get('user'), c.req.param('id'))))
  .post('/owner/hostels/:id/partner', async (c) => c.json(await applyForPartner(c.get('user'), c.req.param('id'))))
  .get('/owner/hostels/:id/partner', async (c) => c.json(await ownerPartnerInfo(c.get('user'), c.req.param('id'))))
  .get('/owner/hostels/:id/brand-kit', async (c) => c.json(await brandKit(c.get('user'), c.req.param('id'))))
  .get('/owner/hostels/:id/insights', async (c) => {
    const { month } = parseQuery(c, z.object({ month: monthSchema.optional() }));
    return c.json(await ownerInsights(c.get('user'), c.req.param('id'), month));
  })

  // Rooms and photos.
  .post('/owner/hostels/:id/rooms', async (c) =>
    c.json(await addRoomType(c.get('user'), c.req.param('id'), await parseBody(c, roomTypeInputSchema)), 201),
  )
  .patch('/owner/rooms/:roomId', async (c) =>
    c.json(await updateRoomType(c.get('user'), c.req.param('roomId'), await parseBody(c, roomTypeUpdateSchema))),
  )
  .delete('/owner/rooms/:roomId', async (c) => {
    await deleteRoomType(c.get('user'), c.req.param('roomId'));
    return c.json({ ok: true as const });
  })
  .post('/owner/hostels/:id/photos', async (c) => {
    const { photo } = await parseBody(c, photoInputSchema);
    return c.json(await addPhoto(c.get('user'), c.req.param('id'), photo), 201);
  })
  .delete('/owner/hostels/:id/photos/:photoId', async (c) => {
    await deletePhoto(c.get('user'), c.req.param('id'), c.req.param('photoId'));
    return c.json({ ok: true as const });
  })
  .put('/owner/hostels/:id/photos/order', async (c) => {
    const { photoIds } = await parseBody(c, photoOrderSchema);
    return c.json(await reorderPhotos(c.get('user'), c.req.param('id'), photoIds));
  })

  // Visits.
  .get('/owner/visits', async (c) => {
    const filter = parseQuery(
      c,
      z.object({ status: z.enum(VISIT_STATUSES).optional(), due: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }),
    );
    return c.json(await ownerVisits(c.get('user'), filter));
  })
  // Enquiry follow-ups (PRP-19): conversion over 90 days, and the owner's note and call-back date.
  .get('/owner/visits/summary', async (c) => c.json(await visitSummary(c.get('user'))))
  .put('/owner/visits/:id/follow-up', async (c) =>
    c.json(await setVisitFollowUp(c.get('user'), c.req.param('id'), await parseBody(c, visitFollowUpSchemaOn(() => clock.today())))),
  )
  .patch('/owner/visits/:id', async (c) => {
    const { status, outcome } = await parseBody(c, visitStatusSchema);
    return c.json(await setVisitStatus(c.get('user'), c.req.param('id'), status, outcome));
  })

  // Food, headcount, subscribers, payouts (partners).
  .get('/owner/hostels/:id/menus/:weekStart', async (c) =>
    c.json(await ownerMenu(c.get('user'), c.req.param('id'), weekParam(c))),
  )
  .put('/owner/hostels/:id/menus/:weekStart', async (c) =>
    c.json(await saveMenu(c.get('user'), c.req.param('id'), weekParam(c), await parseBody(c, menuWeekInputSchema))),
  )
  .post('/owner/hostels/:id/menus/:weekStart/copy-last', async (c) =>
    c.json(await copyLastWeek(c.get('user'), c.req.param('id'), weekParam(c))),
  )
  .get('/owner/hostels/:id/headcount', async (c) => {
    const { date } = parseQuery(c, dateQuery);
    return c.json(await headcount(c.get('user'), c.req.param('id'), date ?? clock.today()));
  })
  .get('/owner/hostels/:id/subscribers', async (c) => c.json(await subscribers(c.get('user'), c.req.param('id'))))
  .post('/owner/hostels/:id/subscribers/:sid/end-unpaid', async (c) => c.json(await endSubscriberForUnpaid(c.get('user'), c.req.param('id'), c.req.param('sid'))))
  .get('/owner/payouts', async (c) => c.json(await ownerPayouts(c.get('user'))))

  // Plan and platform bills.
  .get('/owner/hostels/:id/plan', async (c) => c.json(await getPlan(c.get('user'), c.req.param('id'))))
  .post('/owner/hostels/:id/plan', async (c) => {
    const { plan } = await parseBody(c, ownerPlanChangeSchema);
    return c.json(await changePlan(c.get('user'), c.req.param('id'), plan));
  })

  // Residents and rent (Pro and Partner).
  .get('/owner/hostels/:id/residents', async (c) => c.json(await roster(c.get('user'), c.req.param('id'))))
  .post('/owner/hostels/:id/residents', async (c) =>
    c.json(await addResident(c.get('user'), c.req.param('id'), await parseBody(c, residentInputSchema)), 201),
  )
  .post('/owner/hostels/:id/residents/:rid/end', async (c) => {
    const { endDate } = await parseBody(c, endResidencySchema);
    return c.json(await endResident(c.get('user'), c.req.param('id'), c.req.param('rid'), endDate));
  })
  .get('/owner/hostels/:id/rent', async (c) => {
    const { month } = parseQuery(c, z.object({ month: monthSchema.optional() }));
    return c.json(await rentSheet(c.get('user'), c.req.param('id'), month ?? clock.today().slice(0, 7)));
  })
  .put('/owner/hostels/:id/rent/:rid', async (c) =>
    c.json(await recordRent(c.get('user'), c.req.param('id'), c.req.param('rid'), await parseBody(c, rentRecordSchema))),
  )
  // In-app rent reminders (PRP-22): one resident, or every unpaid one, for a month.
  .post('/owner/hostels/:id/rent/remind', async (c) => c.json(await remindAllRent(c.get('user'), c.req.param('id'), await parseBody(c, rentReminderSchema))))
  .post('/owner/hostels/:id/rent/:rid/remind', async (c) =>
    c.json(await remindRent(c.get('user'), c.req.param('id'), c.req.param('rid'), await parseBody(c, rentReminderSchema)), 201),
  )
  // The hostel's team (PRP-23): people with their own login and a role. Owner only.
  .get('/owner/hostels/:id/team', async (c) => c.json(await hostelTeam(c.get('user'), c.req.param('id'))))
  .post('/owner/hostels/:id/team', async (c) => c.json(await addTeamMember(c.get('user'), c.req.param('id'), await parseBody(c, teamMemberInputSchema)), 201))
  .patch('/owner/hostels/:id/team/:mid', async (c) => {
    const { role } = await parseBody(c, teamRoleSchema);
    return c.json(await setTeamRole(c.get('user'), c.req.param('id'), c.req.param('mid'), role));
  })
  .delete('/owner/hostels/:id/team/:mid', async (c) => c.json(await removeTeamMember(c.get('user'), c.req.param('id'), c.req.param('mid'))))
  // Invite links (PRP-24): claim an invited stay or a team place without SMS; a new link replaces the old one.
  .post('/owner/hostels/:id/residents/:rid/invite-link', async (c) => c.json(await stayInviteLink(c.get('user'), c.req.param('id'), c.req.param('rid')), 201))
  .post('/owner/hostels/:id/team/:mid/invite-link', async (c) => c.json(await teamInviteLink(c.get('user'), c.req.param('id'), c.req.param('mid')), 201))
  // Deposits (PRP-20): recorded for residents the owner added; a refund is final.
  .get('/owner/hostels/:id/deposits', async (c) => c.json(await ownerDeposits(c.get('user'), c.req.param('id'))))
  .put('/owner/hostels/:id/residents/:rid/deposit', async (c) =>
    c.json(await recordDeposit(c.get('user'), c.req.param('id'), c.req.param('rid'), await parseBody(c, depositInputSchema))),
  )
  .post('/owner/hostels/:id/residents/:rid/deposit/refund', async (c) =>
    c.json(await refundDeposit(c.get('user'), c.req.param('id'), c.req.param('rid'), await parseBody(c, depositRefundSchemaOn(() => clock.today())))),
  )
  // Expenses and a month's profit (PRP-21). The month defaults to this one, in IST.
  .get('/owner/hostels/:id/expenses', async (c) => {
    const { month } = parseQuery(c, z.object({ month: monthSchema.optional() }));
    return c.json(await listExpenses(c.get('user'), c.req.param('id'), month ?? clock.today().slice(0, 7)));
  })
  .post('/owner/hostels/:id/expenses', async (c) =>
    c.json(await addExpense(c.get('user'), c.req.param('id'), await parseBody(c, hostelExpenseInputSchemaOn(() => clock.today()))), 201),
  )
  .delete('/owner/hostels/:id/expenses/:eid', async (c) => c.json(await deleteExpense(c.get('user'), c.req.param('id'), c.req.param('eid'))))
  .get('/owner/hostels/:id/profit', async (c) => {
    const { month } = parseQuery(c, z.object({ month: monthSchema.optional() }));
    return c.json(await monthProfit(c.get('user'), c.req.param('id'), month ?? clock.today().slice(0, 7)));
  })

  // Issues, reviews and reports across the owner's hostels.
  .get('/owner/issues', async (c) => c.json(await ownerIssues(c.get('user'))))
  .get('/owner/issues/summary', async (c) => c.json(await ownerIssueSummary(c.get('user'))))
  .get('/owner/reports', async (c) => c.json(await openReports({ hostelIds: await hostelIdsFor(c.get('user'), 'community') })))
  .get('/owner/hostels/:id/reviews', async (c) => {
    const { page } = parseQuery(c, z.object({ page: z.coerce.number().int().min(1).max(500).default(1) }));
    return c.json(await ownerReviews(c.get('user'), c.req.param('id'), page));
  })
  .post('/owner/reviews/:id/reply', async (c) => {
    const { reply } = await parseBody(c, ownerReplySchema);
    return c.json(await replyToReview(c.get('user'), c.req.param('id'), reply));
  })
  .put('/owner/reviews/:id/reply', async (c) => {
    const { reply } = await parseBody(c, ownerReplySchema);
    return c.json(await editReviewReply(c.get('user'), c.req.param('id'), reply));
  });
