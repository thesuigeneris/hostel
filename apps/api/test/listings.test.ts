import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { addDays, istDate, PARTNER_STANDARD_IDS } from '@hostels/shared';
import { setClock } from '../src/lib/clock';
import { activeSubscriber, addListingPhoto, admin, liveHostel, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';

let ownerToken: string;
let adminToken: string;

beforeEach(async () => {
  await resetDb();
  ownerToken = await newOwner();
  adminToken = await admin();
});

describe('listing lifecycle', () => {
  test('draft → submit needs rooms and photos → admin approves → public', async () => {
    const h = await call('/owner/hostels', {
      token: ownerToken,
      body: { name: 'Lotus PG', area: 'Madhapur', lat: 17.45, lng: 78.39, genderType: 'girls', contactPhone: '9876500001' },
    });
    expect(h.status).toBe(201);
    expect(h.body).toMatchObject({ status: 'draft', partnerStatus: 'none', slug: 'lotus-pg-madhapur' });

    const early = await call(`/owner/hostels/${h.body.id}/submit`, { token: ownerToken, method: 'POST' });
    expect(early.body.error).toBe('invalid_state');
    expect(early.body.message).toContain('room type');

    await call(`/owner/hostels/${h.body.id}/rooms`, {
      token: ownerToken,
      body: { sharing: '3-sharing', monthlyRent: 7000, advanceAmount: 7000, totalBeds: 9, bedsAvailable: 3 },
    });
    await addListingPhoto(ownerToken, h.body.id);
    expect((await call(`/owner/hostels/${h.body.id}/submit`, { token: ownerToken, method: 'POST' })).body.status).toBe('pending');
    expect((await call('/hostels/lotus-pg-madhapur')).status).toBe(404);

    const queue = await call('/admin/hostels?status=pending', { token: adminToken });
    expect(queue.body.map((x: { id: string }) => x.id)).toEqual([h.body.id]);
    await call(`/admin/hostels/${h.body.id}/approve`, { token: adminToken, method: 'POST' });

    const pub = await call('/hostels/lotus-pg-madhapur');
    expect(pub.status).toBe(200);
    expect(pub.body).toMatchObject({ status: 'live', isVerified: false, transparency: null });
    expect(pub.body.roomTypes[0]).toMatchObject({ advanceAmount: 7000, bedsAvailable: 3 });
    expect(pub.body.ratings).toMatchObject({ rating: null, reviewCount: 0 });

    // Editing a live listing keeps it live.
    const edited = await call(`/owner/hostels/${h.body.id}`, { token: ownerToken, method: 'PATCH', body: { description: 'Updated' } });
    expect(edited.body.status).toBe('live');
  });

  test('rejection carries a reason and editing returns it to draft', async () => {
    const h = await call('/owner/hostels', {
      token: ownerToken,
      body: { name: 'Shady Stay', area: 'Ameerpet', lat: 17.43, lng: 78.44, genderType: 'boys', contactPhone: '9876500002' },
    });
    await call(`/owner/hostels/${h.body.id}/rooms`, { token: ownerToken, body: { sharing: '4-sharing', monthlyRent: 5000, totalBeds: 4, bedsAvailable: 4 } });
    await addListingPhoto(ownerToken, h.body.id);
    await call(`/owner/hostels/${h.body.id}/submit`, { token: ownerToken, method: 'POST' });
    const rej = await call(`/admin/hostels/${h.body.id}/reject`, { token: adminToken, body: { reason: 'Photos look like stock images' } });
    expect(rej.body).toMatchObject({ status: 'rejected', rejectionReason: 'Photos look like stock images' });
    const edit = await call(`/owner/hostels/${h.body.id}`, { token: ownerToken, method: 'PATCH', body: { name: 'Sunny Stay' } });
    expect(edit.body).toMatchObject({ status: 'draft', rejectionReason: null });
  });

  test('owners only touch their own hostels and rooms', async () => {
    const { hostel, rooms } = await liveHostel(ownerToken, adminToken);
    const other = await newOwner();
    expect((await call(`/owner/hostels/${hostel.id}`, { token: other })).status).toBe(404);
    expect((await call(`/owner/rooms/${rooms[0].id}`, { token: other, method: 'PATCH', body: { bedsAvailable: 0 } })).status).toBe(404);
    const { token: tenant } = await newTenant();
    expect((await call('/owner/hostels', { token: tenant })).status).toBe(403);
  });

  test('beds free cannot exceed total', async () => {
    const { rooms } = await liveHostel(ownerToken, adminToken);
    const bad = await call(`/owner/rooms/${rooms[0].id}`, { token: ownerToken, method: 'PATCH', body: { bedsAvailable: 99 } });
    expect(bad.status).toBe(400);
    const ok = await call(`/owner/rooms/${rooms[0].id}`, { token: ownerToken, method: 'PATCH', body: { bedsAvailable: 0 } });
    expect(ok.body.bedsAvailable).toBe(0);
  });
});

describe('partner flow', () => {
  test('apply → verify sets the fee, zeroes advances and starts the Partner plan with a free month', async () => {
    const { hostel } = await liveHostel(ownerToken, adminToken, {
      rooms: [{ sharing: '2-sharing', monthlyRent: 9000, advanceAmount: 18000, totalBeds: 4, bedsAvailable: 2 }],
    });
    expect((await call(`/owner/hostels/${hostel.id}/partner`, { token: ownerToken, method: 'POST' })).body.partnerStatus).toBe('applied');
    expect((await call(`/owner/hostels/${hostel.id}/partner`, { token: ownerToken, method: 'POST' })).body.error).toBe('invalid_state');
    const v = await call(`/admin/hostels/${hostel.id}/partner/verify`, { token: adminToken, body: { platformFeePct: 12, checklist: PARTNER_STANDARD_IDS } });
    expect(v.body).toMatchObject({ partnerStatus: 'verified', platformFeePct: 12 });

    const detail = await call(`/hostels/${hostel.slug}`);
    expect(detail.body.isVerified).toBe(true);
    expect(detail.body.roomTypes[0].advanceAmount).toBe(0);

    const plan = await call(`/owner/hostels/${hostel.id}/plan`, { token: ownerToken });
    expect(plan.body).toMatchObject({ price: 1999, inTrial: true, partnerStatus: 'verified' });
    expect(plan.body.plan.plan).toBe('partner');
  });

  test('a draft cannot apply; rejection records the reason', async () => {
    const h = await call('/owner/hostels', {
      token: ownerToken,
      body: { name: 'Draft House', area: 'Kondapur', lat: 17.47, lng: 78.36, genderType: 'boys', contactPhone: '9876500003' },
    });
    expect((await call(`/owner/hostels/${h.body.id}/partner`, { token: ownerToken, method: 'POST' })).body.error).toBe('invalid_state');
    const { hostel } = await liveHostel(ownerToken, adminToken);
    await call(`/owner/hostels/${hostel.id}/partner`, { token: ownerToken, method: 'POST' });
    const r = await call(`/admin/hostels/${hostel.id}/partner/reject`, { token: adminToken, body: { reason: 'Kitchen not inspected' } });
    expect(r.body).toMatchObject({ partnerStatus: 'rejected', rejectionReason: 'Kitchen not inspected' });
  });
});

describe('search', () => {
  beforeEach(async () => {
    await liveHostel(ownerToken, adminToken, {
      name: 'Alpha', area: 'Gachibowli', lat: 17.4401, lng: 78.3489, partner: true, genderType: 'boys',
      rooms: [{ sharing: '2-sharing', monthlyRent: 12000, totalBeds: 4, bedsAvailable: 2 }],
    });
    await liveHostel(ownerToken, adminToken, {
      name: 'Bravo', area: 'Ameerpet', lat: 17.4375, lng: 78.4483, genderType: 'girls', foodAvailable: false,
      rooms: [{ sharing: '4-sharing', monthlyRent: 5500, totalBeds: 8, bedsAvailable: 0 }, { sharing: 'private', monthlyRent: 15000, totalBeds: 2, bedsAvailable: 1 }],
    });
    await liveHostel(ownerToken, adminToken, {
      name: 'Charlie', area: 'Madhapur', lat: 17.4483, lng: 78.3915, genderType: 'coliving',
      rooms: [{ sharing: '3-sharing', monthlyRent: 8000, totalBeds: 6, bedsAvailable: 3 }],
    });
  });

  const names = (body: { items: { name: string }[] }) => body.items.map((i) => i.name);

  test('filters', async () => {
    expect(names((await call('/hostels?area=ameerpet')).body)).toEqual(['Bravo']);
    expect(names((await call('/hostels?verified=true')).body)).toEqual(['Alpha']);
    expect(names((await call('/hostels?gender=girls')).body)).toEqual(['Bravo']);
    expect(names((await call('/hostels?food=true&sort=rent_asc')).body)).toEqual(['Charlie', 'Alpha']);
    expect(names((await call('/hostels?maxRent=9000&sort=rent_asc')).body)).toEqual(['Bravo', 'Charlie']);
    expect(names((await call('/hostels?sharing=private')).body)).toEqual(['Bravo']);
    expect(names((await call('/hostels?q=char')).body)).toEqual(['Charlie']);
  });

  test('only live listings are searchable, and an area with none returns an empty page', async () => {
    const pending = await call('/owner/hostels', {
      token: ownerToken,
      body: { name: 'Delta', area: 'Gachibowli', lat: 17.44, lng: 78.35, genderType: 'boys', contactPhone: '9876500004' },
    });
    await call(`/owner/hostels/${pending.body.id}/rooms`, { token: ownerToken, body: { sharing: '2-sharing', monthlyRent: 9000, totalBeds: 4, bedsAvailable: 4 } });
    await addListingPhoto(ownerToken, pending.body.id);
    expect((await call(`/owner/hostels/${pending.body.id}/submit`, { token: ownerToken, method: 'POST' })).body.status).toBe('pending');

    expect((await call('/hostels?q=delta')).body).toMatchObject({ total: 0, items: [] });
    expect(names((await call('/hostels?area=gachibowli')).body)).toEqual(['Alpha']);
    expect((await call('/hostels?area=Kondapur')).body).toMatchObject({ total: 0, items: [] });
  });

  test('rent bounds include a room at exactly that rent', async () => {
    expect(names((await call('/hostels?maxRent=8000&sort=rent_asc')).body)).toEqual(['Bravo', 'Charlie']);
    expect(names((await call('/hostels?minRent=12000&sort=rent_asc')).body)).toEqual(['Alpha', 'Bravo']);
  });

  test('summaries carry the cheapest matching room, beds free and the cover photo', async () => {
    const res = await call('/hostels?q=bravo');
    expect(res.body.items[0]).toMatchObject({ minRent: 5500, bedsAvailable: 1, coverPhotoUrl: expect.stringMatching(/\/uploads\/pho_[a-z0-9]{16}\.png$/), isVerified: false });
    expect(res.body.items[0].sharingTypes.sort()).toEqual(['4-sharing', 'private']);
    const filtered = await call('/hostels?q=bravo&sharing=private');
    expect(filtered.body.items[0].minRent).toBe(15000);
    expect(filtered.body.items[0].sharingTypes).toEqual(['private']);
    expect((await call('/hostels?q=bravo&maxRent=8000')).body.items[0].sharingTypes).toEqual(['4-sharing']);
  });

  test('near me sorts by haversine distance and filters by radius', async () => {
    // From HiTech City: Madhapur ~1.6 km, Gachibowli ~3 km, Ameerpet ~7.5 km.
    const res = await call('/hostels?lat=17.4435&lng=78.3772&sort=distance');
    expect(names(res.body)).toEqual(['Charlie', 'Alpha', 'Bravo']);
    expect(res.body.items[0].distanceKm).toBeGreaterThan(1);
    expect(res.body.items[0].distanceKm).toBeLessThan(2.5);
    expect(res.body.items[2].distanceKm).toBeGreaterThan(6);
    expect(names((await call('/hostels?lat=17.4435&lng=78.3772&radiusKm=4&sort=distance')).body)).toEqual(['Charlie', 'Alpha']);
  });

  test('recommended puts verified partners first; pagination reports the total', async () => {
    const res = await call('/hostels?limit=2');
    expect(res.body.total).toBe(3);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.items[0].name).toBe('Alpha');
    expect((await call('/hostels?limit=2&page=2')).body.items).toHaveLength(1);
    expect((await call('/hostels?sort=nope')).status).toBe(400);
  });

  test('areas list', async () => {
    const res = await call('/areas');
    expect(res.body.map((a: { area: string }) => a.area)).toEqual(['Ameerpet', 'Gachibowli', 'Madhapur']);
    expect(res.body[0].slug).toBe('ameerpet');
  });

  test('sitemap data lists each live hostel by slug and area, and the areas; a draft is left out', async () => {
    const draft = await call('/owner/hostels', {
      token: ownerToken,
      body: { name: 'Delta', area: 'Kondapur', lat: 17.46, lng: 78.36, genderType: 'boys', contactPhone: '9876500004' },
    });
    expect(draft.status).toBe(201);
    const res = await call('/sitemap-data');
    expect(res.status).toBe(200);
    const hostels = res.body.hostels as { slug: string; area: string }[];
    expect(hostels.map((h) => h.area).sort()).toEqual(['Ameerpet', 'Gachibowli', 'Madhapur']);
    expect(hostels.every((h) => Object.keys(h).sort().join() === 'area,slug')).toBe(true);
    const searchable = ((await call('/hostels?limit=50')).body.items as { slug: string }[]).map((h) => h.slug);
    expect(hostels.map((h) => h.slug).sort()).toEqual(searchable.sort());
    expect(hostels.map((h) => h.slug)).not.toContain(draft.body.slug);
    expect(res.body.areas).toEqual((await call('/areas')).body);
  });
});

