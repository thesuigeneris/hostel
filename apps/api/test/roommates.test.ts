import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { setClock } from '../src/lib/clock';
import { admin, newTenant, nextPhone } from './fixtures';
import { call, resetDb } from './helpers';

// PRP-16: finding a roommate safely. Phones stay hidden until both people accept.

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-20T06:00:00Z');
});

afterEach(() => setClock(null));

const PROFILE = {
  gender: 'woman',
  sameGenderOnly: true,
  areas: ['Madhapur'],
  budget: 12000,
  moveIn: '2026-12',
  food: 'veg',
  smoking: 'no',
  sleep: 'early',
  occupation: 'working',
  languages: ['Telugu'],
  note: 'Quiet and tidy.',
};

async function person(name: string, profile: Record<string, unknown> = {}) {
  const t = await newTenant(name);
  const res = await call('/roommates/me', { token: t.token, method: 'PUT', body: { ...PROFILE, ...profile } });
  expect(res.status).toBe(200);
  return t;
}

type Card = { id: string; name: string; score: number };
const cards = async (token: string) => (await call('/roommates', { token })).body as Card[];
const names = async (token: string) => (await cards(token)).map((c) => c.name);
const requests = async (token: string) => (await call('/roommates/requests', { token })).body;

describe('profiles and browsing', () => {
  test('only people with a profile and a proven phone browse; cards show first name and initial, never a phone', async () => {
    const asha = await person('Asha Rao');
    const meena = await person('Meena Iyer');
    const noProfile = await newTenant('No Profile');
    expect((await call('/roommates', { token: noProfile.token })).status).toBe(409);
    // A password sign-up hasn't proven its phone, so it can't make a profile.
    const reg = await call('/auth/register', { body: { phone: nextPhone(), password: 'a quiet room near the lake', name: 'Unproven' } });
    expect((await call('/roommates/me', { token: reg.body.token, method: 'PUT', body: PROFILE })).status).toBe(403);

    const list = await cards(asha.token);
    expect(list.map((c) => c.name)).toEqual(['Meena I.']);
    expect(list[0]).toMatchObject({ score: 10, areas: ['Madhapur'], requested: false });
    expect(JSON.stringify(list)).not.toContain(meena.phone);
    expect(JSON.stringify(list)).not.toContain('Iyer');
  });

  test('my profile reads back as saved, or null without one; deleting it removes my card and my requests', async () => {
    const none = await newTenant('No Profile');
    expect((await call('/roommates/me', { token: none.token })).body).toBeNull();
    expect((await call('/roommates/me', { token: none.token, method: 'DELETE' })).body).toEqual({ ok: true });
    expect((await call('/roommates/me')).status).toBe(401);

    const asha = await person('Asha Rao');
    const meena = await person('Meena Iyer');
    expect((await call('/roommates/me', { token: asha.token })).body).toMatchObject({ areas: ['Madhapur'], budget: 12000, note: 'Quiet and tidy.', paused: false });
    const [card] = await cards(meena.token);
    expect((await call(`/roommates/${card!.id}/request`, { token: meena.token, body: { note: 'Hi' } })).status).toBe(201);

    expect((await call('/roommates/me', { token: asha.token, method: 'DELETE' })).body).toEqual({ ok: true });
    expect((await call('/roommates/me', { token: asha.token })).body).toBeNull();
    expect(await names(meena.token)).toEqual([]);
    expect(await requests(meena.token)).toEqual([]);
  });

  test('the gender rule and hard filters decide who is shown, both ways; better fits come first', async () => {
    const asha = await person('Asha Rao');
    const ravi = await person('Ravi Kumar', { gender: 'man', sameGenderOnly: false });
    await person('Sam Lee', { gender: 'unsaid', sameGenderOnly: false });
    await person('Far Away', { areas: ['Kondapur'] });
    await person('Late Mover', { moveIn: '2027-06' });
    await person('Ok Fit', { food: 'nonveg', sleep: 'late' });
    await person('Good Fit');
    expect(await names(asha.token)).toEqual(['Good F.', 'Ok F.']);
    // Asha's rule applies both ways: Ravi, who would live with anyone, doesn't see her either.
    expect(await names(ravi.token)).not.toContain('Asha R.');
    // A paused profile disappears; resuming brings it back.
    expect((await call('/roommates/me/pause', { token: asha.token, body: { paused: true } })).status).toBe(200);
    const good = await newTenant('Watcher');
    await call('/roommates/me', { token: good.token, method: 'PUT', body: PROFILE });
    expect(await names(good.token)).not.toContain('Asha R.');
  });
});

