import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { clock, setClock } from '../src/lib/clock';
import { runJobs } from '../src/services/jobs';
import { activeSubscriber, admin, liveHostel, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';

/**
 * A resident keeps the rent they pay until a rise has been known for 30 days: it was charged on the next bill, five
 * days later at worst, with nothing said. New residents pay the new price at once, and a cut helps everyone at once.
 * Plans here start on 9 Nov 2026, so bills start on the 9th and are made on the 4th.
 */

let ownerToken: string;
let home: { hostel: { id: string }; rooms: { id: string }[] };
let other: typeof home;

beforeEach(async () => {
  await resetDb();
  minute = 0;
  setClock('2026-11-09T06:00:00Z');
  ownerToken = await newOwner();
  const adminToken = await admin();
  home = await liveHostel(ownerToken, adminToken, { partner: true });
  other = await liveHostel(ownerToken, adminToken, { partner: true, area: 'Madhapur' });
});

afterEach(() => setClock(null));

const on = async (day: string) => {
  setClock(`${day}T06:00:00Z`);
  await runJobs();
};
/** Minutes of the day pass between a plan and the changes after it, as they do outside a test. */
let minute = 0;
const setRent = (monthlyRent: number, room = home.rooms[0]!.id, extra = {}) => {
  setClock(new Date(clock.now().getTime() + ++minute * 60_000).toISOString());
  return call(`/owner/rooms/${room}`, { token: ownerToken, method: 'PATCH', body: { monthlyRent, ...extra } });
};
const resident = async () => (await newTenant()).token;
const joined = async () => {
  const token = await resident();
  await activeSubscriber(token, home.hostel.id, home.rooms[0]!.id, 'none');
  return token;
};
const plan = async (token: string) => (await call('/me/subscription', { token })).body;
/** Rent on each bill, oldest first. */
const rents = async (token: string) => ((await call('/me/invoices', { token })).body as { rentAmount: number }[]).map((b) => b.rentAmount).reverse();

describe('a higher rent', () => {
  test('reaches a resident on the first bill at least 30 days later, and they see it from the day it is set', async () => {
    const token = await joined();
    setClock('2026-12-03T06:00:00Z'); // the day before December's bill is made
    expect((await setRent(12_000)).body.monthlyRent).toBe(12_000);
    expect(await plan(token)).toMatchObject({ rent: 10_000, rentChanges: [{ was: 10_000, rent: 12_000, from: '2027-01-09', room: 'this' }], roomType: { monthlyRent: 12_000 } });
    await on('2026-12-04');
    expect(await plan(token)).toMatchObject({ rent: 10_000, rentChanges: [{ was: 10_000, rent: 12_000, from: '2027-01-09', room: 'this' }] });
    await on('2027-01-04');
    expect(await rents(token)).toEqual([10_000, 10_000, 12_000]);
    setClock('2027-01-09T06:00:00Z');
    expect(await plan(token)).toMatchObject({ rent: 12_000, rentChanges: [] });
  });

  test('30 days to the bill is enough, 29 is not', async () => {
    for (const [day, january] of [['2026-12-10', 12_000], ['2026-12-11', 10_000]] as const) {
      setClock('2026-11-09T06:00:00Z');
      home = await liveHostel(ownerToken, await admin(), { partner: true });
      const token = await joined();
      await on('2026-12-04');
      setClock(`${day}T06:00:00Z`);
      await setRent(12_000, home.rooms[0]!.id, { bedsAvailable: 1 });
      await on('2027-01-04');
      expect((await rents(token))[2]).toBe(january);
      await on('2027-02-04');
      expect((await rents(token))[3]).toBe(12_000);
    }
  });

  test('is what new residents pay from the first bill, and on', async () => {
    await setRent(12_000);
    const token = await joined();
    await on('2026-12-04');
    expect(await rents(token)).toEqual([12_000, 12_000]);
    expect((await plan(token)).rentChanges).toEqual([]);
  });

  test('two rises in a month each wait their own 30 days', async () => {
    const token = await joined();
    setClock('2026-12-05T06:00:00Z');
    await setRent(11_000);
    setClock('2026-12-20T06:00:00Z');
    await setRent(12_000);
    // Both are told from the day they are set.
    expect((await plan(token)).rentChanges).toEqual([
      { was: 10_000, rent: 11_000, from: '2027-01-09', room: 'this' },
      { was: 11_000, rent: 12_000, from: '2027-02-09', room: 'this' },
    ]);
    for (const day of ['2026-12-04', '2027-01-04', '2027-02-04']) await on(day);
    expect(await rents(token)).toEqual([10_000, 10_000, 11_000, 12_000]);
  });
});

describe('a lower rent', () => {
  test('is on the next bill, and the resident sees it', async () => {
    const token = await joined();
    await setRent(9_000);
    expect(await plan(token)).toMatchObject({ rent: 10_000, rentChanges: [{ was: 10_000, rent: 9_000, from: '2026-12-09', room: 'this' }] });
    await on('2026-12-04');
    expect(await rents(token)).toEqual([10_000, 9_000]);
  });

  test('a wrong price put right a moment later changes no resident’s bill', async () => {
    const token = await joined();
    await setRent(1_000);
    await setRent(10_000);
    expect((await plan(token)).rentChanges).toEqual([]);
    await on('2026-12-04');
    expect(await rents(token)).toEqual([10_000, 10_000]);
  });
});

describe('with a move', () => {
  test('the new room keeps the rent it had when the move was agreed, until the notice is over', async () => {
    const token = await joined();
    setClock('2026-12-01T06:00:00Z');
    await setRent(8_000, other.rooms[0]!.id);
    const move = await call('/me/moves', { token, body: { toRoomTypeId: other.rooms[0]!.id, moveDate: '2026-12-09' } });
    expect(move.status).toBe(201);
    await setRent(9_500, other.rooms[0]!.id);
    expect((await plan(token)).rentChanges).toEqual([{ was: 8_000, rent: 9_500, from: '2027-01-09', room: 'new' }]);
    await on('2026-12-04');
    await on('2026-12-09');
    expect(await plan(token)).toMatchObject({ rent: 8_000, rentChanges: [{ was: 8_000, rent: 9_500, from: '2027-01-09', room: 'this' }] });
    await on('2027-01-04');
    expect(await rents(token)).toEqual([10_000, 8_000, 9_500]);
  });

  test('a move months ahead: a rise there is told at once, and so is one here before it', async () => {
    const token = await joined();
    const move = await call('/me/moves', { token, body: { toRoomTypeId: other.rooms[0]!.id, moveDate: '2027-02-09' } });
    expect(move.status).toBe(201);
    expect((await plan(token)).rentChanges).toEqual([]); // the move itself is no change of a rent
    setClock('2026-11-20T06:00:00Z');
    await setRent(13_000, other.rooms[0]!.id);
    await setRent(12_000);
    const told = [
      { was: 10_000, rent: 12_000, from: '2027-01-09', room: 'this' },
      { was: 10_000, rent: 13_000, from: '2027-02-09', room: 'new' },
    ];
    expect((await plan(token)).rentChanges).toEqual(told);
    await on('2026-12-04');
    await on('2027-01-04');
    expect((await plan(token)).rentChanges).toEqual(told);
    await on('2027-02-04');
    expect(await rents(token)).toEqual([10_000, 10_000, 12_000, 13_000]);
  });

  test('a rise here that only counts if the move falls through is told as that, and charged only then', async () => {
    const token = await joined();
    await call('/me/moves', { token, body: { toRoomTypeId: other.rooms[0]!.id, moveDate: '2027-01-09' } });
    setClock('2026-12-05T06:00:00Z');
    await setRent(14_000);
    expect((await plan(token)).rentChanges).toEqual([{ was: 10_000, rent: 14_000, from: '2027-01-09', room: 'if_staying' }]);
    await on('2027-01-04');
    expect((await plan(token)).rentChanges).toEqual([{ was: 10_000, rent: 14_000, from: '2027-01-09', room: 'if_staying' }]);
    // The other hostel stops taking residents before the day.
    await getDb().update(schema.hostels).set({ partnerStatus: 'none' }).where(eq(schema.hostels.id, other.hostel.id));
    await on('2027-01-09');
    expect((await rents(token)).at(-1)).toBe(14_000);
    expect((await plan(token)).cancelledMove).not.toBeNull();
  });
});
