import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import {
  DELIVERY_SPEEDS,
  DIETS,
  EXPENSE_CATEGORIES,
  EXPENSE_MERCHANTS,
  GENDER_TYPES,
  GROUP_ORDER_STATUSES,
  HOUSEHOLD_KINDS,
  LEDGER_BUCKETS,
  MEMBER_STATUSES,
  OFFER_AUDIENCES,
  FOOD_HABITS,
  FLAT_KINDS,
  FLAT_LAYOUTS,
  FLAT_REQUEST_STATUSES,
  FLAT_STATUSES,
  FLAT_SUITS,
  FURNISHING,
  ROOM_FOR,
  ROOM_TYPES,
  OCCUPATIONS,
  PERSON_GENDERS,
  SLEEP_HABITS,
  SMOKING_HABITS,
  HOSTEL_STATUSES,
  INVOICE_STATUSES,
  ISSUE_CATEGORIES,
  ISSUE_STATUSES,
  MEAL_PLANS,
  MEALS,
  MOVE_STATUSES,
  FOOD_CHANGE_STATUSES,
  OWNER_PLAN_TIERS,
  PARTNER_STATUSES,
  PAYMENT_EXCEPTION_REASONS,
  PAYMENT_EXCEPTION_STATUSES,
  PAYMENT_MODES,
  PAYOUT_STATUSES,
  POST_KINDS,
  RENT_METHODS,
  RESIDENCY_SOURCES,
  RESIDENCY_STATUSES,
  ROLES,
  SHARING_TYPES,
  SUBSCRIPTION_STATUSES,
  HOSTEL_EXPENSE_CATEGORIES,
  HOSTEL_TEAM_ROLES,
  INVITE_KINDS,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_KINDS,
  NOTIFICATION_STATUSES,
  VISIT_OUTCOMES,
  VISIT_STATUSES,
} from '@hostels/shared';

export const roleEnum = pgEnum('role', ROLES);
export const sharingEnum = pgEnum('sharing', SHARING_TYPES);
export const genderTypeEnum = pgEnum('gender_type', GENDER_TYPES);
export const hostelStatusEnum = pgEnum('hostel_status', HOSTEL_STATUSES);
export const partnerStatusEnum = pgEnum('partner_status', PARTNER_STATUSES);
export const visitStatusEnum = pgEnum('visit_status', VISIT_STATUSES);
export const visitOutcomeEnum = pgEnum('visit_outcome', VISIT_OUTCOMES);
export const mealEnum = pgEnum('meal', MEALS);
export const mealPlanEnum = pgEnum('meal_plan', MEAL_PLANS);
export const dietEnum = pgEnum('diet', DIETS);
export const subscriptionStatusEnum = pgEnum('subscription_status', SUBSCRIPTION_STATUSES);
export const invoiceStatusEnum = pgEnum('invoice_status', INVOICE_STATUSES);
export const moveStatusEnum = pgEnum('move_status', MOVE_STATUSES);
export const foodChangeStatusEnum = pgEnum('food_change_status', FOOD_CHANGE_STATUSES);
export const payoutStatusEnum = pgEnum('payout_status', PAYOUT_STATUSES);
export const paymentModeEnum = pgEnum('payment_mode', PAYMENT_MODES);
export const paymentExceptionReasonEnum = pgEnum('payment_exception_reason', PAYMENT_EXCEPTION_REASONS);
export const paymentExceptionStatusEnum = pgEnum('payment_exception_status', PAYMENT_EXCEPTION_STATUSES);

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const day = (name: string) => date(name, { mode: 'string' });

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  phone: text('phone').notNull().unique(),
  name: text('name').notNull().default(''),
  email: text('email'),
  role: roleEnum('role').notNull().default('tenant'),
  createdAt: createdAt(),
  /** Seeded demo person. Never allowed to sign in on a production standard instance. */
  isDemo: boolean('is_demo').notNull().default(false),
  /** Set when an OTP to this phone was verified. Invites and ADMIN_PHONES apply only once set. */
  phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true }),
  /**
   * Set when the person entered the code mailed to `email` (services/email-proof.ts); cleared whenever `email` changes.
   * Notification mail goes only to a proved address. Accounts from before this column start unproved.
   */
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  /** argon2id (PHC string) from Bun.password; null for OTP-only accounts. */
  passwordHash: text('password_hash'),
  /** Set when the person deleted their account (DPDP Act 2023): name, phone and email are already erased. */
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  /**
   * Set when admin was granted on the server (`admin:grant`, demo seed). Such admins keep the role;
   * any other admin holds it only while their phone is in ADMIN_PHONES.
   */
  adminGrantedAt: timestamp('admin_granted_at', { withTimezone: true }),
  /** Bill reminders outside the app, per channel. Notices that change what they pay are sent regardless. */
  emailReminders: boolean('email_reminders').notNull().default(true),
  smsReminders: boolean('sms_reminders').notNull().default(true),
});

/** Failed password logins per phone (known or not), so lockouts don't reveal which phones have accounts. */
export const loginThrottle = pgTable('login_throttle', {
  phone: text('phone').primaryKey(),
  failures: integer('failures').notNull().default(0),
  windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
});

export const otpCodes = pgTable('otp_codes', {
  phone: text('phone').primaryKey(),
  codeHash: text('code_hash').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  attempts: integer('attempts').notNull().default(0),
  /** Rolling one-hour send limit. */
  sendWindowStart: timestamp('send_window_start', { withTimezone: true }).notNull(),
  sendCount: integer('send_count').notNull().default(1),
});

/**
 * The one live code that proves a person's email address (services/email-proof.ts), like `otp_codes` for phones: hashed,
 * expiring, a few tries per code and a few sends an hour. `email` is the address it was mailed to, so it can prove
 * nothing else; `send_id` names the outbox message that carries it, so an older message still queued is not sent.
 */
