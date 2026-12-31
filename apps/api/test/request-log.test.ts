import { describe, expect, spyOn, test } from 'bun:test';
import { getDb, schema } from '../src/db';
import { loggable } from '../src/lib/db-errors';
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

describe('a failed query in the log', () => {
  test('says what Postgres said and which query, without the values sent with it', async () => {
    const error = await getDb()
      .insert(schema.users)
      .values({ id: 'usr_log', phone: '9876501234', name: 'Secret Name', role: 'landlord' as 'owner' })
      .then(() => null, (e: unknown) => e);
    const printed = Bun.inspect(loggable(error));
    expect(printed).toContain('landlord'); // Postgres names the one value it refused
    expect(printed).toContain('insert into');
    expect(printed).not.toContain('9876501234');
    expect(printed).not.toContain('Secret Name');
  });

  test('a refused row is not quoted either', async () => {
    const error = await getDb()
      .insert(schema.roomTypes)
      .values({ id: 'rmt_log', hostelId: 'hst_secret_4711', sharing: 'private', monthlyRent: 1, totalBeds: 1, bedsAvailable: 1 })
      .then(() => null, (e: unknown) => e);
    const printed = Bun.inspect(loggable(error));
    expect(printed).toContain('foreign key');
    expect(printed).not.toContain('hst_secret_4711');
  });

  test('any other error stays as it is', () => {
    const e = new Error('plain');
    expect(loggable(e)).toBe(e);
  });
});
