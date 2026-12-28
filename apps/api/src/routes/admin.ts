import {
  AUDIT_ACTIONS,
  brandInputSchema,
  brandUpdateSchema,
  contentTargetSchema,
  FLAT_STATUSES,
  foodPartnerInputSchema,
  foodPartnerUpdateSchema,
  HOSTEL_STATUSES,
  INVOICE_STATUSES,
  moderationSchema,
  monthSchema,
  offerInputSchema,
  offerUpdateSchema,
  OWNER_PLAN_TIERS,
  ownerInvoiceVoidSchema,
  partnerChecklistSchema,
  partnerRecheckSchema,
  PARTNER_STATUSES,
  PAYMENT_EXCEPTION_STATUSES,
  PAYMENT_MODES,
  paymentRefundSchema,
  partnerVerifySchema,
  payoutGenerateSchema,
  reasonSchema,
  rejectSchema,
  SUBSCRIPTION_STATUSES,
  verifyPartnerSchema,
} from '@hostels/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import { clock } from '../lib/clock';
import { parse, parseBody, parseQuery } from '../lib/validate';
import { type AppEnv, requireAuth, staffAllowlist } from '../middleware/auth';
import { adminStats } from '../services/admin-stats';
import { audit, listAudit } from '../services/audit';
import { adminSubscriptions, overdueInvoices } from '../services/subscriptions';
import { escalatedIssues } from '../services/community';
import { adminFlats, approveFlat, dismissFlatReport, flatReportQueue, markFlatVisited, rejectFlat, takeDownFlat } from '../services/flat-review';
import { addFoodPartner, listFoodPartners, updateFoodPartner } from '../services/food';
import { runJobs } from '../services/jobs';
import { decidePartner, reviewListing, setPlatformFee } from '../services/listings';
import { listingChanges, recheckPartner } from '../services/listing-changes';
import { adminHostelDetail, adminHostels, listingQueue } from '../services/listing-review';
import { toAdminHostel } from '../services/mappers';
import { flaggedQueue, hiddenContent, hiddenReviews, keepReview, moderateContent, reportQueue } from '../services/moderation';
import { platformRevenue } from '../services/money';
import { adminMoves } from '../services/moves';
import { generatePayouts, listPayouts, markPayoutPaid } from '../services/payouts';
import { adminApplications, saveChecklist } from '../services/partners';
import { adminOwnerInvoices, adminOwnerPlans, voidOwnerInvoice } from '../services/plans';
import { listPaymentExceptions, markRefunded } from '../services/refunds';
import { adminOffers, createBrand, createOffer, listBrands, setBrandActive, setOfferActive } from '../services/offers';
import { moderateReview } from '../services/residents';
import { resolveRoommateReport, roommateReports } from '../services/roommates';
import { staffStats, withFeeFor } from '../services/staff';

/** A moment to page back from; Postgres can't compare with a year like 0000. */
const instant = z.string().datetime().refine((v) => v.startsWith('20'), 'Use a date from 2000 to 2099');
/** A page of an admin table: at most 200 rows, newest first in each service. */
const pageQuery = {
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
};

/** Filters for the hostel list and the review queue. */
const hostelFilter = z.object({
  status: z.enum(HOSTEL_STATUSES).optional(),
  partnerStatus: z.enum(PARTNER_STATUSES).optional(),
  q: z.string().trim().max(80).optional(),
  recheck: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  ...pageQuery,
});