describe('visit requests', () => {
  test('tenant requests, owner moves it through the inbox', async () => {
    const { hostel } = await liveHostel(ownerToken, adminToken);
    const { token } = await newTenant('Visitor');
    // Visits can be asked for up to 90 days ahead, so the dates follow today.
    const v = await call(`/hostels/${hostel.id}/visits`, { token, body: { preferredDate: addDays(istDate(), 10), message: 'Evening please' } });
    expect(v.status).toBe(201);
    expect((await call(`/hostels/${hostel.id}/visits`, { token, body: { preferredDate: addDays(istDate(), 11) } })).body.error).toBe('invalid_state');
    expect((await call(`/hostels/${hostel.id}/visits`, { token, body: { preferredDate: '2000-01-01' } })).status).toBe(400);

    const inbox = await call('/owner/visits?status=new', { token: ownerToken });
    expect(inbox.body).toHaveLength(1);
    expect(inbox.body[0].visitor.name).toBe('Visitor');
    const moved = await call(`/owner/visits/${v.body.id}`, { token: ownerToken, method: 'PATCH', body: { status: 'contacted' } });
    expect(moved.body.status).toBe('contacted');
    expect((await call('/me/visits', { token })).body[0].status).toBe('contacted');
    const stranger = await newOwner();
    expect((await call(`/owner/visits/${v.body.id}`, { token: stranger, method: 'PATCH', body: { status: 'closed' } })).status).toBe(404);
  });
});

