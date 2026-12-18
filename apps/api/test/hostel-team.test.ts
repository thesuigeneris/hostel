import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { type HostelTeamRole, teamAllows } from '@hostels/shared';
import { setClock } from '../src/lib/clock';
import { ownerRoutes } from '../src/routes/owner';
import { TEAM_ROUTES } from '../src/services/hostel-team';
import { admin, liveHostel, newOwner, newTenant, nextPhone } from './fixtures';
import { call, login, resetDb } from './helpers';

// PRP-23: an owner's manager and warden sign in with their own phone and reach only what their role allows.

let ownerToken: string;
let adminToken: string;

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-20T06:00:00Z');
  ownerToken = await newOwner();
  adminToken = await admin();
});

afterEach(() => setClock(null));

async function hostel(plan: 'free' | 'pro' = 'pro', token = ownerToken) {
  const { hostel: h } = await liveHostel(token, adminToken);
  if (plan === 'pro') expect((await call(`/owner/hostels/${h.id}/plan`, { token, body: { plan: 'pro' } })).status).toBe(200);
  return h.id as string;
}

const addMember = (hostelId: string, body: Record<string, unknown>, token = ownerToken) => call(`/owner/hostels/${hostelId}/team`, { token, body });

/** A person on the hostel's team who has signed in with their phone. */
async function member(hostelId: string, role: HostelTeamRole, name = 'Ravi Kumar') {
  const t = await newTenant(name);
  const added = await addMember(hostelId, { phone: t.phone, name, role });
  expect(added.status).toBe(201);
  return { ...t, mid: added.body.id as string };
}

/** A resident the owner added, who accepted. */
async function resident(hostelId: string, name = 'Kavya Rao') {
  const t = await newTenant(name);
  const added = await call(`/owner/hostels/${hostelId}/residents`, { token: ownerToken, body: { phone: t.phone, name, monthlyRent: 7000, startDate: '2026-11-01' } });
  expect(added.status).toBe(201);
  expect((await call(`/me/residencies/${added.body.id}/accept`, { token: t.token, method: 'POST' })).status).toBe(200);
  return { ...t, rid: added.body.id as string };
}

describe('the team list', () => {
  test('the owner adds, re-roles and removes people; a duplicate and an eleventh person are refused', async () => {
    const h = await hostel();
    const phone = nextPhone();
    const added = await addMember(h, { phone, name: 'Ravi Kumar', role: 'manager' });
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ hostelId: h, phone, name: 'Ravi Kumar', role: 'manager', signedIn: false });
    expect((await addMember(h, { phone, name: 'Ravi again', role: 'warden' })).status).toBe(409);

    const mid = added.body.id as string;
    expect((await call(`/owner/hostels/${h}/team/${mid}`, { token: ownerToken, method: 'PATCH', body: { role: 'warden' } })).body).toMatchObject({ role: 'warden' });
    expect((await call(`/owner/hostels/${h}/team/${mid}`, { token: ownerToken, method: 'DELETE' })).status).toBe(200);
    expect((await call(`/owner/hostels/${h}/team`, { token: ownerToken })).body).toEqual([]);
    expect((await addMember(h, { phone, name: 'Ravi Kumar', role: 'manager' })).status).toBe(201);

    for (let i = 0; i < 9; i++) expect((await addMember(h, { phone: nextPhone(), name: `Helper ${i}`, role: 'warden' })).status).toBe(201);
    const eleventh = await addMember(h, { phone: nextPhone(), name: 'One too many', role: 'warden' });
    expect(eleventh.status).toBe(409);
    expect((await call(`/owner/hostels/${h}/team`, { token: ownerToken })).body).toHaveLength(10);
  });

  test('Free hostels get 402; another owner 404; a tenant 403; the owner’s own phone and platform accounts are refused', async () => {
    const free = await hostel('free');
    expect((await addMember(free, { phone: nextPhone(), name: 'Ravi', role: 'manager' })).status).toBe(402);

    const h = await hostel();
    expect((await addMember(h, { phone: nextPhone(), name: 'Ravi', role: 'manager' }, await newOwner())).status).toBe(404);
    expect((await addMember(h, { phone: nextPhone(), name: 'Ravi', role: 'manager' }, (await newTenant()).token)).status).toBe(403);
    const me = (await call('/me', { token: ownerToken })).body.phone as string;
    expect((await addMember(h, { phone: me, name: 'Me', role: 'manager' })).status).toBe(400);
    expect((await addMember(h, { phone: '9000000001', name: 'Admin', role: 'manager' })).status).toBe(409);
  });

  test('a phone joins the team only once its holder proves it with a code', async () => {
    const h = await hostel();
    const phone = nextPhone();
    await addMember(h, { phone, name: 'Ravi Kumar', role: 'manager' });

    const squatter = await call('/auth/register', { body: { phone, password: 'a quiet room near the lake', name: 'Someone' } });
    expect(squatter.status).toBe(201);
    expect((await call('/me/team', { token: squatter.body.token })).body).toEqual([]);
    expect((await call(`/owner/hostels/${h}`, { token: squatter.body.token })).status).toBe(403);

    const real = await login(phone);
    expect((await call('/me/team', { token: real })).body).toMatchObject([{ hostelId: h, role: 'manager' }]);
    expect((await call(`/owner/hostels/${h}`, { token: real })).body).toMatchObject({ id: h, access: 'manager' });
    expect((await call(`/owner/hostels/${h}/team`, { token: ownerToken })).body).toMatchObject([{ phone, signedIn: true }]);
  });
});

