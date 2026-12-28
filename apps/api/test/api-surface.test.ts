import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { createApiClient, ERROR_CODES } from '@hostels/shared';
import { getDb } from '../src/db';
import { seed } from '../src/db/seed';
import { nextPhone } from './fixtures';
import { app, call, login, resetDb } from './helpers';

/** Every route as "METHOD /path", once each, read from the router so a new route is swept too. */
const ROUTES = [...new Set(app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path}`))];

/** Routes that answer without a session; every other route refuses an anonymous caller with 401. */
const PUBLIC = new Set([
  'GET /',
  'GET /ready',
  'GET /client-address',
  'GET /areas',
  'GET /suggest',
  'GET /sitemap-data',
  'GET /food-partners',
  'GET /hostels',
  'GET /hostels/:slug',
  'GET /hostels/:slug/reviews',
  'GET /hostels/:slug/menu',
  'POST /hostels/:slug/view',
  'GET /flats',
  'GET /flats/:id',
  'GET /invites/:token',
  'GET /uploads/:key',
  'GET /auth/methods',
  'POST /auth/register',
  'POST /auth/login',
  'POST /auth/otp',
  'POST /auth/verify',
  'POST /auth/demo',
  'POST /auth/handoff/redeem',
  'POST /webhooks/razorpay',
]);

/** Signing out ends the session the sweep signs in with, so it is probed anonymously only. */
const ENDS_SESSION = new Set(['POST /auth/logout']);

const NUL = 'a\u0000b';
const NUL_BODY = JSON.stringify(Object.fromEntries(['name', 'title', 'body', 'text', 'reason', 'note', 'message', 'area', 'address', 'description', 'phone', 'q'].map((k) => [k, NUL])));
const DEEP = `${'['.repeat(50_000)}${']'.repeat(50_000)}`;
const BAD_BODIES = ['{"', '[]', '"text"', 'null', '123', NUL_BODY, DEEP];
const BAD_IDS = ['%00', "a'b", 'a'.repeat(300), '..%2F..', '%C3%BC', '%E2%80%8B'];
const NUL_QUERY = `?${['q', 'area', 'cursor', 'status', 'page', 'limit', 'month', 'date', 'days', 'type', 'kind', 'sort'].map((k) => `${k}=%00`).join('&')}`;
const ROLES = ['seeker', 'tenant', 'owner', 'admin'] as const;
type Role = (typeof ROLES)[number];

const tokens = {} as Record<Role, string>;
let ownerHostel = '';

const phones: Record<Role, () => string> = { seeker: nextPhone, tenant: () => '9000000003', owner: () => '9000000002', admin: () => '9000000001' };

beforeAll(async () => {
  await resetDb();
  await seed(getDb(), '2026-10-24');
  for (const role of ROLES) tokens[role] = await login(phones[role]());
  ownerHostel = (await call('/owner/hostels', { token: tokens.owner })).body[0].id;
});

/** A short printable name for a probe value, so a failure says which input caused it. */
const label = (value: string) => (value === NUL_BODY ? 'nul-json' : value.length > 12 ? `${value.slice(0, 4)}x${value.length}` : value);

/** Fills route parameters with `id`; the moderation action keeps a value its pattern accepts. */
const concrete = (path: string, id = 'none') => path.replace(':action{hide|unhide|keep}', 'hide').replace(/:[a-zA-Z]+/g, id);

type Answer = { route: string; probe: string; role: string; status: number; error?: unknown; message?: unknown };

async function send(route: string, probe: string, role: Role | 'anon', url: string, body?: string): Promise<Answer> {
  const method = route.split(' ')[0]!;
  const headers: Record<string, string> = body === undefined ? {} : { 'content-type': 'application/json' };
  if (role !== 'anon') headers.authorization = `Bearer ${tokens[role]}`;
  const res = await app.request(url, { method, headers, body });
  const text = await res.text();
  let json: { error?: unknown; message?: unknown } | null = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { route, probe, role, status: res.status, error: json?.error, message: json?.message };
}

const answers: Answer[] = [];
const lostSessions: string[] = [];
const serverLog: string[] = [];

describe('every route', () => {
  // About seven thousand requests run in process here, measured near 45 seconds, so the test sets a longer limit.
  test('is swept anonymously, as each role, and with malformed bodies, hostile ids and null characters', async () => {
    const logged = spyOn(console, 'error').mockImplementation((...args: unknown[]) => void serverLog.push(String(args[0]).slice(0, 160)));
    try {
      for (const route of ROUTES) {
        const [method, path] = route.split(' ') as [string, string];
        const write = method !== 'GET' && method !== 'DELETE';
        const empty = write ? '{}' : undefined;
        answers.push(await send(route, 'empty', 'anon', concrete(path), empty));
        if (ENDS_SESSION.has(route)) continue;
        for (const role of ROLES) answers.push(await send(route, 'empty', role, concrete(path), empty));
        if (write) for (const role of ['tenant', 'owner', 'admin'] as const) for (const bad of BAD_BODIES) answers.push(await send(route, `body ${label(bad)}`, role, concrete(path), bad));
        if (path.includes(':')) for (const role of ['owner', 'admin'] as const) for (const id of BAD_IDS) answers.push(await send(route, `id ${label(id)}`, role, concrete(path, id), empty));
        if (method === 'GET') for (const role of ['anon', 'owner', 'admin'] as const) answers.push(await send(route, 'query', role, concrete(path) + NUL_QUERY));
        if (path.startsWith('/owner/hostels/:id') && method !== 'DELETE') {
          const own = concrete(path).replace('/owner/hostels/none', `/owner/hostels/${ownerHostel}`);
          for (const bad of write ? ['{}', '{"', NUL_BODY] : [undefined]) answers.push(await send(route, `own ${label(bad ?? '')}`, 'owner', own, bad));
        }
        for (const role of ROLES) {
          if ((await call('/me', { token: tokens[role] })).status === 200) continue;
          lostSessions.push(`${role} after ${route}`);
          tokens[role] = await login(phones[role]());
        }
      }
    } finally {
      logged.mockRestore();
    }
    expect(ROUTES.length).toBeGreaterThan(200);
    expect(lostSessions).toEqual([]);
  }, 180_000);

  test('no probe makes the API fail or log an unexpected error', () => {
    expect(answers.filter((a) => a.status >= 500).map((a) => `${a.route} ${a.probe} ${a.role} ${a.status}`)).toEqual([]);
    expect(serverLog).toEqual([]);
  });

  test('every refusal carries a known error code and a message', () => {
    const known = new Set<unknown>(ERROR_CODES);
    const malformed = answers.filter((a) => a.status >= 400 && (!known.has(a.error) || typeof a.message !== 'string'));
    expect(malformed.map((a) => `${a.route} ${a.probe} ${a.status} ${String(a.error)}`)).toEqual([]);
  });

  test('only the public routes answer an anonymous caller, and each one exists', () => {
    for (const route of PUBLIC) expect(ROUTES).toContain(route);
    const anonymous = answers.filter((a) => a.probe === 'empty' && a.role === 'anon');
    const seen = anonymous.map((a) => ({ route: a.route, refused: a.status === 401 }));
    expect(seen).toEqual(anonymous.map((a) => ({ route: a.route, refused: !PUBLIC.has(a.route) })));
  });

  test('a null character in an address, a query or a JSON field is refused as invalid input', async () => {
    const refused = { status: 400, body: expect.objectContaining({ error: 'validation' }) };
    expect(await call('/hostels/a%00b')).toMatchObject(refused);
    expect(await call('/hostels?q=a%00b')).toMatchObject(refused);
    const named = await call('/me', { token: tokens.tenant, method: 'PATCH', body: { name: NUL } });
    expect(named).toMatchObject({ status: 400, body: { error: 'validation', issues: [{ path: 'name', message: 'Must not contain a null character' }] } });
    expect((await call('/me', { token: tokens.tenant })).body.name).not.toContain('\u0000');
  });

  test('an empty update changes nothing and answers with the record as it is', async () => {
    const before = (await call(`/owner/hostels/${ownerHostel}`, { token: tokens.owner })).body;
    expect(await call(`/owner/hostels/${ownerHostel}`, { token: tokens.owner, method: 'PATCH', body: {} })).toMatchObject({ status: 200, body: { id: ownerHostel, name: before.name, status: before.status } });
    const partner = (await call('/admin/food-partners', { token: tokens.admin })).body[0];
    expect(await call(`/admin/food-partners/${partner.id}`, { token: tokens.admin, method: 'PATCH', body: {} })).toMatchObject({ status: 200, body: { id: partner.id, name: partner.name, active: partner.active } });
    expect((await call('/admin/food-partners/none', { token: tokens.admin, method: 'PATCH', body: {} })).status).toBe(404);
  });

  test('moderating an unknown kind of content is refused as invalid input', async () => {
    const res = await call('/admin/content/video/none/hide', { token: tokens.admin, body: { reason: 'Spam' } });
    expect(res).toMatchObject({ status: 400, body: { error: 'validation' } });
  });

  test('seekers, residents and owners never succeed on an admin route; seekers and residents never on an owner hostel route', () => {
    const ok = (a: Answer) => a.status >= 200 && a.status < 300;
    const admin = answers.filter((a) => ok(a) && a.route.includes(' /admin/') && ['seeker', 'tenant', 'owner'].includes(a.role));
    const owner = answers.filter((a) => ok(a) && a.route.includes(' /owner/hostels/:id') && ['seeker', 'tenant'].includes(a.role));
    expect([...admin, ...owner].map((a) => `${a.route} ${a.role} ${a.status}`)).toEqual([]);
  });
});

/** A route path as a pattern any segment value fills, so a client request is matched on its shape. */
const shape = (path: string) => new RegExp(`^${path.replace(/:[a-zA-Z]+(\{[^}]*\})?/g, '[^/]+')}$`);

/** Routes no client method calls: probes, webhooks and the job trigger from outside, photo addresses, and uploads sent as forms through `request`. */
const SERVER_ONLY = ['GET /ready', 'POST /webhooks/razorpay', 'GET /uploads/:key', 'POST /uploads', 'POST /internal/jobs/run'];

/** Placeholder arguments; the second set takes the other branch of methods that choose a method or a path from an argument. */
const ARGUMENT_SETS: unknown[][] = [
  ['p1', 'p2', 'p3'],
  ['post', false, 'p3'],
];

/** Calls every method of the shared client with placeholder arguments, recording each request it would send. */
async function clientRequests() {
  const sent: { method: string; name: string; path: string }[] = [];
  const failed: string[] = [];
  let current = '';
  const recorder = (async (input: string | URL | Request, init?: RequestInit) => {
    sent.push({ method: init?.method ?? 'GET', name: current, path: new URL(String(input)).pathname });
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const client = createApiClient('http://api.test', () => 'token', recorder);
  const visit = async (node: Record<string, unknown>, prefix: string) => {
    for (const [key, value] of Object.entries(node)) {
      if (key === 'request') continue;
      current = `${prefix}${key}`;
      if (typeof value === 'function') {
        for (const args of ARGUMENT_SETS) await Promise.resolve((value as (...a: unknown[]) => unknown)(...args)).catch((e: unknown) => failed.push(`${current}: ${String(e)}`));
      } else if (value && typeof value === 'object') await visit(value as Record<string, unknown>, `${current}.`);
    }
  };
  await visit(client, '');
  return { sent, failed };
}

describe('the shared client', () => {
  test('every request the website and the app can send reaches a route', async () => {
    const { sent, failed } = await clientRequests();
    const routes = ROUTES.map((r) => ({ method: r.split(' ')[0], pattern: shape(r.split(' ')[1]!) }));
    const unrouted = sent.filter((s) => !routes.some((r) => r.method === s.method && r.pattern.test(s.path)));
    expect(failed).toEqual([]);
    expect(new Set(sent.map((s) => s.name)).size).toBeGreaterThan(200);
    expect(unrouted.map((s) => `${s.name}: ${s.method} ${s.path}`)).toEqual([]);
  });

  test('every route has a client method, apart from the server-only ones', async () => {
    const { sent } = await clientRequests();
    const uncalled = ROUTES.filter((r) => !sent.some((s) => s.method === r.split(' ')[0] && shape(r.split(' ')[1]!).test(s.path)));
    expect(uncalled.sort()).toEqual([...SERVER_ONLY].sort());
  });
});