export const emailCodes = pgTable('email_codes', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  codeHash: text('code_hash').notNull(),
  sendId: text('send_id').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  attempts: integer('attempts').notNull().default(0),
  /** Rolling one-hour send limit. */
  sendWindowStart: timestamp('send_window_start', { withTimezone: true }).notNull(),
  sendCount: integer('send_count').notNull().default(1),
});

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 of the bearer token; the raw token is only ever held by the client. */
    tokenHash: text('token_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

/** One-time codes that let the app open a signed-in page on the website (paying a bill). */
export const loginHandoffs = pgTable('login_handoffs', {
  codeHash: text('code_hash').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
});

/** Request counts per hashed subject, shared by every API instance so limits hold across all of them. */
export const rateLimitWindows = pgTable(
  'rate_limit_windows',
  {
    key: text('key').primaryKey(),
    count: integer('count').notNull(),
    resetAt: timestamp('reset_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('rate_limit_windows_reset_idx').on(t.resetAt)],
);

export const hostels = pgTable(
  'hostels',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    city: text('city').notNull().default('Hyderabad'),
    area: text('area').notNull(),
    address: text('address').notNull().default(''),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    genderType: genderTypeEnum('gender_type').notNull(),
    amenities: jsonb('amenities').$type<string[]>().notNull().default([]),
    rules: jsonb('rules').$type<string[]>().notNull().default([]),
    contactPhone: text('contact_phone').notNull(),
    whatsappPhone: text('whatsapp_phone'),
    foodAvailable: boolean('food_available').notNull().default(false),
    status: hostelStatusEnum('status').notNull().default('draft'),
    partnerStatus: partnerStatusEnum('partner_status').notNull().default('none'),
    platformFeePct: doublePrecision('platform_fee_pct').notNull().default(10),
    rejectionReason: text('rejection_reason'),
    /**
     * Set when a verified partner moves its address or map pin: the in-person check was made somewhere else. The
     * badge stays (editing keeps a listing live) and admins see the flag until someone checks the place again.
     */
    partnerRecheckSince: timestamp('partner_recheck_since', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('hostels_owner_idx').on(t.ownerId),
    index('hostels_status_area_idx').on(t.status, t.area),
    index('hostels_live_area_idx').on(sql`lower(${t.area})`).where(sql`${t.status} = 'live'`),
    check('hostels_fee_pct_range', sql`${t.platformFeePct} >= 0 and ${t.platformFeePct} <= 100`),
  ],
);

/** Every change of a room's rent, so a resident with a plan is charged a rise only after its notice (services/plan-rent.ts). */
export const rentChanges = pgTable(
  'rent_changes',
  {
    id: text('id').primaryKey(),
    roomTypeId: text('room_type_id')
      .notNull()
      .references(() => roomTypes.id, { onDelete: 'cascade' }),
    rentBefore: integer('rent_before').notNull(),
    rentAfter: integer('rent_after').notNull(),
    /** The day (IST) the notice of a rise starts. */
    changedOn: day('changed_on').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('rent_changes_room_idx').on(t.roomTypeId, t.createdAt)],
);

export const hostelPhotos = pgTable(
  'hostel_photos',
  {
    id: text('id').primaryKey(),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('hostel_photos_hostel_idx').on(t.hostelId)],
);

export const roomTypes = pgTable(
  'room_types',
  {
    id: text('id').primaryKey(),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    sharing: sharingEnum('sharing').notNull(),
    monthlyRent: integer('monthly_rent').notNull(),
    advanceAmount: integer('advance_amount').notNull().default(0),
    totalBeds: integer('total_beds').notNull(),
    bedsAvailable: integer('beds_available').notNull(),
    /** When the bed counts last changed: an owner edit, or a bed taken or freed by a subscription. Null for rows from before this was recorded. */
    bedsUpdatedAt: timestamp('beds_updated_at', { withTimezone: true }),
    /** The id of the last owner save applied to the bed counts, so a repeated request is not applied twice. */
    lastSaveId: text('last_save_id'),
  },
  (t) => [
    index('room_types_hostel_idx').on(t.hostelId),
    check('room_types_beds_range', sql`${t.bedsAvailable} >= 0 and ${t.bedsAvailable} <= ${t.totalBeds}`),
    check('room_types_amounts_nonneg', sql`${t.monthlyRent} >= 0 and ${t.advanceAmount} >= 0`),
  ],
);

export const visitRequests = pgTable(
  'visit_requests',
  {
    id: text('id').primaryKey(),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    preferredDate: day('preferred_date').notNull(),
    message: text('message').notNull().default(''),
    status: visitStatusEnum('status').notNull().default('new'),
    // PRP-19: the owner's own record of the enquiry. Never shown to the seeker in the app.
    ownerNote: text('owner_note').notNull().default(''),
    followUpOn: day('follow_up_on'),
    outcome: visitOutcomeEnum('outcome'),
    createdAt: createdAt(),
  },
  (t) => [
    index('visit_requests_hostel_idx').on(t.hostelId),
    index('visit_requests_user_idx').on(t.userId),
    index('visit_requests_due_idx').on(t.hostelId, t.followUpOn).where(sql`${t.followUpOn} is not null and ${t.status} <> 'closed'`),
    // One waiting request per person per hostel, even when the form is sent twice at once.
    uniqueIndex('visit_requests_one_open').on(t.hostelId, t.userId).where(sql`${t.status} = 'new'`),
  ],
);

export const foodPartners = pgTable(
  'food_partners',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    cuisine: text('cuisine').notNull().default(''),
    logoUrl: text('logo_url'),
    active: boolean('active').notNull().default(true),
  },
  // One partner per name, whatever its case or surrounding spaces, so a repeated request cannot add it twice.
  (t) => [uniqueIndex('food_partners_name_unique').on(sql`lower(btrim(${t.name}))`)],
);

export const menuWeeks = pgTable(
  'menu_weeks',
  {
    id: text('id').primaryKey(),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    weekStart: day('week_start').notNull(),
    theme: text('theme').notNull().default(''),
  },
  (t) => [unique('menu_weeks_hostel_week').on(t.hostelId, t.weekStart)],
);

export const menuItems = pgTable(
  'menu_items',
  {
    id: text('id').primaryKey(),
    menuWeekId: text('menu_week_id')
      .notNull()
      .references(() => menuWeeks.id, { onDelete: 'cascade' }),
    date: day('date').notNull(),
    meal: mealEnum('meal').notNull(),
    vegDish: text('veg_dish').notNull(),
    nonVegDish: text('non_veg_dish'),
    foodPartnerId: text('food_partner_id').references(() => foodPartners.id),
  },
  (t) => [unique('menu_items_week_date_meal').on(t.menuWeekId, t.date, t.meal)],
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id),
    roomTypeId: text('room_type_id')
      .notNull()
      .references(() => roomTypes.id),
    mealPlan: mealPlanEnum('meal_plan').notNull(),
    diet: dietEnum('diet').notNull(),
    status: subscriptionStatusEnum('status').notNull().default('pending'),
    startDate: day('start_date').notNull(),
    cancelAt: day('cancel_at'),
    /** `unpaid` when the hostel ended the plan for unpaid bills; empty when the resident cancelled it themselves. */
    endReason: text('end_reason', { enum: ['unpaid'] }),
    createdAt: createdAt(),
  },
  (t) => [
    index('subscriptions_hostel_idx').on(t.hostelId),
    // A tenant has at most one open subscription.
    uniqueIndex('subscriptions_one_open_per_user')
      .on(t.userId)
      .where(sql`${t.status} in ('pending', 'active')`),
  ],
);