describe('what each role reaches', () => {
  test('a manager runs residents, rent, deposits and enquiries; the listing, plan and money stay with the owner', async () => {
    const h = await hostel();
    const m = await member(h, 'manager');
    const r = await resident(h);
    const as = (path: string, opts: { method?: string; body?: unknown } = {}) => call(path, { token: m.token, ...opts });

    expect((await as(`/owner/hostels/${h}`)).body).toMatchObject({ id: h, access: 'manager' });
    const register = await as(`/owner/hostels/${h}/residents`);
    expect(register.status).toBe(200);
    expect(register.body.find((x: { id: string }) => x.id === r.rid)).toMatchObject({ id: r.rid, monthlyRent: 7000 });
    expect((await as(`/owner/hostels/${h}/residents`, { body: { phone: nextPhone(), name: 'New Person', monthlyRent: 6000, startDate: '2026-11-20' } })).status).toBe(201);
    expect((await as(`/owner/hostels/${h}/rent/${r.rid}`, { method: 'PUT', body: { month: '2026-11', amountPaid: 7000, method: 'cash' } })).status).toBe(200);
    expect((await as(`/owner/hostels/${h}/rent?month=2026-11`)).body.totals.collected).toBe(7000);
    expect((await as(`/owner/hostels/${h}/residents/${r.rid}/deposit`, { method: 'PUT', body: { amount: 14000, receivedOn: '2026-11-01', method: 'upi' } })).status).toBe(200);
    expect((await as('/owner/visits')).status).toBe(200);

    for (const [method, path] of [
      ['PATCH', `/owner/hostels/${h}`],
      ['GET', `/owner/hostels/${h}/insights`],
      ['GET', `/owner/hostels/${h}/plan`],
      ['POST', `/owner/hostels/${h}/plan`],
      ['GET', `/owner/hostels/${h}/expenses`],
      ['GET', `/owner/hostels/${h}/profit`],
      ['GET', `/owner/hostels/${h}/team`],
      ['POST', `/owner/hostels/${h}/rooms`],
      ['GET', `/owner/hostels/${h}/reviews`],
      ['GET', '/owner/payouts'],
      ['GET', '/owner/hostels'],
    ] as const) {
      expect({ method, path, status: (await as(path, { method, body: method === 'GET' ? undefined : {} })).status }).toEqual({ method, path, status: 403 });
    }
  });

  test('a warden answers issues and posts announcements as the hostel, sees residents, and nothing else', async () => {
    const h = await hostel();
    const w = await member(h, 'warden', 'Suresh Babu');
    const r = await resident(h);
    const as = (path: string, opts: { method?: string; body?: unknown } = {}) => call(path, { token: w.token, ...opts });

    const register = await as(`/owner/hostels/${h}/residents`);
    expect(register.status).toBe(200);
    // The warden has no rent area, so the register names the residents without their rent.
    expect(register.body.find((x: { id: string }) => x.id === r.rid)).toMatchObject({ id: r.rid, monthlyRent: null });
    expect((await as(`/owner/hostels/${h}/residents`, { body: { phone: nextPhone(), name: 'X', monthlyRent: 6000, startDate: '2026-11-20' } })).status).toBe(403);
    expect((await as(`/owner/hostels/${h}/rent`)).status).toBe(403);
    expect((await as(`/owner/hostels/${h}/deposits`)).status).toBe(403);
    expect((await as('/owner/visits')).status).toBe(403);

    const issue = await call(`/hostels/${h}/issues`, { token: r.token, body: { category: 'water', title: 'No hot water', description: 'Since Monday' } });
    expect(issue.status).toBe(201);
    expect((await as('/owner/issues')).body.map((i: { id: string }) => i.id)).toEqual([issue.body.id]);
    // A comment alone answers for the hostel: two days on, nothing is waiting for a reply.
    expect((await as(`/issues/${issue.body.id}/updates`, { body: { message: 'Plumber comes at 4' } })).status).toBe(200);
    setClock('2026-11-22T06:00:00Z');
    expect((await call('/owner/issues/summary', { token: ownerToken })).body.needsResponse).toBe(0);
    expect((await as(`/issues/${issue.body.id}/updates`, { body: { status: 'acknowledged', from: 'open' } })).status).toBe(200);
    // After a reopen, a reply from the hostel's team answers it again.
    expect((await as(`/issues/${issue.body.id}/updates`, { body: { status: 'resolved', from: 'acknowledged' } })).status).toBe(200);
    setClock('2026-11-22T08:00:00Z');
    expect((await call(`/issues/${issue.body.id}/updates`, { token: r.token, body: { status: 'open', from: 'resolved', message: 'Still cold' } })).status).toBe(200);
    setClock('2026-11-24T06:00:00Z');
    expect((await call('/owner/issues/summary', { token: ownerToken })).body.needsResponse).toBe(1);
    expect((await as(`/issues/${issue.body.id}/updates`, { body: { message: 'Geyser part ordered' } })).status).toBe(200);
    expect((await call('/owner/issues/summary', { token: ownerToken })).body.needsResponse).toBe(0);
    const seen = (await call(`/issues/${issue.body.id}`, { token: r.token })).body;
    expect(seen.updates.find((u: { message: string }) => u.message === 'Plumber comes at 4')).toMatchObject({ byOwner: true, author: 'Hostel · Suresh' });

    expect((await as(`/hostels/${h}/community`, { body: { kind: 'announcement', body: 'Water off 10 to 12 on Sunday' } })).status).toBe(201);
    const feed = (await call(`/hostels/${h}/community`, { token: r.token })).body;
    expect(feed[0]).toMatchObject({ kind: 'announcement', author: 'Hostel · Suresh' });
  });

  test('another hostel of the same owner answers 404', async () => {
    const h1 = await hostel();
    const h2 = await hostel();
    const m = await member(h1, 'manager');
    expect((await call(`/owner/hostels/${h2}/residents`, { token: m.token })).status).toBe(404);
    expect((await call(`/owner/hostels/${h2}`, { token: m.token })).status).toBe(404);
  });

  test('an owner can also be on another owner’s team, and still sees only their own hostels in their list', async () => {
    const h = await hostel();
    const otherOwner = await newOwner();
    const theirs = await hostel('pro', otherOwner);
    const phone = (await call('/me', { token: otherOwner })).body.phone as string;
    expect((await addMember(h, { phone, name: 'Neighbour Owner', role: 'manager' })).status).toBe(201);
    expect((await call(`/owner/hostels/${h}/residents`, { token: otherOwner })).status).toBe(200);
    expect((await call('/owner/hostels', { token: otherOwner })).body.map((x: { id: string }) => x.id)).toEqual([theirs]);
    expect((await call('/me/team', { token: otherOwner })).body).toMatchObject([{ hostelId: h, role: 'manager' }]);
  });
});

