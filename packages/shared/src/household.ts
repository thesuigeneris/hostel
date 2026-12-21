import { z } from 'zod';
import { rupees } from './format';
import { phoneSchema } from './schemas';
import { isValidDate } from './time';

/**
 * The household ledger's arithmetic (PRP-15): whole rupees, split exactly, balanced to zero.
 * It records who owes whom; it never moves money.
 */

export const HOUSEHOLD_KINDS = ['flat', 'room', 'family'] as const;
export type HouseholdKind = (typeof HOUSEHOLD_KINDS)[number];

export const EXPENSE_CATEGORIES = ['rent', 'groceries', 'food', 'utilities', 'household', 'other'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const HOUSEHOLD_KIND_LABEL: Record<HouseholdKind, string> = { flat: 'Flat', room: 'Shared room', family: 'Family' };
export const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  rent: 'Rent',
  groceries: 'Groceries',
  food: 'Food orders',
  utilities: 'Bills (power, water, internet)',
  household: 'Household things',
  other: 'Other',
};

/** Where an expense was bought; the names describe a purchase and imply no partnership. */
export const EXPENSE_MERCHANTS = ['zepto', 'blinkit', 'instamart', 'bigbasket', 'amazon', 'flipkart', 'swiggy', 'zomato', 'local_shop', 'other'] as const;
export type ExpenseMerchant = (typeof EXPENSE_MERCHANTS)[number];
export const MERCHANT_LABEL: Record<ExpenseMerchant, string> = {
  zepto: 'Zepto',
  blinkit: 'Blinkit',
  instamart: 'Instamart',
  bigbasket: 'BigBasket',
  amazon: 'Amazon',
  flipkart: 'Flipkart',
  swiggy: 'Swiggy',
  zomato: 'Zomato',
  local_shop: 'Local shop',
  other: 'Other shop',
};

/** Rent is settled on its own, so a person can pay rent only, or everything else only. */
export const LEDGER_BUCKETS = ['rent', 'expenses'] as const;
export type LedgerBucket = (typeof LEDGER_BUCKETS)[number];
export const bucketOf = (category: ExpenseCategory): LedgerBucket => (category === 'rent' ? 'rent' : 'expenses');

export type Share = { memberId: string; amount: number };
export type Transfer = { from: string; to: string; amount: number };
export type LedgerEntry =
  | { type: 'expense'; bucket: LedgerBucket; paidBy: string; shares: Share[] }
  | ({ type: 'payment'; bucket: LedgerBucket } & Transfer);

const wholePositive = (n: number) => Number.isInteger(n) && n > 0;

/** Splits an amount equally, in the order given; leftover rupees go to the first people, one each. */
export function equalShares(amount: number, memberIds: string[]): Share[] {
  if (!wholePositive(amount)) throw new RangeError('The amount must be a whole number of rupees above zero.');
  if (memberIds.length === 0) throw new RangeError('Choose who shares it.');
  if (new Set(memberIds).size !== memberIds.length) throw new RangeError('Each person can appear once.');
  const base = Math.floor(amount / memberIds.length);
  const leftover = amount - base * memberIds.length;
  return memberIds.map((memberId, i) => ({ memberId, amount: base + (i < leftover ? 1 : 0) }));
}

/** Why a set of exact shares can't be used, in plain words; null when it can. */
export function exactSharesProblem(amount: number, shares: Share[]): string | null {
  if (shares.length === 0) return 'Choose who shares it.';
  if (shares.some((s) => !Number.isInteger(s.amount) || s.amount < 0)) return 'Shares are whole rupees.';
  if (new Set(shares.map((s) => s.memberId)).size !== shares.length) return 'Each person can appear once.';
  const total = shares.reduce((n, s) => n + s.amount, 0);
  return total === amount ? null : `The shares add up to ${rupees(total)}, not ${rupees(amount)}.`;
}

/**
 * What each person is owed (positive) or owes (negative), per bucket. Each bucket adds up to zero.
 * A payment from A to B raises A's balance and lowers B's by the same amount.
 */
export function balances(entries: LedgerEntry[]): Record<LedgerBucket, Map<string, number>> {
  const out: Record<LedgerBucket, Map<string, number>> = { rent: new Map(), expenses: new Map() };
  const add = (bucket: LedgerBucket, id: string, n: number) => out[bucket].set(id, (out[bucket].get(id) ?? 0) + n);
  for (const e of entries) {
    if (e.type === 'expense') {
      add(e.bucket, e.paidBy, e.shares.reduce((n, s) => n + s.amount, 0));
      for (const s of e.shares) add(e.bucket, s.memberId, -s.amount);
    } else {
      add(e.bucket, e.from, e.amount);
      add(e.bucket, e.to, -e.amount);
    }
  }
  return out;
}

/**
 * Payments that clear a bucket: the largest debt pays the largest credit, repeatedly. Every payment settles at least
 * one person fully, so there are never more than (people − 1). O(n log n): two sorts, then one pass.
 */
