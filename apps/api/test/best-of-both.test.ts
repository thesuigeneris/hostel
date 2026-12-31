import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { setClock } from '../src/lib/clock';
import { runJobs } from '../src/services/jobs';
import { activeSubscriber, admin, liveHostel, liveSubscriber, newOwner, newTenant, payByCheckout, withRazorpay } from './fixtures';
import { call, resetDb } from './helpers';

let ownerToken: string;
let adminToken: string;
let hostel: { id: string; slug: string };
let room: { id: string };

beforeEach(async () => {
  await resetDb();
  setClock('2026-11-09T06:00:00Z');
  ownerToken = await newOwner();
  adminToken = await admin();
  const h = await liveHostel(ownerToken, adminToken, { partner: true, rooms: [{ sharing: '2-sharing', monthlyRent: 10000, totalBeds: 10, bedsAvailable: 5 }] });
  hostel = h.hostel;
  room = h.rooms[0];
});

afterEach(() => setClock(null));

describe('board likes', () => {
  test('residents like and unlike posts; counts show in the feed; outsiders cannot like', async () => {
    const a = await newTenant('Anil Kumar');
    const b = await newTenant('Bina');
    await activeSubscriber(a.token, hostel.id, room.id);
    await activeSubscriber(b.token, hostel.id, room.id);
    const post = await call(`/hostels/${hostel.id}/community`, { token: a.token, body: { kind: 'event', body: 'Cricket on Saturday?' } });

    const liked = await call(`/posts/${post.body.id}/like`, { token: b.token, method: 'PUT' });
    expect(liked.body).toEqual({ likes: 1, likedByMe: true });
    // Liking twice is a no-op.
    expect((await call(`/posts/${post.body.id}/like`, { token: b.token, method: 'PUT' })).body).toEqual({ likes: 1, likedByMe: true });
    await call(`/posts/${post.body.id}/like`, { token: ownerToken, method: 'PUT' });

    const feedA = await call(`/hostels/${hostel.id}/community`, { token: a.token });
    expect(feedA.body[0]).toMatchObject({ likes: 2, likedByMe: false });
    const feedB = await call(`/hostels/${hostel.id}/community`, { token: b.token });
    expect(feedB.body[0]).toMatchObject({ likes: 2, likedByMe: true });

    expect((await call(`/posts/${post.body.id}/like`, { token: b.token, method: 'DELETE' })).body).toEqual({ likes: 1, likedByMe: false });

    const outsider = await newTenant('Out');
    // Outsiders get 404, so a post id confirms nothing.
    expect((await call(`/posts/${post.body.id}/like`, { token: outsider.token, method: 'PUT' })).status).toBe(404);
    expect((await call('/posts/pst_missing/like', { token: b.token, method: 'PUT' })).status).toBe(404);
  });
});

