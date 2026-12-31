import { afterEach, describe, expect, test } from 'bun:test';
import type { ExpoConfig } from 'expo/config';

// app.config.ts refuses a store (production) build that still points at example or placeholder addresses, as eas.json
// ships with until the owner puts in the real ones.
const saved = { ...process.env };
afterEach(() => {
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
});

let n = 0;
async function build(env: Record<string, string>) {
  Object.assign(process.env, env);
  const mod = await import(`../app.config.ts?case=${n++}`);
  const base = { name: 'Hostels', slug: 'hostels' } as ExpoConfig;
  return mod.default({ config: base }) as ExpoConfig;
}

describe('app build settings', () => {
  test("the production profile's example addresses are refused", async () => {
    await expect(
      build({ APP_VARIANT: 'production', EXPO_PUBLIC_API_URL: 'https://api.hostels.example.com', EXPO_PUBLIC_WEB_URL: 'https://hostels.example.com' }),
    ).rejects.toThrow('example addresses');
  });

  test('a REPLACE_ME address is refused too', async () => {
    await expect(build({ APP_VARIANT: 'production', EXPO_PUBLIC_API_URL: 'https://replace-me.onrender.com', EXPO_PUBLIC_WEB_URL: 'https://hostels.in' })).rejects.toThrow();
  });

  test('other example domains, a trailing dot and this computer are refused too', async () => {
    for (const api of ['https://example.com', 'https://api.hostels.example.org', 'https://api.hostels.example.com.', 'http://localhost:4000']) {
      await expect(build({ APP_VARIANT: 'production', EXPO_PUBLIC_API_URL: api, EXPO_PUBLIC_WEB_URL: 'https://hostels.in' })).rejects.toThrow();
    }
  });

  test('real domains that merely contain the word build', async () => {
    const config = await build({ APP_VARIANT: 'production', EXPO_PUBLIC_API_URL: 'https://api.myexample.in', EXPO_PUBLIC_WEB_URL: 'https://examplehostels.com' });
    expect(config.name).toBe('Hostels');
  });

  test('real addresses build', async () => {
    const config = await build({ APP_VARIANT: 'production', EXPO_PUBLIC_API_URL: 'https://api.hostels.in', EXPO_PUBLIC_WEB_URL: 'https://hostels.in' });
    expect(config.name).toBe('Hostels');
  });

  test('preview and development builds keep their example addresses', async () => {
    const config = await build({ APP_VARIANT: 'preview', EXPO_PUBLIC_API_URL: 'https://api.staging.hostels.example.com', EXPO_PUBLIC_WEB_URL: 'https://staging.hostels.example.com' });
    expect(config.name).toBe('Hostels (preview)');
  });
});