export function settleUp(net: Map<string, number>): Transfer[] {
  const byAmount = (a: [string, number], b: [string, number]) => b[1] - a[1] || a[0].localeCompare(b[0]);
  const credits = [...net].filter(([, n]) => n > 0).sort(byAmount);
  const debts = [...net].filter(([, n]) => n < 0).map(([id, n]): [string, number] => [id, -n]).sort(byAmount);
  const transfers: Transfer[] = [];
  let c = 0;
  let d = 0;
  while (c < credits.length && d < debts.length) {
    const amount = Math.min(credits[c]![1], debts[d]![1]);
    transfers.push({ from: debts[d]![0], to: credits[c]![0], amount });
    credits[c]![1] -= amount;
    debts[d]![1] -= amount;
    if (credits[c]![1] === 0) c++;
    if (debts[d]![1] === 0) d++;
  }
  return transfers;
}

/** A link a phone's UPI app opens with the amount filled in. The money goes person to person, never through Hostels. */
export function upiPayLink(to: { upiId: string; name: string }, amount: number, note: string) {
  const enc = encodeURIComponent;
  return `upi://pay?pa=${enc(to.upiId)}&pn=${enc(to.name)}&am=${amount}.00&cu=INR&tn=${enc(note)}`;
}

// --- The API contract ---------------------------------------------------------------------------------------------

const rupeesField = z.number().int().min(1, 'Enter an amount above zero').max(10_000_000);
const dayField = z.string().refine(isValidDate, 'Use YYYY-MM-DD');
const memberIdField = z.string().min(1).max(64);

export const householdCreateSchema = z.object({ name: z.string().trim().min(1).max(60), kind: z.enum(HOUSEHOLD_KINDS) });
export const householdInviteSchema = z.object({ phone: phoneSchema, name: z.string().trim().min(1).max(80) });
export const upiIdSchema = z.object({
  upiId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/, 'Use a UPI ID like name@bank')
    .nullable(),
});
export const expenseInputSchema = z.object({
  description: z.string().trim().min(1).max(120),
  amount: rupeesField,
  category: z.enum(EXPENSE_CATEGORIES),
  merchant: z.enum(EXPENSE_MERCHANTS).nullable().optional(),
  spentOn: dayField,
  paidBy: memberIdField,
  split: z.discriminatedUnion('type', [
    z.object({ type: z.literal('equal'), members: z.array(memberIdField).min(1).max(50) }),
    z.object({
      type: z.literal('exact'),
      shares: z.array(z.object({ memberId: memberIdField, amount: z.number().int().min(0).max(10_000_000) })).min(1).max(50),
    }),
  ]),
});
export const householdPaymentSchema = z.object({
  from: memberIdField,
  to: memberIdField,
  amount: rupeesField,
  bucket: z.enum(LEDGER_BUCKETS),
  paidOn: dayField,
  note: z.string().trim().max(120).optional(),
});
export type HouseholdCreateInput = z.input<typeof householdCreateSchema>;
export type HouseholdInviteInput = z.input<typeof householdInviteSchema>;
export type ExpenseInput = z.input<typeof expenseInputSchema>;
export type HouseholdPaymentInput = z.input<typeof householdPaymentSchema>;

export const MEMBER_STATUSES = ['invited', 'active', 'left', 'declined'] as const;
export type MemberStatus = (typeof MEMBER_STATUSES)[number];
export type HouseholdMember = { id: string; name: string; status: MemberStatus; isMe: boolean; upiId: string | null };
export type HouseholdExpense = {
  id: string;
  description: string;
  amount: number;
  category: ExpenseCategory;
  merchant: ExpenseMerchant | null;
  spentOn: string;
  paidBy: string;
  addedBy: string;
  removed: boolean;
  shares: Share[];
};
export type HouseholdPayment = Transfer & { id: string; bucket: LedgerBucket; paidOn: string; note: string; addedBy: string };
export type MemberBalance = { memberId: string; amount: number };
export type HouseholdDetail = {
  id: string;
  name: string;
  kind: HouseholdKind;
  /** My member id in this household. */
  me: string;
  members: HouseholdMember[];
  /** Positive: owed to them. Negative: they owe. Each bucket adds up to zero. */
  balances: Record<LedgerBucket, MemberBalance[]>;
  /** Suggested payments that clear each bucket. */
  settle: Record<LedgerBucket, Transfer[]>;
  /** Newest first, at most 100. */
  expenses: HouseholdExpense[];
  payments: HouseholdPayment[];
};
export type HouseholdListItem = { id: string; name: string; kind: HouseholdKind; members: number; myBalance: Record<LedgerBucket, number> };
export type HouseholdInvite = { memberId: string; householdId: string; name: string; kind: HouseholdKind; invitedBy: string };
export type MyHouseholds = { households: HouseholdListItem[]; invites: HouseholdInvite[] };
export type HouseholdMonth = {
  month: string;
  total: number;
  byCategory: { category: ExpenseCategory; amount: number }[];
  /** What each person's share of the month's spending came to. */
  byMember: MemberBalance[];
};

