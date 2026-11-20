import { describe, expect, test } from 'bun:test';
import { canMatch, matchScore, type RoommateTraits, roommateProfileSchema } from '../src/roommates';

// PRP-16: who may be shown to whom, and how compatible they are.

const base: RoommateTraits = {
  gender: 'woman',
  sameGenderOnly: true,
  areas: ['Madhapur', 'Gachibowli'],
  budget: 12000,
  moveIn: '2026-12',
  food: 'veg',
  smoking: 'no',
  sleep: 'early',
  occupation: 'working',
  languages: ['Telugu', 'English'],
};
const other = (x: Partial<RoommateTraits>): RoommateTraits => ({ ...base, ...x });

describe('who may be shown to whom', () => {
  test('same-gender-only needs both genders stated and equal; "prefer not to say" never matches it', () => {
    expect(canMatch(base, other({}))).toBe(true);
    expect(canMatch(base, other({ gender: 'man', sameGenderOnly: false }))).toBe(false);
    expect(canMatch(base, other({ gender: 'unsaid', sameGenderOnly: false }))).toBe(false);
    expect(canMatch(other({ sameGenderOnly: false }), other({ gender: 'man', sameGenderOnly: false }))).toBe(true);
    // Either person's rule is enough to keep them apart.
    expect(canMatch(other({ sameGenderOnly: false }), other({ gender: 'man', sameGenderOnly: true }))).toBe(false);
  });

  test('an area in common, budgets within 25%, move-in within two months', () => {
    expect(canMatch(base, other({ areas: ['Kondapur'] }))).toBe(false);
    expect(canMatch(base, other({ budget: 15000 }))).toBe(true);
    expect(canMatch(base, other({ budget: 15001 }))).toBe(false);
    expect(canMatch(base, other({ moveIn: '2027-02' }))).toBe(true);
    expect(canMatch(base, other({ moveIn: '2027-03' }))).toBe(false);
    expect(canMatch(base, other({ moveIn: '2026-10' }))).toBe(true);
  });
});

describe('compatibility', () => {
  test('food 3, smoking 3, sleep 2, occupation 1, a shared language 1; "any" and "flexible" fit everyone', () => {
    expect(matchScore(base, other({}))).toBe(10);
    expect(matchScore(base, other({ food: 'nonveg' }))).toBe(7);
    expect(matchScore(base, other({ food: 'any', sleep: 'flexible' }))).toBe(10);
    expect(matchScore(base, other({ smoking: 'yes', sleep: 'late', occupation: 'student', languages: ['Hindi'] }))).toBe(3);
    expect(matchScore(base, other({ languages: ['english'] }))).toBe(10);
  });
});

describe('the profile', () => {
  test('up to 3 areas and 3 languages, a whole-rupee budget, a month, a short note', () => {
    const ok = { ...base, note: 'Quiet, cooks on weekends.' };
    expect(roommateProfileSchema.safeParse(ok).success).toBe(true);
    expect(roommateProfileSchema.safeParse({ ...ok, areas: [] }).success).toBe(false);
    expect(roommateProfileSchema.safeParse({ ...ok, areas: ['a', 'b', 'c', 'd'] }).success).toBe(false);
    expect(roommateProfileSchema.safeParse({ ...ok, budget: 999.5 }).success).toBe(false);
    expect(roommateProfileSchema.safeParse({ ...ok, moveIn: '2026-13' }).success).toBe(false);
    expect(roommateProfileSchema.safeParse({ ...ok, note: 'x'.repeat(281) }).success).toBe(false);
  });
});
