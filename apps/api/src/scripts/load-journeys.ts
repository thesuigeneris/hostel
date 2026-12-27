/** Signed-in journey load test for seekers, residents and owners; exits non-zero when a level or the API log fails. Usage: bun run load:journeys. */
import { type AuthSession, type HostelSummary, ISSUE_CATEGORIES, istDate, type MyResidency, type OtpSent } from '@hostels/shared';
import { z } from 'zod';
import { logProblems, scanApiLog } from './load-log';
import { breaches, type LevelResult, NO_ANSWER, summarise, weightedPick } from './load-stats';

const phoneList = z
  .string()
  .transform((s) => s.split(',').map((p) => p.trim()).filter(Boolean))
  .pipe(z.array(z.string().regex(/^[6-9]\d{9}$/)));

const config = z
  .object({
    LOAD_API_URL: z.string().url().default(`http://localhost:${process.env.PORT ?? 4000}`),
    LOAD_SECONDS: z.coerce.number().positive().default(20),
    LOAD_LEVELS: z
      .string()
      .default('10,50,100,200')
      .transform((s) => s.split(',').map(Number))
      .pipe(z.array(z.number().int().positive()).min(1)),
    LOAD_OWNER_PHONES: phoneList.prefault('9000000002,9000000004,9000000005'),
    LOAD_RESIDENT_PHONES: phoneList.prefault('9000000003'),
    LOAD_MAX_P95_MS: z.coerce.number().positive().default(1500),
    LOAD_MAX_ERROR_RATE: z.coerce.number().min(0).max(1).default(0.001),
    LOAD_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
    LOAD_API_LOG: z.string().optional(),
    LOAD_OUT: z.string().optional(),
  })
  .parse(process.env);

const api = config.LOAD_API_URL.replace(/\/$/, '');
type Persona = 'seeker' | 'resident' | 'owner';
type Sample = { timesMs: number[]; codes: Map<number, number> };
type Recorder = { all: Sample; steps: Map<string, Sample> };

const newSample = (): Sample => ({ timesMs: [], codes: new Map() });
const tokens: string[] = [];

/** Sends one request, records its time and status under `step`, and returns the JSON body of a 2xx answer. */
async function call<T>(rec: Recorder | null, step: string, method: string, path: string, token?: string, body?: unknown): Promise<T | null> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const started = performance.now();
  let code = NO_ANSWER;
  let parsed: T | null = null;
  try {
    const res = await fetch(api + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(config.LOAD_TIMEOUT_MS) });
    code = res.status;
    const text = await res.text();
    if (res.ok && text) parsed = JSON.parse(text) as T;
  } catch {
    code = NO_ANSWER;
  }
  if (rec) {
    const ms = performance.now() - started;
    const stepSample = rec.steps.get(step) ?? newSample();
    rec.steps.set(step, stepSample);
    for (const s of [rec.all, stepSample]) {
      s.timesMs.push(ms);
      s.codes.set(code, (s.codes.get(code) ?? 0) + 1);
    }
  }
  return parsed;
}

/** Signs one phone in with the development code the stub returns, which a real SMS instance never does. */
async function signIn(rec: Recorder | null, phone: string, name: string): Promise<string> {
  // A code is used once, so a second generator signing the same account in at the same moment asks for a fresh one.
  for (let attempt = 1; attempt <= 3; attempt++) {
    const sent = await call<OtpSent>(rec, 'sign in', 'POST', '/auth/otp', undefined, { phone });
    if (!sent?.devOtp) throw new Error(`No development code for ${phone}: the journey load test runs only against a development API whose OTP is stubbed.`);
    const session = await call<AuthSession>(rec, 'sign in', 'POST', '/auth/verify', undefined, { phone, otp: sent.devOtp, role: 'tenant', name });
    if (session) {
      tokens.push(session.token);
      return session.token;
    }
    await Bun.sleep(100 * attempt + Math.floor(Math.random() * 100));
  }
  throw new Error(`Sign-in failed for ${phone}.`);
}

const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;

