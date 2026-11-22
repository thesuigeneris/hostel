import { describe, expect, test } from 'bun:test';
import { flatInputSchema, flatSearchSchema, flatSummary } from '../src/flats';

// PRP-17: what a listing must say for its kind, and the one line that describes it.

const base = { title: 'A bright place', area: 'Madhapur', address: 'Road 36, Madhapur', rent: 12000, furnishing: 'semi', availableFrom: '2026-12-01' };

describe('flat listings', () => {
  test('a whole flat needs its layout; a room needs its type and who it is for', () => {
    expect(flatInputSchema.safeParse({ ...base, kind: 'flat' }).success).toBe(false);
    expect(flatInputSchema.safeParse({ ...base, kind: 'flat', layout: '1bhk' }).success).toBe(true);
    expect(flatInputSchema.safeParse({ ...base, kind: 'room', roomType: 'private' }).success).toBe(false);
    expect(flatInputSchema.safeParse({ ...base, kind: 'room', roomType: 'private', roomFor: 'women' }).success).toBe(true);
  });

  test('rent is at least ₹500, and money is whole rupees', () => {
    expect(flatInputSchema.safeParse({ ...base, kind: 'flat', layout: '1rk', rent: 400 }).success).toBe(false);
    expect(flatInputSchema.safeParse({ ...base, kind: 'flat', layout: '1rk', rent: 12000.5 }).success).toBe(false);
  });

  test('search pages are capped at 50', () => {
    expect(flatSearchSchema.safeParse({ limit: 51 }).success).toBe(false);
    expect(flatSearchSchema.parse({})).toMatchObject({ limit: 20, offset: 0 });
  });

  test('the summary says what it is', () => {
    expect(flatSummary({ kind: 'flat', layout: '2bhk', roomType: null, roomFor: null, furnishing: 'semi' })).toBe('2 BHK apartment · Semi-furnished');
    expect(flatSummary({ kind: 'room', layout: null, roomType: 'private', roomFor: 'women', furnishing: 'full' })).toBe('Private room, Women only · Fully furnished');
    expect(flatSummary({ kind: 'room', layout: null, roomType: 'shared', roomFor: 'anyone', furnishing: 'none' })).toBe('Shared room · Unfurnished');
  });
});
