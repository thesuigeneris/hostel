import { z } from 'zod';
import { type ISODate, isValidDate } from './time';

/**
 * An owner's expenses and a month's profit (PRP-21). The profit is made only of numbers the owner entered or Hostels
 * recorded, each line named; it is a record, not accounts or tax advice.
 */

export const HOSTEL_EXPENSE_CATEGORIES = ['electricity', 'water', 'staff', 'food', 'repairs', 'building_rent', 'internet', 'cleaning', 'other'] as const;
export type HostelExpenseCategory = (typeof HOSTEL_EXPENSE_CATEGORIES)[number];
export const HOSTEL_EXPENSE_CATEGORY_LABEL: Record<HostelExpenseCategory, string> = {
  electricity: 'Electricity',
  water: 'Water',
  staff: 'Staff',
  food: 'Food and groceries',
  repairs: 'Repairs',
  building_rent: 'Building rent',
  internet: 'Internet',
  cleaning: 'Cleaning',
  other: 'Other',
};

/** An expense is dated today or earlier; the API passes its own clock. */
export function hostelExpenseInputSchemaOn(today: () => ISODate) {
  return z.object({
    spentOn: z
      .string()
      .refine(isValidDate, 'Use a YYYY-MM-DD date')
      .refine((d) => d <= today(), 'An expense can’t be dated in the future'),
    category: z.enum(HOSTEL_EXPENSE_CATEGORIES),
    amount: z.coerce.number<number>().int('Whole rupees only').min(1, 'At least ₹1').max(10_000_000),
    note: z.string().trim().max(300).default(''),
  });
}
export type HostelExpenseInput = z.input<ReturnType<typeof hostelExpenseInputSchemaOn>>;

export type HostelExpense = { id: string; hostelId: string; spentOn: ISODate; category: HostelExpenseCategory; amount: number; note: string; createdAt: string };

/** One named line of a month's profit. */
export type ProfitLine = { label: string; amount: number };
export type MonthProfit = { month: string; income: ProfitLine[]; costs: ProfitLine[]; totalIncome: number; totalCosts: number; profit: number };
