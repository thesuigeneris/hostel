import { afterEach, describe, expect, test } from 'bun:test';

// next.config.ts refuses a production build while a setting still holds the launch template's REPLACE_ME marker.
const saved = { ...process.env };
afterEach(() => {
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
});

let n = 0;
const load = () => import(`../next.config.ts?case=${n++}`);

describe('website build settings', () => {
  test('a production build with a REPLACE_ME address is refused, naming it', async () => {
    Object.assign(process.env, { NODE_ENV: 'production', API_URL: 'https://replace-me.onrender.com' });
    await expect(load()).rejects.toThrow('API_URL still holds');
  });

  test('a production build with real-looking settings goes ahead', async () => {
    Object.assign(process.env, { NODE_ENV: 'production', API_URL: 'https://api.hostels.in', NEXT_PUBLIC_SITE_URL: 'https://hostels.in' });
    await expect(load()).resolves.toBeDefined();
  });

  test('an https site sends Strict-Transport-Security; a local http build does not', async () => {
    const hsts = async (site: string) => {
      Object.assign(process.env, { NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: site });
      const rules = await (await load()).default.headers();
      return rules[0].headers.find((h: { key: string }) => h.key === 'Strict-Transport-Security')?.value;
    };
    expect(await hsts('https://hostels.in')).toBe('max-age=15552000; includeSubDomains');
    expect(await hsts('http://localhost:3000')).toBeUndefined();
  });

  test('development is not checked', async () => {
    Object.assign(process.env, { NODE_ENV: 'development', API_URL: 'https://replace-me.onrender.com' });
    await expect(load()).resolves.toBeDefined();
  });
});
