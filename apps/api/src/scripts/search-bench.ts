/** Search latency at growing data sizes on a disposable *_scale database. Usage: BENCH_DATABASE_URL=... bun run bench:search. */
import { searchSchema } from '@hostels/shared';
import { z } from 'zod';

const config = z
  .object({
    BENCH_DATABASE_URL: z
      .string()
      .url()
      .refine((u) => new URL(u).pathname.replace(/^\//, '').endsWith('_scale'), 'BENCH_DATABASE_URL must name a disposable database ending in _scale'),
    BENCH_SIZES: z
      .string()
      .default('5000,20000,50000')
      .transform((s) => s.split(',').map(Number))
      .pipe(z.array(z.number().int().min(1).max(200_000)).min(1)),
    BENCH_RUNS: z.coerce.number().int().min(1).max(200).default(11),
    BENCH_OUT: z.string().optional(),
  })
  .parse(process.env);

process.env.DATABASE_URL = config.BENCH_DATABASE_URL;
const { getDb, closeDb } = await import('../db');
const { runMigrations } = await import('../db/migrate');
const { refreshAllHostelRatings } = await import('../db/hostel-ratings');
const { clearRatingPrior, searchHostels } = await import('../services/search');

/** Search shapes the public pages send, each timed on its own. */
const SHAPES: [string, Record<string, string | number>][] = [
  ['city, recommended', {}],
  ['city, page 5', { page: 5 }],
  ['big area', { area: 'Gachibowli' }],
  ['small area', { area: 'Malakpet' }],
  ['text search', { q: 'Madhapur' }],
  ['near me 5 km', { lat: 17.44, lng: 78.38, radiusKm: 5, sort: 'distance' }],
  ['sharing and food, page 3', { sharing: '2-sharing', food: 'true', page: 3 }],
  ['rated 4 and up', { minRating: 4, sort: 'rating' }],
];

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

await runMigrations(config.BENCH_DATABASE_URL);
const client = getDb().$client;
const template = await Bun.file(new URL('./scale-data.sql', import.meta.url)).text();
const results = [];
for (const hostels of config.BENCH_SIZES) {
  await client.begin((tx) => tx.unsafe(template.replaceAll('$HOSTELS', String(hostels))));
  await refreshAllHostelRatings(getDb());
  await client.unsafe('analyze');
  clearRatingPrior();
  const [size] = await client`select pg_size_pretty(pg_database_size(current_database())) as size`;
  const medianMs: Record<string, number> = {};
  for (const [name, raw] of SHAPES) {
    const q = searchSchema.parse({ limit: 20, ...raw });
    await searchHostels(q);
    const times: number[] = [];
    for (let i = 0; i < config.BENCH_RUNS; i++) {
      const started = performance.now();
      await searchHostels(q);
      times.push(performance.now() - started);
    }
    medianMs[name] = Math.round(median(times) * 10) / 10;
  }
  const result = { hostels, database: size?.size, medianMs };
  results.push(result);
  console.log(JSON.stringify(result));
}
if (config.BENCH_OUT) await Bun.write(config.BENCH_OUT, JSON.stringify(results, null, 1));
await closeDb();