const hostels = (await call<{ items: HostelSummary[] }>(null, '', 'GET', '/hostels?limit=50'))?.items ?? [];
if (hostels.length === 0) throw new Error('The API has no live hostels to load-test against.');

// Residents read the menu, so only those with a meal plan take part; a resident without one is refused it by design.
const residents: { token: string; hostelId: string }[] = [];
for (const phone of config.LOAD_RESIDENT_PHONES) {
  const token = await signIn(null, phone, 'Load Resident');
  const stays = (await call<MyResidency[]>(null, '', 'GET', '/me/residencies', token)) ?? [];
  const live = stays.find((s) => s.status === 'active');
  if (live && (await call(null, '', 'GET', '/me/menu', token))) residents.push({ token, hostelId: live.hostelId });
}
// Owners use the rent sheet, expenses and profit, so only hostels whose plan includes them take part.
const owners: { token: string; hostelIds: string[] }[] = [];
for (const phone of config.LOAD_OWNER_PHONES) {
  const token = await signIn(null, phone, 'Load Owner');
  const own = (await call<{ id: string }[]>(null, '', 'GET', '/owner/hostels', token)) ?? [];
  const paid: string[] = [];
  for (const h of own) if (await call(null, '', 'GET', `/owner/hostels/${h.id}/profit`, token)) paid.push(h.id);
  if (paid.length > 0) owners.push({ token, hostelIds: paid });
}
if (residents.length === 0 || owners.length === 0) {
  throw new Error('The journey load test needs a resident with an active stay and a meal plan, and an owner with a hostel on a plan that includes the rent sheet.');
}

type Step = (rec: Recorder, token: string, hostelId: string) => Promise<unknown>;

/** Relative weights of what each signed-in person does, in the proportion the screens request it. */
const SEEKER: readonly (readonly [number, Step])[] = [
  [25, (r, t) => call(r, 'search by area', 'GET', `/hostels?q=${encodeURIComponent(pick(hostels).area)}&limit=20`, t)],
  [25, (r, t) => call(r, 'hostel page', 'GET', `/hostels/${pick(hostels).slug}`, t)],
  [10, (r, t) => call(r, 'hostel reviews', 'GET', `/hostels/${pick(hostels).slug}/reviews?page=1`, t)],
  [10, (r, t) => call(r, 'my account', 'GET', '/me', t)],
  [10, (r, t) => call(r, 'my visits', 'GET', '/me/visits', t)],
  [20, async (r, t) => {
    const visit = await call<{ id: string }>(r, 'request a visit', 'POST', `/hostels/${pick(hostels).id}/visits`, t, { preferredDate: istDate(), message: '' });
    if (visit) await call(r, 'cancel a visit', 'DELETE', `/me/visits/${visit.id}`, t);
  }],
];
const RESIDENT: readonly (readonly [number, Step])[] = [
  [20, (r, t) => call(r, 'my stays', 'GET', '/me/residencies', t)],
  [15, (r, t) => call(r, 'my menu', 'GET', '/me/menu', t)],
  [20, (r, t, h) => call(r, 'community feed', 'GET', `/hostels/${h}/community`, t)],
  [15, (r, t, h) => call(r, 'hostel issues', 'GET', `/hostels/${h}/issues`, t)],
  [10, (r, t) => call(r, 'my issues', 'GET', '/me/issues', t)],
  [10, (r, t, h) => call(r, 'report an issue', 'POST', `/hostels/${h}/issues`, t, { category: ISSUE_CATEGORIES[0], title: 'Tap leaking in the washroom', description: '' })],
  [5, (r, t, h) => call(r, 'community post', 'POST', `/hostels/${h}/community`, t, { kind: 'general', body: 'Water will be off from 10 to 11 tomorrow.' })],
  [5, (r, t) => call(r, 'my invoices', 'GET', '/me/invoices', t)],
];
const OWNER: readonly (readonly [number, Step])[] = [
  [20, (r, t) => call(r, 'owner hostels', 'GET', '/owner/hostels', t)],
  [15, (r, t) => call(r, 'visit summary', 'GET', '/owner/visits/summary', t)],
  [15, (r, t, h) => call(r, 'resident roster', 'GET', `/owner/hostels/${h}/residents`, t)],
  [15, (r, t, h) => call(r, 'rent sheet', 'GET', `/owner/hostels/${h}/rent`, t)],
  [10, (r, t, h) => call(r, 'insights', 'GET', `/owner/hostels/${h}/insights`, t)],
  [10, (r, t) => call(r, 'issue summary', 'GET', '/owner/issues/summary', t)],
  [10, async (r, t, h) => {
    const expense = await call<{ id: string }>(r, 'add an expense', 'POST', `/owner/hostels/${h}/expenses`, t, { spentOn: istDate(), category: 'other', amount: 100, note: '' });
    if (expense) await call(r, 'delete an expense', 'DELETE', `/owner/hostels/${h}/expenses/${expense.id}`, t);
  }],
  [5, (r, t, h) => call(r, 'month profit', 'GET', `/owner/hostels/${h}/profit`, t)],
];
const STEPS: Record<Persona, readonly (readonly [number, Step])[]> = { seeker: SEEKER, resident: RESIDENT, owner: OWNER };
const PERSONA_MIX: readonly (readonly [number, Persona])[] = [[70, 'seeker'], [20, 'resident'], [10, 'owner']];

