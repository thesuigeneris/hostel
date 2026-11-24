import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { activeSubscriber, admin, liveHostel, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';

// PRP-22: an owner reminds a resident they added about unpaid rent; the resident sees it in the app and acknowledges it.

let ownerToken: string;
let adminToken: string;

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-20T06:00:00Z');
  ownerToken = await newOwner();
  adminToken = await admin();
});

afterEach(() => setClock(null));

async function hostel(plan: 'free' | 'pro' = 'pro', opts: { partner?: boolean } = {}) {
  const h = await liveHostel(ownerToken, adminToken, opts);
  if (plan === 'pro' && !opts.partner) expect((await call(`/owner/hostels/${h.hostel.id}/plan`, { token: ownerToken, body: { plan: 'pro' } })).status).toBe(200);
  return h;
}

/** An owner-added resident at ₹7,000 a month since 1 October; accepted unless told otherwise. */
async function resident(hostelId: string, opts: { name?: string; accept?: boolean } = {}) {
  const name = opts.name ?? 'Kavya Rao';
  const t = await newTenant(name);
  const added = await call(`/owner/hostels/${hostelId}/residents`, { token: ownerToken, body: { phone: t.phone, name, monthlyRent: 7000, startDate: '2026-10-01' } });
  expect(added.status).toBe(201);
  const rid = added.body.id as string;
  if (opts.accept !== false) expect((await call(`/me/residencies/${rid}/accept`, { token: t.token, method: 'POST' })).status).toBe(200);
  return { ...t, rid };
}

const remind = (hostelId: string, rid: string, body: Record<string, unknown> = { month: '2026-11' }, token = ownerToken) =>
  call(`/owner/hostels/${hostelId}/rent/${rid}/remind`, { token, body });
const remindAll = (hostelId: string, body: Record<string, unknown> = { month: '2026-11' }, token = ownerToken) =>
  call(`/owner/hostels/${hostelId}/rent/remind`, { token, body });
const pay = (hostelId: string, rid: string, amountPaid: number, month = '2026-11') =>
  call(`/owner/hostels/${hostelId}/rent/${rid}`, { token: ownerToken, method: 'PUT', body: { month, amountPaid, method: 'upi' } });
const seen = (rid: string, token: string) => call(`/me/residencies/${rid}/rent-reminders/seen`, { token, method: 'POST' });
const stayOf = async (token: string) => (await call('/me/residencies', { token })).body[0];
const badge = async (token: string) => (await call('/me/signals', { token })).body.rentReminders;
async function sheetRow(hostelId: string, rid: string, month = '2026-11') {
  const sheet = await call(`/owner/hostels/${hostelId}/rent?month=${month}`, { token: ownerToken });
  return sheet.body.rows.find((x: { residencyId: string }) => x.residencyId === rid);
}

describe('reminding one resident', () => {
  test('the resident sees the amounts and the note, and the badge counts it', async () => {
    const { hostel: h } = await hostel();
    const r = await resident(h.id);
    await pay(h.id, r.rid, 2000);
    const sent = await remind(h.id, r.rid, { month: '2026-11', message: 'Please pay by the 25th' });
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ month: '2026-11', sentOn: '2026-11-20', message: 'Please pay by the 25th', seenAt: null });

    expect((await stayOf(r.token)).rentDue).toEqual([
      { month: '2026-11', amountDue: 7000, amountPaid: 2000, remindedOn: '2026-11-20', reminders: 1, message: 'Please pay by the 25th', seen: false },
    ]);
    expect(await badge(r.token)).toBe(1);
    expect(await sheetRow(h.id, r.rid)).toMatchObject({ inApp: true, reminder: { count: 1, lastOn: '2026-11-20', seenAt: null } });
  });

  test('once a day per month: a second reminder today is refused, the next day it goes with the new note', async () => {
    const { hostel: h } = await hostel();
    const r = await resident(h.id);
    expect((await remind(h.id, r.rid)).status).toBe(201);
    const again = await remind(h.id, r.rid);
    expect(again.status).toBe(409);
    expect(again.body.error).toBe('already_reminded');

    setClock('2026-11-21T06:00:00Z');
    expect((await remind(h.id, r.rid, { month: '2026-11', message: 'Second reminder' })).status).toBe(201);
    expect((await stayOf(r.token)).rentDue[0]).toMatchObject({ remindedOn: '2026-11-21', reminders: 2, message: 'Second reminder', amountPaid: 0 });
    expect((await sheetRow(h.id, r.rid)).reminder).toMatchObject({ count: 2, lastOn: '2026-11-21' });
  });

  test('"Got it" shows the owner it was seen and clears the badge; paying in full removes the card', async () => {
    const { hostel: h } = await hostel();
    const r = await resident(h.id);
    await remind(h.id, r.rid);
    const ack = await seen(r.rid, r.token);
    expect(ack.status).toBe(200);
    expect(ack.body).toEqual({ seen: 1 });
    expect(await badge(r.token)).toBe(0);
    expect((await stayOf(r.token)).rentDue[0].seen).toBe(true);
    expect((await sheetRow(h.id, r.rid)).reminder.seenAt).toBe('2026-11-20T06:00:00.000Z');

    // A newer reminder counts again until it too is seen.
    setClock('2026-11-22T06:00:00Z');
    await remind(h.id, r.rid);
    expect(await badge(r.token)).toBe(1);
    expect((await sheetRow(h.id, r.rid)).reminder.seenAt).toBeNull();

    await pay(h.id, r.rid, 7000);
    expect((await stayOf(r.token)).rentDue).toEqual([]);
    expect(await badge(r.token)).toBe(0);
    const paid = await remind(h.id, r.rid);
    expect(paid.status).toBe(409);
    expect(paid.body.error).toBe('paid_in_full');
  });

  test('only months that are due: not a future month, not before the stay began; past months list newest first', async () => {
    const { hostel: h } = await hostel();
    const r = await resident(h.id);
    expect((await remind(h.id, r.rid, { month: '2026-12' })).status).toBe(400);
    expect((await remind(h.id, r.rid, { month: '2026-09' })).status).toBe(400);
    expect((await remind(h.id, r.rid, { month: '2026-10' })).status).toBe(201);
    expect((await remind(h.id, r.rid, { month: '2026-11' })).status).toBe(201);
    expect((await stayOf(r.token)).rentDue.map((d: { month: string }) => d.month)).toEqual(['2026-11', '2026-10']);
    expect(await badge(r.token)).toBe(2);
    expect((await remind(h.id, r.rid, { month: '2026-11', message: 'x'.repeat(201) })).status).toBe(400);
  });

  test('a stay that ended can still be reminded for its months; an invite not yet accepted cannot', async () => {
    const { hostel: h } = await hostel();
    const r = await resident(h.id);
    expect((await call(`/me/residencies/${r.rid}/move-out`, { token: r.token, method: 'POST' })).status).toBe(200);
    expect((await remind(h.id, r.rid)).status).toBe(201);
    expect((await stayOf(r.token)).rentDue).toHaveLength(1);

    const invited = await resident(h.id, { name: 'Ravi Kumar', accept: false });
    const refused = await remind(h.id, invited.rid);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe('not_on_hostels');
    expect(await sheetRow(h.id, invited.rid)).toMatchObject({ inApp: false, reminder: null });
  });

  test('two reminders at once leave one', async () => {
    const { hostel: h } = await hostel();
    const r = await resident(h.id);
    const results = await Promise.all([remind(h.id, r.rid), remind(h.id, r.rid)]);
    expect(results.map((x) => x.status).sort()).toEqual([201, 409]);
    expect(await getDb().select().from(schema.rentReminders).where(eq(schema.rentReminders.residencyId, r.rid))).toHaveLength(1);
  });
});

