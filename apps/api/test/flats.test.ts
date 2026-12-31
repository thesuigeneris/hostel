import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { getDb, schema } from '../src/db';
import { migrationsFolder } from '../src/db/migrate';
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

  test('only the lister renews, and only a listing that is approved and not withdrawn', async () => {
    const t = await newTenant();
    const id = await listed(t.token);
    const renew = (token: string, flat = id) => call(`/flats/${flat}/renew`, { token, method: 'POST' });
    expect((await renew(t.token)).status).toBe(409);
    await approve(id);
    const other = await newTenant();
    expect((await renew(other.token)).status).toBe(404);
    expect((await renew(t.token, 'flt_missing')).status).toBe(404);
    expect((await call(`/flats/${id}/renew`, { method: 'POST' })).status).toBe(401);
    expect((await renew(t.token)).body).toMatchObject({ id, status: 'live', liveUntil: '2026-12-20' });
    expect((await call(`/flats/${id}/withdraw`, { token: t.token, method: 'POST' })).status).toBe(200);
    expect((await renew(t.token)).status).toBe(409);
    expect((await mine(t.token)).listings[0]).toMatchObject({ status: 'withdrawn' });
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

  test('only the lister declines, once; the number stays hidden and the seeker may ask again', async () => {
    const lister = await newTenant('Lakshmi Devi');
    const id = await listed(lister.token);
    await approve(id);
    const seeker = await newTenant('Arjun Rao');
    expect((await call(`/flats/${id}/requests`, { token: seeker.token, body: { preferredDate: '2026-11-22' } })).status).toBe(201);
    const [received] = (await mine(lister.token)).received;
    const answer = (token: string, verb: 'accept' | 'decline', request = received.id) => call(`/flats/requests/${request}/${verb}`, { token, method: 'POST' });

    const stranger = await newTenant();
    expect((await answer(seeker.token, 'decline')).status).toBe(404);
    expect((await answer(stranger.token, 'decline')).status).toBe(404);
    expect((await answer(lister.token, 'decline', 'frq_missing')).status).toBe(404);
    expect((await call(`/flats/requests/${received.id}/decline`, { method: 'POST' })).status).toBe(401);
    const declined = await answer(lister.token, 'decline');
    expect(declined.status).toBe(200);
    expect(declined.body).toEqual({ ok: true });
    expect((await mine(seeker.token)).sent[0]).toMatchObject({ status: 'declined', person: { phone: null } });

    expect((await answer(lister.token, 'decline')).status).toBe(404);
    expect((await answer(lister.token, 'accept')).status).toBe(404);
    expect((await mine(seeker.token)).sent[0]).toMatchObject({ status: 'declined', person: { phone: null } });
    expect((await call(`/flats/${id}/requests`, { token: seeker.token, body: { preferredDate: '2026-11-23' } })).status).toBe(201);
    expect((await mine(lister.token)).received.map((r: { status: string }) => r.status).sort()).toEqual(['declined', 'pending']);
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

  test('a dismissed report leaves the listing live; a short reason, a hidden or unknown listing and a second answer are refused', async () => {
    const t = await newTenant();
    const id = await listed(t.token);
    const seeker = await newTenant();
    const reason = 'The photos are of another flat';
    const report = (flat: string, text: string) => call(`/flats/${flat}/report`, { token: seeker.token, body: { reason: text } });
    expect((await report(id, reason)).status).toBe(404);
    await approve(id);
    expect((await report(id, 'no')).status).toBe(400);
    expect((await report(id, '   ')).status).toBe(400);
    expect((await report(id, 'x'.repeat(501))).status).toBe(400);
    expect((await report('flt_missing', reason)).status).toBe(404);
    expect((await call(`/flats/${id}/report`, { body: { reason } })).status).toBe(401);
    expect((await report(id, reason)).status).toBe(201);

    const [open] = (await call('/admin/flat-reports', { token: adminToken })).body;
    const dismiss = (token: string, reportId = open.id) => call(`/admin/flat-reports/${reportId}/dismiss`, { token, method: 'POST' });
    expect((await dismiss(await fieldRep())).status).toBe(403);
    expect((await dismiss(seeker.token)).status).toBe(403);
    expect((await dismiss(adminToken, 'frp_missing')).status).toBe(404);
    const res = await dismiss(adminToken);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect((await call('/admin/flat-reports', { token: adminToken })).body).toEqual([]);
    expect(await search()).toEqual([id]);
    expect((await mine(t.token)).listings[0]).toMatchObject({ status: 'live' });

    expect((await dismiss(adminToken)).status).toBe(404);
    expect((await call(`/admin/flat-reports/${open.id}/takedown`, { token: adminToken, method: 'POST' })).status).toBe(404);
    const audits = (await getDb().select().from(schema.auditEvents)).filter((a) => a.action === 'flat.dismiss');
    expect(audits).toMatchObject([{ targetType: 'flat_report', targetId: open.id }]);
  });

  test('one open report per person: a repeat answers with the same report, and a fresh one opens once it is resolved', async () => {
    const t = await newTenant();
    const id = await listed(t.token);
    await approve(id);
    const seeker = await newTenant();
    const other = await newTenant();
    const report = async (token: string, reason: string) => {
      const res = await call(`/flats/${id}/report`, { token, body: { reason } });
      expect(res.status).toBe(201);
      return res.body.id as string;
    };
    const queue = async () => (await call('/admin/flat-reports', { token: adminToken })).body as { id: string; reason: string }[];

    const first = await report(seeker.token, 'The photos are of another flat');
    expect(await report(seeker.token, 'The rent shown is wrong')).toBe(first);
    const theirs = await report(other.token, 'The rent shown is wrong');
    expect(theirs).not.toBe(first);
    expect((await queue()).map((r) => r.id).sort()).toEqual([first, theirs].sort());
    expect((await queue()).find((r) => r.id === first)?.reason).toBe('The photos are of another flat');

    expect((await call(`/admin/flat-reports/${first}/dismiss`, { token: adminToken, method: 'POST' })).status).toBe(200);
    const again = await report(seeker.token, 'The photos are of another flat');
    expect(again).not.toBe(first);
    expect((await queue()).map((r) => r.id).sort()).toEqual([again, theirs].sort());
  });

  test('two decisions on one report at once: one is applied and the other answers 404', async () => {
    const t = await newTenant();
    const id = await listed(t.token);
    await approve(id);
    const seeker = await newTenant();
    expect((await call(`/flats/${id}/report`, { token: seeker.token, body: { reason: 'The photos are of another flat' } })).status).toBe(201);
    const [open] = (await call('/admin/flat-reports', { token: adminToken })).body;
    const decide = (action: 'dismiss' | 'takedown') => call(`/admin/flat-reports/${open.id}/${action}`, { token: adminToken, method: 'POST' });

    const statuses = (await Promise.all([decide('dismiss'), decide('takedown')])).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 404]);
    const decisions = (await getDb().select().from(schema.auditEvents)).filter((a) => a.action === 'flat.dismiss' || a.action === 'flat.takedown');
    expect(decisions).toHaveLength(1);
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

const ROOMMATE = {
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

describe('migration 0034', () => {
  test('keeps the first open report per person and closes the newer duplicates before building the one-open indexes', async () => {
    const statements = readFileSync(`${migrationsFolder}/0034_report_one_open.sql`, 'utf8')
      .split('--> statement-breakpoint')
      .map((s) => s.trim());
    const closing = statements.filter((s) => /^(--[^\n]*\n)*\s*UPDATE\b/.test(s));
    const indexes = statements.filter((s) => s.startsWith('CREATE UNIQUE INDEX'));
    expect(closing).toHaveLength(2);
    expect(indexes).toHaveLength(2);
    // The duplicates close before the indexes they would violate are built.
    expect(statements.indexOf(closing.at(-1)!)).toBeLessThan(statements.indexOf(indexes[0]!));

    // Rows made through the API so every reference is real.
    const lister = await newTenant('Asha Rao');
    const flatId = await listed(lister.token);
    await approve(flatId);
    expect((await call('/roommates/me', { token: lister.token, method: 'PUT', body: ROOMMATE })).status).toBe(200);
    const first = await newTenant();
    const second = await newTenant();

    const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    const rollback = new Error('rollback');
    try {
      await sql.begin(async (tx) => {
        // Back to the shape before 0034: no one-open indexes.
        await tx`DROP INDEX flat_reports_one_open`;
        await tx`DROP INDEX roommate_reports_one_open`;
        const users = await tx`SELECT id, phone FROM users WHERE phone IN (${first.phone}, ${second.phone})`;
        const idOf = (phone: string) => users.find((u) => u.phone === phone)!.id as string;
        const [a, b] = [idOf(first.phone), idOf(second.phone)];
        const [profile] = await tx`SELECT id FROM roommate_profiles`;
        await tx`INSERT INTO flat_reports (id, flat_id, reporter_id, reason, resolved, created_at) VALUES
          ('frp_first', ${flatId}, ${a}, 'The photos are of another flat', false, '2026-11-01T06:00:00Z'),
          ('frp_repeat', ${flatId}, ${a}, 'The photos are of another flat', false, '2026-11-02T06:00:00Z'),
          ('frp_closed', ${flatId}, ${a}, 'An earlier report', true, '2026-10-01T06:00:00Z'),
          ('frp_other', ${flatId}, ${b}, 'Asked for money before a visit', false, '2026-11-03T06:00:00Z')`;
        await tx`INSERT INTO roommate_reports (id, reporter_id, profile_id, reason, resolved, created_at) VALUES
          ('rmr_b', ${a}, ${profile!.id}, 'The same second with the larger id', false, '2026-11-05T06:00:00Z'),
          ('rmr_a', ${a}, ${profile!.id}, 'The same second with the smaller id', false, '2026-11-05T06:00:00Z'),
          ('rmr_other', ${b}, ${profile!.id}, 'Another person', false, '2026-11-06T06:00:00Z')`;

        for (const s of statements) await tx.unsafe(s);

        const open = async (table: 'flat_reports' | 'roommate_reports') =>
          (await tx.unsafe(`SELECT id FROM ${table} WHERE NOT resolved ORDER BY id`)).map((r) => r.id);
        expect(await open('flat_reports')).toEqual(['frp_first', 'frp_other']);
        expect(await open('roommate_reports')).toEqual(['rmr_a', 'rmr_other']);
        const again = await tx
          .savepoint((sp) => sp`INSERT INTO flat_reports (id, flat_id, reporter_id, reason) VALUES ('frp_again', ${flatId}, ${a}, 'Again')`)
          .then(() => 'saved', (e) => e.code);
        expect(again).toBe('23505');
        throw rollback;
      });
    } catch (e) {
      if (e !== rollback) throw e;
    } finally {
      await sql.end();
    }
    // Rolled back: the indexes are in place again.
    const after = await getDb().execute<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE indexname IN ('flat_reports_one_open', 'roommate_reports_one_open') ORDER BY indexname`,
    );
    expect([...after].map((r) => r.indexname)).toEqual(['flat_reports_one_open', 'roommate_reports_one_open']);
  });
});
