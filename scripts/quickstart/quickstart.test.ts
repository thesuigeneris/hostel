import { describe, expect, test } from 'bun:test';
import { databaseName, maintenanceUrl, maskUrl, otherDatabaseHint, servedByComposePostgres, withDatabase } from './database-url';
import { type DbState, decideDatabase, MARKER_CREATED, MARKER_SEEDED, readMarker, SEED_PHONE_PATTERN } from './demo-data';
import { ENV_COPIES, parseDotenv, planEnvCopies } from './env-files';
import { childEnvs, localPort, otherPortHint, resolvePorts } from './ports';
import { requiredBun, versionAtLeast } from './version';

describe('settings files', () => {
  test('copies only missing files and never overwrites one the owner has', () => {
    const have = new Set(['apps/api/.env.example', 'apps/web/.env.example', 'apps/api/.env']);
    const plan = planEnvCopies(ENV_COPIES, (p) => have.has(p));
    expect(plan.map((d) => [d.target, d.action])).toEqual([
      ['apps/api/.env', 'keep'],
      ['apps/web/.env.local', 'copy'],
    ]);
  });

  test('a missing example is reported, not invented', () => {
    const plan = planEnvCopies(ENV_COPIES, (p) => p === 'apps/api/.env.example');
    expect(plan.map((d) => d.action)).toEqual(['copy', 'no_example']);
  });

  test('a file that exists is kept even when its example is gone', () => {
    const plan = planEnvCopies(ENV_COPIES, (p) => p.endsWith('.env') || p.endsWith('.env.local'));
    expect(plan.every((d) => d.action === 'keep')).toBe(true);
  });

  test('reads .env lines like the apps do', () => {
    const env = parseDotenv(
      ['# comment', '', 'A=1', 'export B=two', 'C="quoted # not a comment"', "D='single'", 'E=value # trailing', 'EMPTY=', 'A=3', 'not a line'].join('\r\n'),
    );
    expect(env).toEqual({ A: '3', B: 'two', C: 'quoted # not a comment', D: 'single', E: 'value', EMPTY: '' });
  });

  test('reads the shipped example', async () => {
    const env = parseDotenv(await Bun.file(new URL('../../apps/api/.env.example', import.meta.url)).text());
    expect(env.DATABASE_URL).toBe('postgres://postgres:postgres@localhost:5432/hostels');
    expect(env.PORT).toBe('4000');
    expect(env.WEB_URL).toBe('http://localhost:3000');
  });
});

const base: DbState = {
  createdNow: false,
  marker: null,
  publicTables: 0,
  hasUsersTable: false,
  hasDemoColumn: false,
  users: 0,
  nonDemoUsers: 0,
  nonSeedPhoneUsers: 0,
};
const seeded = { ...base, publicTables: 40, hasUsersTable: true, hasDemoColumn: true, users: 20 };

