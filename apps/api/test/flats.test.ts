import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { getDb, schema } from '../src/db';
import { setClock } from '../src/lib/clock';
import { grantStaff } from '../src/services/staff';
import { admin, newTenant, nextPhone, uploadPhoto } from './fixtures';
import { call, login, resetDb } from './helpers';

// PRP-17: flats and rooms to rent. Reviewed before going live, live for 30 days unless renewed; the address stays private.

let adminToken: string;

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-20T06:00:00Z');
  adminToken = await admin();
});

afterEach(() => setClock(null));

const FLAT = {
  kind: 'flat',
  layout: '2bhk',
  title: '2 BHK near Inorbit Mall',
  description: 'Bright, east facing.',
  area: 'Madhapur',
  address: 'Flat 302, Sai Residency, Road 36, Madhapur',
  lat: 17.448321,
  lng: 78.391234,
  rent: 28000,
  deposit: 56000,
  maintenance: 2500,
  furnishing: 'semi',
  availableFrom: '2026-12-01',
  suits: 'working',
  amenities: ['wifi', 'lift'],
  rules: 'No smoking inside.',
};

async function listed(token: string, body: Record<string, unknown> = {}) {
  const res = await call('/flats', { token, body: { ...FLAT, ...body } });
  expect(res.status).toBe(201);
  return res.body.id as string;
}
const approve = (id: string, token = adminToken) => call(`/admin/flats/${id}/approve`, { token, method: 'POST' });
const search = async (q = '') => ((await call(`/flats${q}`)).body as { id: string }[]).map((f) => f.id);
const mine = async (token: string) => (await call('/flats/mine', { token })).body;

async function fieldRep() {
  const phone = nextPhone();
  await login(phone);
  await grantStaff(phone);
  return login(phone);
}

describe('listing and review', () => {
  test('a listing goes live only after review (a field rep may approve); it expires after 30 days unless renewed', async () => {
    const t = await newTenant('Lakshmi Devi');
    const id = await listed(t.token);
    expect(await search()).toEqual([]);
    expect((await call(`/flats/${id}`)).status).toBe(404);
    expect((await mine(t.token)).listings[0]).toMatchObject({ id, status: 'pending', address: FLAT.address });

    expect((await approve(id, t.token)).status).toBe(403);
    const rep = await fieldRep();
    const [queued] = (await call('/admin/flats', { token: rep })).body;
    expect(queued).toMatchObject({ id, address: FLAT.address, lister: { name: 'Lakshmi Devi', phone: t.phone } });
    expect((await approve(id, rep)).status).toBe(200);
    expect(await search()).toEqual([id]);
    expect((await mine(t.token)).listings[0]).toMatchObject({ status: 'live', liveUntil: '2026-12-20' });

    setClock('2026-12-21T06:00:00Z');
    expect(await search()).toEqual([]);
    expect((await call(`/flats/${id}`)).status).toBe(404);
    expect((await mine(t.token)).listings[0]).toMatchObject({ status: 'expired' });
    expect((await call(`/flats/${id}/renew`, { token: t.token, method: 'POST' })).status).toBe(200);
    expect(await search()).toEqual([id]);
    expect((await mine(t.token)).listings[0]).toMatchObject({ status: 'live', liveUntil: '2027-01-20' });
  });

  test('a rejected listing says why; editing sends it back for review; only the lister withdraws it', async () => {
    const t = await newTenant();
    const id = await listed(t.token);
    const reason = 'Says vegetarians only; we don’t allow that';
    expect((await call(`/admin/flats/${id}/reject`, { token: adminToken, body: { reason } })).status).toBe(200);
    expect((await mine(t.token)).listings[0]).toMatchObject({ status: 'rejected', rejectReason: reason });

    expect((await call(`/flats/${id}`, { token: t.token, method: 'PUT', body: { ...FLAT, title: '2 BHK near Inorbit Mall, all welcome' } })).status).toBe(200);
    expect((await mine(t.token)).listings[0]).toMatchObject({ status: 'pending', rejectReason: null, title: '2 BHK near Inorbit Mall, all welcome' });
    await approve(id);
    const other = await newTenant();
    expect((await call(`/flats/${id}`, { token: other.token, method: 'PUT', body: FLAT })).status).toBe(404);
    expect((await call(`/flats/${id}/withdraw`, { token: other.token, method: 'POST' })).status).toBe(404);
    expect((await call(`/flats/${id}/withdraw`, { token: t.token, method: 'POST' })).status).toBe(200);
    expect(await search()).toEqual([]);
  });

  test('only a proven phone lists; a flat needs its layout and a room its type; photos are the lister’s own uploads', async () => {
    const reg = await call('/auth/register', { body: { phone: nextPhone(), password: 'a quiet room near the lake', name: 'Unproven' } });
    expect((await call('/flats', { token: reg.body.token, body: FLAT })).status).toBe(403);

    const t = await newTenant();
    expect((await call('/flats', { token: t.token, body: { ...FLAT, layout: null } })).status).toBe(400);
    expect((await call('/flats', { token: t.token, body: { ...FLAT, kind: 'room', layout: null } })).status).toBe(400);
    const other = await newTenant();
    const theirs = await uploadPhoto(other.token, 'listing');
    expect((await call('/flats', { token: t.token, body: { ...FLAT, photos: [theirs.upload] } })).status).toBe(400);

    const own = await uploadPhoto(t.token, 'listing');
    const id = await listed(t.token, { photos: [own.upload] });
    await approve(id);
    const [card] = (await call('/flats')).body;
    expect(card.photos).toHaveLength(1);
    expect(card.photos[0]).toContain('/uploads/');
  });
});

