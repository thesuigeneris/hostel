import { afterEach, beforeEach, expect, test } from 'bun:test';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { runJobs } from '../src/services/jobs';
import { activeSubscriber, admin, liveHostel, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';

/** Moves that start with a billing month, and rent rises with notice, at once. Bills start on the 9th. */

let owner: string;
let home: { hostel: { id: string }; rooms: { id: string }[] };
let other: typeof home;

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-09T06:00:00Z');
  owner = await newOwner();
  const boss = await admin();
  home = await liveHostel(owner, boss, { partner: true, rooms: [{ sharing: 'private', monthlyRent: 8_000, totalBeds: 5, bedsAvailable: 5 }] });
  other = await liveHostel(owner, boss, { partner: true, area: 'Madhapur', rooms: [{ sharing: 'private', monthlyRent: 9_000, totalBeds: 5, bedsAvailable: 5 }] });
});
afterEach(() => setClock(null));

test('a move whose bill is paid can still be cancelled when only the present room’s listed price rose above it', async () => {
  const { token } = await newTenant();
  await activeSubscriber(token, home.hostel.id, home.rooms[0]!.id, 'none');
  setClock('2026-12-04T06:00:00Z');
  await runJobs();
  await call(`/owner/rooms/${home.rooms[0]!.id}`, { token: owner, method: 'PATCH', body: { monthlyRent: 10_000 } });
  const move = (await call('/me/moves', { token, body: { toRoomTypeId: other.rooms[0]!.id, moveDate: '2026-12-09' } })).body;
  const [bill] = (await call('/me/invoices', { token })).body;
  expect(bill).toMatchObject({ status: 'due', rentAmount: 9_000, periodStart: '2026-12-09' });
  await call(`/payments/${bill.id}/simulate`, { token, method: 'POST' });
  // They pay 8,000 here until the notice is over, so the 9,000 already paid is more, not less.
  expect((await call(`/me/moves/${move.id}`, { token, method: 'DELETE' })).status).toBe(200);
  const [kept] = (await call('/me/invoices', { token })).body;
  expect(kept).toMatchObject({ status: 'paid', rentAmount: 8_000, hostelId: home.hostel.id });
  expect(await getDb().select().from(schema.paymentExceptions)).toMatchObject([{ amount: 1_000 }]);
});

test('a plan ended for unpaid bills is told of a rise it would meet if they pay and stay', async () => {
  const { token } = await newTenant();
  const { subscription } = await activeSubscriber(token, home.hostel.id, home.rooms[0]!.id, 'none');
  for (const day of ['2026-12-04', '2027-01-04', '2027-01-17']) {
    setClock(`${day}T06:00:00Z`);
    await runJobs();
  }
  expect((await call(`/owner/hostels/${home.hostel.id}/subscribers/${subscription.id}/end-unpaid`, { token: owner, method: 'POST' })).status).toBe(200);
  await call(`/owner/rooms/${home.rooms[0]!.id}`, { token: owner, method: 'PATCH', body: { monthlyRent: 10_000 } });
  const told = [{ was: 8_000, rent: 10_000, from: '2027-03-09', room: 'this' }];
  expect((await call('/me/subscription', { token })).body).toMatchObject({ subscription: { cancelAt: '2027-02-08' }, rentChanges: told });
  for (const b of (await call('/me/invoices', { token })).body) if (b.status === 'due') await call(`/payments/${b.id}/simulate`, { token, method: 'POST' });
  expect((await call('/me/subscription', { token })).body).toMatchObject({ subscription: { cancelAt: null }, rentChanges: told });
});
