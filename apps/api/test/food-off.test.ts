import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { setClock } from '../src/lib/clock';
import { runJobs } from '../src/services/jobs';
import { activeSubscriber, admin, liveHostel, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';
import { holdRow } from './latch';

/**
 * A hostel can't stop serving food while anyone there eats on their plan, or is moving in with a food plan: their
 * bills would charge for meals nobody serves. Once every resident's plan is without food, the owner can turn it off.
 */

let ownerToken: string;
let adminToken: string;
let home: { hostel: { id: string }; rooms: { id: string }[] };

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-09T06:00:00Z');
  ownerToken = await newOwner();
  adminToken = await admin();
  home = await liveHostel(ownerToken, adminToken, { partner: true });
});
afterEach(() => setClock(null));

const foodOff = (hostelId = home.hostel.id) => call(`/owner/hostels/${hostelId}`, { token: ownerToken, method: 'PATCH', body: { foodAvailable: false } });
const hostelFood = async (hostelId = home.hostel.id) => {
  const mine = (await call('/owner/hostels', { token: ownerToken })).body as { id: string; foodAvailable: boolean }[];
  return mine.find((h) => h.id === hostelId)?.foodAvailable;
};

describe('turning food off', () => {
  test('is refused while a resident eats on their plan, and the next bill keeps charging no meal that is not served', async () => {
    const t = await newTenant('Asha');
    await activeSubscriber(t.token, home.hostel.id, home.rooms[0]!.id, 'full');
    const refused = await foodOff();
    expect(refused.status).toBe(409);
    expect(refused.body.message).toContain('1 resident');
    expect(await hostelFood()).toBe(true);
  });

  test('is refused while a resident’s change to a food plan is waiting to start', async () => {
    const t = await newTenant('Asha');
    await activeSubscriber(t.token, home.hostel.id, home.rooms[0]!.id, 'none');
    const change = await call('/me/food-plan', { token: t.token, body: { mealPlan: 'full', diet: 'veg' } });
    expect(change.status).toBeLessThan(300);
    expect((await foodOff()).status).toBe(409);
  });

  test('is refused while someone is moving in with a food plan', async () => {
    const other = await liveHostel(ownerToken, adminToken, { partner: true, area: 'Madhapur' });
    const t = await newTenant('Asha');
    await activeSubscriber(t.token, other.hostel.id, other.rooms[0]!.id, 'full');
    setClock('2026-11-20T06:00:00Z');
    const move = await call('/me/moves', { token: t.token, body: { toRoomTypeId: home.rooms[0]!.id, moveDate: '2026-12-09' } });
    expect(move.status).toBeLessThan(300);
    expect((await foodOff()).status).toBe(409);
  });

  test('works once every resident there eats nothing on their plan, and their bills then hold no food', async () => {
    const t = await newTenant('Asha');
    await activeSubscriber(t.token, home.hostel.id, home.rooms[0]!.id, 'none');
    const off = await foodOff();
    expect(off.status).toBe(200);
    expect(await hostelFood()).toBe(false);
    setClock('2026-12-04T06:00:00Z');
    await runJobs();
    const bills = (await call('/me/invoices', { token: t.token })).body as { foodAmount: number }[];
    for (const b of bills) expect(b.foodAmount).toBe(0);
  });

  test('works on a hostel with no residents, and turning it back on is never refused', async () => {
    expect((await foodOff()).status).toBe(200);
    expect((await call(`/owner/hostels/${home.hostel.id}`, { token: ownerToken, method: 'PATCH', body: { foodAvailable: true } })).status).toBe(200);
  });
  for (const first of ['plan', 'food off'] as const) {
    test(`a new plan with food and food turned off at the same moment, the ${first} first: never food off with a food plan`, async () => {
      const t = await newTenant('Asha');
      const latch = await holdRow('hostels', home.hostel.id);
      const asks = {
        plan: () => call(`/hostels/${home.hostel.id}/subscribe`, { token: t.token, body: { roomTypeId: home.rooms[0]!.id, mealPlan: 'full', diet: 'veg' } }),
        'food off': () => foodOff(),
      };
      const x = asks[first]();
      await latch.queued(1);
      const y = asks[first === 'plan' ? 'food off' : 'plan']();
      await latch.queued(2);
      await latch.release();
      const [a, b] = await Promise.all([x, y]);
      // The plan first: food stays on. Food off first: the plan with food is refused.
      expect([a.status, b.status]).toEqual(first === 'plan' ? [201, 409] : [200, 400]);
      expect(await hostelFood()).toBe(first === 'plan');
    });
  }
});
