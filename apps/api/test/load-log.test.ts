import { describe, expect, test } from 'bun:test';
import { logProblems, scanApiLog } from '../src/scripts/load-log';

const CLEAN = [
  'hostels-api listening on http://localhost:4500',
  '  payments: stub (no real money moves)',
  '  msg91:    stub, code printed below',
  '  clients:  connection address (X-Forwarded-For ignored)',
  '  jobs:     timer off; outside trigger off (JOBS_TRIGGER_SECRET unset)',
  'Started development server: http://localhost:4500',
  '<-- POST /auth/otp',
  '[otp:stub] 6123000001 -> 482913',
  '--> POST /auth/otp \u001b[32m200\u001b[0m 12ms',
  '<-- GET /hostels?limit=20',
  '--> GET /hostels?limit=20 200 1,204ms',
  '<-- GET /me/visits/vis_1',
  '--> GET /me/visits/vis_1 404 3ms',
  '--> GET /owner/hostels 200 2s',
  '',
].join('\n');

describe('API log scan', () => {
  test('counts answers by status class and passes a clean log', () => {
    const scan = scanApiLog(CLEAN, ['tok_secret']);
    expect(scan).toMatchObject({ requests: 4, byClass: { '2xx': 3, '4xx': 1 }, devOtpLines: 1, serverErrors: [], unexpected: [], leaks: [] });
    expect(logProblems(scan)).toEqual([]);
  });

  test('reports 5xx answers, stack traces and leaked tokens', () => {
    const log = `${CLEAN}--> GET /me 500 8ms\nError: connection terminated\n    at query (db.ts:1)\n--> GET /me?token=tok_secret 200 1ms\n`;
    const scan = scanApiLog(log, ['tok_secret']);
    expect(scan.serverErrors).toEqual(['--> GET /me 500 8ms']);
    expect(scan.unexpected).toEqual(['Error: connection terminated', '    at query (db.ts:1)']);
    expect(scan.leaks).toEqual(['--> GET /me?token=tok_secret 200 1ms']);
    expect(logProblems(scan)).toHaveLength(3);
  });

  test('fails an empty log and keeps at most twenty lines per finding', () => {
    expect(logProblems(scanApiLog('', []))).toEqual(['the API log holds no answered request']);
    const noisy = scanApiLog(Array.from({ length: 50 }, (_, i) => `--> GET /x${i} 503 1ms`).join('\n'), []);
    expect(noisy.byClass['5xx']).toBe(50);
    expect(noisy.serverErrors).toHaveLength(20);
  });

  test('ignores empty secrets', () => {
    expect(scanApiLog(CLEAN, ['']).leaks).toEqual([]);
  });
});