describe('bed count freshness', () => {
  afterEach(() => setClock(null));

  test('records when beds change: owner edits of bed counts and subscriptions, not other edits', async () => {
    const { token: tenantToken } = await newTenant();
    setClock('2026-11-02T04:30:00Z');
    const { hostel, rooms } = await liveHostel(ownerToken, adminToken, { partner: true });
    const roomId = rooms[0].id as string;
    expect(rooms[0].bedsUpdatedAt).toBe('2026-11-02T04:30:00.000Z');

    // A rent change is not a bed change.
    setClock('2026-11-03T04:30:00Z');
    const rent = await call(`/owner/rooms/${roomId}`, { token: ownerToken, method: 'PATCH', body: { monthlyRent: 11000 } });
    expect(rent.body.bedsUpdatedAt).toBe('2026-11-02T04:30:00.000Z');

    setClock('2026-11-04T04:30:00Z');
    const beds = await call(`/owner/rooms/${roomId}`, { token: ownerToken, method: 'PATCH', body: { bedsAvailable: 4 } });
    expect(beds.body.bedsUpdatedAt).toBe('2026-11-04T04:30:00.000Z');

    // Taking a bed through a subscription updates it too, and the public page shows it.
    setClock('2026-11-05T04:30:00Z');
    await activeSubscriber(tenantToken, hostel.id, roomId);
    const pub = await call(`/hostels/${hostel.slug}`);
    expect(pub.body.roomTypes[0]).toMatchObject({ bedsAvailable: 3, bedsUpdatedAt: '2026-11-05T04:30:00.000Z' });
  });
});