export const invoices = pgTable(
  'invoices',
  {
    id: text('id').primaryKey(),
    subscriptionId: text('subscription_id')
      .notNull()
      .references(() => subscriptions.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id),
    periodStart: day('period_start').notNull(),
    periodEnd: day('period_end').notNull(),
    rentAmount: integer('rent_amount').notNull(),
    foodAmount: integer('food_amount').notNull(),
    creditAmount: integer('credit_amount').notNull().default(0),
    totalAmount: integer('total_amount').notNull(),
    status: invoiceStatusEnum('status').notNull().default('due'),
    dueDate: day('due_date').notNull(),
    razorpayOrderId: text('razorpay_order_id').unique(),
    razorpayPaymentId: text('razorpay_payment_id'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    /** How the bill was paid; set exactly when it is paid. Money figures count only real money (`razorpay_live`). */
    paymentMode: paymentModeEnum('payment_mode'),
    /** The commission rate in force when this bill was paid, frozen so a later renegotiation
     *  cannot restate a month the owner has already earned. Null on bills paid before it existed. */
    platformFeePct: doublePrecision('platform_fee_pct'),
    createdAt: createdAt(),
  },
  (t) => [
    index('invoices_user_idx').on(t.userId),
    index('invoices_hostel_paid_idx').on(t.hostelId, t.paidAt),
    // Voided bills are regenerated for the same period, so uniqueness ignores them.
    uniqueIndex('invoices_subscription_period')
      .on(t.subscriptionId, t.periodStart)
      .where(sql`${t.status} <> 'void'`),
    // A paid bill always says how it was paid, and only a paid bill does (tenant bills are never waived).
    check(
      'invoices_payment_mode_status',
      sql`(${t.status} = 'paid' and ${t.paymentMode} is not null and ${t.paymentMode} <> 'waived') or (${t.status} <> 'paid' and ${t.paymentMode} is null)`,
    ),
  ],
);

export const mealSkips = pgTable(
  'meal_skips',
  {
    id: text('id').primaryKey(),
    subscriptionId: text('subscription_id')
      .notNull()
      .references(() => subscriptions.id),
    date: day('date').notNull(),
    meal: mealEnum('meal').notNull(),
    creditAmount: integer('credit_amount').notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique('meal_skips_sub_date_meal').on(t.subscriptionId, t.date, t.meal)],
);

export const moveRequests = pgTable(
  'move_requests',
  {
    id: text('id').primaryKey(),
    subscriptionId: text('subscription_id')
      .notNull()
      .references(() => subscriptions.id),
    fromHostelId: text('from_hostel_id')
      .notNull()
      .references(() => hostels.id),
    fromRoomTypeId: text('from_room_type_id')
      .notNull()
      .references(() => roomTypes.id),
    toHostelId: text('to_hostel_id')
      .notNull()
      .references(() => hostels.id),
    toRoomTypeId: text('to_room_type_id')
      .notNull()
      .references(() => roomTypes.id),
    moveDate: day('move_date').notNull(),
    status: moveStatusEnum('status').notNull().default('scheduled'),
    /** Why we cancelled the move for the tenant (the destination stopped taking residents); null otherwise. */
    cancelReason: text('cancel_reason'),
    createdAt: createdAt(),
  },
  (t) => [
    index('move_requests_subscription_idx').on(t.subscriptionId),
    uniqueIndex('move_requests_one_scheduled')
      .on(t.subscriptionId)
      .where(sql`${t.status} = 'scheduled'`),
  ],
);

export const payouts = pgTable(
  'payouts',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id),
    periodMonth: text('period_month').notNull(),
    grossAmount: integer('gross_amount').notNull(),
    platformFee: integer('platform_fee').notNull(),
    netAmount: integer('net_amount').notNull(),
    status: payoutStatusEnum('status').notNull().default('pending'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [unique('payouts_hostel_month').on(t.hostelId, t.periodMonth)],
);

// ---------------------------------------------------------------------------
// Personas addendum: residencies, reviews, issues, community, owner plans.

/** A food plan or diet change from the next unpaid bill (product gap 1a). Applied to the subscription by the daily job. */
export const foodPlanChanges = pgTable(
  'food_plan_changes',
  {
    id: text('id').primaryKey(),
    subscriptionId: text('subscription_id')
      .notNull()
      .references(() => subscriptions.id),
    mealPlan: mealPlanEnum('meal_plan').notNull(),
    diet: dietEnum('diet').notNull(),
    effectiveFrom: day('effective_from').notNull(),
    status: foodChangeStatusEnum('status').notNull().default('scheduled'),
    createdAt: createdAt(),
  },
  (t) => [
    index('food_plan_changes_subscription_idx').on(t.subscriptionId),
    uniqueIndex('food_plan_changes_one_scheduled')
      .on(t.subscriptionId)
      .where(sql`${t.status} = 'scheduled'`),
  ],
);

export const residencySourceEnum = pgEnum('residency_source', RESIDENCY_SOURCES);
export const residencyStatusEnum = pgEnum('residency_status', RESIDENCY_STATUSES);
export const issueCategoryEnum = pgEnum('issue_category', ISSUE_CATEGORIES);
export const issueStatusEnum = pgEnum('issue_status', ISSUE_STATUSES);
export const postKindEnum = pgEnum('post_kind', POST_KINDS);
export const ownerPlanTierEnum = pgEnum('owner_plan_tier', OWNER_PLAN_TIERS);
export const rentMethodEnum = pgEnum('rent_method', RENT_METHODS);
export const reportTargetEnum = pgEnum('report_target', ['post', 'comment']);

export const residencies = pgTable(
  'residencies',
  {
    id: text('id').primaryKey(),
    /** Null until an owner-invited phone signs in. */
    userId: text('user_id').references(() => users.id),
    phone: text('phone').notNull(),
    name: text('name').notNull().default(''),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    roomTypeId: text('room_type_id').references(() => roomTypes.id, { onDelete: 'set null' }),
    source: residencySourceEnum('source').notNull(),
    subscriptionId: text('subscription_id').references(() => subscriptions.id),
    monthlyRent: integer('monthly_rent'),
    startDate: day('start_date').notNull(),
    endDate: day('end_date'),
    status: residencyStatusEnum('status').notNull(),
    directoryOptIn: boolean('directory_opt_in').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index('residencies_hostel_idx').on(t.hostelId, t.status),
    index('residencies_user_idx').on(t.userId),
    index('residencies_phone_idx').on(t.phone),
    index('residencies_subscription_idx').on(t.subscriptionId),
    // One open owner invite or stay per phone per hostel, so two "add resident" taps at once make one invite.
    // Stays from subscriptions are left out: activating a paid plan must never fail on this index.
    uniqueIndex('residencies_one_open_owner_stay')
      .on(t.hostelId, t.phone)
      .where(sql`${t.source} = 'owner' and ${t.status} in ('invited', 'active')`),
  ],
);

export const reviews = pgTable(
  'reviews',
  {
    id: text('id').primaryKey(),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    residencyId: text('residency_id')
      .notNull()
      .references(() => residencies.id),
    rating: integer('rating').notNull(),
    cleanliness: integer('cleanliness').notNull(),
    food: integer('food'),
    safety: integer('safety').notNull(),
    responsiveness: integer('responsiveness').notNull(),
    body: text('body').notNull(),
    ownerReply: text('owner_reply'),
    ownerRepliedAt: timestamp('owner_replied_at', { withTimezone: true }),
    /** Set when the owner edits their reply; the public card then says "edited" with this date. */
    ownerReplyEditedAt: timestamp('owner_reply_edited_at', { withTimezone: true }),
    hidden: boolean('hidden').notNull().default(false),
    hiddenReason: text('hidden_reason'),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('reviews_hostel_user').on(t.hostelId, t.userId),
    check(
      'reviews_ratings_range',
      sql`${t.rating} between 1 and 5 and ${t.cleanliness} between 1 and 5 and ${t.safety} between 1 and 5 and ${t.responsiveness} between 1 and 5 and (${t.food} is null or ${t.food} between 1 and 5)`,
    ),
  ],
);

/** Count and sum of each hostel's counted reviews, kept current on every write that changes which reviews count. */
export const hostelRatings = pgTable('hostel_ratings', {
  hostelId: text('hostel_id')
    .primaryKey()
    .references(() => hostels.id, { onDelete: 'cascade' }),
  reviewCount: integer('review_count').notNull().default(0),
  ratingSum: integer('rating_sum').notNull().default(0),
});

export const reviewFlags = pgTable(
  'review_flags',
  {
    id: text('id').primaryKey(),
    reviewId: text('review_id')
      .notNull()
      .references(() => reviews.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    reason: text('reason').notNull(),
    resolved: boolean('resolved').notNull().default(false),
    createdAt: createdAt(),
  },
  // One open flag per person per review. Once an admin acts on a review its flags are resolved, and the same person
  // may flag it again (for example after it is shown again).
  (t) => [uniqueIndex('review_flags_one_open').on(t.reviewId, t.userId).where(sql`not ${t.resolved}`)],
);

export const issues = pgTable(
  'issues',
  {
    id: text('id').primaryKey(),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    reporterId: text('reporter_id')
      .notNull()
      .references(() => users.id),
    residencyId: text('residency_id')
      .notNull()
      .references(() => residencies.id),
    category: issueCategoryEnum('category').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    photoUrl: text('photo_url'),
    status: issueStatusEnum('status').notNull().default('open'),
    createdAt: createdAt(),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [index('issues_hostel_idx').on(t.hostelId, t.createdAt), index('issues_reporter_idx').on(t.reporterId)],
);

export const issueUpdates = pgTable(
  'issue_updates',
  {
    id: text('id').primaryKey(),
    issueId: text('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    /** Null when the platform made the change itself (an issue closing on its own), never a stand-in user. */
    authorId: text('author_id').references(() => users.id),
    message: text('message').notNull().default(''),
    fromStatus: issueStatusEnum('from_status'),
    toStatus: issueStatusEnum('to_status'),
    createdAt: createdAt(),
  },
  (t) => [index('issue_updates_issue_idx').on(t.issueId)],
);

/** When a person last opened an issue they reported: updates by anyone else after that are unread (product gap 1b). */
export const issueReads = pgTable(
  'issue_reads',
  {
    issueId: text('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.issueId, t.userId] })],
);

export const issueUpvotes = pgTable(
  'issue_upvotes',
  {
    issueId: text('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
  },
  (t) => [primaryKey({ columns: [t.issueId, t.userId] })],
);

export const communityPosts = pgTable(
  'community_posts',
  {
    id: text('id').primaryKey(),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    authorId: text('author_id')
      .notNull()
      .references(() => users.id),
    kind: postKindEnum('kind').notNull().default('general'),
    body: text('body').notNull(),
    photoUrl: text('photo_url'),
    pinned: boolean('pinned').notNull().default(false),
    hidden: boolean('hidden').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('community_posts_hostel_idx').on(t.hostelId, t.createdAt)],
);

export const communityComments = pgTable(
  'community_comments',
  {
    id: text('id').primaryKey(),
    postId: text('post_id')
      .notNull()
      .references(() => communityPosts.id, { onDelete: 'cascade' }),
    authorId: text('author_id')
      .notNull()
      .references(() => users.id),
    body: text('body').notNull(),
    hidden: boolean('hidden').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('community_comments_post_idx').on(t.postId)],
);

export const contentReports = pgTable(
  'content_reports',
  {
    id: text('id').primaryKey(),
    targetType: reportTargetEnum('target_type').notNull(),
    targetId: text('target_id').notNull(),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    reason: text('reason').notNull(),
    resolved: boolean('resolved').notNull().default(false),
    createdAt: createdAt(),
  },
  // One open report per person per post or comment; resolved reports don't stop a fresh one.
  (t) => [uniqueIndex('content_reports_one_open').on(t.targetType, t.targetId, t.userId).where(sql`not ${t.resolved}`)],
);

export const ownerPlans = pgTable('owner_plans', {
  id: text('id').primaryKey(),
  hostelId: text('hostel_id')
    .notNull()
    .unique()
    .references(() => hostels.id, { onDelete: 'cascade' }),
  plan: ownerPlanTierEnum('plan').notNull().default('free'),
  /** Plan requested but not yet in force (a partner application, or a downgrade at month end). */
  pendingPlan: ownerPlanTierEnum('pending_plan'),
  /** When a downgrade takes effect (null for a partner application, which waits on admin). */
  pendingPlanOn: day('pending_plan_on'),
  startDate: day('start_date').notNull(),
  trialEndsOn: day('trial_ends_on'),
  /** Set when unpaid owner bills drop the hostel to the Free feature set. */
  suspended: boolean('suspended').notNull().default(false),
  createdAt: createdAt(),
});

export const ownerInvoices = pgTable(
  'owner_invoices',
  {
    id: text('id').primaryKey(),
    ownerPlanId: text('owner_plan_id')
      .notNull()
      .references(() => ownerPlans.id, { onDelete: 'cascade' }),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id),
    plan: ownerPlanTierEnum('plan').notNull(),
    periodStart: day('period_start').notNull(),
    periodEnd: day('period_end').notNull(),
    /** What is payable: the plan price less `creditAmount`, or the used share of a month an upgrade cut short. */
    amount: integer('amount').notNull(),
    /** Unused days already paid for on the previous plan, taken off this bill (upgrades). */
    creditAmount: integer('credit_amount').notNull().default(0),
    /** What a credit or a shortened period is for, shown on the bill. */
    note: text('note'),
    status: invoiceStatusEnum('status').notNull().default('due'),
    dueDate: day('due_date').notNull(),
    razorpayOrderId: text('razorpay_order_id').unique(),
    razorpayPaymentId: text('razorpay_payment_id'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    /** How the bill was settled: a payment mode when paid, `waived` when an admin waived it (status void). */
    paymentMode: paymentModeEnum('payment_mode'),
    createdAt: createdAt(),
  },
  (t) => [
    // One live bill per plan tier and period. The tier is part of the key because an upgrade on the first day of a
    // paid month starts the new plan's month on the same day as the old one (the old bill's unused days are credited).
    index('owner_invoices_hostel_idx').on(t.hostelId, t.status),
    uniqueIndex('owner_invoices_plan_tier_period')
      .on(t.ownerPlanId, t.periodStart, t.plan)
      .where(sql`${t.status} <> 'void'`),
    check('owner_invoices_amounts_nonneg', sql`${t.amount} >= 0 and ${t.creditAmount} >= 0`),
    // Paid bills say how they were paid; a void bill is either waived by an admin or dropped by the system (null).
    check(
      'owner_invoices_payment_mode_status',
      sql`(${t.status} = 'paid' and ${t.paymentMode} is not null and ${t.paymentMode} <> 'waived') or (${t.status} = 'void' and (${t.paymentMode} is null or ${t.paymentMode} = 'waived')) or (${t.status} = 'due' and ${t.paymentMode} is null)`,
    ),
  ],
);

/**
 * A payment we received but could not apply, because its bill stopped being payable while the payment was on its way
 * (the bed hold expired and the bed went, the plan changed, an admin waived the bill, or the bill was already paid).
 * The money is owed back until an admin marks it refunded. One row per Razorpay payment, so retried webhooks and the
 * checkout callback can never record it twice.
 */
export const paymentExceptions = pgTable(
  'payment_exceptions',
  {
    id: text('id').primaryKey(),
    invoiceId: text('invoice_id').references(() => invoices.id),
    ownerInvoiceId: text('owner_invoice_id').references(() => ownerInvoices.id),
    /** Who paid: the tenant, or the owner for a plan bill. */
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id),
    amount: integer('amount').notNull(),
    paymentMode: paymentModeEnum('payment_mode').notNull(),
    reason: paymentExceptionReasonEnum('reason').notNull(),
    status: paymentExceptionStatusEnum('status').notNull().default('refund_due'),
    razorpayOrderId: text('razorpay_order_id').notNull(),
    razorpayPaymentId: text('razorpay_payment_id').notNull().unique(),
    createdAt: createdAt(),
    refundedAt: timestamp('refunded_at', { withTimezone: true }),
    refundedBy: text('refunded_by').references(() => users.id, { onDelete: 'set null' }),
    refundNote: text('refund_note'),
  },
  (t) => [
    index('payment_exceptions_status_idx').on(t.status, t.createdAt),
    check('payment_exceptions_one_bill', sql`num_nonnulls(${t.invoiceId}, ${t.ownerInvoiceId}) = 1`),
    check('payment_exceptions_paid_mode', sql`${t.paymentMode} <> 'waived'`),
    check('payment_exceptions_refunded', sql`(${t.status} = 'refunded') = (${t.refundedAt} is not null)`),
  ],
);

export const rentRecords = pgTable(
  'rent_records',
  {
    id: text('id').primaryKey(),
    residencyId: text('residency_id')
      .notNull()
      .references(() => residencies.id, { onDelete: 'cascade' }),
    month: text('month').notNull(),
    amountDue: integer('amount_due').notNull(),
    amountPaid: integer('amount_paid').notNull().default(0),
    paidOn: day('paid_on'),
    method: rentMethodEnum('method'),
    note: text('note').notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [unique('rent_records_residency_month').on(t.residencyId, t.month)],
);

/** PRP-23: a person an owner added to run one hostel. Removal is a date, so past work keeps its author. */
export const hostelTeamRoleEnum = pgEnum('hostel_team_role', HOSTEL_TEAM_ROLES);
export const hostelTeam = pgTable(
  'hostel_team',
  {
    id: text('id').primaryKey(),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    phone: text('phone').notNull(),
    name: text('name').notNull(),
    role: hostelTeamRoleEnum('role').notNull(),
    /** Null until the phone's holder proves it with a code. */
    userId: text('user_id').references(() => users.id),
    addedBy: text('added_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('hostel_team_one_per_phone').on(t.hostelId, t.phone).where(sql`${t.removedAt} is null`),
    index('hostel_team_user_idx').on(t.userId),
    index('hostel_team_phone_idx').on(t.phone),
  ],
);

/** PRP-24: a private link to claim an invited stay or a team place without SMS. Only the token's hash is kept. */
export const inviteKindEnum = pgEnum('invite_kind', INVITE_KINDS);
export const inviteLinks = pgTable(
  'invite_links',
  {
    id: text('id').primaryKey(),
    kind: inviteKindEnum('kind').notNull(),
    targetId: text('target_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    usedBy: text('used_by').references(() => users.id),
  },
  (t) => [uniqueIndex('invite_links_token').on(t.tokenHash), index('invite_links_target_idx').on(t.kind, t.targetId)],
);

/** PRP-22: an owner's in-app reminder about a month's unpaid rent; one per stay, month and IST day. */
export const rentReminders = pgTable(
  'rent_reminders',
  {
    id: text('id').primaryKey(),
    residencyId: text('residency_id')
      .notNull()
      .references(() => residencies.id, { onDelete: 'cascade' }),
    month: text('month').notNull(),
    sentOn: day('sent_on').notNull(),
    sentBy: text('sent_by')
      .notNull()
      .references(() => users.id),
    message: text('message').notNull().default(''),
    seenAt: timestamp('seen_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('rent_reminders_one_a_day').on(t.residencyId, t.month, t.sentOn)],
);

/** PRP-21: an owner's expenses per hostel, by date and category. Fixed by deleting and adding again, never edited. */
export const hostelExpenseCategoryEnum = pgEnum('hostel_expense_category', HOSTEL_EXPENSE_CATEGORIES);
export const hostelExpenses = pgTable(
  'hostel_expenses',
  {
    id: text('id').primaryKey(),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    spentOn: day('spent_on').notNull(),
    category: hostelExpenseCategoryEnum('category').notNull(),
    amount: integer('amount').notNull(),
    note: text('note').notNull().default(''),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('hostel_expenses_hostel_day_idx').on(t.hostelId, t.spentOn), check('hostel_expenses_amount_positive', sql`${t.amount} > 0`)],
);

/** PRP-20: the deposit for a stay an owner added, and its refund. One per stay; a refund is final. */
export const deposits = pgTable(
  'deposits',
  {
    id: text('id').primaryKey(),
    residencyId: text('residency_id')
      .notNull()
      .references(() => residencies.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    receivedOn: day('received_on').notNull(),
    method: rentMethodEnum('method').notNull(),
    note: text('note').notNull().default(''),
    deductions: jsonb('deductions').$type<{ reason: string; amount: number }[]>().notNull().default([]),
    refundAmount: integer('refund_amount'),
    refundedOn: day('refunded_on'),
    refundMethod: rentMethodEnum('refund_method'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('deposits_one_per_stay').on(t.residencyId),
    check('deposits_amounts', sql`${t.amount} > 0 and (${t.refundAmount} is null or (${t.refundAmount} >= 0 and ${t.refundAmount} <= ${t.amount}))`),
  ],
);

/** One row per resident per liked post. */
export const communityPostLikes = pgTable(
  'community_post_likes',
  {
    postId: text('post_id')
      .notNull()
      .references(() => communityPosts.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId] })],
);

/** Daily page-view counter per hostel, for owner insights. */
export const hostelViews = pgTable(
  'hostel_views',
  {
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    day: day('day').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.hostelId, t.day] })],
);

// ---------------------------------------------------------------------------
// Partner applications and the admin audit log.

/** One row per partner application: the in-person inspection checklist and the decision. */
export const partnerApplications = pgTable(
  'partner_applications',
  {
    id: text('id').primaryKey(),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    status: partnerStatusEnum('status').notNull().default('applied'),
    /** Ids of the PARTNER_STANDARDS the inspector ticked. */
    checklist: jsonb('checklist').$type<string[]>().notNull().default([]),
    note: text('note').notNull().default(''),
    reason: text('reason'),
    /** A visit after a verified partner moved (not an application): it renews the check, not the partnership. */
    recheck: boolean('recheck').notNull().default(false),
    decidedBy: text('decided_by').references(() => users.id, { onDelete: 'set null' }),
    appliedAt: timestamp('applied_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (t) => [
    index('partner_applications_hostel_idx').on(t.hostelId, t.appliedAt),
    uniqueIndex('partner_applications_one_open').on(t.hostelId).where(sql`${t.status} = 'applied'`),
  ],
);

/** What admins did, newest first in the console. */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: text('id').primaryKey(),
    actorId: text('actor_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    summary: text('summary').notNull().default(''),
    createdAt: createdAt(),
  },
  (t) => [index('audit_events_created_idx').on(t.createdAt), index('audit_events_target_idx').on(t.targetType, t.targetId)],
);

/**
 * Material edits of live listings (name, address, area, map pin, gender, food, contact numbers), with what each field
 * was and became, so admins can see a listing change after they approved it.
 */
export const listingChanges = pgTable(
  'listing_changes',
  {
    id: text('id').primaryKey(),
    hostelId: text('hostel_id')
      .notNull()
      .references(() => hostels.id, { onDelete: 'cascade' }),
    changedBy: text('changed_by').references(() => users.id, { onDelete: 'set null' }),
    /** Field name → [before, after]. */
    changes: jsonb('changes').$type<Record<string, [unknown, unknown]>>().notNull(),
    /** The address or pin of a verified partner moved, so its in-person check needs doing again. */
    partnerRecheck: boolean('partner_recheck').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('listing_changes_created_idx').on(t.createdAt), index('listing_changes_hostel_idx').on(t.hostelId, t.createdAt)],
);

// --- PRP-15: household ledger. Records who paid and who owes; money never moves through Hostels. ---

export const householdKindEnum = pgEnum('household_kind', HOUSEHOLD_KINDS);
export const householdMemberStatusEnum = pgEnum('household_member_status', MEMBER_STATUSES);
export const expenseCategoryEnum = pgEnum('expense_category', EXPENSE_CATEGORIES);
export const ledgerBucketEnum = pgEnum('ledger_bucket', LEDGER_BUCKETS);
export const expenseMerchantEnum = pgEnum('expense_merchant', EXPENSE_MERCHANTS);
export const deliverySpeedEnum = pgEnum('delivery_speed', DELIVERY_SPEEDS);
export const groupOrderStatusEnum = pgEnum('group_order_status', GROUP_ORDER_STATUSES);

export const households = pgTable('households', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  kind: householdKindEnum('kind').notNull(),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
});

export const householdMembers = pgTable(
  'household_members',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    /** Empty until the invited phone accepts. */
    userId: text('user_id').references(() => users.id),
    /** The phone an invite was sent to; erased when the person deletes their account. */
    phone: text('phone').notNull(),
    name: text('name').notNull(),
    status: householdMemberStatusEnum('status').notNull().default('invited'),
    /** Shared by the member so the others can pay them in their own UPI app. */
    upiId: text('upi_id'),
    invitedBy: text('invited_by'),
    joinedAt: timestamp('joined_at', { withTimezone: true }),
    leftAt: timestamp('left_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('household_members_household_idx').on(t.householdId),
    index('household_members_user_idx').on(t.userId),
    index('household_members_phone_idx').on(t.phone),
    uniqueIndex('household_members_one_open').on(t.householdId, t.phone).where(sql`${t.status} in ('invited', 'active')`),
  ],
);

export const householdExpenses = pgTable(
  'household_expenses',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    description: text('description').notNull(),
    amount: integer('amount').notNull(),
    category: expenseCategoryEnum('category').notNull(),
    /** Where it was bought, when the person said. */
    merchant: expenseMerchantEnum('merchant'),
    spentOn: day('spent_on').notNull(),
    paidBy: text('paid_by')
      .notNull()
      .references(() => householdMembers.id),
    addedBy: text('added_by')
      .notNull()
      .references(() => householdMembers.id),
    /** Set when whoever added it removes it; balances leave it out. */
    removedAt: timestamp('removed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('household_expenses_household_idx').on(t.householdId, t.spentOn), check('household_expenses_amount_positive', sql`${t.amount} > 0`)],
);

export const householdExpenseShares = pgTable(
  'household_expense_shares',
  {
    expenseId: text('expense_id')
      .notNull()
      .references(() => householdExpenses.id, { onDelete: 'cascade' }),
    memberId: text('member_id')
      .notNull()
      .references(() => householdMembers.id),
    amount: integer('amount').notNull(),
  },
  (t) => [primaryKey({ columns: [t.expenseId, t.memberId] }), index('household_expense_shares_member_idx').on(t.memberId)],
);

export const householdPayments = pgTable(
  'household_payments',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    fromMember: text('from_member')
      .notNull()
      .references(() => householdMembers.id),
    toMember: text('to_member')
      .notNull()
      .references(() => householdMembers.id),
    amount: integer('amount').notNull(),
    bucket: ledgerBucketEnum('bucket').notNull(),
    paidOn: day('paid_on').notNull(),
    note: text('note').notNull().default(''),
    addedBy: text('added_by')
      .notNull()
      .references(() => householdMembers.id),
    createdAt: createdAt(),
  },
  (t) => [index('household_payments_household_idx').on(t.householdId), check('household_payments_amount_positive', sql`${t.amount} > 0`)],
);

// PRP-25: budgets, a price board and group orders for a household; records only, money never moves here.

/** One monthly budget per category per household, set by any active member. */
export const householdBudgets = pgTable(
  'household_budgets',
  {
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    category: expenseCategoryEnum('category').notNull(),
    amount: integer('amount').notNull(),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => householdMembers.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.householdId, t.category] }), check('household_budgets_amount_positive', sql`${t.amount} > 0`)],
);

/** A price a member saw at a shop; typed by people, never fetched from the shop. */
export const householdPrices = pgTable(
  'household_prices',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    item: text('item').notNull(),
    /** The item folded for matching: lower case, single spaces. */
    itemKey: text('item_key').notNull(),
    merchant: expenseMerchantEnum('merchant').notNull(),
    price: integer('price').notNull(),
    delivery: deliverySpeedEnum('delivery').notNull(),
    notedBy: text('noted_by')
      .notNull()
      .references(() => householdMembers.id),
    notedOn: day('noted_on').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('household_prices_item_idx').on(t.householdId, t.itemKey, t.createdAt), check('household_prices_price_positive', sql`${t.price} > 0`)],
);

export const householdGroupOrders = pgTable(
  'household_group_orders',
  {
    id: text('id').primaryKey(),
    householdId: text('household_id')
      .notNull()
      .references(() => households.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    merchant: expenseMerchantEnum('merchant').notNull(),
    status: groupOrderStatusEnum('status').notNull().default('open'),
    deliveryFee: integer('delivery_fee').notNull().default(0),
    createdBy: text('created_by')
      .notNull()
      .references(() => householdMembers.id),
    /** The household expense the order became when it was placed. */
    expenseId: text('expense_id').references(() => householdExpenses.id),
    createdAt: createdAt(),
    placedAt: timestamp('placed_at', { withTimezone: true }),
  },
  (t) => [index('household_group_orders_household_idx').on(t.householdId, t.createdAt), check('household_group_orders_fee_nonneg', sql`${t.deliveryFee} >= 0`)],
);

export const householdGroupOrderItems = pgTable(
  'household_group_order_items',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .references(() => householdGroupOrders.id, { onDelete: 'cascade' }),
    memberId: text('member_id')
      .notNull()
      .references(() => householdMembers.id),
    item: text('item').notNull(),
    amount: integer('amount').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('household_group_order_items_order_idx').on(t.orderId), check('household_group_order_items_amount_positive', sql`${t.amount} > 0`)],
);

// --- PRP-18: partner offers. Brands are added by an admin once a deal is signed; no money or points are held. ---

export const offerAudienceEnum = pgEnum('offer_audience', OFFER_AUDIENCES);

export const brands = pgTable('brands', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  link: text('link').notNull(),
  /** A photo the admin uploaded (same pipeline as listing photos), never an outside image link. */
  logoKey: text('logo_key'),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
});

export const offers = pgTable(
  'offers',
  {
    id: text('id').primaryKey(),
    brandId: text('brand_id')
      .notNull()
      .references(() => brands.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    details: text('details').notNull().default(''),
    terms: text('terms').notNull().default(''),
    code: text('code'),
    link: text('link'),
    startsOn: day('starts_on').notNull(),
    endsOn: day('ends_on').notNull(),
    audience: offerAudienceEnum('audience').notNull(),
    /** Empty for no limit. Claims count up with one conditional update, so the limit holds under a race. */
    totalLimit: integer('total_limit'),
    /** The household spending category the offer is shown beside. */
    spendCategory: expenseCategoryEnum('spend_category'),
    claimsCount: integer('claims_count').notNull().default(0),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    index('offers_live_idx').on(t.active, t.endsOn),
    check('offers_claims_nonneg', sql`${t.claimsCount} >= 0`),
    check('offers_dates_ordered', sql`${t.endsOn} >= ${t.startsOn}`),
  ],
);

/** One claim per person per offer: the primary key holds it, even on a double tap. */
export const offerClaims = pgTable(
  'offer_claims',
  {
    offerId: text('offer_id')
      .notNull()
      .references(() => offers.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.offerId, t.userId] }), index('offer_claims_user_idx').on(t.userId)],
);

// --- PRP-16: finding a roommate. Phones stay hidden until both people accept. ---

export const personGenderEnum = pgEnum('person_gender', PERSON_GENDERS);
export const foodHabitEnum = pgEnum('food_habit', FOOD_HABITS);
export const smokingHabitEnum = pgEnum('smoking_habit', SMOKING_HABITS);
export const sleepHabitEnum = pgEnum('sleep_habit', SLEEP_HABITS);
export const occupationEnum = pgEnum('occupation', OCCUPATIONS);
export const roommateRequestStatusEnum = pgEnum('roommate_request_status', ['pending', 'accepted', 'declined']);

export const roommateProfiles = pgTable(
  'roommate_profiles',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .unique()
      .references(() => users.id),
    gender: personGenderEnum('gender').notNull(),
    sameGenderOnly: boolean('same_gender_only').notNull(),
    areas: text('areas').array().notNull(),
    /** Their share of the rent, in whole rupees. */
    budget: integer('budget').notNull(),
    /** Calendar month, YYYY-MM. */
    moveIn: text('move_in').notNull(),
    food: foodHabitEnum('food').notNull(),
    smoking: smokingHabitEnum('smoking').notNull(),
    sleep: sleepHabitEnum('sleep').notNull(),
    occupation: occupationEnum('occupation').notNull(),
    languages: text('languages').array().notNull(),
    note: text('note').notNull().default(''),
    paused: boolean('paused').notNull().default(false),
    /** Set when an admin hides the profile after a report. */
    hiddenAt: timestamp('hidden_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index('roommate_profiles_areas_idx').using('gin', t.areas), index('roommate_profiles_move_in_idx').on(t.moveIn), check('roommate_profiles_budget_positive', sql`${t.budget} > 0`)],
);

/** One request per pair and direction, ever: a decline can't be asked again. */
export const roommateRequests = pgTable(
  'roommate_requests',
  {
    id: text('id').primaryKey(),
    fromUser: text('from_user')
      .notNull()
      .references(() => users.id),
    toUser: text('to_user')
      .notNull()
      .references(() => users.id),
    note: text('note').notNull().default(''),
    status: roommateRequestStatusEnum('status').notNull().default('pending'),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('roommate_requests_pair').on(t.fromUser, t.toUser), index('roommate_requests_from_idx').on(t.fromUser, t.createdAt), index('roommate_requests_to_idx').on(t.toUser, t.createdAt)],
);

export const roommateBlocks = pgTable(
  'roommate_blocks',
  {
    blocker: text('blocker')
      .notNull()
      .references(() => users.id),
    blocked: text('blocked')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.blocker, t.blocked] }), index('roommate_blocks_blocked_idx').on(t.blocked)],
);

