/** Timings and status codes collected for one concurrency level of a load run. */
export type LevelSample = { concurrency: number; seconds: number; timesMs: number[]; codes: Map<number, number> };

export type LevelResult = {
  concurrency: number;
  requests: number;
  rps: number;
  ok: number;
  errors: number;
  errorRate: number;
  codes: Record<string, number>;
  p50: number;
  p95: number;
  p99: number;
  max: number;
};

export type LoadLimits = { maxP95Ms: number; maxErrorRate: number };

/** Status code recorded for a request that got no HTTP answer at all. */
export const NO_ANSWER = -1;

/** Nearest-rank percentile of an ascending list, or 0 for an empty list. */
export function percentile(sortedMs: readonly number[], p: number): number {
  if (sortedMs.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sortedMs.length);
  return sortedMs[Math.min(sortedMs.length, Math.max(1, rank)) - 1]!;
}

/** Chooses an entry with probability proportional to its weight, given a random number in [0, 1). */
export function weightedPick<T>(entries: readonly (readonly [number, T])[], random: number): T {
  const total = entries.reduce((sum, [weight]) => sum + weight, 0);
  if (entries.length === 0 || total <= 0) throw new Error('A weighted pick needs at least one entry with a positive weight.');
  let left = random * total;
  for (const [weight, value] of entries) {
    left -= weight;
    if (left < 0) return value;
  }
  return entries.at(-1)![1];
}

/** Summarises a level, counting every answer outside 2xx and every unanswered request as an error. */
export function summarise(sample: LevelSample): LevelResult {
  const sorted = [...sample.timesMs].sort((a, b) => a - b);
  let ok = 0;
  for (const [code, count] of sample.codes) if (code >= 200 && code < 300) ok += count;
  const requests = sorted.length;
  return {
    concurrency: sample.concurrency,
    requests,
    rps: sample.seconds > 0 ? Math.round(requests / sample.seconds) : 0,
    ok,
    errors: requests - ok,
    errorRate: requests > 0 ? (requests - ok) / requests : 0,
    codes: Object.fromEntries([...sample.codes].map(([code, count]) => [String(code), count])),
    p50: Math.round(percentile(sorted, 50)),
    p95: Math.round(percentile(sorted, 95)),
    p99: Math.round(percentile(sorted, 99)),
    max: Math.round(sorted.at(-1) ?? 0),
  };
}

/** Names each limit a level broke; an empty list means the level passed. */
export function breaches(result: LevelResult, limits: LoadLimits): string[] {
  const out: string[] = [];
  if (result.requests === 0) out.push(`${result.concurrency} clients completed no request`);
  if (result.p95 > limits.maxP95Ms) out.push(`${result.concurrency} clients: p95 ${result.p95} ms is above ${limits.maxP95Ms} ms`);
  if (result.errorRate > limits.maxErrorRate) {
    out.push(`${result.concurrency} clients: error rate ${result.errorRate.toFixed(4)} is above ${limits.maxErrorRate}`);
  }
  return out;
}