describe('reminding everyone unpaid', () => {
  test('reaches every unpaid resident on Hostels once a day and says how many it reached', async () => {
    const { hostel: h } = await hostel();
    const a = await resident(h.id, { name: 'Asha' });
    const b = await resident(h.id, { name: 'Bala' });
    const paid = await resident(h.id, { name: 'Chitra' });
    await pay(h.id, paid.rid, 7000);
    await resident(h.id, { name: 'Dev', accept: false });

    const first = await remindAll(h.id, { month: '2026-11', message: 'Rent is due' });
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ reminded: 2, skipped: 1 });
    expect((await stayOf(a.token)).rentDue[0]).toMatchObject({ message: 'Rent is due' });
    expect((await stayOf(b.token)).rentDue).toHaveLength(1);
    expect((await stayOf(paid.token)).rentDue).toEqual([]);

    expect((await remindAll(h.id)).body).toEqual({ reminded: 0, skipped: 3 });
    expect((await remindAll(h.id, { month: '2026-12' })).status).toBe(400);
  }, 20_000);
});

describe('access', () => {
  test('Free plans get 402; another owner 404; a resident 403; someone else cannot mark a stay seen', async () => {
    const free = await hostel('free');
    expect((await remind(free.hostel.id, 'res_nope')).status).toBe(402);
    expect((await remindAll(free.hostel.id)).status).toBe(402);

    const { hostel: h } = await hostel();
    const r = await resident(h.id);
    const other = await newOwner();
    expect((await remind(h.id, r.rid, { month: '2026-11' }, other)).status).toBe(404);
    expect((await remindAll(h.id, { month: '2026-11' }, other)).status).toBe(404);
    expect((await remind(h.id, r.rid, { month: '2026-11' }, r.token)).status).toBe(403);

    await remind(h.id, r.rid);
    const stranger = await newTenant('Stranger');
    expect((await seen(r.rid, stranger.token)).status).toBe(404);
    expect(await badge(r.token)).toBe(1);
  }, 20_000);

  test('a partner subscriber pays online, so their stay is not on the rent tracker', async () => {
    const partner = await hostel('pro', { partner: true });
    const sub = await newTenant('Subscriber');
    await activeSubscriber(sub.token, partner.hostel.id, partner.rooms[0].id);
    const [stay] = await getDb().select().from(schema.residencies).where(eq(schema.residencies.phone, sub.phone));
    expect((await remind(partner.hostel.id, stay!.id)).status).toBe(404);
    expect((await remindAll(partner.hostel.id)).body).toEqual({ reminded: 0, skipped: 0 });
  }, 20_000);
});

describe('privacy', () => {
  test('the export carries the rent records and reminders on my stays, without the owner’s account id', async () => {
    const { hostel: h } = await hostel();
    const r = await resident(h.id);
    await pay(h.id, r.rid, 2000);
    await remind(h.id, r.rid, { month: '2026-11', message: 'Hi' });
    const exported = (await call('/me/export', { token: r.token })).body;
    expect(exported.rentRecords).toMatchObject([{ month: '2026-11', amountDue: 7000, amountPaid: 2000 }]);
    expect(exported.rentReminders).toMatchObject([{ month: '2026-11', sentOn: '2026-11-20', message: 'Hi', seenAt: null }]);
    expect(exported.rentReminders[0].sentBy).toBeUndefined();
  });
});
