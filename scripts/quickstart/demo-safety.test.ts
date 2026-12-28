import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { demoDatabaseRefusal, demoNodeEnvRefusal } from './database-url';

// Security review G, MINOR-4. start:demo prefers the shell's DATABASE_URL, and docs/DEPLOY-FREE.md has the owner put
// the live database's address in their shell (first admin, backups). A freshly migrated live database has no users
// until the first sign-up, so without these checks it would be seeded and then served by a development API.

const LIVE = 'postgresql://postgres.abcdefghijklmnop:pw@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require';

test('only a database on this computer, or the Docker Compose Postgres, is used', () => {
  for (const url of [
    'postgres://postgres:postgres@localhost:5432/hostels',
    'postgres://postgres:postgres@127.0.0.1/hostels_demo',
    'postgresql://postgres:postgres@[::1]:5433/hostels',
    'postgres://postgres:postgres@postgres:5432/hostels',
  ]) {
    expect(demoDatabaseRefusal(url)).toBeNull();
  }
  for (const url of [LIVE, 'postgres://postgres:postgres@db.example.in/hostels', 'postgres://postgres:postgres@10.0.0.5/hostels', 'postgres://p:p@localhost.example.com/h']) {
    const refusal = demoDatabaseRefusal(url);
    expect(refusal).toContain('not on this computer');
    expect(refusal).not.toContain('pw@');
  }
  // libpq-style query parameters can point a local-looking address elsewhere.
  expect(demoDatabaseRefusal('postgres://postgres:postgres@localhost/hostels?host=db.example.in')).toContain('not on this computer');
  expect(demoDatabaseRefusal('postgres://postgres:postgres@localhost/hostels?hostaddr=203.0.113.4')).toContain('not on this computer');
});

test('a shell set to production is never overridden', () => {
  expect(demoNodeEnvRefusal(undefined)).toBeNull();
  expect(demoNodeEnvRefusal('development')).toBeNull();
  expect(demoNodeEnvRefusal('production')).toContain('NODE_ENV=production');
});

test('start:demo checks both before it touches any database, and leaves NODE_ENV alone when refused', () => {
  const src = readFileSync(new URL('../start-demo.ts', import.meta.url), 'utf8');
  const main = src.slice(src.indexOf('async function main()'));
  const checked = Math.max(main.indexOf('demoDatabaseRefusal(url)'), main.indexOf('demoNodeEnvRefusal(process.env.NODE_ENV)'));
  expect(main.indexOf('demoDatabaseRefusal(url)')).toBeGreaterThan(-1);
  expect(main.indexOf('demoNodeEnvRefusal(process.env.NODE_ENV)')).toBeGreaterThan(-1);
  expect(checked).toBeLessThan(main.indexOf('prepareDatabase('));
});
