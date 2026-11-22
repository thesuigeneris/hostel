import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { setClock } from '../src/lib/clock';
import { admin, liveHostel, newOwner, newTenant } from './fixtures';
import { call, resetDb } from './helpers';

// PRP-19: an owner's notes, call-back dates and outcomes on enquiries (visit requests).

let ownerToken: string;
let adminToken: string;

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-20T06:00:00Z');
  ownerToken = await newOwner();
  adminToken = await admin();
});

afterEach(() => setClock(null));

async function hostel(plan: 'free' | 'pro' = 'pro') {
  const { hostel } = await liveHostel(ownerToken, adminToken);
  if (plan === 'pro') expect((await call(`/owner/hostels/${hostel.id}/plan`, { token: ownerToken, body: { plan: 'pro' } })).status).toBe(200);
  return hostel.id as string;
}

async function enquiry(hostelId: string, name = 'Arjun Rao') {
  const seeker = await newTenant(name);
  const v = await call(`/hostels/${hostelId}/visits`, { token: seeker.token, body: { preferredDate: '2026-11-22', message: 'Is a 2-sharing bed free?' } });
  expect(v.status).toBe(201);
  return { seeker, id: v.body.id as string };
}

const followUp = (id: string, body: Record<string, unknown>, token = ownerToken) => call(`/owner/visits/${id}/follow-up`, { token, method: 'PUT', body });
const close = (id: string, outcome?: string, token = ownerToken) => call(`/owner/visits/${id}`, { token, method: 'PATCH', body: { status: 'closed', outcome } });
type Row = { id: string; note: string; followUpOn: string | null; outcome: string | null; followUps: boolean };
const inbox = async (q = '') => (await call(`/owner/visits${q}`, { token: ownerToken })).body as Row[];

describe('notes and follow-ups', () => {
  test('the owner keeps a note and a call-back date; the due list shows it once the day comes, oldest first', async () => {
    const h = await hostel();
    const a = await enquiry(h, 'Arjun Rao');
    const b = await enquiry(h, 'Meena Iyer');
    expect((await followUp(a.id, { note: 'Wants a lower bunk. Call after 6 pm.', followUpOn: '2026-11-23' })).status).toBe(200);
    expect((await followUp(b.id, { note: '', followUpOn: '2026-11-21' })).status).toBe(200);
    expect(await inbox('?due=true')).toEqual([]);

    setClock('2026-11-23T06:00:00Z');
    expect((await inbox('?due=true')).map((v) => v.id)).toEqual([b.id, a.id]);
    expect((await inbox()).find((v) => v.id === a.id)).toMatchObject({ note: 'Wants a lower bunk. Call after 6 pm.', followUpOn: '2026-11-23', followUps: true });
    expect((await call('/owner/visits/summary', { token: ownerToken })).body).toMatchObject({ due: 2 });

    // Clearing the date takes it off the due list; the note stays.
    expect((await followUp(b.id, { note: 'Not answering', followUpOn: null })).status).toBe(200);
    expect((await inbox('?due=true')).map((v) => v.id)).toEqual([a.id]);
  });

  test('the seeker never sees the note in the app, but it is in their data export', async () => {
    const h = await hostel();
    const { seeker, id } = await enquiry(h);
    await followUp(id, { note: 'Sounded keen', followUpOn: '2026-11-21' });
    const mine = JSON.stringify((await call('/me/visits', { token: seeker.token })).body);
    expect(mine).not.toContain('Sounded keen');
    expect(JSON.stringify((await call('/me/export', { token: seeker.token })).body.visitRequests)).toContain('Sounded keen');
  });

  test('dates run from today to 90 days ahead; notes are at most 1,000 characters; a closed enquiry takes no call-back', async () => {
    const h = await hostel();
    const { id } = await enquiry(h);
    expect((await followUp(id, { note: '', followUpOn: '2026-11-19' })).status).toBe(400);
    expect((await followUp(id, { note: '', followUpOn: '2027-03-01' })).status).toBe(400);
    expect((await followUp(id, { note: 'x'.repeat(1001), followUpOn: null })).status).toBe(400);
    expect((await close(id)).status).toBe(200);
    expect((await followUp(id, { note: 'Joined elsewhere', followUpOn: '2026-11-25' })).status).toBe(409);
    expect((await followUp(id, { note: 'Joined elsewhere', followUpOn: null })).status).toBe(200);
  });
});

describe('outcomes and conversion', () => {
  test('closing records the outcome and clears the call-back; the summary counts enquiries and joins over 90 days', async () => {
    const h = await hostel();
    const a = await enquiry(h, 'Arjun Rao');
    const b = await enquiry(h, 'Meena Iyer');
    await followUp(a.id, { note: '', followUpOn: '2026-11-21' });
    expect((await close(a.id, 'joined')).body).toMatchObject({ status: 'closed' });
    expect((await inbox()).find((v) => v.id === a.id)).toMatchObject({ outcome: 'joined', followUpOn: null });
    expect((await close(b.id, 'maybe')).status).toBe(400);
    expect((await close(b.id, 'no_reply')).status).toBe(200);
    expect((await call('/owner/visits/summary', { token: ownerToken })).body).toEqual({ received: 2, joined: 1, due: 0 });

    // A request the seeker withdrew is closed with no outcome.
    const c = await enquiry(h, 'Ravi Kumar');
    expect((await call(`/me/visits/${c.id}`, { token: c.seeker.token, method: 'DELETE' })).status).toBe(200);
    expect((await inbox()).find((v) => v.id === c.id)).toMatchObject({ status: 'closed', outcome: null });

    setClock('2027-02-20T06:00:00Z');
    expect((await call('/owner/visits/summary', { token: ownerToken })).body).toEqual({ received: 0, joined: 0, due: 0 });
  });
});

describe('access', () => {
  test('follow-ups and outcomes need Pro or Partner; notes and plain closing stay on Free', async () => {
    const h = await hostel('free');
    const { id } = await enquiry(h);
    expect((await inbox())[0]).toMatchObject({ id, followUps: false });
    expect((await followUp(id, { note: 'Call back', followUpOn: null })).status).toBe(200);
    expect((await followUp(id, { note: 'Call back', followUpOn: '2026-11-21' })).status).toBe(402);
    expect((await close(id, 'joined')).status).toBe(402);
    expect((await close(id)).status).toBe(200);
  });

  test('another owner gets 404; a resident gets 403', async () => {
    const h = await hostel();
    const { seeker, id } = await enquiry(h);
    const other = await newOwner();
    expect((await followUp(id, { note: 'mine now', followUpOn: null }, other)).status).toBe(404);
    expect((await close(id, 'joined', other)).status).toBe(404);
    expect((await followUp(id, { note: 'peek', followUpOn: null }, seeker.token)).status).toBe(403);
  });
});
