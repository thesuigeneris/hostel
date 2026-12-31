import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { setClock } from '../src/lib/clock';
import { activeSubscriber, admin, liveHostel, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';
import { holdRow } from './latch';

// A move in with food or a change to food, raced against food being turned off: never food off with a plan that eats.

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

const foodOff = (hostelId: string) => call(`/owner/hostels/${hostelId}`, { token: ownerToken, method: 'PATCH', body: { foodAvailable: false } });
const hostelFood = async (hostelId: string) => {
  const mine = (await call('/owner/hostels', { token: ownerToken })).body as { id: string; foodAvailable: boolean }[];
  return mine.find((h) => h.id === hostelId)?.foodAvailable;
};

describe('races', () => {
  for (const first of ['move', 'food off'] as const) {
    test(`a move in with food and food off at the destination together, ${first} first`, async () => {
      const other = await liveHostel(ownerToken, adminToken, { partner: true, area: 'Madhapur' });
      const t = await newTenant('Asha');
      await activeSubscriber(t.token, other.hostel.id, other.rooms[0]!.id, 'full');
      setClock('2026-11-20T06:00:00Z');
      const latch = await holdRow('hostels', home.hostel.id);
      const asks = {
        move: () => call('/me/moves', { token: t.token, body: { toRoomTypeId: home.rooms[0]!.id, moveDate: '2026-12-09' } }),
        'food off': () => foodOff(home.hostel.id),
      };
      const x = asks[first]();
      await latch.queued(1);
      const y = asks[first === 'move' ? 'food off' : 'move']();
      await latch.queued(2);
      await latch.release();
      const [a, b] = await Promise.all([x, y]);
      const moveRes = first === 'move' ? a : b;
      const offRes = first === 'move' ? b : a;
      // Never both.
      expect(moveRes.status < 300 && offRes.status < 300).toBe(false);
      expect(moveRes.status < 300 ? await hostelFood(home.hostel.id) : true).toBe(true);
    });
  }

  for (const first of ['change', 'food off'] as const) {
    test(`a change to a food plan and food off together, ${first} first`, async () => {
      const t = await newTenant('Asha');
      await activeSubscriber(t.token, home.hostel.id, home.rooms[0]!.id, 'none');
      const latch = await holdRow('hostels', home.hostel.id);
      const asks = {
        change: () => call('/me/food-plan', { token: t.token, body: { mealPlan: 'full', diet: 'veg' } }),
        'food off': () => foodOff(home.hostel.id),
      };
      const x = asks[first]();
      await latch.queued(1);
      const y = asks[first === 'change' ? 'food off' : 'change']();
      await latch.queued(2);
      await latch.release();
      const [a, b] = await Promise.all([x, y]);
      const ch = first === 'change' ? a : b;
      const off = first === 'change' ? b : a;
      expect(ch.status < 300 && off.status < 300).toBe(false);
    });
  }

  test('many residents at once: food changes, moves and food-off saves never deadlock', async () => {
    const other = await liveHostel(ownerToken, adminToken, { partner: true, area: 'Madhapur', rooms: [{ sharing: '2-sharing', monthlyRent: 9000, totalBeds: 20, bedsAvailable: 20 }] });
    const tenants = [];
    for (let i = 0; i < 6; i++) {
      const t = await newTenant(`T${i}`);
      await activeSubscriber(t.token, i % 2 ? home.hostel.id : other.hostel.id, i % 2 ? home.rooms[0]!.id : other.rooms[0]!.id, 'none');
      tenants.push({ t, at: i % 2 ? 'home' : 'other' });
    }
    setClock('2026-11-20T06:00:00Z');
    const reqs: Promise<{ status: number; body: { code?: string; message?: string } }>[] = [];
    for (const { t, at } of tenants) {
      reqs.push(call('/me/food-plan', { token: t.token, body: { mealPlan: 'full', diet: 'veg' } }));
      if (at === 'other') reqs.push(call('/me/moves', { token: t.token, body: { toRoomTypeId: home.rooms[0]!.id, moveDate: '2026-12-09' } }));
      else reqs.push(call('/me/moves', { token: t.token, body: { toRoomTypeId: other.rooms[0]!.id, moveDate: '2026-12-09' } }));
      reqs.push(foodOff(home.hostel.id), foodOff(other.hostel.id));
    }
    const out = await Promise.all(reqs);
    const fivehundreds = out.filter((r) => r.status >= 500);
    expect(fivehundreds).toEqual([]);
  });
});
