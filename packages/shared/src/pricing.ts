import { addDays, addMonths, daysBetween, istDate, istInstant, type ISODate } from './time';

/** Money is whole rupees everywhere. */

export const MEALS = ['breakfast', 'lunch', 'dinner'] as const;
export type Meal = (typeof MEALS)[number];

export const MEAL_PLANS = ['full', 'two-meals', 'none'] as const;
export type MealPlan = (typeof MEAL_PLANS)[number];

export const DIETS = ['veg', 'non-veg'] as const;
export type Diet = (typeof DIETS)[number];

export const FOOD_PLANS: Record<MealPlan, { label: string; meals: readonly Meal[]; price: number }> = {
  full: { label: 'Full board', meals: ['breakfast', 'lunch', 'dinner'], price: 6000 },
  'two-meals': { label: 'Breakfast + dinner', meals: ['breakfast', 'dinner'], price: 4500 },
  none: { label: 'No food', meals: [], price: 0 },
};

export const SKIP_CREDITS: Record<Meal, number> = { breakfast: 50, lunch: 80, dinner: 80 };

/** Skip cut-offs in IST: day offset from the meal's date, and the time on that day. */
export const SKIP_CUTOFFS: Record<Meal, { dayOffset: number; hour: number; minute: number }> = {
  breakfast: { dayOffset: -1, hour: 22, minute: 0 },
  lunch: { dayOffset: 0, hour: 9, minute: 0 },
  dinner: { dayOffset: 0, hour: 15, minute: 0 },
};

export const DEFAULT_PLATFORM_FEE_PCT = 10;
export const INVOICE_LEAD_DAYS = 5;
export const OVERDUE_GRACE_DAYS = 7;
/** With this many monthly bills overdue the hostel may end the plan (India's Model Tenancy Act 2021, section 21(2)(b): two months of arrears). */
export const OVERDUE_BILLS_TO_END_PLAN = 2;
export const PENDING_SUBSCRIPTION_TTL_MINUTES = 30;
/** A resident with a plan pays a higher rent only on a bill that starts at least this many days after the owner raised it. */
export const RENT_NOTICE_DAYS = 30;
/**
 * What a payer is told when a payment arrives too late to use (the bed hold expired and the bed went, the bill was
 * waived): the refund reaches them within this many days. Not in the specs; confirm with the owner (open question in
 * PRPs/00-completion-map.md).
 */
export const REFUND_WITHIN_DAYS = 7;

export function planIncludesMeal(plan: MealPlan, meal: Meal): boolean {
  return FOOD_PLANS[plan].meals.includes(meal);
}

export function skipCutoff(date: ISODate, meal: Meal): Date {
  const c = SKIP_CUTOFFS[meal];
  return istInstant(addDays(date, c.dayOffset), c.hour, c.minute);
}

export function canChangeSkip(date: ISODate, meal: Meal, now: Date = new Date()): boolean {
  return now.getTime() < skipCutoff(date, meal).getTime();
}

export type BillAmounts = {
  rentAmount: number;
  foodAmount: number;
  creditAmount: number;
  totalAmount: number;
};

/** Monthly bill = rent + food − skip credits. `creditCap` is the food charged in the period the
 *  skips belong to; without it, dropping the food plan would wipe credit already earned. */
export function computeBill(input: { rent: number; mealPlan: MealPlan; skipCredits: number; creditCap?: number }): BillAmounts {
  const foodAmount = FOOD_PLANS[input.mealPlan].price;
  // Never more than the bill itself, so a bill can't go negative.
  const cap = Math.min(input.creditCap ?? foodAmount, input.rent + foodAmount);
  const creditAmount = Math.min(Math.max(0, input.skipCredits), cap);
  return {
    rentAmount: input.rent,
    foodAmount,
    creditAmount,
    totalAmount: input.rent + foodAmount - creditAmount,
  };
}

/**
 * The rent on a resident's next bill when the owner changed the room's price. `listed` is the price now, `agreed` what
 * they last paid here, `recent` the prices replaced within the notice period. A price that went down applies at once.
 * One that went up waits its notice: until then they pay the lowest price of that time, but not less than before, so a
 * wrong price corrected a minute later changes nothing.
 */
export function rentAfterNotice({ listed, agreed, recent }: { listed: number; agreed: number; recent: number[] }): number {
  return Math.max(Math.min(agreed, listed), Math.min(listed, ...recent));
}

export type BillingPeriod = { index: number; start: ISODate; end: ISODate };

/** Period n runs from start + n months to the day before start + (n+1) months. */
export function billingPeriod(subscriptionStart: ISODate, index: number): BillingPeriod {
  return {
    index,
    start: addMonths(subscriptionStart, index),
    end: addDays(addMonths(subscriptionStart, index + 1), -1),
  };
}

/** The period that contains `date` (period 0 for dates before the start). */
export function periodContaining(subscriptionStart: ISODate, date: ISODate): BillingPeriod {
  let index = 0;
  while (billingPeriod(subscriptionStart, index + 1).start <= date) index++;
  return billingPeriod(subscriptionStart, index);
}

/**
 * The days a move can start on: the first day of each coming period, so every whole-month bill is for the room the
 * person lives in. Left out: periods already paid for the present room, and what comes after the plan ends.
 */
export function moveDates(
  plan: { startDate: ISODate; cancelAt: ISODate | null },
  invoices: { status: string; periodStart: ISODate }[],
  today: ISODate,
  count = 3,
): ISODate[] {
  const paid = invoices.filter((i) => i.status === 'paid').map((i) => i.periodStart);
  const dates: ISODate[] = [];
  for (let n = periodContaining(plan.startDate, today).index + 1; dates.length < count; n++) {
    const { start } = billingPeriod(plan.startDate, n);
    if (plan.cancelAt && start > plan.cancelAt) break;
    if (!paid.some((p) => p >= start)) dates.push(start);
  }
  return dates;
}

/** The bill for a period is generated this many days before it starts. Period 0 is billed at subscribe time. */
export function invoiceGenerationDate(periodStart: ISODate): ISODate {
  return addDays(periodStart, -INVOICE_LEAD_DAYS);
}

/** Overdue is derived on read: still unpaid more than 7 days after the due date. */
export function isOverdue(invoice: { status: string; dueDate: ISODate }, now: Date = new Date()): boolean {
  return invoice.status === 'due' && daysBetween(invoice.dueDate, istDate(now)) > OVERDUE_GRACE_DAYS;
}

export function computePayout(grossAmount: number, feePct: number) {
  const platformFee = Math.round((grossAmount * feePct) / 100);
  return { grossAmount, platformFee, netAmount: grossAmount - platformFee };
}

export function formatRupees(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

/** What owners pay us, per hostel per month. Partner hostels also pay the platform fee on subscription bills. */
export const OWNER_PLANS = {
  free: { label: 'Free', price: 0 },
  pro: { label: 'Pro', price: 999 },
  partner: { label: 'Partner', price: 1999 },
} as const;

/** New Pro and Partner plans are free for their first month. */
export const OWNER_TRIAL_MONTHS = 1;
/** An owner bill this many days past due drops the hostel to the Free feature set. */
export const OWNER_DOWNGRADE_DAYS = 15;

export const REVIEW_MIN_STAY_DAYS = 14;
export const REVIEW_WINDOW_AFTER_STAY_DAYS = 180;
export const ISSUE_AUTOCLOSE_DAYS = 7;
export const TRANSPARENCY_WINDOW_DAYS = 90;
export const TRANSPARENCY_MIN_ISSUES = 3;
