/** Read-traffic load test against a running API; exits non-zero when a level breaks a limit. Usage: bun run load. */
import { type HostelSummary, SEARCH_SORTS, SHARING_TYPES } from '@hostels/shared';
import { z } from 'zod';
import { breaches, type LevelResult, NO_ANSWER, summarise, weightedPick } from './load-stats';

const config = z
  .object({
    LOAD_API_URL: z.string().url().default(`http://localhost:${process.env.PORT ?? 4000}`),
    LOAD_SECONDS: z.coerce.number().positive().default(15),
    LOAD_LEVELS: z
      .string()
      .default('10,50,100,200')
      .transform((s) => s.split(',').map(Number))
      .pipe(z.array(z.number().int().positive()).min(1)),
    LOAD_MAX_P95_MS: z.coerce.number().positive().default(1000),
    LOAD_MAX_ERROR_RATE: z.coerce.number().min(0).max(1).default(0.001),
    LOAD_SLUG_PAGES: z.coerce.number().int().min(1).max(100).default(10),
    LOAD_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
    LOAD_OUT: z.string().optional(),
  })
  .parse(process.env);

const api = config.LOAD_API_URL.replace(/\/$/, '');

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(api + path);
  if (!res.ok) throw new Error(`GET ${path} answered ${res.status}`);
  return (await res.json()) as T;
}

const areas = (await getJson<{ area: string }[]>('/areas')).map((a) => a.area);
const hostels: HostelSummary[] = [];
for (let page = 1; page <= config.LOAD_SLUG_PAGES; page++) {
  const { items } = await getJson<{ items: HostelSummary[] }>(`/hostels?limit=50&page=${page}`);
  hostels.push(...items);
  if (items.length < 50) break;
}
if (areas.length === 0 || hostels.length === 0) throw new Error('The API has no live hostels to load-test against.');

const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
const page = () => 1 + Math.floor(Math.random() * 5);
const listSorts = SEARCH_SORTS.filter((s) => s !== 'distance');

/** Relative weights of the public read paths, in the proportion a browsing visitor requests them. */
const READ_MIX: readonly (readonly [number, () => string])[] = [
  [30, () => '/hostels?limit=20'],
  [15, () => `/hostels?q=${encodeURIComponent(pick(areas))}&limit=20`],
  [10, () => `/hostels?area=${encodeURIComponent(pick(areas))}&limit=20&sort=${pick(listSorts)}`],
  [10, () => {
    const h = pick(hostels);
    return `/hostels?lat=${h.lat}&lng=${h.lng}&radiusKm=5&limit=20&sort=distance`;
  }],
  [5, () => `/hostels?sharing=${pick(SHARING_TYPES)}&food=true&limit=20&page=${page()}`],
  [20, () => `/hostels/${pick(hostels).slug}`],
  [5, () => `/hostels/${pick(hostels).slug}/reviews?page=1`],
  [3, () => `/hostels/${pick(hostels).slug}/menu`],
  [2, () => '/areas'],
];

async function runLevel(concurrency: number): Promise<LevelResult> {
  const timesMs: number[] = [];
  const codes = new Map<number, number>();
  const end = performance.now() + config.LOAD_SECONDS * 1000;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (performance.now() < end) {
        const started = performance.now();
        let code = NO_ANSWER;
        try {
          const res = await fetch(api + weightedPick(READ_MIX, Math.random())(), { signal: AbortSignal.timeout(config.LOAD_TIMEOUT_MS) });
          await res.arrayBuffer();
          code = res.status;
        } catch {
          code = NO_ANSWER;
        }
        timesMs.push(performance.now() - started);
        codes.set(code, (codes.get(code) ?? 0) + 1);
      }
    }),
  );
  return summarise({ concurrency, seconds: config.LOAD_SECONDS, timesMs, codes });
}

console.log(JSON.stringify({ api, hostels: hostels.length, areas: areas.length, seconds: config.LOAD_SECONDS }));
const results: LevelResult[] = [];
const failures: string[] = [];
for (const level of config.LOAD_LEVELS) {
  const result = await runLevel(level);
  results.push(result);
  failures.push(...breaches(result, { maxP95Ms: config.LOAD_MAX_P95_MS, maxErrorRate: config.LOAD_MAX_ERROR_RATE }));
  console.log(JSON.stringify(result));
}
if (config.LOAD_OUT) await Bun.write(config.LOAD_OUT, JSON.stringify({ api, results, failures }, null, 1));
for (const f of failures) console.error(`limit broken: ${f}`);
process.exitCode = failures.length > 0 ? 1 : 0;
