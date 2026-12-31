import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { LocalStorage } from '../src/lib/storage';
import { HOST_MADE, PLACEHOLDER, placeholderSettings, productionConfigProblems } from '../src/lib/config-check';
import { parseSettings, settingsAsTheApiSeesThem } from '../src/scripts/check-settings';

// The settings files the owner copies (docs/LAUNCH-SETTINGS.md): every setting the apps read is named in one of them,
// the production template cannot go live until each REPLACE_ME is filled in, and it starts once they are.
const ROOT = join(import.meta.dir, '..', '..', '..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');
const EXAMPLES = [
  'apps/api/.env.example',
  'apps/web/.env.example',
  'apps/mobile/.env.example',
  'deploy/.env.prod.example',
  'deploy/free-tier/api.env.example',
  'deploy/free-tier/web.env.example',
];
/** The templates for a real launch, each checked as the API would check it. */
const API_TEMPLATES = ['deploy/.env.prod.example', 'deploy/free-tier/api.env.example'];

/** Names written as NAME= in a settings file, commented out or not. */
const namesIn = (file: string) =>
  new Set(
    read(file)
      .split('\n')
      .map((l) => /^#?\s*([A-Z][A-Z0-9_]*)=/.exec(l)?.[1])
      .filter((n): n is string => !!n),
  );

// Read only by tests, browser-test setup or the build itself, never set by an operator.
const NOT_OPERATOR_SETTINGS = new Set(['PATH', 'TEST_DATABASE_URL', 'S3_TEST_BUCKET', 'S3_TEST_ENDPOINT', 'PW_CHROMIUM_PATH', 'CSP_API_ORIGIN']);
const SKIP_DIRS = new Set(['node_modules', '.next', 'test', 'e2e', 'scripts', 'dist', '.expo']);

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (!SKIP_DIRS.has(name)) out.push(...sourceFiles(path));
    } else if (/\.(ts|tsx|mjs|js)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !/playwright\.config/.test(name)) {
      out.push(path);
    }
  }
  return out;
}

describe('settings examples', () => {
  test('every setting the apps read is named in one of the example files', () => {
    const named = new Set(EXAMPLES.flatMap((f) => [...namesIn(f)]));
    // Some settings reach a container under another name: MAP_TILE_URL becomes NEXT_PUBLIC_MAP_TILE_URL in the image.
    for (const [deployName, appName] of [['MAP_TILE_URL', 'NEXT_PUBLIC_MAP_TILE_URL'], ['MAP_ATTRIBUTION', 'NEXT_PUBLIC_MAP_ATTRIBUTION']]) {
      if (named.has(deployName)) named.add(appName);
    }
    const missing: string[] = [];
    for (const dir of ['apps/api/src', 'apps/web', 'apps/mobile', 'packages/shared/src']) {
      for (const file of sourceFiles(join(ROOT, dir))) {
        for (const m of readFileSync(file, 'utf8').matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)) {
          const name = m[1] as string;
          if (!named.has(name) && !NOT_OPERATOR_SETTINGS.has(name)) missing.push(`${name} (${relative(ROOT, file)})`);
        }
      }
    }
    expect([...new Set(missing)]).toEqual([]);
  });

  test('the examples hold no real-looking secret', () => {
    for (const file of EXAMPLES) {
      for (const [name, value] of Object.entries(parseSettings(read(file)))) {
        expect({ name, live: /rzp_live_/.test(value) }).toEqual({ name, live: false });
        // A random secret is long and has no words; the template's dummies all name what goes there.
        expect({ name, random: /^[A-Za-z0-9+/=_-]{32,}$/.test(value) && !/replace|run_|you_choose|made_by_render/i.test(value) }).toEqual({ name, random: false });
      }
    }
  });

  test('an empty UPLOAD_DIR, as the API example has it, keeps photos in the default folder', async () => {
    const before = process.env.UPLOAD_DIR;
    process.env.UPLOAD_DIR = '';
    try {
      const store = new LocalStorage();
      await store.put('launch_settings_probe.png', new TextEncoder().encode('ok'));
      expect(await store.get('launch_settings_probe.png')).not.toBeNull();
      await store.remove('launch_settings_probe.png');
    } finally {
      process.env.UPLOAD_DIR = before;
    }
  });

  test('the development examples need nothing filled in', () => {
    for (const file of EXAMPLES.filter((f) => f.startsWith('apps/'))) expect(placeholderSettings(parseSettings(read(file)))).toEqual([]);
  });
});

