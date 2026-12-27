import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { setClock } from '../src/lib/clock';
import { runJobs } from '../src/services/jobs';
import { activeSubscriber, admin, liveHostel, newOwner, newTenant, nextPhone } from './fixtures';
import { call, login, resetDb } from './helpers';

/**
 * Defects found in the independent review of fix/all-together (2026-12-27), each proved by a test that failed before
 * the fix: a plan ended for unpaid bills, and team places a reissued phone number must not bring into an export.
 */

let ownerToken: string;
let home: { hostel: { id: string }; rooms: { id: string }[] };

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-09T06:00:00Z');
  ownerToken = await newOwner();
  home = await liveHostel(ownerToken, await admin(), { partner: true });
});
afterEach(() => setClock(null));

const plan = async (token: string) => (await call('/me/subscription', { token })).body?.subscription;
const dueBills = async (token: string) => ((await call('/me/invoices', { token })).body as { id: string; status: string }[]).filter((b) => b.status === 'due').reverse();
const payAll = async (token: string) => {
  for (const b of await dueBills(token)) expect((await call(`/payments/${b.id}/simulate`, { token, method: 'POST' })).status).toBeLessThan(300);
};

/** A resident with two bills overdue, whose plan the owner ends for unpaid bills; it ends on 8 Feb 2027. */
async function endedForUnpaid() {
  const t = await newTenant('Asha');
  const { subscription } = await activeSubscriber(t.token, home.hostel.id, home.rooms[0]!.id, 'none');
  for (const day of ['2026-12-04', '2027-01-04', '2027-01-17']) {
    setClock(`${day}T06:00:00Z`);
    await runJobs();
  }
  const ended = await call(`/owner/hostels/${home.hostel.id}/subscribers/${subscription.id}/end-unpaid`, { token: ownerToken, method: 'POST' });
  expect(ended.status).toBe(200);
  expect(ended.body.cancelAt).toBe('2027-02-08');
  return t;
}

describe('a plan ended for unpaid bills', () => {
  test('the resident can choose to leave anyway: paying what is owed then settles it and does not bring the plan back', async () => {
    const t = await endedForUnpaid();
    const left = await call('/me/subscription/cancel', { token: t.token, method: 'POST' });
    expect(left.status).toBe(200);
    expect(left.body).toMatchObject({ cancelAt: '2027-02-08', endReason: null });
    await payAll(t.token);
    expect(await plan(t.token)).toMatchObject({ cancelAt: '2027-02-08', endReason: null });
    setClock('2027-02-04T06:00:00Z');
    await runJobs();
    expect(await dueBills(t.token)).toHaveLength(0);
    setClock('2027-02-09T06:00:00Z');
    await runJobs();
    expect((await plan(t.token))?.status ?? 'ended').not.toBe('active');
  });

  test('paying on the last day still keeps the plan', async () => {
    const t = await endedForUnpaid();
    setClock('2027-02-08T12:00:00Z'); // 17:30 IST on the last day
    await payAll(t.token);
    expect(await plan(t.token)).toMatchObject({ status: 'active', cancelAt: null, endReason: null });
  });

  test('paying after the last day, before the job closes the plan, settles the bills but keeps no plan', async () => {
    const t = await endedForUnpaid();
    setClock('2027-02-08T18:35:00Z'); // 00:05 IST on 9 Feb: the last day has passed, the 15-minute job has not run
    await payAll(t.token);
    expect(await plan(t.token)).toMatchObject({ cancelAt: '2027-02-08', endReason: 'unpaid' });
    await runJobs();
    expect(await dueBills(t.token)).toHaveLength(0);
    expect((await plan(t.token))?.status ?? 'ended').not.toBe('active');
  });
});

describe('a data export', () => {
  test('by a proved phone leaves out team places that were removed before anyone claimed them', async () => {
    const phone = nextPhone();
    const added = await call(`/owner/hostels/${home.hostel.id}/team`, { token: ownerToken, body: { phone, name: 'Earlier Holder', role: 'manager' } });
    expect(added.status).toBeLessThan(300);
    expect((await call(`/owner/hostels/${home.hostel.id}/team/${added.body.id}`, { token: ownerToken, method: 'DELETE' })).status).toBeLessThan(300);
    // Later the number belongs to someone else, who proves it and asks for their data.
    const exported = (await call('/me/export', { token: await login(phone) })).body;
    expect(exported.hostelTeams).toEqual([]);
    expect(JSON.stringify(exported)).not.toContain('Earlier Holder');
  });
});
