import { describe, expect, test } from 'bun:test';
import { foodPartnerUpdateSchema, hostelInputSchema, hostelUpdateSchema, phoneSchema, roomTypeInputSchema, roomTypeUpdateSchema } from '../src';

describe('an update holds only what was sent', () => {
  test('no default is filled in for a field left out', () => {
    expect(hostelUpdateSchema.parse({ name: 'Sri Residency' })).toEqual({ name: 'Sri Residency' });
    expect(roomTypeUpdateSchema.parse({ monthlyRent: 9000 })).toEqual({ monthlyRent: 9000 });
    expect(foodPartnerUpdateSchema.parse({ name: 'Annapurna' })).toEqual({ name: 'Annapurna' });
    for (const s of [hostelUpdateSchema, roomTypeUpdateSchema, foodPartnerUpdateSchema]) expect(s.parse({})).toEqual({});
  });

  test('a new one still gets its defaults', () => {
    const input = { name: 'Sri Residency', area: 'Gachibowli', lat: 17.4, lng: 78.3, genderType: 'boys', contactPhone: '9876543210' };
    expect(hostelInputSchema.parse(input)).toMatchObject({ description: '', city: 'Hyderabad', address: '', amenities: [], rules: [], foodAvailable: false });
    expect(roomTypeInputSchema.parse({ sharing: 'private', monthlyRent: 9000, totalBeds: 2, bedsAvailable: 1 }).advanceAmount).toBe(0);
  });
});

describe('words for a rule with no message of its own', () => {
  const first = (r: { error?: { issues: { message: string }[] } }) => r.error?.issues[0]?.message;
  test.each([
    [{ name: 'ab' }, 'String must contain at least 3 character(s)'],
    [{ lat: 91 }, 'Number must be less than or equal to 90'],
    [{ name: null }, 'Expected string, received null'],
    [{ genderType: 'men' }, "Invalid enum value. Expected 'boys' | 'girls' | 'coliving', received 'men'"],
    [{ amenities: Array(31).fill('wifi') }, 'Array must contain at most 30 element(s)'],
  ])('%j', (input, message) => expect(first(hostelUpdateSchema.safeParse(input))).toBe(message));
  test('a missing field', () => expect(first(phoneSchema.safeParse(undefined))).toBe('Required'));
});