describe('searching', () => {
  test('filters by area, kind, rent and move-in date, newest first; the address and exact pin never show', async () => {
    const t = await newTenant();
    const a = await listed(t.token);
    await approve(a);
    setClock('2026-11-21T06:00:00Z');
    const room = { kind: 'room', layout: null, roomType: 'private', roomFor: 'women', title: 'Private room in a 3 BHK', rent: 9000, area: 'Kondapur', availableFrom: '2027-01-15' };
    const b = await listed(t.token, room);
    await approve(b);

    expect(await search()).toEqual([b, a]);
    expect(await search('?area=Madhapur')).toEqual([a]);
    expect(await search('?area=madhapur')).toEqual([a]);
    expect(await search('?kind=room')).toEqual([b]);
    expect(await search('?maxRent=10000')).toEqual([b]);
    expect(await search('?availableBy=2026-12-31')).toEqual([a]);

    const detail = (await call(`/flats/${a}`)).body;
    expect(detail).toMatchObject({ approxPin: { lat: 17.45, lng: 78.39 }, lister: 'Test T.', rules: 'No smoking inside.' });
    const shown = JSON.stringify([(await call('/flats')).body, detail]);
    expect(shown).not.toContain('Sai Residency');
    expect(shown).not.toContain('17.448321');
  });
});

describe('asking to see it', () => {
  test('the lister sees the seeker’s phone; the seeker sees the lister’s only once accepted', async () => {
    const lister = await newTenant('Lakshmi Devi');
    const id = await listed(lister.token);
    await approve(id);
    const seeker = await newTenant('Arjun Rao');
    const ask = (token: string, body: Record<string, unknown>) => call(`/flats/${id}/requests`, { token, body });

    expect((await ask(lister.token, { preferredDate: '2026-11-22' })).status).toBe(409);
    expect((await ask(seeker.token, { preferredDate: '2026-11-19' })).status).toBe(400);
    expect((await ask(seeker.token, { preferredDate: '2026-11-22', message: 'Can I see it Saturday?' })).status).toBe(201);
    expect((await ask(seeker.token, { preferredDate: '2026-11-23' })).status).toBe(409);

    const [received] = (await mine(lister.token)).received;
    expect(received).toMatchObject({ person: { name: 'Arjun Rao', phone: seeker.phone }, message: 'Can I see it Saturday?', status: 'pending' });
    expect((await mine(seeker.token)).sent[0]).toMatchObject({ person: { name: 'Lakshmi D.', phone: null }, status: 'pending' });

    expect((await call(`/flats/requests/${received.id}/accept`, { token: seeker.token, method: 'POST' })).status).toBe(404);
    expect((await call(`/flats/requests/${received.id}/accept`, { token: lister.token, method: 'POST' })).status).toBe(200);
    expect((await mine(seeker.token)).sent[0]).toMatchObject({ status: 'accepted', person: { phone: lister.phone } });
  });
});

describe('reports and privacy', () => {
  test('a report reaches admins, who can take the listing down; field reps mark visits but never see reports', async () => {
    const t = await newTenant();
    const id = await listed(t.token);
    await approve(id);
    const seeker = await newTenant();
    const reason = 'The listing says no non-vegetarians';
    expect((await call(`/flats/${id}/report`, { token: seeker.token, body: { reason } })).status).toBe(201);

    const rep = await fieldRep();
    expect((await call('/admin/flat-reports', { token: rep })).status).toBe(403);
    expect((await call(`/admin/flats/${id}/visited`, { token: rep, method: 'POST' })).status).toBe(200);
    expect((await call('/flats')).body[0]).toMatchObject({ visited: true });

    const [report] = (await call('/admin/flat-reports', { token: adminToken })).body;
    expect(report).toMatchObject({ reason, flat: { id, status: 'live' } });
    expect((await call(`/admin/flat-reports/${report.id}/takedown`, { token: adminToken, method: 'POST' })).status).toBe(200);
    expect(await search()).toEqual([]);
    expect((await mine(t.token)).listings[0]).toMatchObject({ status: 'rejected', rejectReason: reason });
    expect((await call('/admin/flat-reports', { token: adminToken })).body).toEqual([]);
  });

  test('my export has my listings and requests; deleting my account takes my listings down and removes my requests', async () => {
    const lister = await newTenant();
    const id = await listed(lister.token);
    await approve(id);
    const seeker = await newTenant();
    await call(`/flats/${id}/requests`, { token: seeker.token, body: { preferredDate: '2026-11-22' } });
    expect((await call('/me/export', { token: lister.token })).body.flats).toMatchObject([{ id, address: FLAT.address }]);
    expect((await call('/me/export', { token: seeker.token })).body.flatRequests).toHaveLength(1);

    await call('/auth/otp', { body: { phone: seeker.phone } });
    expect((await call('/me/delete', { token: seeker.token, body: { confirm: 'DELETE', otp: '123456' } })).body).toEqual({ ok: true });
    expect(await getDb().select().from(schema.flatRequests)).toEqual([]);

    await call('/auth/otp', { body: { phone: lister.phone } });
    expect((await call('/me/delete', { token: lister.token, body: { confirm: 'DELETE', otp: '123456' } })).body).toEqual({ ok: true });
    expect(await search()).toEqual([]);
    const [row] = await getDb().select().from(schema.flats);
    expect(row).toMatchObject({ status: 'withdrawn', address: '' });
  });
});