// New seekers get numbers no earlier run or parallel generator is likely to hold, since each number may ask for a code only a few times an hour.
const runSalt = String((Math.floor(Date.now() / 1000) + process.pid * 37) % 1000).padStart(3, '0');
let seekerCount = 0;

async function runLevel(concurrency: number) {
  const rec: Recorder = { all: newSample(), steps: new Map() };
  const end = performance.now() + config.LOAD_SECONDS * 1000;
  await Promise.all(
    Array.from({ length: concurrency }, async (_, i) => {
      const persona = weightedPick(PERSONA_MIX, (i + 0.5) / concurrency);
      let token: string;
      let hostelId = '';
      if (persona === 'seeker') {
        const n = ++seekerCount;
        token = await signIn(rec, `6${runSalt}${String(n).padStart(6, '0')}`, `Load Seeker ${n}`).catch(() => '');
        if (!token) return;
      } else if (persona === 'resident') {
        ({ token, hostelId } = residents[i % residents.length]!);
      } else {
        const owner = owners[i % owners.length]!;
        token = owner.token;
        hostelId = owner.hostelIds[i % owner.hostelIds.length]!;
      }
      while (performance.now() < end) await weightedPick(STEPS[persona], Math.random())(rec, token, hostelId);
    }),
  );
  const level = summarise({ concurrency, seconds: config.LOAD_SECONDS, ...rec.all });
  const steps = Object.fromEntries(
    [...rec.steps].map(([name, s]) => {
      const { requests, errors, codes, p50, p95, max } = summarise({ concurrency, seconds: config.LOAD_SECONDS, ...s });
      return [name, { requests, errors, codes, p50, p95, max }];
    }),
  );
  return { level, steps };
}

console.log(JSON.stringify({ api, hostels: hostels.length, residents: residents.length, owners: owners.length, seconds: config.LOAD_SECONDS }));
const results: { level: LevelResult; steps: Record<string, unknown> }[] = [];
const failures: string[] = [];
for (const concurrency of config.LOAD_LEVELS) {
  const result = await runLevel(concurrency);
  results.push(result);
  failures.push(...breaches(result.level, { maxP95Ms: config.LOAD_MAX_P95_MS, maxErrorRate: config.LOAD_MAX_ERROR_RATE }));
  console.log(JSON.stringify(result));
}
let log: ReturnType<typeof scanApiLog> | undefined;
if (config.LOAD_API_LOG) {
  log = scanApiLog(await Bun.file(config.LOAD_API_LOG).text(), tokens);
  failures.push(...logProblems(log));
  console.log(JSON.stringify({ log }));
}
if (config.LOAD_OUT) await Bun.write(config.LOAD_OUT, JSON.stringify({ api, results, log, failures }, null, 1));
for (const f of failures) console.error(`limit broken: ${f}`);
process.exitCode = failures.length > 0 ? 1 : 0;