describe('deny by default', () => {
  /** Every owner route as "METHOD /path", read from the router so a new route is checked too. */
  const ROUTES = ownerRoutes.routes.filter((r) => r.method !== 'ALL' && r.path.startsWith('/owner')).map((r) => `${r.method} ${r.path}`);

  test('every team route is a real owner route; every other owner route is refused for each role', async () => {
    expect(ROUTES.length).toBeGreaterThan(40);
    for (const route of TEAM_ROUTES.keys()) expect(ROUTES).toContain(route);
    const h = await hostel();
    for (const role of ['manager', 'warden'] as const) {
      const m = await member(h, role, role === 'manager' ? 'Ravi Kumar' : 'Suresh Babu');
      for (const route of ROUTES) {
        const [method, path] = route.split(' ') as [string, string];
        const concrete = path.replace(':id', h).replace(/:[a-zA-Z]+/g, 'none');
        const res = await call(concrete, { token: m.token, method, body: method === 'GET' || method === 'DELETE' ? undefined : {} });
        const area = TEAM_ROUTES.get(route);
        expect({ role, route, forbidden: res.status === 403 }).toEqual({ role, route, forbidden: !(area && teamAllows(role, area)) });
      }
    }
  });
});

describe('changes take effect at once', () => {
  test('a new role or a removal applies on the next request; a member can leave', async () => {
    const h = await hostel();
    const m = await member(h, 'manager');
    expect((await call(`/owner/hostels/${h}/rent`, { token: m.token })).status).toBe(200);
    await call(`/owner/hostels/${h}/team/${m.mid}`, { token: ownerToken, method: 'PATCH', body: { role: 'warden' } });
    expect((await call(`/owner/hostels/${h}/rent`, { token: m.token })).status).toBe(403);
    await call(`/owner/hostels/${h}/team/${m.mid}`, { token: ownerToken, method: 'DELETE' });
    expect((await call(`/owner/hostels/${h}/residents`, { token: m.token })).status).toBe(403);
    expect((await call('/me/team', { token: m.token })).body).toEqual([]);

    const again = await member(h, 'warden', 'Suresh Babu');
    expect((await call(`/me/team/${again.mid}/leave`, { token: again.token, method: 'POST' })).status).toBe(200);
    expect((await call(`/owner/hostels/${h}/residents`, { token: again.token })).status).toBe(403);
    expect((await call(`/me/team/${again.mid}/leave`, { token: (await newTenant()).token, method: 'POST' })).status).toBe(404);
  });

  test('a member leaves only their own place, once, signed in; the owner can add them back', async () => {
    const h = await hostel();
    const a = await member(h, 'manager');
    const b = await member(h, 'warden', 'Suresh Babu');
    expect((await call(`/me/team/${b.mid}/leave`, { token: a.token, method: 'POST' })).status).toBe(404);
    expect((await call(`/owner/hostels/${h}/residents`, { token: b.token })).status).toBe(200);
    expect((await call(`/me/team/${a.mid}/leave`, { method: 'POST' })).status).toBe(401);

    const name = (await call(`/owner/hostels/${h}`, { token: ownerToken })).body.name as string;
    const left = await call(`/me/team/${a.mid}/leave`, { token: a.token, method: 'POST' });
    expect(left.status).toBe(200);
    expect(left.body).toEqual({ ok: true, hostelName: name });
    const again = await call(`/me/team/${a.mid}/leave`, { token: a.token, method: 'POST' });
    expect(again.status).toBe(404);
    expect(again.body.message).toBe('You are not a member of this team.');
    expect((await call(`/owner/hostels/${h}/rent`, { token: a.token })).status).toBe(403);
    expect((await call(`/owner/hostels/${h}/residents`, { token: b.token })).status).toBe(200);

    expect((await addMember(h, { phone: a.phone, name: 'Ravi Kumar', role: 'manager' })).status).toBe(201);
    expect((await call(`/owner/hostels/${h}/rent`, { token: a.token })).status).toBe(200);
  });

  test('five leaves sent at once succeed once', async () => {
    const h = await hostel();
    const m = await member(h, 'warden');
    const results = await Promise.all(Array.from({ length: 5 }, () => call(`/me/team/${m.mid}/leave`, { token: m.token, method: 'POST' })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 404, 404, 404, 404]);
    expect((await call('/me/team', { token: m.token })).body).toEqual([]);
  });
});

