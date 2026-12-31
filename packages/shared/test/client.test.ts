import { describe, expect, test } from 'bun:test';
import { ApiError, createApiClient } from '../src/client';

const failing = (error: unknown) => (() => Promise.reject(error)) as unknown as typeof fetch;

describe('requests that get no answer', () => {
  test('a native fetch failure on Android reads as a network TypeError and keeps its cause', async () => {
    const cause = new Error('fetch failed: java.net.ConnectException: Failed to connect to localhost/127.0.0.1:4100');
    const api = createApiClient('http://localhost:4100', () => null, failing(cause));
    const err = await api.health().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TypeError);
    expect((err as TypeError).cause).toBe(cause);
  });

  test('a browser fetch TypeError passes through unchanged', async () => {
    const browser = new TypeError('Failed to fetch');
    const err = await createApiClient('http://localhost:4100', () => null, failing(browser)).health().catch((e: unknown) => e);
    expect(err).toBe(browser);
  });

  test('an API refusal stays an ApiError with its code and message', async () => {
    const refusing = (() => Promise.resolve(new Response(JSON.stringify({ error: 'not_found', message: 'Hostel not found' }), { status: 404 }))) as unknown as typeof fetch;
    const err = await createApiClient('http://localhost:4100', () => null, refusing).health().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 404, code: 'not_found', message: 'Hostel not found' });
  });
});
