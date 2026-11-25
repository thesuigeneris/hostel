import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { setClock } from '../src/lib/clock';
import { admin, liveHostel, newOwner, newTenant, nextPhone } from './fixtures';
import { call, login, resetDb } from './helpers';

// PRP-24: an owner's private link lets a person claim an invited stay or a team place without SMS.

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
  const { hostel: h } = await liveHostel(ownerToken, adminToken);
  if (plan === 'pro') expect((await call(`/owner/hostels/${h.id}/plan`, { token: ownerToken, body: { plan: 'pro' } })).status).toBe(200);
  return h.id as string;
}

/** A stay the owner added for a phone nobody has claimed yet. */
async function invited(hostelId: string, phone = nextPhone()) {
  const added = await call(`/owner/hostels/${hostelId}/residents`, { token: ownerToken, body: { phone, name: 'Neha Singh', monthlyRent: 7000, startDate: '2026-11-01' } });
  expect(added.status).toBe(201);
  return { phone, rid: added.body.id as string };
}

/** An account made with a password only: its phone was never proved with a code. */
async function passwordAccount(phone: string) {
  const reg = await call('/auth/register', { body: { phone, password: 'a quiet room near the lake', name: 'Neha Singh' } });
  expect(reg.status).toBe(201);
  return reg.body.token as string;
}

const stayLink = (hostelId: string, rid: string, token = ownerToken) => call(`/owner/hostels/${hostelId}/residents/${rid}/invite-link`, { token, method: 'POST' });
const claim = (code: string, token: string) => call(`/invites/${code}/claim`, { token, method: 'POST' });

describe('claiming a stay', () => {
  test('a resident with only a password claims the stay with the link, then accepts it; the link works once', async () => {
    const h = await hostel();
    const { phone, rid } = await invited(h);
    const link = await stayLink(h, rid);
    expect(link.status).toBe(201);
    expect(link.body.url).toEndWith(`/join/${link.body.token}`);
    expect(link.body.expiresAt).toBe('2026-11-27T06:00:00.000Z');

    const account = await passwordAccount(phone);
    expect((await call('/me/residencies', { token: account })).body).toEqual([]);
    expect((await call(`/invites/${link.body.token}`)).body).toEqual({ kind: 'stay', hostelName: expect.any(String), phoneEnding: phone.slice(-4), role: null, expiresAt: '2026-11-27T06:00:00.000Z' });
    expect((await claim(link.body.token, account)).body).toEqual({ kind: 'stay', hostelId: h });
    // Used once: dead at once, even while the stay still waits for "Accept".
    expect((await call(`/invites/${link.body.token}`)).status).toBe(404);
    expect((await call('/me/residencies', { token: account })).body).toMatchObject([{ id: rid, status: 'invited' }]);
    expect((await call(`/me/residencies/${rid}/accept`, { token: account, method: 'POST' })).status).toBe(200);

    expect((await call(`/invites/${link.body.token}`)).status).toBe(404);
    expect((await claim(link.body.token, account)).status).toBe(404);
  });

  test('another phone is told which number to use; replaced, expired and unknown links all answer the same 404', async () => {
    const h = await hostel();
    const { phone, rid } = await invited(h);
    const first = (await stayLink(h, rid)).body.token as string;
    const second = (await stayLink(h, rid)).body.token as string;

    const stranger = await passwordAccount(nextPhone());
    const wrong = await claim(second, stranger);
    expect(wrong.status).toBe(409);
    expect(wrong.body.message).toContain(`ending ${phone.slice(-4)}`);
    expect(wrong.body.message).not.toContain(phone);

    const account = await passwordAccount(phone);
    const replaced = await claim(first, account);
    expect(replaced.status).toBe(404);
    expect((await call('/invites/AAAAAAAAAAAAAAAAAAAAAA')).body).toEqual(replaced.body);

    setClock('2026-11-28T06:00:00Z');
    expect((await claim(second, account)).body).toEqual(replaced.body);
  }, 20_000);
});

describe('claiming a team place', () => {
  test('the role applies at once; a signed-in member needs no link', async () => {
    const h = await hostel();
    const phone = nextPhone();
    const mid = (await call(`/owner/hostels/${h}/team`, { token: ownerToken, body: { phone, name: 'Farhan Ali', role: 'manager' } })).body.id as string;
    const link = await call(`/owner/hostels/${h}/team/${mid}/invite-link`, { token: ownerToken, method: 'POST' });
    expect(link.status).toBe(201);

    const account = await passwordAccount(phone);
    expect((await call(`/owner/hostels/${h}`, { token: account })).status).toBe(403);
    expect((await call(`/invites/${link.body.token}`)).body).toMatchObject({ kind: 'team', role: 'manager' });
    expect((await claim(link.body.token, account)).body).toEqual({ kind: 'team', hostelId: h });
    expect((await call(`/owner/hostels/${h}`, { token: account })).body).toMatchObject({ id: h, access: 'manager' });
    expect((await call(`/owner/hostels/${h}/team/${mid}/invite-link`, { token: ownerToken, method: 'POST' })).status).toBe(409);
  });
});

describe('who makes links', () => {
  test('the owner, or a manager for stays; Free 402; another owner 404; a resident 403; a claimed stay has none', async () => {
    const free = await hostel('free');
    expect((await stayLink(free, 'res_none')).status).toBe(402);

    const h = await hostel();
    const { rid } = await invited(h);
    expect((await stayLink(h, rid, await newOwner())).status).toBe(404);
    expect((await stayLink(h, rid, (await newTenant()).token)).status).toBe(403);

    const manager = await newTenant('Farhan Ali');
    const mid = (await call(`/owner/hostels/${h}/team`, { token: ownerToken, body: { phone: manager.phone, name: 'Farhan Ali', role: 'manager' } })).body.id as string;
    expect((await stayLink(h, rid, manager.token)).status).toBe(201);
    expect((await call(`/owner/hostels/${h}/team/${mid}/invite-link`, { token: manager.token, method: 'POST' })).status).toBe(403);

    // A phone proved with a code links the stay already, so no link is needed.
    const verified = await invited(h);
    await login(verified.phone);
    expect((await stayLink(h, verified.rid)).status).toBe(409);
  }, 20_000);
});