describe('connecting', () => {
  test('phones show only after the other person accepts; asking twice is refused', async () => {
    const asha = await person('Asha Rao');
    const meena = await person('Meena Iyer');
    const [card] = await cards(asha.token);
    const sent = await call(`/roommates/${card!.id}/request`, { token: asha.token, body: { note: 'Looking near Madhapur' } });
    expect(sent.status).toBe(201);
    const [incoming] = await requests(meena.token);
    expect(incoming).toMatchObject({ direction: 'received', status: 'pending', person: { name: 'Asha R.', phone: null }, note: 'Looking near Madhapur' });
    expect((await requests(asha.token))[0]).toMatchObject({ direction: 'sent', status: 'pending', person: { phone: null } });
    // Meena sees Asha as already asked, and answers under Requests instead of asking back.
    const [ashaCard] = await cards(meena.token);
    expect(ashaCard).toMatchObject({ name: 'Asha R.', requested: true });
    expect((await call(`/roommates/${ashaCard!.id}/request`, { token: meena.token, body: { note: '' } })).status).toBe(409);

    expect((await call(`/roommates/requests/${incoming.id}/accept`, { token: meena.token, method: 'POST' })).status).toBe(200);
    expect((await requests(asha.token))[0]).toMatchObject({ status: 'accepted', person: { name: 'Meena I.', phone: meena.phone } });
    expect((await requests(meena.token))[0]).toMatchObject({ status: 'accepted', person: { phone: asha.phone } });
    expect((await call(`/roommates/${card!.id}/request`, { token: asha.token, body: { note: '' } })).status).toBe(409);
    // Only the person asked can answer.
    expect((await call(`/roommates/requests/${incoming.id}/accept`, { token: asha.token, method: 'POST' })).status).toBe(404);
  });

  test('a decline looks like no answer to the sender; at most 10 new requests a day', async () => {
    const asha = await person('Asha Rao');
    const meena = await person('Meena Iyer');
    const [card] = await cards(asha.token);
    await call(`/roommates/${card!.id}/request`, { token: asha.token, body: { note: '' } });
    const [incoming] = await requests(meena.token);
    expect((await call(`/roommates/requests/${incoming.id}/decline`, { token: meena.token, method: 'POST' })).status).toBe(200);
    expect((await requests(asha.token))[0]).toMatchObject({ status: 'pending', person: { phone: null } });
    expect(await requests(meena.token)).toEqual([]);

    for (let i = 0; i < 10; i++) await person(`Match ${i}`);
    const open = (await cards(asha.token)).filter((c) => !c.name.startsWith('Meena'));
    for (const c of open.slice(0, 9)) expect((await call(`/roommates/${c.id}/request`, { token: asha.token, body: { note: '' } })).status).toBe(201);
    const capped = await call(`/roommates/${open[9]!.id}/request`, { token: asha.token, body: { note: '' } });
    expect(capped.status).toBe(429);
    setClock('2026-11-21T07:00:00Z');
    expect((await call(`/roommates/${open[9]!.id}/request`, { token: asha.token, body: { note: '' } })).status).toBe(201);
  });

  test('an unanswered request closes quietly after 14 days', async () => {
    const asha = await person('Asha Rao');
    const meena = await person('Meena Iyer');
    const [card] = await cards(asha.token);
    await call(`/roommates/${card!.id}/request`, { token: asha.token, body: { note: '' } });
    const [incoming] = await requests(meena.token);
    setClock('2026-12-05T06:00:00Z');
    expect((await requests(asha.token))[0]).toMatchObject({ status: 'closed', person: { phone: null } });
    expect(await requests(meena.token)).toEqual([]);
    expect((await call(`/roommates/requests/${incoming.id}/accept`, { token: meena.token, method: 'POST' })).status).toBe(404);
  });

  test('only the person asked declines, once; the sender, a stranger or an unknown request is refused', async () => {
    const asha = await person('Asha Rao');
    const meena = await person('Meena Iyer');
    const kiran = await person('Kiran S');
    const meenaFrom = async (token: string) => (await cards(token)).find((c) => c.name === 'Meena I.')!.id;
    await call(`/roommates/${await meenaFrom(asha.token)}/request`, { token: asha.token, body: { note: '' } });
    const [incoming] = await requests(meena.token);
    const answer = (token: string | undefined, action: 'accept' | 'decline', id: string = incoming.id) => call(`/roommates/requests/${id}/${action}`, { token, method: 'POST' });

    expect((await answer(asha.token, 'decline')).status).toBe(404);
    expect((await answer(kiran.token, 'decline')).status).toBe(404);
    expect((await answer(meena.token, 'decline', 'rmq_missing')).status).toBe(404);
    expect((await answer(undefined, 'decline')).status).toBe(401);
    expect((await answer(meena.token, 'decline')).body).toEqual({ ok: true });
    expect((await answer(meena.token, 'decline')).status).toBe(404);
    expect((await answer(meena.token, 'accept')).status).toBe(404);

    // Accepting and declining at the same moment: exactly one answer applies.
    await call(`/roommates/${await meenaFrom(kiran.token)}/request`, { token: kiran.token, body: { note: '' } });
    const fromKiran = (await requests(meena.token)).find((x: { person: { name: string } }) => x.person.name === 'Kiran S.')!;
    const both = await Promise.all([answer(meena.token, 'accept', fromKiran.id), answer(meena.token, 'decline', fromKiran.id)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 404]);
    const kiranSees = (await requests(kiran.token))[0];
    expect(kiranSees.status).toBe(both[0]!.status === 200 ? 'accepted' : 'pending');
  });
});