describe('lists across hostels', () => {
  test('a manager’s enquiries and issues cover only the hostels they help run', async () => {
    const h1 = await hostel();
    const h2 = await hostel();
    const m = await member(h1, 'manager');
    const seeker = await newTenant('Arjun Rao');
    for (const h of [h1, h2]) {
      expect((await call(`/hostels/${h}/visits`, { token: seeker.token, body: { preferredDate: '2026-11-22', message: 'Is a bed free?' } })).status).toBe(201);
    }
    expect((await call('/owner/visits', { token: m.token })).body.map((v: { hostelId: string }) => v.hostelId)).toEqual([h1]);
    expect((await call('/owner/visits', { token: ownerToken })).body).toHaveLength(2);
    expect((await call('/owner/visits/summary', { token: m.token })).body.received).toBe(1);
  });
});

describe('accountability', () => {
  test('a team member’s change is in the audit log with their name, role and hostel', async () => {
    const h = await hostel();
    const m = await member(h, 'manager');
    const r = await resident(h);
    await call(`/owner/hostels/${h}/rent/${r.rid}`, { token: m.token, method: 'PUT', body: { month: '2026-11', amountPaid: 7000, method: 'cash' } });
    const log = (await call('/admin/audit?action=team.action', { token: adminToken })).body as { actor: { name: string }; summary: string; targetId: string }[];
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ actor: { name: 'Ravi Kumar' }, targetId: h });
    expect(log[0]!.summary).toMatch(/^Recorded rent as manager at /);
  });
});