describe('demo data decisions', () => {
  test('a database made by this run is seeded', () => {
    expect(decideDatabase({ ...base, createdNow: true })).toEqual({ action: 'seed' });
  });

  test('an empty database is seeded', () => {
    expect(decideDatabase(base).action).toBe('seed');
    expect(decideDatabase({ ...base, publicTables: 40, hasUsersTable: true, hasDemoColumn: true }).action).toBe('seed');
  });

  test('a database with only demo people is kept, never reseeded', () => {
    expect(decideDatabase(seeded)).toEqual({ action: 'keep' });
    expect(decideDatabase({ ...seeded, marker: 'seeded' })).toEqual({ action: 'keep' });
  });

  test('a database with a real account is refused', () => {
    const d = decideDatabase({ ...seeded, users: 21, nonDemoUsers: 1, nonSeedPhoneUsers: 1 });
    expect(d.action).toBe('refuse');
  });

  test('even a non-demo account on a seed-like phone makes an unlabelled database off limits', () => {
    expect(decideDatabase({ ...seeded, nonDemoUsers: 1, nonSeedPhoneUsers: 0 }).action).toBe('refuse');
  });

  test("sign-ups made while trying the quickstart's own database are kept", () => {
    const d = decideDatabase({ ...seeded, marker: 'seeded', users: 22, nonDemoUsers: 2, nonSeedPhoneUsers: 2 });
    expect(d.action).toBe('keep');
  });

  test('another project\'s tables are refused', () => {
    expect(decideDatabase({ ...base, publicTables: 3 }).action).toBe('refuse');
  });

  test('accounts without the demo flag are refused', () => {
    expect(decideDatabase({ ...seeded, hasDemoColumn: false, nonDemoUsers: 20 }).action).toBe('refuse');
  });

  test('a seed that stopped half way in its own database is redone, only when every account is the seed\'s', () => {
    const half = { ...seeded, marker: 'created' as const, users: 6, nonDemoUsers: 6 };
    expect(decideDatabase({ ...half, nonSeedPhoneUsers: 0 }).action).toBe('reset_and_seed');
    expect(decideDatabase({ ...half, nonSeedPhoneUsers: 1 }).action).toBe('refuse');
    expect(decideDatabase({ ...base, marker: 'created' }).action).toBe('seed');
  });

  test('reset is decided only for the quickstart\'s own unfinished database', () => {
    const states: DbState[] = [];
    for (const marker of [null, 'created', 'seeded'] as const)
      for (const users of [0, 5])
        for (const nonDemoUsers of [0, 1])
          for (const nonSeedPhoneUsers of [0, 1])
            for (const hasDemoColumn of [true, false])
              // Only states a real database can be in: foreign phones are among the non-demo users, who are users.
              if (nonSeedPhoneUsers <= nonDemoUsers && nonDemoUsers <= users) states.push({ ...base, marker, hasUsersTable: true, publicTables: 40, users, nonDemoUsers, nonSeedPhoneUsers, hasDemoColumn });
    for (const s of states) {
      const d = decideDatabase(s);
      if (d.action === 'reset_and_seed') {
        expect(s.marker).toBe('created');
        expect(s.nonSeedPhoneUsers).toBe(0);
      }
      if (s.nonSeedPhoneUsers > 0 && s.marker !== 'seeded') expect(['refuse', 'seed']).toContain(d.action);
    }
  });

  test('markers', () => {
    expect(readMarker(MARKER_CREATED)).toBe('created');
    expect(readMarker(MARKER_SEEDED)).toBe('seeded');
    expect(readMarker('something else')).toBeNull();
    expect(readMarker(null)).toBeNull();
  });

  test('the seed phone pattern matches the seed and nothing near it', () => {
    const re = new RegExp(SEED_PHONE_PATTERN);
    for (const p of ['9000000001', '9000000006', '9000000100', '9000000113']) expect(re.test(p)).toBe(true);
    for (const p of ['9876543210', '9000001000', '900000001', '90000000011']) expect(re.test(p)).toBe(false);
  });

  test('the seed phones in seed-data.ts fit the pattern', async () => {
    const { DEMO_PHONES, EXTRA_OWNERS } = await import('../../apps/api/src/db/seed-data');
    const re = new RegExp(SEED_PHONE_PATTERN);
    for (const p of [...Object.values(DEMO_PHONES), ...EXTRA_OWNERS.map((o) => o.phone)]) expect(re.test(p)).toBe(true);
  });
});

