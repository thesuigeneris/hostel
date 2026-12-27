import { z } from 'zod';
import { dateLabel, rupees } from './format';
import { type ISODate, isValidDate } from './time';
import { RENT_METHODS, type RentMethod, type ResidencyStatus } from './types';

/**
 * Deposits for residents an owner added (PRP-20): what was taken at move-in and what was returned, with every deduction.
 * Records only; money never moves through Hostels.
 */

export const DEPOSIT_MAX = 1_000_000;
export const RENT_METHOD_LABEL: Record<RentMethod, string> = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', other: 'Other' };
export const DEDUCTIONS_MAX = 20;

const rupeesField = z.coerce.number<number>().int('Whole rupees only').min(1, 'At least ₹1').max(DEPOSIT_MAX);
const day = z.string().refine(isValidDate, 'Use a YYYY-MM-DD date');

export const depositInputSchema = z.object({
  amount: rupeesField,
  receivedOn: day,
  method: z.enum(RENT_METHODS),
  note: z.string().trim().max(500).default(''),
});
export type DepositInput = z.input<typeof depositInputSchema>;

export const deductionSchema = z.object({ reason: z.string().trim().min(2, 'Say what the deduction is for').max(200), amount: rupeesField });
export type Deduction = z.output<typeof deductionSchema>;

/** The refund date is today or earlier; the API also checks it is not before the deposit was received. */
export function depositRefundSchemaOn(today: () => ISODate) {
  return z.object({
    deductions: z.array(deductionSchema).max(DEDUCTIONS_MAX).default([]),
    refundedOn: day.refine((d) => d <= today(), 'The refund date can’t be in the future'),
    method: z.enum(RENT_METHODS),
  });
}
export type DepositRefundInput = z.input<ReturnType<typeof depositRefundSchemaOn>>;

/** The same record for the owner and the resident. `refundAmount` is the deposit less the deductions. */
export type Deposit = {
  residencyId: string;
  amount: number;
  receivedOn: ISODate;
  method: RentMethod;
  note: string;
  deductions: Deduction[];
  refundAmount: number | null;
  refundedOn: ISODate | null;
  refundMethod: RentMethod | null;
};

export type OwnerDeposit = Deposit & { name: string; phone: string; status: ResidencyStatus };
/** `held`: received and not yet refunded, across the hostel. */
export type OwnerDeposits = { deposits: OwnerDeposit[]; held: number };

export const deductionsTotal = (d: Deduction[]) => d.reduce((n, x) => n + x.amount, 0);

/** The resident's view in words: what was received, and what came back with every deduction. */
export function depositSummary(d: Deposit): { received: string; outcome: string } {
  const received = `${rupees(d.amount)} received on ${dateLabel(d.receivedOn)} by ${RENT_METHOD_LABEL[d.method]}`;
  if (!d.refundedOn) return { received, outcome: 'Held by the hostel until you move out.' };
  const kept = d.deductions.length ? ` Kept: ${d.deductions.map((x) => `${rupees(x.amount)} for ${x.reason}`).join('; ')}.` : ' Nothing was kept.';
  return { received, outcome: `Refunded ${rupees(d.refundAmount)} on ${dateLabel(d.refundedOn)}.${kept}` };
}
