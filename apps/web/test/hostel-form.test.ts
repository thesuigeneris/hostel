import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import { ApiError, type HostelInput } from '@hostels/shared';

/**
 * The listing form's server actions, run outside Next with its server modules stubbed. A save the API refuses (a 409
 * when food is turned off while residents eat, or a field problem) must hand back everything the owner typed, so the
 * form shows their edits and the reason, not the stored listing.
 */

const redirects: string[] = [];
let answer: (input: HostelInput) => Promise<unknown> = async () => ({});

mock.module('server-only', () => ({}));
mock.module('next/navigation', () => ({
  redirect: (to: string) => {
    redirects.push(to);
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));
mock.module('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
mock.module('@/lib/api', () => ({
  PUBLIC_DATA_TAG: 'public-data',
  api: async () => ({ owner: { update: (_id: string, input: HostelInput) => answer(input), create: (input: HostelInput) => answer(input) } }),
}));

let actions: typeof import('../app/owner/actions');
beforeAll(async () => {
  actions = await import('../app/owner/actions');
});

afterEach(() => {
  redirects.length = 0;
});

function listingForm(extra: [string, string][] = []) {
  const form = new FormData();
  const fields: [string, string][] = [
    ['hostelId', 'hst_1'],
    ['name', 'Renamed Residency'],
    ['genderType', 'girls'],
    ['area', 'Madhapur'],
    ['address', 'Plot 9, new lane'],
    ['contactPhone', '9876543210'],
    ['whatsappPhone', ''],
    ['description', 'Quiet rooms near the metro.'],
    ['lat', '17.450000'],
    ['lng', '78.390000'],
    ['amenities', 'WiFi'],
    ['amenities', 'Lift'],
    ['moreAmenities', 'Rooftop'],
    ['rules', 'Gate closes at 11 pm'],
    ...extra,
  ];
  for (const [k, v] of fields) form.append(k, v);
  return form;
}

describe('saving the listing form', () => {
  test('a refused save keeps every value the owner sent, with the reason, and goes nowhere', async () => {
    answer = async () => {
      throw new ApiError(409, 'invalid_state', '2 plans here still include food.');
    };
    // Food unticked (no foodAvailable field) together with other edits in the same submission.
    const state = await actions.updateHostelAction(null, listingForm());
    expect(redirects).toEqual([]);
    expect(state).toEqual({
      error: '2 plans here still include food.',
      values: {
        name: 'Renamed Residency',
        description: 'Quiet rooms near the metro.',
        area: 'Madhapur',
        address: 'Plot 9, new lane',
        lat: 17.45,
        lng: 78.39,
        genderType: 'girls',
        amenities: ['WiFi', 'Lift', 'Rooftop'],
        rules: ['Gate closes at 11 pm'],
        contactPhone: '9876543210',
        whatsappPhone: null,
        foodAvailable: false,
      },
    });
  });

  test('a field problem on a new listing keeps what was typed too', async () => {
    answer = async () => {
      throw new ApiError(400, 'validation', 'Invalid input', [{ path: 'contactPhone', message: 'Enter a 10-digit mobile number' }]);
    };
    const state = await actions.createHostelAction(null, listingForm([['foodAvailable', 'on']]));
    expect(redirects).toEqual([]);
    expect(state?.error).toBe('Contact phone: Enter a 10-digit mobile number');
    expect(state?.values).toMatchObject({ name: 'Renamed Residency', foodAvailable: true, amenities: ['WiFi', 'Lift', 'Rooftop'] });
  });

  test('a save that works goes back to the page with its message; a real bug is not swallowed', async () => {
    answer = async () => ({ id: 'hst_1' });
    await expect(actions.updateHostelAction(null, listingForm())).rejects.toThrow('NEXT_REDIRECT');
    expect(redirects).toEqual(['/owner/hostels/hst_1?ok=Saved']);

    answer = async () => {
      throw new Error('boom');
    };
    await expect(actions.updateHostelAction(null, listingForm())).rejects.toThrow('boom');
  });
});