describe.each(API_TEMPLATES)('%s', (file) => {
  const template = parseSettings(read(file));

  // What the owner supplies, with a valid stand-in for each. A new REPLACE_ME in the template needs one here.
  const REAL_LOOKING: Record<string, string> = {
    POSTGRES_PASSWORD: 'a-database-password-of-the-owners-own',
    SITE_DOMAIN: 'hostels.example',
    API_DOMAIN: 'api.hostels.example',
    ACME_EMAIL: 'certs@hostels.example',
    WEB_URL: 'https://hostels.example',
    API_PUBLIC_URL: 'https://api.hostels.example',
    CORS_ORIGINS: 'https://hostels.example',
    OTP_PEPPER: 'p'.repeat(40),
    UPLOAD_SIGNING_SECRET: 'u'.repeat(40),
    ADMIN_PHONES: '9876543210',
    MSG91_AUTH_KEY: 'msg91-auth-key',
    MSG91_TEMPLATE_ID: 'otp-template-1',
    MSG91_NOTIFY_TEMPLATE_BILL_ISSUED: 'template-01',
    MSG91_NOTIFY_TEMPLATE_BILL_OVERDUE: 'template-02',
    MSG91_NOTIFY_TEMPLATE_RENT_RISE: 'template-03',
    MSG91_NOTIFY_TEMPLATE_PLAN_ENDED_UNPAID: 'template-04',
    MSG91_NOTIFY_TEMPLATE_MOVE_CANCELLED: 'template-05',
    MSG91_NOTIFY_TEMPLATE_REFUND_DUE: 'template-06',
    MSG91_NOTIFY_TEMPLATE_OWNER_BILL_ISSUED: 'template-07',
    MSG91_NOTIFY_TEMPLATE_OWNER_BILL_OVERDUE: 'template-08',
    SMTP_HOST: 'smtp.mail-provider.example',
    SMTP_FROM: 'Hostels <bills@hostels.example>',
    SMTP_USER: 'smtp-user',
    SMTP_PASS: 'smtp-password',
    RAZORPAY_KEY_ID: 'rzp_test_abc123',
    RAZORPAY_KEY_SECRET: 'razorpay-secret',
    RAZORPAY_WEBHOOK_SECRET: 'webhook-secret',
    DATABASE_URL: 'postgres://db-user:db-password@db.host.example:5432/postgres?sslmode=require',
    S3_BUCKET: 'hostels-photos',
    S3_ENDPOINT: 'https://account.r2.cloudflarestorage.example',
    S3_ACCESS_KEY_ID: 'r2-access-key',
    S3_SECRET_ACCESS_KEY: 'r2-secret-key',
  };
  const toSupply = placeholderSettings(template);
  const filledIn = { ...template, ...Object.fromEntries(toSupply.map((n) => [n, REAL_LOOKING[n] as string])) };

  test('as copied, it is refused with one line per value still to supply, and nothing else', () => {
    const problems = productionConfigProblems(settingsAsTheApiSeesThem(template));
    expect(toSupply.filter((n) => !(n in REAL_LOOKING))).toEqual([]);
    expect(problems).toHaveLength(toSupply.length);
    for (const p of problems) expect(p).toContain(PLACEHOLDER);
  });

  test('filled in, the API would start', () => {
    expect(productionConfigProblems(settingsAsTheApiSeesThem(filledIn))).toEqual([]);
  });

  test('one value left behind still stops it', () => {
    const filled = { ...filledIn, SMTP_PASS: template.SMTP_PASS as string };
    expect(productionConfigProblems(settingsAsTheApiSeesThem(filled))).toEqual([expect.stringContaining('SMTP_PASS still holds')]);
  });

  test('each optional section turns off when left empty', () => {
    const empty = (names: string[]) => Object.fromEntries(names.map((n) => [n, '']));
    const msg91 = Object.keys(template).filter((n) => n.startsWith('MSG91_') || n === 'NOTIFY_SMS_DRIVER');
    const withoutExtras = {
      ...filledIn,
      ...empty([...msg91, 'NOTIFY_EMAIL_DRIVER', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_FROM', 'SMTP_USER', 'SMTP_PASS', 'SMTP_SECURE']),
      ...empty(['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']),
    };
    expect(productionConfigProblems(settingsAsTheApiSeesThem(withoutExtras))).toEqual([]);
  });
});

describe('stand-ins that must never go live', () => {
  test("pasted into Render as they are, the free-tier file's stand-ins for Render's own secrets are refused", () => {
    const pasted = { ...parseSettings(read('deploy/free-tier/api.env.example')), NODE_ENV: 'production' };
    const standIns = productionConfigProblems(pasted).filter((p) => p.includes(HOST_MADE));
    expect(standIns.map((p) => p.split(' ')[0]).sort()).toEqual(['JOBS_TRIGGER_SECRET', 'OTP_PEPPER', 'UPLOAD_SIGNING_SECRET', 'WEB_FORWARD_SECRET']);
  });

  test('compose builds DATABASE_URL from POSTGRES_PASSWORD, so an unfilled password is reported once', () => {
    const e = { NODE_ENV: 'production', POSTGRES_PASSWORD: 'REPLACE_ME_x', DATABASE_URL: 'postgres://hostels:REPLACE_ME_x@postgres:5432/hostels' };
    expect(productionConfigProblems(e)).toEqual([expect.stringContaining('POSTGRES_PASSWORD still holds')]);
  });

  test('compose checks the settings before the database, the API or the certificates start', () => {
    const compose = read('deploy/compose.prod.yml');
    expect(compose).toContain('command: ["bun", "run", "src/scripts/check-settings.ts", "--env"]');
    for (const service of ['postgres', 'caddy']) {
      const block = compose.slice(compose.indexOf(`\n  ${service}:`), compose.indexOf('\n\n', compose.indexOf(`\n  ${service}:`) + 1));
      expect({ service, gated: /settings-check:\s*\n\s*condition: service_completed_successfully/.test(block) }).toEqual({ service, gated: true });
    }
  });
});

describe('reading a settings file', () => {
  test('comments, blank lines, quotes and export are handled', () => {
    expect(parseSettings('# note\r\n\nA=1\nexport B="two # words"\nC=\'x\'\nD=a=b\n  # E=no\nF=v # trailing\nA=3\n')).toEqual({
      A: '3',
      B: 'two # words',
      C: 'x',
      D: 'a=b',
      F: 'v',
    });
  });

  test('the compose file is checked with the settings compose adds', () => {
    const seen = settingsAsTheApiSeesThem({ POSTGRES_PASSWORD: 'p@ss' });
    expect(seen).toMatchObject({ NODE_ENV: 'production', TRUST_PROXY: '1', DATABASE_URL: 'postgres://hostels:p%40ss@postgres:5432/hostels' });
  });

  test('a stray marker outside production changes nothing', () => {
    expect(productionConfigProblems({ NODE_ENV: 'development', OTP_PEPPER: 'REPLACE_ME' })).toEqual([]);
  });
});
