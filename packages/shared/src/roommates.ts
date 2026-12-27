import { z } from 'zod';
import { isValidMonth } from './time';

/**
 * Finding a roommate (PRP-16). Contact details stay hidden until both people accept; these rules decide who is shown
 * to whom, and how well they fit.
 */

export const PERSON_GENDERS = ['woman', 'man', 'another', 'unsaid'] as const;
export const FOOD_HABITS = ['veg', 'nonveg', 'any'] as const;
export const SMOKING_HABITS = ['no', 'outside', 'yes'] as const;
export const SLEEP_HABITS = ['early', 'late', 'flexible'] as const;
export const OCCUPATIONS = ['student', 'working', 'other'] as const;
export type PersonGender = (typeof PERSON_GENDERS)[number];

export const PERSON_GENDER_LABEL: Record<PersonGender, string> = { woman: 'Woman', man: 'Man', another: 'Another gender', unsaid: 'Prefer not to say' };
export const FOOD_LABEL: Record<(typeof FOOD_HABITS)[number], string> = { veg: 'Vegetarian', nonveg: 'Non-vegetarian', any: 'Either' };
export const SMOKING_LABEL: Record<(typeof SMOKING_HABITS)[number], string> = { no: "Doesn't smoke", outside: 'Smokes outside only', yes: 'Smokes' };
export const SLEEP_LABEL: Record<(typeof SLEEP_HABITS)[number], string> = { early: 'Early sleeper', late: 'Late sleeper', flexible: 'Flexible hours' };
export const OCCUPATION_LABEL: Record<(typeof OCCUPATIONS)[number], string> = { student: 'Student', working: 'Working', other: 'Other' };

const monthField = z.string().refine(isValidMonth, 'Use YYYY-MM');

export const roommateProfileSchema = z.object({
  gender: z.enum(PERSON_GENDERS),
  sameGenderOnly: z.boolean(),
  areas: z.array(z.string().trim().min(1).max(60)).min(1, 'Choose at least one area').max(3, 'Choose up to 3 areas'),
  budget: z.number().int().min(1000, 'Your share is at least ₹1,000 a month').max(200_000),
  moveIn: monthField,
  food: z.enum(FOOD_HABITS),
  smoking: z.enum(SMOKING_HABITS),
  sleep: z.enum(SLEEP_HABITS),
  occupation: z.enum(OCCUPATIONS),
  languages: z.array(z.string().trim().min(1).max(30)).max(3, 'Up to 3 languages'),
  note: z.string().trim().max(280).default(''),
});
export type RoommateProfileInput = z.input<typeof roommateProfileSchema>;
export type RoommateTraits = Omit<z.output<typeof roommateProfileSchema>, 'note'>;

const monthIndex = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));

/**
 * Whether two people may be shown to each other at all. If either wants same-gender only, both must have stated the
 * same gender ("prefer not to say" never qualifies). Then: an area in common, budgets within 25%, move-in within two
 * months of each other.
 */
export function canMatch(a: RoommateTraits, b: RoommateTraits): boolean {
  if ((a.sameGenderOnly || b.sameGenderOnly) && (a.gender === 'unsaid' || a.gender !== b.gender)) return false;
  if (!a.areas.some((x) => b.areas.includes(x))) return false;
  if (Math.max(a.budget, b.budget) > 1.25 * Math.min(a.budget, b.budget)) return false;
  return Math.abs(monthIndex(a.moveIn) - monthIndex(b.moveIn)) <= 2;
}

/** How well two people fit, out of 10: food 3, smoking 3, sleep 2, occupation 1, a shared language 1. */
export function matchScore(a: RoommateTraits, b: RoommateTraits): number {
  const food = a.food === b.food || a.food === 'any' || b.food === 'any' ? 3 : 0;
  const smoking = a.smoking === b.smoking ? 3 : 0;
  const sleep = a.sleep === b.sleep || a.sleep === 'flexible' || b.sleep === 'flexible' ? 2 : 0;
  const occupation = a.occupation === b.occupation ? 1 : 0;
  const theirs = new Set(b.languages.map((l) => l.toLowerCase()));
  const language = a.languages.some((l) => theirs.has(l.toLowerCase())) ? 1 : 0;
  return food + smoking + sleep + occupation + language;
}

/** A profile as others see it: first name and initial, never a phone or full name. */
export type RoommateCard = RoommateTraits & { id: string; name: string; note: string; score: number; requested: boolean };
export type RoommateRequestView = {
  id: string;
  /** The other person. Their phone appears only once both have accepted. */
  person: { name: string; phone: string | null };
  note: string;
  direction: 'sent' | 'received';
  status: 'pending' | 'accepted' | 'closed';
  createdAt: string;
};
export type MyRoommateProfile = (RoommateTraits & { note: string; paused: boolean }) | null;

/** An unanswered request closes quietly after this many days (PRP-16, open question 2). */
export const ROOMMATE_REQUEST_DAYS = 14;
export const ROOMMATE_DAILY_REQUESTS = 10;

export const roommateRequestSchema = z.object({ note: z.string().trim().max(280).default('') });
export const roommateReportSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export const roommatePauseSchema = z.object({ paused: z.boolean() });

/** A report in the admin queue. The admin sees the full name, to act on it. */
export type AdminRoommateReport = {
  id: string;
  reason: string;
  createdAt: string;
  profile: { id: string; name: string; note: string; hidden: boolean };
};