export const adminRoutes = new Hono<AppEnv>()
  // Admins and staff; staff only reach the routes on their list (services/staff.ts).
  .use('/admin/*', requireAuth('admin', 'staff'), staffAllowlist)
  .get('/admin/stats', async (c) => {
    const user = c.get('user');
    return c.json(user.role === 'staff' ? await staffStats() : await adminStats(user));
  })
  .get('/admin/hostels', async (c) => {
    const rows = await adminHostels(parseQuery(c, hostelFilter));
    return c.json(rows.map((h) => withFeeFor(c.get('user'), h)));
  })
  // The review queue: the same page with each hostel's photos and rooms, in one call.
  .get('/admin/listing-queue', async (c) => {
    const rows = await listingQueue(parseQuery(c, hostelFilter));
    return c.json(rows.map((h) => withFeeFor(c.get('user'), h)));
  })
  .get('/admin/hostels/:id', async (c) => c.json(withFeeFor(c.get('user'), await adminHostelDetail(c.req.param('id')))))
  .post('/admin/hostels/:id/approve', async (c) => {
    const row = await reviewListing(c.req.param('id'), { approve: true });
    await audit(c.get('user').id, 'listing.approve', { type: 'hostel', id: row.id }, `Approved ${row.name}`);
    return c.json(withFeeFor(c.get('user'), row));
  })
  .post('/admin/hostels/:id/reject', async (c) => {
    const { reason } = await parseBody(c, rejectSchema);
    const row = await reviewListing(c.req.param('id'), { approve: false, reason });
    await audit(c.get('user').id, 'listing.reject', { type: 'hostel', id: row.id }, `Rejected ${row.name}: ${reason}`);
    return c.json(withFeeFor(c.get('user'), row));
  })

  // Partner applications: the in-person checklist, then verify or decline.
  .get('/admin/partner-applications', async (c) => {
    const { status } = parseQuery(c, z.object({ status: z.enum(['applied', 'verified', 'rejected']).optional() }));
    return c.json(await adminApplications(status));
  })
  .put('/admin/hostels/:id/partner/checklist', async (c) => {
    const input = await parseBody(c, partnerChecklistSchema);
    const app = await saveChecklist(c.req.param('id'), input);
    await audit(c.get('user').id, 'partner.checklist', { type: 'hostel', id: app.hostelId }, `${app.checklist.length} standards ticked`);
    return c.json(app);
  })
  .post('/admin/hostels/:id/partner/verify', async (c) => {
    const { platformFeePct, checklist, note } = await parseBody(c, partnerVerifySchema);
    const row = await decidePartner(c.req.param('id'), { verify: true, platformFeePct, checklist, note }, c.get('user').id);
    await audit(c.get('user').id, 'partner.verify', { type: 'hostel', id: row.id }, `Verified ${row.name} at ${platformFeePct}% fee`);
    return c.json(row);
  })
  .post('/admin/hostels/:id/partner/reject', async (c) => {
    const { reason } = await parseBody(c, rejectSchema);
    const row = await decidePartner(c.req.param('id'), { verify: false, reason }, c.get('user').id);
    await audit(c.get('user').id, 'partner.reject', { type: 'hostel', id: row.id }, `Declined ${row.name}: ${reason}`);
    return c.json(row);
  })
  // Material edits of live listings (edge case O3), and the in-person check of a partner that moved.
  .get('/admin/listing-changes', async (c) => {
    const filter = parseQuery(
      c,
      z.object({
        recheck: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
        hostelId: z.string().max(64).optional(),
        before: instant.optional(),
        limit: z.coerce.number().int().min(1).max(200).optional(),
      }),
    );
    return c.json(await listingChanges(filter));
  })
  .post('/admin/hostels/:id/partner/recheck', async (c) => {
    const input = await parseBody(c, partnerRecheckSchema);
    const row = await recheckPartner(c.req.param('id'), input, c.get('user').id);
    await audit(c.get('user').id, 'partner.recheck', { type: 'hostel', id: row.id }, `Checked ${row.name} again after it moved: ${input.note}`);
    return c.json(withFeeFor(c.get('user'), toAdminHostel(row)));
  })
  .patch('/admin/hostels/:id/fee', async (c) => {
    const { platformFeePct } = await parseBody(c, verifyPartnerSchema);
    const row = await setPlatformFee(c.req.param('id'), platformFeePct);
    await audit(c.get('user').id, 'partner.fee', { type: 'hostel', id: row.id }, `${row.name} fee set to ${platformFeePct}%`);
    return c.json(row);
  })

  // Food partners.
  .get('/admin/food-partners', async (c) => c.json(await listFoodPartners()))
  .post('/admin/food-partners', async (c) => {
    const row = await addFoodPartner(await parseBody(c, foodPartnerInputSchema));
    await audit(c.get('user').id, 'food_partner.add', { type: 'food_partner', id: row.id }, `Added ${row.name}`);
    return c.json(row, 201);
  })
  .patch('/admin/food-partners/:id', async (c) => {
    const patch = await parseBody(c, foodPartnerUpdateSchema);
    const row = await updateFoodPartner(c.req.param('id'), patch);
    await audit(c.get('user').id, 'food_partner.update', { type: 'food_partner', id: row.id }, `Updated ${row.name}${patch.active === false ? ' (deactivated)' : patch.active ? ' (activated)' : ''}`);
    return c.json(row);
  })

  // Partner offers (PRP-18): a brand is added once its deal is signed. Admin only: commercial terms.
  .get('/admin/brands', async (c) => c.json(await listBrands()))
  .post('/admin/brands', async (c) => {
    const row = await createBrand(c.get('user'), await parseBody(c, brandInputSchema));
    await audit(c.get('user').id, 'brand.add', { type: 'brand', id: row.id }, `Added ${row.name}`);
    return c.json(row, 201);
  })
  .patch('/admin/brands/:id', async (c) => {
    const { active } = await parseBody(c, brandUpdateSchema);
    const row = await setBrandActive(c.req.param('id'), active);
    await audit(c.get('user').id, 'brand.update', { type: 'brand', id: row.id }, `${row.name} switched ${active ? 'on' : 'off'}`);
    return c.json(row);
  })
  .get('/admin/offers', async (c) => c.json(await adminOffers()))
  .post('/admin/offers', async (c) => {
    const row = await createOffer(await parseBody(c, offerInputSchema));
    await audit(c.get('user').id, 'offer.add', { type: 'offer', id: row.id }, `${row.brand.name}: ${row.title}`);
    return c.json(row, 201);
  })
  .patch('/admin/offers/:id', async (c) => {
    const { active } = await parseBody(c, offerUpdateSchema);
    const row = await setOfferActive(c.req.param('id'), active);
    await audit(c.get('user').id, 'offer.update', { type: 'offer', id: row.id }, `${row.brand.name}: ${row.title} switched ${active ? 'on' : 'off'}`);
    return c.json(row);
  })

  // Roommate reports (PRP-16): hiding a profile removes it from everyone's list and closes its reports.
  .get('/admin/roommate-reports', async (c) => c.json(await roommateReports()))
  .post('/admin/roommate-reports/:id/hide', async (c) => {
    await resolveRoommateReport(c.req.param('id'), true);
    await audit(c.get('user').id, 'roommate.hide', { type: 'roommate_report', id: c.req.param('id') }, 'Roommate profile hidden after a report');
    return c.json({ ok: true });
  })
  .post('/admin/roommate-reports/:id/dismiss', async (c) => {
    await resolveRoommateReport(c.req.param('id'), false);
    await audit(c.get('user').id, 'roommate.dismiss', { type: 'roommate_report', id: c.req.param('id') }, 'Roommate report dismissed');
    return c.json({ ok: true });
  })

  // Flats and rooms (PRP-17): reps and admins review listings; only admins see reports and take listings down.
  .get('/admin/flats', async (c) => {
    const { status } = parseQuery(c, z.object({ status: z.enum(FLAT_STATUSES).default('pending') }));
    return c.json(await adminFlats(status));
  })
  .post('/admin/flats/:id/approve', async (c) => {
    const row = await approveFlat(c.req.param('id'));
    await audit(c.get('user').id, 'flat.approve', { type: 'flat', id: row.id }, `Approved ${row.title} (${row.area})`);
    return c.json(row);
  })
  .post('/admin/flats/:id/reject', async (c) => {
    const { reason } = await parseBody(c, rejectSchema);
    const row = await rejectFlat(c.req.param('id'), reason);
    await audit(c.get('user').id, 'flat.reject', { type: 'flat', id: row.id }, `Rejected ${row.title}: ${reason}`);
    return c.json(row);
  })
  .post('/admin/flats/:id/visited', async (c) => {
    const row = await markFlatVisited(c.req.param('id'));
    await audit(c.get('user').id, 'flat.visited', { type: 'flat', id: row.id }, `Visited ${row.title} (${row.area})`);
    return c.json(row);
  })
  .get('/admin/flat-reports', async (c) => c.json(await flatReportQueue()))
  .post('/admin/flat-reports/:id/takedown', async (c) => {
    const row = await takeDownFlat(c.req.param('id'));
    await audit(c.get('user').id, 'flat.takedown', { type: 'flat', id: row.id }, `Taken down after a report: ${row.rejectReason}`);
    return c.json(row);
  })
  .post('/admin/flat-reports/:id/dismiss', async (c) => {
    await dismissFlatReport(c.req.param('id'));
    await audit(c.get('user').id, 'flat.dismiss', { type: 'flat_report', id: c.req.param('id') }, 'Flat report dismissed');
    return c.json({ ok: true });
  })

  // Subscriptions, moves, bills.
  .get('/admin/subscriptions', async (c) => {
    const { status, limit, offset } = parseQuery(c, z.object({ status: z.enum(SUBSCRIPTION_STATUSES).optional(), ...pageQuery }));
    return c.json(await adminSubscriptions(status, { limit, offset }));
  })
  .get('/admin/moves', async (c) => c.json(await adminMoves(parseQuery(c, z.object(pageQuery)))))
  .get('/admin/invoices/overdue', async (c) => c.json(await overdueInvoices()))

  // Owner plans and platform bills.
  .get('/admin/owner-plans', async (c) => {
    const { plan, suspended, q } = parseQuery(
      c,
      z.object({
        plan: z.enum(OWNER_PLAN_TIERS).optional(),
        suspended: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
        q: z.string().trim().max(80).optional(),
      }),
    );
    return c.json(await adminOwnerPlans({ plan, suspended, q }));
  })
  .get('/admin/owner-invoices', async (c) => {
    const { status, mode, overdue, q } = parseQuery(
      c,
      z.object({
        status: z.enum(INVOICE_STATUSES).optional(),
        mode: z.enum(PAYMENT_MODES).optional(),
        overdue: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
        q: z.string().trim().max(80).optional(),
      }),
    );
    return c.json(await adminOwnerInvoices({ status, mode, overdue, q }));
  })
  .post('/admin/owner-invoices/:id/void', async (c) => {
    const { reason } = await parseBody(c, ownerInvoiceVoidSchema);
    const bill = await voidOwnerInvoice(c.req.param('id'));
    await audit(c.get('user').id, 'owner_invoice.void', { type: 'owner_invoice', id: bill.id }, `Waived ₹${bill.amount} (${bill.periodStart}): ${reason}`);
    return c.json(bill);
  })

  // Payments that arrived for bills that could no longer take them: refunds owed.
  .get('/admin/payment-exceptions', async (c) => {
    const { status } = parseQuery(c, z.object({ status: z.enum(PAYMENT_EXCEPTION_STATUSES).optional() }));
    return c.json(await listPaymentExceptions(status));
  })
  .post('/admin/payment-exceptions/:id/refunded', async (c) => {
    const { note } = await parseBody(c, paymentRefundSchema);
    const row = await markRefunded(c.req.param('id'), c.get('user').id, note);
    await audit(c.get('user').id, 'payment.refunded', { type: 'payment_exception', id: row.id }, `Refunded ₹${row.amount} (${row.razorpayPaymentId}): ${note}`);
    return c.json(row);
  })

  // Money received in a month, real money only, with what was left out.
  .get('/admin/revenue', async (c) => {
    const { month } = parseQuery(c, z.object({ month: monthSchema.optional() }));
    return c.json(await platformRevenue(month ?? clock.today().slice(0, 7)));
  })

  // Payouts.
  .get('/admin/payouts', async (c) => {
    const { month } = parseQuery(c, z.object({ month: monthSchema.optional() }));
    return c.json(await listPayouts({ month }));
  })
  .post('/admin/payouts/generate', async (c) => {
    const { month } = await parseBody(c, payoutGenerateSchema);
    const rows = await generatePayouts(month);
    await audit(c.get('user').id, 'payouts.generate', { type: 'month', id: month }, `${rows.length} payouts for ${month}`);
    return c.json(rows);
  })
  .post('/admin/payouts/:id/paid', async (c) => {
    const row = await markPayoutPaid(c.req.param('id'));
    await audit(c.get('user').id, 'payout.paid', { type: 'payout', id: c.req.param('id') }, 'Marked paid');
    return c.json(row);
  })

  // Moderation. Every decision resolves the open flags or reports and is audited with its reason.
  .get('/admin/reviews/flagged', async (c) => c.json(await flaggedQueue()))
  .get('/admin/reviews/hidden', async (c) => c.json(await hiddenReviews()))
  .post('/admin/reviews/:id/keep', async (c) => {
    const { reason } = await parseBody(c, moderationSchema);
    const row = await keepReview(c.req.param('id'));
    await audit(c.get('user').id, 'review.keep', { type: 'review', id: row.id }, `Kept (${row.dismissed} flags dismissed): ${reason}`);
    return c.json(row);
  })
  .post('/admin/reviews/:id/hide', async (c) => {
    const { reason } = await parseBody(c, reasonSchema);
    const row = await moderateReview(c.req.param('id'), true, reason);
    await audit(c.get('user').id, 'review.hide', { type: 'review', id: c.req.param('id') }, `Hidden: ${reason}`);
    return c.json(row);
  })
  .post('/admin/reviews/:id/unhide', async (c) => {
    const row = await moderateReview(c.req.param('id'), false);
    await audit(c.get('user').id, 'review.unhide', { type: 'review', id: c.req.param('id') }, 'Shown again');
    return c.json(row);
  })
  .get('/admin/issues/escalated', async (c) => c.json(await escalatedIssues(c.get('user'))))
  .get('/admin/reports', async (c) => c.json(await reportQueue()))
  .get('/admin/content/hidden', async (c) => c.json(await hiddenContent()))
  .post('/admin/content/:type/:id/:action{hide|unhide|keep}', async (c) => {
    const type = parse(contentTargetSchema, c.req.param('type'));
    const action = c.req.param('action') as 'hide' | 'unhide' | 'keep';
    // Hiding and keeping say why; showing again is the undo.
    const { reason } = action === 'unhide' ? { reason: '' } : await parseBody(c, moderationSchema);
    const row = await moderateContent({ type, id: c.req.param('id') }, action);
    const what = type === 'post' ? 'Post' : 'Comment';
    const summary = action === 'hide' ? `${what} hidden: ${reason}` : action === 'keep' ? `${what} kept (${row.resolved} reports dismissed): ${reason}` : `${what} shown again`;
    await audit(c.get('user').id, `content.${action}`, { type, id: c.req.param('id') }, summary);
    return c.json(row);
  })

  // Runs the background jobs now (handy in dev and for the admin "run jobs" button).
  .post('/admin/jobs/run', async (c) => {
    const result = await runJobs();
    const changed = Object.entries(result).filter(([, n]) => n > 0);
    await audit(c.get('user').id, 'jobs.run', { type: 'jobs', id: 'all' }, changed.length ? changed.map(([k, n]) => `${k}=${n}`).join(' ') : 'Nothing to do');
    return c.json(result);
  })

  // Audit log of admin actions.
  .get('/admin/audit', async (c) => {
    const filter = parseQuery(
      c,
      z.object({
        action: z.enum(AUDIT_ACTIONS).optional(),
        targetId: z.string().max(64).optional(),
        q: z.string().trim().max(80).optional(),
        before: instant.optional(),
        limit: z.coerce.number().int().min(1).max(200).optional(),
      }),
    );
    return c.json(await listAudit(filter));
  });
