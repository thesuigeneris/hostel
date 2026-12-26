import { beforeEach, describe, expect, test } from 'bun:test';
import { admin, liveHostel, newOwner } from './fixtures';
import { call, resetDb } from './helpers';

/** A month or date that can't be is refused as a wrong field. Years like 0000 used to reach the database and answer 500. */

let owner: string;
let boss: string;
let hostel: { id: string; slug: string };

beforeEach(async () => {
  await resetDb();
  owner = await newOwner();
  boss = await admin();
  hostel = (await liveHostel(owner, boss, { partner: true })).hostel;
});

const byMonth = () => [
  [`/owner/hostels/${hostel.id}/insights`, owner],
  [`/owner/hostels/${hostel.id}/rent`, owner],
  [`/owner/hostels/${hostel.id}/expenses`, owner],
  [`/owner/hostels/${hostel.id}/profit`, owner],
  ['/admin/revenue', boss],
  ['/admin/payouts', boss],
] as const;

describe('odd months', () => {
  test('are refused with the field named, and the first and last month allowed work', async () => {
    const seen: unknown[] = [];
    for (const [path, token] of byMonth()) {
      for (const month of ['0000-01', '0001-01', '1999-12', '2100-01', '9999-12', '2026-00', '2026-13', '2026-1', '', 'abc'])
        seen.push([path, month, (await call(`${path}?month=${month}`, { token })).status]);
      for (const month of ['2000-01', '2099-12']) expect([path, month, (await call(`${path}?month=${month}`, { token })).status]).toEqual([path, month, 200]);
    }
    expect(seen.filter((s) => (s as unknown[])[2] !== 400)).toEqual([]);
    expect((await call('/admin/payouts/generate', { token: boss, body: { month: '9999-12' } })).body.issues).toEqual([{ path: 'month', message: 'Use YYYY-MM' }]);
  });
});

describe('odd dates', () => {
  test('are refused where a day or a moment is asked for', async () => {
    const seen: unknown[] = [];
    for (const day of ['0000-01-01', '9999-12-31', '2026-02-30', '2026-13-01'])
      for (const path of [`/hostels/${hostel.slug}/menu?date=${day}`, `/owner/hostels/${hostel.id}/headcount?date=${day}`]) seen.push([path, (await call(path, { token: owner })).status]);
    for (const path of ['/admin/audit', '/admin/listing-changes'])
      for (const at of ['0000-01-01T00:00:00Z', '9999-12-31T23:59:59Z', '2026-12-26']) seen.push([path, at, (await call(`${path}?before=${at}`, { token: boss })).status]);
    expect(seen.filter((s) => (s as unknown[]).at(-1) !== 400)).toEqual([]);
    expect((await call('/admin/audit?before=2026-12-26T00:00:00Z', { token: boss })).status).toBe(200);
  });
});