describe('room edits while beds are being booked', () => {
  const edit = (roomId: string, body: Record<string, unknown>) => call(`/owner/rooms/${roomId}`, { token: ownerToken, method: 'PATCH', body });
  const subscribe = (token: string, hostelId: string, roomTypeId: string) =>
    call(`/hostels/${hostelId}/subscribe`, { token, body: { roomTypeId, mealPlan: 'none' } });

  test('saving a form opened before a booking never gives the booked bed back', async () => {
    const { hostel, rooms } = await liveHostel(ownerToken, adminToken, { partner: true });
    const room = rooms[0] as { id: string; totalBeds: number; bedsAvailable: number };
    const form = { monthlyRent: 10000, advanceAmount: 0, totalBeds: room.totalBeds, bedsAvailable: room.bedsAvailable };
    const was = { totalBedsWas: room.totalBeds, bedsAvailableWas: room.bedsAvailable };

    // The owner's form shows 5 free; a tenant takes one before the owner saves a rent change.
    const { token } = await newTenant();
    expect((await subscribe(token, hostel.id, room.id)).status).toBe(201);
    const rentOnly = await edit(room.id, { ...form, ...was, monthlyRent: 12000 });
    expect(rentOnly.status).toBe(200);
    expect(rentOnly.body).toMatchObject({ monthlyRent: 12000, bedsAvailable: 4, totalBeds: 10 });

    // A real change from the same stale form applies as a difference: two people left (5 → 7 on the form) → 6.
    const freed = await edit(room.id, { ...form, ...was, bedsAvailable: 7 });
    expect(freed.body).toMatchObject({ bedsAvailable: 6, totalBeds: 10 });
  });

  test('rent edits racing bookings keep every booked bed taken', async () => {
    const { hostel, rooms } = await liveHostel(ownerToken, adminToken, { partner: true });
    const roomId = rooms[0].id as string;
    const tenants = await Promise.all(Array.from({ length: 4 }, () => newTenant()));
    const results = await Promise.all([
      ...tenants.map((t) => subscribe(t.token, hostel.id, roomId)),
      ...[11000, 11500, 12000, 12500].map((monthlyRent) => edit(roomId, { monthlyRent })),
    ]);
    expect(results.every((r) => r.status === 200 || r.status === 201)).toBe(true);
    expect((await call(`/hostels/${hostel.slug}`)).body.roomTypes[0].bedsAvailable).toBe(1);
  });

  test('beds held by plans cannot be removed or marked free, and the refusal says why', async () => {
    const { hostel, rooms } = await liveHostel(ownerToken, adminToken, {
      partner: true,
      rooms: [{ sharing: '2-sharing', monthlyRent: 10000, totalBeds: 10, bedsAvailable: 5 }],
    });
    const roomId = rooms[0].id as string;
    for (const t of await Promise.all([newTenant(), newTenant()])) await activeSubscriber(t.token, hostel.id, roomId, 'none');
    // 10 beds, 3 free, 2 held by plans.

    const shrink = await edit(roomId, { totalBeds: 1, totalBedsWas: 10 });
    expect(shrink.status).toBe(409);
    expect(shrink.body.error).toBe('invalid_state');
    expect(shrink.body.message).toContain("total beds can't go below 2");

    const allFree = await edit(roomId, { bedsAvailable: 10, bedsAvailableWas: 3 });
    expect(allFree.status).toBe(409);
    expect(allFree.body.message).toBe('At most 8 of 10 beds can be free: 2 are taken by tenants with a plan');

    const negative = await edit(roomId, { bedsAvailable: 0, bedsAvailableWas: 5 });
    expect(negative.status).toBe(400);

    // Nothing changed, and the largest allowed values still work.
    expect((await call(`/hostels/${hostel.slug}`)).body.roomTypes[0]).toMatchObject({ totalBeds: 10, bedsAvailable: 3 });
    expect((await edit(roomId, { bedsAvailable: 8 })).body.bedsAvailable).toBe(8);
    expect((await edit(roomId, { totalBeds: 2, bedsAvailable: 0 })).body).toMatchObject({ totalBeds: 2, bedsAvailable: 0 });
  });

  test('ten identical saves sent at once change the beds once', async () => {
    const { hostel, rooms } = await liveHostel(ownerToken, adminToken, { partner: true });
    const roomId = rooms[0].id as string;
    const save = { bedsAvailable: 4, bedsAvailableWas: 5, saveId: 'save-burst-0001' };
    const results = await Promise.all(Array.from({ length: 10 }, () => edit(roomId, save)));
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(200));
    expect(results.every((r) => r.body.bedsAvailable === 4)).toBe(true);
    expect((await call(`/hostels/${hostel.slug}`)).body.roomTypes[0]).toMatchObject({ totalBeds: 10, bedsAvailable: 4 });
  });

  test('a repeated save after a booking leaves the booking in place, and a new save still applies', async () => {
    const { hostel, rooms } = await liveHostel(ownerToken, adminToken, { partner: true });
    const roomId = rooms[0].id as string;
    const first = { bedsAvailable: 4, bedsAvailableWas: 5, saveId: 'save-repeat-0001' };
    expect((await edit(roomId, first)).body.bedsAvailable).toBe(4);
    const { token } = await newTenant();
    expect((await subscribe(token, hostel.id, roomId)).status).toBe(201);

    const repeat = await edit(roomId, first);
    expect(repeat.status).toBe(200);
    expect(repeat.body).toMatchObject({ totalBeds: 10, bedsAvailable: 3 });

    const next = await edit(roomId, { bedsAvailable: 5, bedsAvailableWas: 3, saveId: 'save-repeat-0002' });
    expect(next.body.bedsAvailable).toBe(5);
    const unkeyed = await edit(roomId, { bedsAvailable: 6, bedsAvailableWas: 5 });
    expect(unkeyed.body.bedsAvailable).toBe(6);
    expect((await edit(roomId, { bedsAvailable: 7, bedsAvailableWas: 6 })).body.bedsAvailable).toBe(7);
  });

  test('a refused save keeps its id unused, so the corrected retry applies', async () => {
    const { rooms } = await liveHostel(ownerToken, adminToken, { partner: true });
    const roomId = rooms[0].id as string;
    const refused = await edit(roomId, { bedsAvailable: 0, bedsAvailableWas: 6, saveId: 'save-refused-01' });
    expect(refused.status).toBe(400);
    const retry = await edit(roomId, { bedsAvailable: 3, bedsAvailableWas: 5, saveId: 'save-refused-01' });
    expect(retry.status).toBe(200);
    expect(retry.body.bedsAvailable).toBe(3);
  });

  test('a save id must be 8 to 64 characters and is never returned', async () => {
    const { hostel, rooms } = await liveHostel(ownerToken, adminToken, { partner: true });
    const roomId = rooms[0].id as string;
    for (const saveId of ['', 'short', '        x', 'x'.repeat(65)]) {
      const bad = await edit(roomId, { bedsAvailable: 4, bedsAvailableWas: 5, saveId });
      expect(bad.status).toBe(400);
      expect(bad.body.error).toBe('validation');
    }
    const longest = await edit(roomId, { bedsAvailable: 4, bedsAvailableWas: 5, saveId: 'x'.repeat(64) });
    expect(longest.status).toBe(200);
    expect(longest.body).not.toHaveProperty('lastSaveId');
    expect((await call(`/hostels/${hostel.slug}`)).body.roomTypes[0]).not.toHaveProperty('lastSaveId');

    const { token } = await newTenant();
    await activeSubscriber(token, hostel.id, roomId, 'none');
    const mine = await call('/me/subscription', { token });
    expect(mine.body.roomType).toMatchObject({ id: roomId, bedsAvailable: 3 });
    expect(mine.body.roomType).not.toHaveProperty('lastSaveId');
  });
});
