import { z } from 'zod';
import { passwordProblem, PASSWORD_MAX_LENGTH } from './passwords';
import { DIETS, MEAL_PLANS, MEALS } from './pricing';
import { hasVisibleText, textLength } from './resident';
import { SEARCH_TEXT_MAX, visitDateProblem } from './seeker';
import { type ISODate, istDate, isValidDate, isValidMonth } from './time';
import {
  GENDER_TYPES,
  ISSUE_CATEGORIES,
  ISSUE_STATUSES,
  OWNER_PLAN_TIERS,
  POST_KINDS,
  RENT_METHODS,
  SHARING_TYPES,
  VISIT_NOTE_MAX,
  VISIT_OUTCOMES,
  VISIT_STATUSES,
} from './types';

/** Indian mobile number: 10 digits starting 6–9. Accepts an optional +91 / 91 / 0 prefix and spaces. */
export const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, '').replace(/^(\+91|91|0)(?=\d{10}$)/, ''))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number'));

export const otpSchema = z.string().trim().regex(/^\d{6}$/, 'OTP is 6 digits');

export const requestOtpSchema = z.object({ phone: phoneSchema });

/** Length only; the full policy (blocklist, phone) runs in `registerSchema` / `changePasswordSchema`. */
const rawPassword = z.string().max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters.`);

export const registerSchema = z
  .object({
    phone: phoneSchema,
    password: rawPassword,
    name: z.string().trim().min(1, 'Tell us your name').max(80),
    role: z.enum(['tenant', 'owner']).optional(),
  })
  .superRefine((v, ctx) => {
    const problem = passwordProblem(v.password, v.phone);
    if (problem) ctx.addIssue({ code: 'custom', path: ['password'], message: problem });
  });
export type RegisterInput = z.input<typeof registerSchema>;

export const loginSchema = z.object({ phone: phoneSchema, password: rawPassword.min(1, 'Enter your password') });
export type LoginInput = z.input<typeof loginSchema>;

export const demoLoginSchema = z.object({ phone: phoneSchema });
export type DemoLoginInput = z.input<typeof demoLoginSchema>;

export const changePasswordSchema = z.object({
  currentPassword: rawPassword.optional(),
  newPassword: rawPassword,
  /** The code sent to the phone, when the account has no password yet. */
  otp: z.string().trim().max(10).optional(),
});
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;
/** Deleting an account (DPDP Act 2023): typed confirmation, and the password, or a fresh code when there is none. */
export const deleteAccountSchema = z.object({ confirm: z.string().max(20), password: rawPassword.optional(), otp: z.string().trim().max(10).optional() });
export type DeleteAccountInput = z.input<typeof deleteAccountSchema>;
export type RequestOtpInput = z.input<typeof requestOtpSchema>;

export const verifyOtpSchema = z.object({
  phone: phoneSchema,
  otp: otpSchema,
  /** Only used when the phone signs up for the first time. Admin is never self-assigned. */
  role: z.enum(['tenant', 'owner']).optional(),
  name: z.string().trim().max(80).optional(),
});
export type VerifyOtpInput = z.input<typeof verifyOtpSchema>;

export const updateMeSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    email: z.string().trim().email().max(200).nullable(),
    emailReminders: z.boolean(),
    smsReminders: z.boolean(),
  })
  .partial();
export type UpdateMeInput = z.input<typeof updateMeSchema>;

/** The code mailed to the account's address, to prove it. */
export const verifyEmailSchema = z.object({ code: otpSchema });
export type VerifyEmailInput = z.input<typeof verifyEmailSchema>;

export const handoffRedeemSchema = z.object({ code: z.string().trim().min(16).max(128) });

// ---------------------------------------------------------------------------
// Listings

const isoDate = z.string().refine(isValidDate, 'Use a YYYY-MM-DD date');
const rupees = z.coerce.number<number>().int().min(0).max(1_000_000);
const shortText = (max: number) => z.string().trim().max(max);
const stringList = z.array(z.string().trim().min(1).max(80)).max(30);
/** Links must be plain web URLs; `javascript:` and `data:` links are refused. */
const webUrl = z.string().trim().max(500).url().refine((v) => /^https?:\/\//i.test(v), 'Use an http or https link');
/**
 * A photo is always one the caller uploaded through `POST /uploads`, sent as the `upload` receipt it returned.
 * Outside links aren't accepted: they would skip the upload checks and metadata stripping.
 */
const uploadReceipt = z
  .string()
  .trim()
  .regex(/^[a-z]{3}_[a-z0-9]{16}\.(jpg|png|webp)\.[0-9a-f]{32}$/, 'Upload the photo, then attach it');

// An update takes these without their defaults: Zod 4 fills in a default even where the field may be left out, which
// would clear everything the caller didn't send.
const hostelFields = z.object({
  name: z.string().trim().min(3).max(80),
  description: shortText(2000),
  city: shortText(60),
  area: z.string().trim().min(2).max(60),
  address: shortText(300),
  lat: z.coerce.number<number>().min(-90).max(90),
  lng: z.coerce.number<number>().min(-180).max(180),
  genderType: z.enum(GENDER_TYPES),
  amenities: stringList,
  rules: stringList,
  contactPhone: phoneSchema,
  whatsappPhone: phoneSchema.nullable().optional(),
  foodAvailable: z.boolean(),
});
export const hostelInputSchema = hostelFields.extend({
  description: hostelFields.shape.description.default(''),
  city: hostelFields.shape.city.default('Hyderabad'),
  address: hostelFields.shape.address.default(''),
  amenities: hostelFields.shape.amenities.default([]),
  rules: hostelFields.shape.rules.default([]),
  foodAvailable: hostelFields.shape.foodAvailable.default(false),
});
export type HostelInput = z.input<typeof hostelInputSchema>;
export const hostelUpdateSchema = hostelFields.partial();
export type HostelUpdateInput = z.input<typeof hostelUpdateSchema>;

const roomFields = {
  sharing: z.enum(SHARING_TYPES),
  monthlyRent: rupees,
  advanceAmount: rupees,
  totalBeds: z.coerce.number<number>().int().min(1).max(500),
  bedsAvailable: z.coerce.number<number>().int().min(0).max(500),
};
export const roomTypeInputSchema = z
  .object({ ...roomFields, advanceAmount: rupees.default(0) })
  .refine((r) => r.bedsAvailable <= r.totalBeds, { message: 'Beds free cannot exceed total beds', path: ['bedsAvailable'] });
export type RoomTypeInput = z.input<typeof roomTypeInputSchema>;
/**
 * `totalBedsWas` and `bedsAvailableWas` are the counts the owner's form showed. The API applies the difference
 * to the current counts, so a bed taken by a subscription while the form was open isn't given back.
 */
export const roomTypeUpdateSchema = z
  .object(roomFields)
  .partial()
  .extend({
    totalBedsWas: z.coerce.number<number>().int().min(0).max(500).optional(),
    bedsAvailableWas: z.coerce.number<number>().int().min(0).max(500).optional(),
    /** One id per opened form, so a repeated request applies its bed change only once. */
    saveId: z.string().trim().min(8).max(64).optional(),
  });
export type RoomTypeUpdateInput = z.input<typeof roomTypeUpdateSchema>;

export const photoInputSchema = z.object({ photo: uploadReceipt });
export const photoOrderSchema = z.object({ photoIds: z.array(z.string()).min(1).max(30) });

const boolParam = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1')
  .optional();

export const SEARCH_SORTS = ['recommended', 'rent_asc', 'rent_desc', 'distance', 'rating'] as const;
export const searchSchema = z.object({
  q: z.string().trim().max(SEARCH_TEXT_MAX, `Search text can be at most ${SEARCH_TEXT_MAX} characters`).optional(),
  area: shortText(60).optional(),
  minRent: rupees.optional(),
  maxRent: rupees.optional(),
  sharing: z.enum(SHARING_TYPES).optional(),
  gender: z.enum(GENDER_TYPES).optional(),
  food: boolParam,
  verified: boolParam,
  minRating: z.coerce.number<number>().min(1).max(5).optional(),
  lat: z.coerce.number<number>().min(-90).max(90).optional(),
  lng: z.coerce.number<number>().min(-180).max(180).optional(),
  radiusKm: z.coerce.number<number>().min(0.5).max(50).optional(),
  sort: z.enum(SEARCH_SORTS).default('recommended'),
  page: z.coerce.number<number>().int().min(1).max(100).default(1),
  limit: z.coerce.number<number>().int().min(1).max(50).default(20),
});
export type SearchInput = z.input<typeof searchSchema>;

/** A visit is for today up to `VISIT_MAX_DAYS_AHEAD` days ahead. The API passes its own clock; forms use today in IST. */
export function visitRequestSchemaOn(today: () => ISODate) {
  return z.object({
    preferredDate: z.string().superRefine((date, ctx) => {
      const problem = visitDateProblem(date, today());
      if (problem) ctx.addIssue({ code: 'custom', message: problem });
    }),
    message: shortText(500).default(''),
  });
}
export const visitRequestSchema = visitRequestSchemaOn(() => istDate());
export type VisitRequestInput = z.input<typeof visitRequestSchema>;
/** Moving an enquiry on; `outcome` is only read when closing it. */
export const visitStatusSchema = z.object({ status: z.enum(VISIT_STATUSES), outcome: z.enum(VISIT_OUTCOMES).optional() });
/** The owner's note and call-back date on an enquiry; the date runs from today to 90 days ahead, or none. */
export function visitFollowUpSchemaOn(today: () => ISODate) {
  return z.object({
    note: z.string().trim().max(VISIT_NOTE_MAX, `Keep the note under ${VISIT_NOTE_MAX.toLocaleString('en-IN')} characters`).default(''),
    followUpOn: z
      .string()
      .nullable()
      .default(null)
      .superRefine((date, ctx) => {
        const problem = date === null ? null : visitDateProblem(date, today());
        if (problem) ctx.addIssue({ code: 'custom', message: problem });
      }),
  });
}
export type VisitFollowUpInput = z.input<ReturnType<typeof visitFollowUpSchemaOn>>;

export const rejectSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export const verifyPartnerSchema = z.object({ platformFeePct: z.coerce.number<number>().min(0).max(50).default(10) });
const foodPartnerFields = z.object({
  name: z.string().trim().min(2).max(80),
  cuisine: shortText(80),
  logoUrl: webUrl.nullable().optional(),
  active: z.boolean(),
});
export const foodPartnerInputSchema = foodPartnerFields.extend({
  cuisine: foodPartnerFields.shape.cuisine.default(''),
  active: foodPartnerFields.shape.active.default(true),
});
export const foodPartnerUpdateSchema = foodPartnerFields.partial();

// ---------------------------------------------------------------------------
// Subscriptions, food and moves

export const subscribeSchema = z.object({
  roomTypeId: z.string().min(1),
  mealPlan: z.enum(MEAL_PLANS),
  diet: z.enum(DIETS).default('veg'),
});
export type SubscribeInput = z.input<typeof subscribeSchema>;

export const verifyPaymentSchema = z.object({
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
});
export type VerifyPaymentInput = z.input<typeof verifyPaymentSchema>;

export const menuWeekInputSchema = z.object({
  theme: shortText(80).default(''),
  items: z
    .array(
      z.object({
        date: isoDate,
        meal: z.enum(MEALS),
        vegDish: z.string().trim().min(1).max(120),
        nonVegDish: shortText(120).nullable().optional(),
        foodPartnerId: z.string().nullable().optional(),
      }),
    )
    .max(21),
});
export type MenuWeekInput = z.input<typeof menuWeekInputSchema>;

export const skipSchema = z.object({ date: isoDate, meal: z.enum(MEALS) });
export type SkipInput = z.input<typeof skipSchema>;

export const moveSchema = z.object({ toRoomTypeId: z.string().min(1), moveDate: isoDate });
/** Change the food plan or diet from the next bill. */
export const foodPlanChangeSchema = z.object({ mealPlan: z.enum(MEAL_PLANS), diet: z.enum(DIETS) });
export type FoodPlanChangeInput = z.input<typeof foodPlanChangeSchema>;
export type MoveInput = z.input<typeof moveSchema>;

export const monthSchema = z.string().refine(isValidMonth, 'Use YYYY-MM');
export const payoutGenerateSchema = z.object({ month: monthSchema });

// ---------------------------------------------------------------------------
// Residents, reviews, issues, community, owner plans

/**
 * Text residents write, counted in characters as people count them (an emoji is one, see `textLength`), trimmed,
 * and refused when there is nothing visible in it.
 */
export const TEXT_LIMITS = { post: 1000, comment: 500, issueTitle: 120, issueDetails: 2000, issueUpdate: 1000, review: 2000 } as const;
const fmt = (n: number) => n.toLocaleString('en-IN');
const residentText = (opts: { min?: number; max: number; what: string }) => {
  const min = opts.min ?? 1;
  return z
    .string()
    .trim()
    .superRefine((v, ctx) => {
      const n = textLength(v);
      if (min > 0 && !hasVisibleText(v)) ctx.addIssue({ code: 'custom', message: `Write the ${opts.what} first` });
      else if (n < min) ctx.addIssue({ code: 'custom', message: `Write at least ${min} characters` });
      else if (n > opts.max) ctx.addIssue({ code: 'custom', message: `Keep the ${opts.what} to ${fmt(opts.max)} characters (it has ${fmt(n)})` });
    });
};

const rating = z.coerce.number<number>().int().min(1).max(5);
export const reviewInputSchema = z.object({
  rating,
  cleanliness: rating,
  food: rating.nullable().optional(),
  safety: rating,
  responsiveness: rating,
  body: residentText({ min: 20, max: TEXT_LIMITS.review, what: 'review' }),
});
export type ReviewInput = z.input<typeof reviewInputSchema>;
export const reasonSchema = z.object({ reason: z.string().trim().min(3).max(300) });
export const ownerReplySchema = z.object({ reply: z.string().trim().min(2).max(1000) });

export const issueInputSchema = z.object({
  category: z.enum(ISSUE_CATEGORIES),
  title: residentText({ min: 4, max: TEXT_LIMITS.issueTitle, what: 'title' }),
  description: residentText({ min: 0, max: TEXT_LIMITS.issueDetails, what: 'details' }).default(''),
  photo: uploadReceipt.nullable().optional(),
});
export type IssueInput = z.input<typeof issueInputSchema>;
export const issueUpdateSchema = z
  .object({
    status: z.enum(ISSUE_STATUSES).optional(),
    message: residentText({ min: 0, max: TEXT_LIMITS.issueUpdate, what: 'comment' }).optional(),
    /** The status the caller's page showed. A status change only applies if the issue is still there. */
    from: z.enum(ISSUE_STATUSES).optional(),
  })
  .refine((v) => v.status || v.message, 'Write a comment or pick a status');
export type IssueUpdateInput = z.input<typeof issueUpdateSchema>;

export const postInputSchema = z.object({
  kind: z.enum(POST_KINDS).default('general'),
  body: residentText({ max: TEXT_LIMITS.post, what: 'post' }),
  photo: uploadReceipt.nullable().optional(),
});
export type PostInput = z.input<typeof postInputSchema>;
export const commentInputSchema = z.object({ body: residentText({ max: TEXT_LIMITS.comment, what: 'reply' }) });

export const ownerPlanChangeSchema = z.object({ plan: z.enum(OWNER_PLAN_TIERS) });
export const residentInputSchema = z.object({
  phone: phoneSchema,
  name: shortText(80).default(''),
  roomTypeId: z.string().nullable().optional(),
  monthlyRent: rupees,
  startDate: isoDate,
});
export type ResidentInput = z.input<typeof residentInputSchema>;
export const endResidencySchema = z.object({ endDate: isoDate });
export const rentRecordSchema = z.object({
  month: monthSchema,
  amountDue: rupees.optional(),
  amountPaid: rupees,
  paidOn: isoDate.nullable().optional(),
  method: z.enum(RENT_METHODS).nullable().optional(),
  note: shortText(300).default(''),
});
export type RentRecordInput = z.input<typeof rentRecordSchema>;
export const directorySchema = z.object({ directoryOptIn: z.boolean() });