export const roommateReports = pgTable(
  'roommate_reports',
  {
    id: text('id').primaryKey(),
    reporterId: text('reporter_id')
      .notNull()
      .references(() => users.id),
    profileId: text('profile_id')
      .notNull()
      .references(() => roommateProfiles.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull(),
    resolved: boolean('resolved').notNull().default(false),
    createdAt: createdAt(),
  },
  // One open report per person per profile; a resolved report does not block a new one.
  (t) => [
    index('roommate_reports_open_idx').on(t.resolved, t.createdAt),
    index('roommate_reports_profile_idx').on(t.profileId),
    uniqueIndex('roommate_reports_one_open').on(t.profileId, t.reporterId).where(sql`not ${t.resolved}`),
  ],
);

// --- PRP-17: flats and rooms to rent. Reviewed before going live; the address is never public. ---

export const flatKindEnum = pgEnum('flat_kind', FLAT_KINDS);
export const flatLayoutEnum = pgEnum('flat_layout', FLAT_LAYOUTS);
export const roomTypeEnum = pgEnum('flat_room_type', ROOM_TYPES);
export const roomForEnum = pgEnum('flat_room_for', ROOM_FOR);
export const furnishingEnum = pgEnum('furnishing', FURNISHING);
export const flatSuitsEnum = pgEnum('flat_suits', FLAT_SUITS);
export const flatStatusEnum = pgEnum('flat_status', FLAT_STATUSES);
export const flatRequestStatusEnum = pgEnum('flat_request_status', FLAT_REQUEST_STATUSES);

export const flats = pgTable(
  'flats',
  {
    id: text('id').primaryKey(),
    listerId: text('lister_id')
      .notNull()
      .references(() => users.id),
    kind: flatKindEnum('kind').notNull(),
    layout: flatLayoutEnum('layout'),
    roomType: roomTypeEnum('room_type'),
    roomFor: roomForEnum('room_for'),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    area: text('area').notNull(),
    /** Only the lister and reviewers see it; erased when the lister deletes their account. */
    address: text('address').notNull(),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    rent: integer('rent').notNull(),
    deposit: integer('deposit').notNull().default(0),
    maintenance: integer('maintenance').notNull().default(0),
    furnishing: furnishingEnum('furnishing').notNull(),
    availableFrom: day('available_from').notNull(),
    suits: flatSuitsEnum('suits').notNull().default('anyone'),
    amenities: text('amenities').array().notNull(),
    rules: text('rules').notNull().default(''),
    /** Stored photo paths, in order. */
    photos: text('photos').array().notNull(),
    status: flatStatusEnum('status').notNull().default('pending'),
    rejectReason: text('reject_reason'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    /** Last day it shows in search; renewing moves it 30 days on. */
    liveUntil: day('live_until'),
    visitedAt: timestamp('visited_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    index('flats_search_idx').on(t.status, t.liveUntil, t.area),
    index('flats_lister_idx').on(t.listerId),
    check('flats_money_nonneg', sql`${t.rent} > 0 and ${t.deposit} >= 0 and ${t.maintenance} >= 0`),
  ],
);

/** One open request per seeker and place; the lister answers. */
export const flatRequests = pgTable(
  'flat_requests',
  {
    id: text('id').primaryKey(),
    flatId: text('flat_id')
      .notNull()
      .references(() => flats.id, { onDelete: 'cascade' }),
    seekerId: text('seeker_id')
      .notNull()
      .references(() => users.id),
    preferredDate: day('preferred_date').notNull(),
    message: text('message').notNull().default(''),
    status: flatRequestStatusEnum('status').notNull().default('pending'),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('flat_requests_one_open').on(t.flatId, t.seekerId).where(sql`${t.status} = 'pending'`),
    index('flat_requests_flat_idx').on(t.flatId),
    index('flat_requests_seeker_idx').on(t.seekerId),
  ],
);

export const flatReports = pgTable(
  'flat_reports',
  {
    id: text('id').primaryKey(),
    flatId: text('flat_id')
      .notNull()
      .references(() => flats.id, { onDelete: 'cascade' }),
    reporterId: text('reporter_id')
      .notNull()
      .references(() => users.id),
    reason: text('reason').notNull(),
    resolved: boolean('resolved').notNull().default(false),
    createdAt: createdAt(),
  },
  // One open report per person per listing; a resolved report does not block a new one.
  (t) => [
    index('flat_reports_open_idx').on(t.resolved, t.createdAt),
    index('flat_reports_flat_idx').on(t.flatId),
    uniqueIndex('flat_reports_one_open').on(t.flatId, t.reporterId).where(sql`not ${t.resolved}`),
  ],
);


// --- notifications -----------------------------------------------------------

export const notificationChannelEnum = pgEnum('notification_channel', NOTIFICATION_CHANNELS);
export const notificationKindEnum = pgEnum('notification_kind', NOTIFICATION_KINDS);
export const notificationStatusEnum = pgEnum('notification_status', NOTIFICATION_STATUSES);

/**
 * The outbox of email and text messages (services/notifications.ts). A row is written in the transaction of the change it
 * tells about, so a change that rolls back tells nobody, and `dedupe_key` + `channel` is unique, so one event is told once
 * per channel however often the code that finds it runs. The address is read when it is sent, never stored here.
 */
export const notifications = pgTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: notificationChannelEnum('channel').notNull(),
    kind: notificationKindEnum('kind').notNull(),
    /** The event, e.g. `bill_issued:inv_…`. */
    dedupeKey: text('dedupe_key').notNull(),
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    /** The values a registered (DLT) text template takes, in order. */
    smsVars: jsonb('sms_vars').$type<string[]>().notNull().default([]),
    status: notificationStatusEnum('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    /** Set while one dispatcher is sending the row; only that dispatcher may record how it went. */
    claimId: text('claim_id'),
    claimedUntil: timestamp('claimed_until', { withTimezone: true }),
    /** Why the last try failed or why it was skipped, with addresses and long numbers masked. */
    lastError: text('last_error'),
    createdAt: createdAt(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('notifications_dedupe').on(t.dedupeKey, t.channel),
    index('notifications_queued_idx').on(t.nextAttemptAt).where(sql`${t.status} = 'queued'`),
    index('notifications_user_idx').on(t.userId, t.createdAt),
    check('notifications_sent_at', sql`(${t.status} = 'sent') = (${t.sentAt} is not null)`),
  ],
);
