import { describe, expect, test } from 'bun:test';
import { breaches, NO_ANSWER, percentile, summarise, weightedPick } from '../src/scripts/load-stats';

const limits = { maxP95Ms: 100, maxErrorRate: 0.01 };

describe('load test statistics', () => {
  test('percentile uses the nearest rank and handles empty, single and full lists', () => {
    expect(percentile([], 95)).toBe(0);
    expect(percentile([7], 50)).toBe(7);
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(hundred, 50)).toBe(50);
    expect(percentile(hundred, 95)).toBe(95);
    expect(percentile(hundred, 99)).toBe(99);
    expect(percentile(hundred, 100)).toBe(100);
    expect(percentile(hundred, 0)).toBe(1);
  });

  test('weighted pick follows the weights at their boundaries and refuses an empty mix', () => {
    const mix = [[1, 'a'], [3, 'b']] as const;
    expect(weightedPick(mix, 0)).toBe('a');
    expect(weightedPick(mix, 0.2499)).toBe('a');
    expect(weightedPick(mix, 0.25)).toBe('b');
    expect(weightedPick(mix, 0.9999)).toBe('b');
    expect(() => weightedPick([], 0.5)).toThrow('positive weight');
    expect(() => weightedPick([[0, 'x']], 0.5)).toThrow('positive weight');
  });

  test('summary counts every non-2xx answer and every unanswered request as an error', () => {
    const codes = new Map([[200, 90], [204, 4], [429, 3], [500, 2], [NO_ANSWER, 1]]);
    const timesMs = Array.from({ length: 100 }, (_, i) => i + 0.4);
    const r = summarise({ concurrency: 5, seconds: 10, timesMs, codes });
    expect(r).toMatchObject({ requests: 100, rps: 10, ok: 94, errors: 6, errorRate: 0.06, p50: 49, p95: 94, max: 99 });
    expect(r.codes).toEqual({ '200': 90, '204': 4, '429': 3, '500': 2, '-1': 1 });
  });

  test('a level passes inside its limits and names each limit it breaks', () => {
    const ok = summarise({ concurrency: 1, seconds: 1, timesMs: [10, 20], codes: new Map([[200, 2]]) });
    expect(breaches(ok, limits)).toEqual([]);
    const slow = summarise({ concurrency: 2, seconds: 1, timesMs: [500, 600], codes: new Map([[200, 1], [503, 1]]) });
    expect(breaches(slow, limits)).toEqual([
      '2 clients: p95 600 ms is above 100 ms',
      '2 clients: error rate 0.5000 is above 0.01',
    ]);
    const empty = summarise({ concurrency: 3, seconds: 1, timesMs: [], codes: new Map() });
    expect(breaches(empty, limits)).toEqual(['3 clients completed no request']);
  });
});
