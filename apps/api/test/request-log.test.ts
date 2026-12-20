import { describe, expect, spyOn, test } from 'bun:test';
import { createApp } from '../src/app';
import { redactRequestLine } from '../src/lib/log-redact';

describe('request log redaction', () => {
  test('masks the token of an invite link view and claim', () => {
    expect(redactRequestLine('<-- GET /invites/Zm9vYmFy')).toBe('<-- GET /invites/[redacted]');
    expect(redactRequestLine('--> POST /invites/Zm9vYmFy/claim 200 4ms')).toBe('--> POST /invites/[redacted]/claim 200 4ms');
  });

  test('masks the signature of a signed upload link and keeps its expiry', () => {
    expect(redactRequestLine('<-- GET /uploads/p_ab.jpg?exp=1999999999&sig=c2lnbmF0dXJl')).toBe('<-- GET /uploads/p_ab.jpg?exp=1999999999&sig=[redacted]');
    expect(redactRequestLine('--> GET /uploads/p_ab.jpg?sig=c2ln&exp=1 404 1ms')).toBe('--> GET /uploads/p_ab.jpg?sig=[redacted]&exp=1 404 1ms');
  });

  test('leaves household invite answers, look-alike parameters and ordinary requests unchanged', () => {
    for (const line of [
      '--> POST /households/invites/mem_123/accept 200 3ms',
      '<-- GET /hostels?q=Gachibowli&signal=1&limit=20',
      '--> GET /hostels/sri-residency 200 9ms',
      '<-- GET /invites',
    ]) {
      expect(redactRequestLine(line)).toBe(line);
    }
  });
});

describe('API request log', () => {
  test('prints invite and signed link requests without their secrets', async () => {
    const spy = spyOn(console, 'log').mockImplementation(() => {});
    try {
      const app = createApp();
      await app.request('/invites/secretInviteToken123');
      await app.request('/invites/secretInviteToken123/claim', { method: 'POST' });
      await app.request('/uploads/p_missing.jpg?exp=1999999999&sig=secretSignature456');
      const printed = spy.mock.calls.map((call) => String(call[0])).join('\n');
      expect(printed).toContain('<-- GET /invites/[redacted]');
      expect(printed).toContain('<-- POST /invites/[redacted]/claim');
      expect(printed).toContain('<-- GET /uploads/p_missing.jpg?exp=1999999999&sig=[redacted]');
      expect(printed).not.toContain('secretInviteToken123');
      expect(printed).not.toContain('secretSignature456');
    } finally {
      spy.mockRestore();
    }
  });
});
