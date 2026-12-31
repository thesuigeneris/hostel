import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { setClock } from '../src/lib/clock';
import { grantStaff } from '../src/services/staff';
import { addListingPhoto, admin, newOwner, nextPhone } from './fixtures';
import { call, login, resetDb } from './helpers';

// The review queue in one call: each listing with its photos and rooms, instead of one detail call per listing.

let adminToken: string;

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-09T06:00:00Z');
  adminToken = await admin();
});

afterEach(() => setClock(null));

/** A listing its owner submitted, with two rooms and two photos. */
async function submitted(name: string) {
  const owner = await newOwner();
  const body = { name, area: 'Ameerpet', lat: 17.43, lng: 78.44, genderType: 'coliving', contactPhone: '9876500000', foodAvailable: true, amenities: ['WiFi'] };
  const id = (await call('/owner/hostels', { token: owner, body })).body.id as string;
  for (const [sharing, monthlyRent] of [['3-sharing', 7000], ['2-sharing', 9000]] as const) {
    await call(`/owner/hostels/${id}/rooms`, { token: owner, body: { sharing, monthlyRent, totalBeds: 4, bedsAvailable: 2, advanceAmount: 0 } });
  }
  await addListingPhoto(owner, id);
  await addListingPhoto(owner, id);
  expect((await call(`/owner/hostels/${id}/submit`, { token: owner, method: 'POST' })).status).toBe(200);
  return id;
}

describe('listing queue', () => {
  test('each listing comes with the photos and rooms its detail has, in the same order; paging and staff fees hold', async () => {
    await submitted('First Queue PG');
    await submitted('Second Queue PG');
    // Same order as the plain list: oldest first, then by id (the clock is pinned, so ids break the tie).
    const ids = (await call('/admin/hostels?status=pending', { token: adminToken })).body.map((h: { id: string }) => h.id);
    expect(ids).toHaveLength(2);

    const queue = await call('/admin/listing-queue?status=pending', { token: adminToken });
    expect(queue.status).toBe(200);
    expect(queue.body.map((h: { id: string }) => h.id)).toEqual(ids);
    for (const item of queue.body) {
      const detail = (await call(`/admin/hostels/${item.id}`, { token: adminToken })).body;
      expect(item.photos).toEqual(detail.photos);
      expect(item.roomTypes).toEqual(detail.roomTypes);
      expect(item.photos).toHaveLength(2);
      expect(item.roomTypes.map((r: { monthlyRent: number }) => r.monthlyRent)).toEqual([7000, 9000]);
      expect(item.platformFeePct).toBe(detail.platformFeePct);
    }

    const second = await call('/admin/listing-queue?status=pending&limit=1&offset=1', { token: adminToken });
    expect(second.body.map((h: { id: string }) => h.id)).toEqual([ids[1]]);
    expect((await call('/admin/listing-queue?status=rejected', { token: adminToken })).body).toEqual([]);

    const repPhone = nextPhone();
    await login(repPhone);
    await grantStaff(repPhone);
    const rep = await call('/admin/listing-queue?status=pending', { token: await login(repPhone) });
    expect(rep.status).toBe(200);
    expect(rep.body.every((h: { platformFeePct: number | null }) => h.platformFeePct === null)).toBe(true);
  });
});