describe('ports and addresses', () => {
  test('defaults to 4000 and 3000', () => {
    expect(resolvePorts({}, {})).toEqual({ apiPort: 4000, webPort: 3000 });
  });

  test("the shell wins, then apps/api/.env", () => {
    const file = { PORT: '4100', WEB_URL: 'http://localhost:3300' };
    expect(resolvePorts({}, file)).toEqual({ apiPort: 4100, webPort: 3300 });
    expect(resolvePorts({ PORT: '4400', WEB_PORT: '3400' }, file)).toEqual({ apiPort: 4400, webPort: 3400 });
  });

  test('a public WEB_URL does not set the local port', () => {
    expect(resolvePorts({}, { WEB_URL: 'https://hostels.example' })).toEqual({ apiPort: 4000, webPort: 3000 });
  });

  test('bad or clashing ports are refused', () => {
    expect(() => resolvePorts({ PORT: 'abc' }, {})).toThrow('not a port number');
    expect(() => resolvePorts({ PORT: '70000' }, {})).toThrow('not a port number');
    expect(() => resolvePorts({ PORT: '3000' }, {})).toThrow("can't both use port 3000");
  });

  test('every address agrees with the chosen ports', () => {
    const file = parseDotenv('CORS_ORIGINS=http://localhost:3000,http://localhost:8081,http://192.168.1.10:8081\nWEB_URL=http://localhost:3000');
    const e = childEnvs({ apiPort: 4400, webPort: 3400 }, 'postgres://u:p@localhost:5432/hostels_quickstart', file);
    expect(e.api).toMatchObject({
      PORT: '4400',
      API_PUBLIC_URL: 'http://localhost:4400',
      WEB_URL: 'http://localhost:3400',
      DATABASE_URL: 'postgres://u:p@localhost:5432/hostels_quickstart',
      NODE_ENV: 'development',
    });
    expect(e.api.CORS_ORIGINS!.split(',')).toEqual(['http://localhost:3400', 'http://localhost:8081', 'http://192.168.1.10:8081']);
    expect(e.web).toMatchObject({ API_URL: 'http://localhost:4400', API_PUBLIC_URL: 'http://localhost:4400', NEXT_PUBLIC_SITE_URL: 'http://localhost:3400' });
    expect(localPort(e.api.API_PUBLIC_URL)).toBe(Number(e.api.PORT));
    expect(localPort(e.web.NEXT_PUBLIC_SITE_URL)).toBe(localPort(e.api.WEB_URL));
  });

  test('default ports keep the default origins once', () => {
    const e = childEnvs({ apiPort: 4000, webPort: 3000 }, 'postgres://x@localhost/h', { CORS_ORIGINS: 'http://localhost:3000,http://localhost:8081', WEB_URL: 'http://localhost:3000' });
    expect(e.api.CORS_ORIGINS).toBe('http://localhost:3000,http://localhost:8081');
  });

  test('hints match the shell', () => {
    expect(otherPortHint('PORT', 4100, 'linux')).toBe('PORT=4100 bun run start:demo');
    expect(otherPortHint('WEB_PORT', 3100, 'win32')).toBe('In PowerShell: $env:WEB_PORT="3100"; bun run start:demo');
  });
});

describe('database address', () => {
  test('names', () => {
    expect(databaseName('postgres://postgres:postgres@localhost:5432/hostels_quickstart')).toBe('hostels_quickstart');
    expect(() => databaseName('postgres://localhost/bad-name')).toThrow('letters, digits and _');
    expect(() => databaseName('postgres://localhost/x"; drop')).toThrow();
    expect(() => databaseName('mysql://localhost/hostels')).toThrow('postgres://');
    expect(() => databaseName('not a url')).toThrow('not a valid address');
  });

  test('maintenance database, masking and hints', () => {
    expect(maintenanceUrl('postgres://a:b@h:5433/hostels?sslmode=require')).toBe('postgres://a:b@h:5433/postgres?sslmode=require');
    expect(withDatabase('postgres://a:b@h/hostels', 'hostels_demo')).toBe('postgres://a:b@h/hostels_demo');
    expect(maskUrl('postgres://a:secret@h/hostels')).toBe('postgres://a:***@h/hostels');
    expect(maskUrl('postgres://a:secret@h/hostels')).not.toContain('secret');
    expect(otherDatabaseHint('postgres://h/x', 'darwin')).toBe('DATABASE_URL=postgres://h/x bun run start:demo');
  });

  test('only the local default port is served by the Docker Postgres', () => {
    expect(servedByComposePostgres('postgres://postgres:postgres@localhost:5432/hostels')).toBe(true);
    expect(servedByComposePostgres('postgres://postgres:postgres@127.0.0.1/hostels')).toBe(true);
    expect(servedByComposePostgres('postgres://postgres:postgres@localhost:5433/hostels')).toBe(false);
    expect(servedByComposePostgres('postgres://u:p@db.example.com:5432/hostels')).toBe(false);
  });
});

describe('Bun version', () => {
  test('compares versions', () => {
    expect(versionAtLeast('1.4.5', '1.4.4')).toBe(true);
    expect(versionAtLeast('1.4.4', '1.4.4')).toBe(true);
    expect(versionAtLeast('1.10.0', '1.4.4')).toBe(true);
    expect(versionAtLeast('1.3.9', '1.4.4')).toBe(false);
    expect(versionAtLeast('1.4.4-canary.1+abc', '1.4.4')).toBe(true);
    expect(versionAtLeast('2.0.0', '1.4.4')).toBe(true);
  });

  test('reads packageManager', async () => {
    expect(requiredBun('bun@1.4.4')).toBe('1.4.4');
    expect(requiredBun('npm@10.0.0')).toBeUndefined();
    const pkg = await Bun.file(new URL('../../package.json', import.meta.url)).json();
    expect(requiredBun(pkg.packageManager)).toBe('1.4.4');
  });
});