describe('board posts and comments', () => {
  async function board() {
    const a = await newTenant('Anil Kumar');
    const b = await newTenant('Bina Shah');
    await activeSubscriber(a.token, hostel.id, room.id);
    await activeSubscriber(b.token, hostel.id, room.id);
    const outsider = await newTenant('Outsider');
    return { a: a.token, b: b.token, outsider: outsider.token };
  }
  const post = async (token: string, body: string) => (await call(`/hostels/${hostel.id}/community`, { token, body: { kind: 'general', body } })).body.id as string;
  const feed = async (token: string) => (await call(`/hostels/${hostel.id}/community`, { token })).body as { id: string; comments: { id: string }[] }[];
  const remove = (path: string, token?: string) => call(path, { token, method: 'DELETE' });

  test('the author or the hostel deletes a post with its comments; another resident, an outsider or an unknown id cannot', async () => {
    const { a, b, outsider } = await board();
    const mine = await post(a, 'Lost a blue umbrella');
    const theirs = await post(b, 'Selling a study lamp');
    const comment = (await call(`/posts/${mine}/comments`, { token: b, body: { body: 'Saw one at the gate' } })).body.id as string;

    const refused = await remove(`/posts/${mine}`, b);
    expect(refused.status).toBe(403);
    expect((await remove(`/posts/${mine}`, outsider)).status).toBe(404);
    expect((await remove('/posts/pst_missing', a)).status).toBe(404);
    expect((await remove(`/posts/${mine}`)).status).toBe(401);
    expect((await feed(b)).map((p) => p.id).sort()).toEqual([mine, theirs].sort());

    expect((await remove(`/posts/${mine}`, a)).body).toEqual({ ok: true });
    expect((await remove(`/posts/${mine}`, a)).status).toBe(404);
    expect((await remove(`/comments/${comment}`, b)).status).toBe(404);
    expect((await call(`/posts/${mine}/like`, { token: b, method: 'PUT' })).status).toBe(404);
    expect((await remove(`/posts/${theirs}`, ownerToken)).body).toEqual({ ok: true });
    expect(await feed(a)).toEqual([]);
  });

  test('only the hostel hides a comment, which resolves its report; the author or the hostel deletes it', async () => {
    const { a, b, outsider } = await board();
    const id = await post(a, 'Movie night on Friday?');
    const comment = (await call(`/posts/${id}/comments`, { token: b, body: { body: 'Call me on my number' } })).body.id as string;
    expect((await call(`/comments/${comment}/report`, { token: a, body: { reason: 'Shares a phone number' } })).body).toEqual({ ok: true });
    expect((await call('/owner/reports', { token: ownerToken })).body).toMatchObject([{ targetType: 'comment', targetId: comment, reason: 'Shares a phone number' }]);

    const hide = (token: string | undefined, body: unknown = { hidden: true }, target = comment) => call(`/comments/${target}`, { token, method: 'PATCH', body });
    expect((await hide(a)).status).toBe(403);
    expect((await hide(b)).status).toBe(403);
    expect((await hide(outsider)).status).toBe(404);
    expect((await hide(ownerToken, { hidden: true }, 'cmt_missing')).status).toBe(404);
    expect((await hide(undefined)).status).toBe(401);
    for (const body of [{}, { hidden: 'yes' }, { hidden: null }]) expect((await hide(ownerToken, body)).status).toBe(400);
    expect((await feed(a))[0]!.comments.map((c) => c.id)).toEqual([comment]);

    expect((await hide(ownerToken)).body).toEqual({ ok: true });
    expect((await feed(a))[0]!.comments).toEqual([]);
    expect((await feed(b))[0]!.comments).toEqual([]);
    expect((await feed(ownerToken))[0]!.comments).toMatchObject([{ id: comment, hidden: true }]);
    expect((await call('/owner/reports', { token: ownerToken })).body).toEqual([]);
    expect((await hide(ownerToken, { hidden: false })).body).toEqual({ ok: true });
    expect((await feed(a))[0]!.comments.map((c) => c.id)).toEqual([comment]);

    expect((await remove(`/comments/${comment}`, a)).status).toBe(403);
    expect((await remove(`/comments/${comment}`, outsider)).status).toBe(404);
    expect((await remove('/comments/cmt_missing', b)).status).toBe(404);
    expect((await remove(`/comments/${comment}`)).status).toBe(401);
    expect((await remove(`/comments/${comment}`, b)).body).toEqual({ ok: true });
    expect((await remove(`/comments/${comment}`, b)).status).toBe(404);
    expect((await feed(a))[0]!.comments).toEqual([]);
  });

  test('a comment report needs a reason and a reachable comment; an owner sees only reports from their own hostels', async () => {
    const { a, b, outsider } = await board();
    const id = await post(a, 'Water cooler is leaking');
    const comment = (await call(`/posts/${id}/comments`, { token: b, body: { body: 'Rude words here' } })).body.id as string;
    const report = (token: string | undefined, body: unknown, target = comment) => call(`/comments/${target}/report`, { token, body });
    for (const body of [{}, { reason: '' }, { reason: '   ' }, { reason: 'no' }, { reason: 'x'.repeat(301) }]) expect((await report(a, body)).status).toBe(400);
    expect((await report(outsider, { reason: 'Rude words' })).status).toBe(404);
    expect((await report(a, { reason: 'Rude words' }, 'cmt_missing')).status).toBe(404);
    expect((await report(undefined, { reason: 'Rude words' })).status).toBe(401);
    expect((await report(a, { reason: 'x'.repeat(300) })).body).toEqual({ ok: true });
    expect((await report(a, { reason: 'Rude words again' })).body).toEqual({ ok: true });
    expect((await call('/owner/reports', { token: ownerToken })).body).toMatchObject([{ targetId: comment, reason: 'x'.repeat(300) }]);

    const otherOwner = await newOwner();
    expect((await call('/owner/reports', { token: otherOwner })).body).toEqual([]);
    expect((await call('/owner/reports', { token: a })).status).toBe(403);
    expect((await call('/owner/reports')).status).toBe(401);
  });
});