describe('safety and privacy', () => {
  test('a block needs a real profile that is not mine and repeats harmlessly; a pause needs my profile and a yes or no', async () => {
    const asha = await person('Asha Rao');
    const meena = await person('Meena Iyer');
    const block = (token: string | undefined, profileId: string) => call(`/roommates/${profileId}/block`, { token, method: 'POST' });
    const meenaCard = (await cards(asha.token)).find((c) => c.name === 'Meena I.')!;
    const ashaCard = (await cards(meena.token)).find((c) => c.name === 'Asha R.')!;
    const own = await block(asha.token, ashaCard.id);
    expect(own.status).toBe(400);
    expect(own.body.message).toBe("You can't block yourself");
    expect((await block(asha.token, 'rmp_missing')).status).toBe(404);
    expect((await block(undefined, meenaCard.id)).status).toBe(401);
    expect(await names(asha.token)).toContain('Meena I.');
    expect((await block(asha.token, meenaCard.id)).body).toEqual({ ok: true });
    expect((await block(asha.token, meenaCard.id)).body).toEqual({ ok: true });
    expect(await names(asha.token)).not.toContain('Meena I.');
    expect(await names(meena.token)).not.toContain('Asha R.');

    const pause = (token: string | undefined, body: unknown) => call('/roommates/me/pause', { token, body });
    for (const body of [{}, { paused: 'yes' }, { paused: null }]) expect((await pause(asha.token, body)).status).toBe(400);
    expect((await pause((await newTenant('No Profile')).token, { paused: true })).status).toBe(404);
    expect((await pause(undefined, { paused: true })).status).toBe(401);
    expect((await pause(asha.token, { paused: true })).body).toMatchObject({ paused: true });
    expect((await pause(asha.token, { paused: false })).body).toMatchObject({ paused: false });
  });

  test('a block hides both people from each other and drops their requests; a report reaches admins, who can hide the profile', async () => {
    const asha = await person('Asha Rao');
    const meena = await person('Meena Iyer');
    const kiran = await person('Kiran S');
    const meenaCard = (await cards(asha.token)).find((c) => c.name === 'Meena I.')!;
    await call(`/roommates/${meenaCard.id}/request`, { token: asha.token, body: { note: '' } });
    const ashaCard = (await cards(meena.token)).find((c) => c.name === 'Asha R.')!;
    expect((await call(`/roommates/${ashaCard.id}/block`, { token: meena.token, method: 'POST' })).status).toBe(200);
    expect(await names(asha.token)).not.toContain('Meena I.');
    expect(await names(meena.token)).not.toContain('Asha R.');
    expect(await requests(asha.token)).toEqual([]);
    expect(await requests(meena.token)).toEqual([]);

    const kiranCard = (await cards(asha.token)).find((c) => c.name === 'Kiran S.')!;
    expect((await call(`/roommates/${kiranCard.id}/report`, { token: asha.token, body: { reason: 'Asked for money before meeting' } })).status).toBe(201);
    const adminToken = await admin();
    const [report] = (await call('/admin/roommate-reports', { token: adminToken })).body;
    expect(report).toMatchObject({ reason: 'Asked for money before meeting', profile: { name: 'Kiran S' } });
    expect((await call(`/admin/roommate-reports/${report.id}/hide`, { token: adminToken, method: 'POST' })).status).toBe(200);
    expect(await names(asha.token)).not.toContain('Kiran S.');
    expect(kiran.token).toBeTruthy();
  });

  test('one open report per person per profile, and each report is decided once', async () => {
    const asha = await person('Asha Rao');
    const meena = await person('Meena Iyer');
    await person('Kiran S');
    const kiranCard = (await cards(asha.token)).find((c) => c.name === 'Kiran S.')!;
    const report = async (token: string, reason: string) => {
      const res = await call(`/roommates/${kiranCard.id}/report`, { token, body: { reason } });
      expect(res.status).toBe(201);
      return res.body.id as string;
    };
    expect((await call(`/roommates/${kiranCard.id}/report`, { token: asha.token, body: { reason: 'no' } })).status).toBe(400);
    expect((await call('/roommates/rmp_missing/report', { token: asha.token, body: { reason: 'Asked for money before meeting' } })).status).toBe(404);

    const first = await report(asha.token, 'Asked for money before meeting');
    expect(await report(asha.token, 'Asked again for money')).toBe(first);
    const theirs = await report(meena.token, 'Asked for money before meeting');
    const adminToken = await admin();
    const queue = async () => ((await call('/admin/roommate-reports', { token: adminToken })).body as { id: string }[]).map((r) => r.id).sort();
    expect(await queue()).toEqual([first, theirs].sort());

    const decide = (reportId: string, action: 'hide' | 'dismiss') => call(`/admin/roommate-reports/${reportId}/${action}`, { token: adminToken, method: 'POST' });
    expect((await decide('rmr_missing', 'dismiss')).status).toBe(404);
    expect((await decide(first, 'dismiss')).status).toBe(200);
    expect((await decide(first, 'hide')).status).toBe(404);
    expect((await decide(first, 'dismiss')).status).toBe(404);
    expect(await names(asha.token)).toContain('Kiran S.');
    expect(await queue()).toEqual([theirs]);

    const statuses = (await Promise.all([decide(theirs, 'hide'), decide(theirs, 'dismiss')])).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 404]);
    expect(await queue()).toEqual([]);
  });

  test('my export has my profile and requests; deleting my account removes them', async () => {
    const asha = await person('Asha Rao');
    const meena = await person('Meena Iyer');
    const [card] = await cards(asha.token);
    await call(`/roommates/${card!.id}/request`, { token: asha.token, body: { note: 'Hi' } });
    const exported = (await call('/me/export', { token: asha.token })).body;
    expect(exported.roommateProfile).toMatchObject({ areas: ['Madhapur'], note: 'Quiet and tidy.' });
    expect(exported.roommateRequests).toHaveLength(1);

    await call('/auth/otp', { body: { phone: asha.phone } });
    expect((await call('/me/delete', { token: asha.token, body: { confirm: 'DELETE', otp: '123456' } })).body).toEqual({ ok: true });
    expect(await names(meena.token)).toEqual([]);
    expect(await requests(meena.token)).toEqual([]);
  });
});