describe('page views and owner insights', () => {
  test('anyone can record a view; owners on Pro/Partner see 30-day views, Free sees them locked', async () => {
    // Three visitors (a visitor counts once per half hour; see admin-limits.test.ts), then one more the next day.
    for (let k = 1; k <= 3; k++) expect((await call(`/hostels/${hostel.slug}/view`, { method: 'POST', ip: `203.0.113.${k}` })).status).toBe(200);
    setClock('2026-11-10T06:00:00Z');
    await call(`/hostels/${hostel.slug}/view`, { method: 'POST', ip: '203.0.113.1' });
    // Unknown slugs are ignored, not errors (the page may be stale).
    expect((await call('/hostels/no-such-hostel/view', { method: 'POST' })).status).toBe(200);

    const tenant = await newTenant('Asha');
    await activeSubscriber(tenant.token, hostel.id, room.id);

    const insights = await call(`/owner/hostels/${hostel.id}/insights`, { token: ownerToken });
    expect(insights.status).toBe(200);
    expect(insights.body).toMatchObject({ hostelId: hostel.id, locked: false, views30d: 4, activeResidents: 1, openIssues: 0 });
    expect(insights.body.viewsByDay).toHaveLength(30);
    expect(insights.body.viewsByDay.at(-1)).toEqual({ day: '2026-11-10', count: 1 });
    expect(insights.body.viewsByDay.at(-2)).toEqual({ day: '2026-11-09', count: 3 });
    // 10 beds, 5 free at listing time, one taken by the subscriber.
    expect(insights.body.occupancyPct).toBe(60);

    const free = await liveHostel(ownerToken, adminToken, { name: 'Free Listing' });
    await call(`/hostels/${free.hostel.slug}/view`, { method: 'POST' });
    const locked = await call(`/owner/hostels/${free.hostel.id}/insights`, { token: ownerToken });
    expect(locked.body).toMatchObject({ locked: true, views30d: null, viewsByDay: null });

    const otherOwner = await newOwner();
    expect((await call(`/owner/hostels/${hostel.id}/insights`, { token: otherOwner })).status).toBe(404);
  });
});

describe('admin escalations', () => {
  test('unacknowledged after 48h, then unresolved after 7 days; acknowledging clears the first', async () => {
    const a = await newTenant('Anil Kumar');
    await activeSubscriber(a.token, hostel.id, room.id);
    const issue = await call(`/hostels/${hostel.id}/issues`, { token: a.token, body: { category: 'water', title: 'No hot water', description: 'Since Monday' } });
    expect(issue.status).toBe(201);

    expect((await call('/admin/issues/escalated', { token: adminToken })).body).toEqual([]);

    setClock('2026-11-11T07:00:00Z'); // 49 hours later
    const first = await call('/admin/issues/escalated', { token: adminToken });
    expect(first.body).toHaveLength(1);
    expect(first.body[0]).toMatchObject({ id: issue.body.id, reason: 'unacknowledged', ageHours: 49, hostelSlug: hostel.slug });
    expect((await call('/admin/stats', { token: adminToken })).body.escalatedIssues).toBe(1);

    await call(`/issues/${issue.body.id}/updates`, { token: ownerToken, body: { status: 'acknowledged', message: 'Plumber booked' } });
    expect((await call('/admin/issues/escalated', { token: adminToken })).body).toEqual([]);

    setClock('2026-11-17T06:00:01Z'); // just over 7 days
    const late = await call('/admin/issues/escalated', { token: adminToken });
    expect(late.body[0]).toMatchObject({ reason: 'unresolved', status: 'acknowledged' });

    expect((await call('/admin/issues/escalated', { token: ownerToken })).status).toBe(403);
  });
});

describe('admin revenue', () => {
  test('money received this month: fees on tenant bills paid with real money, and paid owner plans', async () => {
    const t = await newTenant('Asha');
    await liveSubscriber(t.token, hostel.id, room.id, 'full');
    const now = (await call('/admin/stats', { token: adminToken })).body.revenue;
    // ₹10,000 rent + ₹6,000 full food plan; 10% platform fee. The partner plan is in its free month.
    expect(now).toEqual({
      month: '2026-11',
      subscriptionGross: 16000,
      platformFees: 1600,
      ownerPlans: 0,
      trialHostels: 1,
      notCounted: { tenant: { simulated: 0, test: 0 }, owner: { simulated: 0, test: 0 } },
    });

    setClock('2026-12-10T06:00:00Z');
    await runJobs(); // bills the first month after the free one
    // Billed is not received: the plan bill counts once it is paid.
    expect((await call('/admin/stats', { token: adminToken })).body.revenue).toMatchObject({ month: '2026-12', subscriptionGross: 0, ownerPlans: 0, trialHostels: 0 });
    const bill = (await call(`/owner/hostels/${hostel.id}/plan`, { token: ownerToken })).body.bills.find((b: { status: string }) => b.status === 'due');
    await withRazorpay('live', () => payByCheckout(ownerToken, bill.id));
    expect((await call('/admin/stats', { token: adminToken })).body.revenue).toMatchObject({ ownerPlans: 1999 });
  });
});
