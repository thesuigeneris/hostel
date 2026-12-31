/**
 * Checks a production settings file before you deploy it, with the same rules the API applies when it starts.
 *   bun run settings:check                       # deploy/.env.prod
 *   bun run settings:check path/to/settings.env  # any other file, e.g. what you will paste into a host's dashboard
 *   bun run src/scripts/check-settings.ts --env  # this process's own settings (deploy/compose.prod.yml runs it first)
 * Prints every problem (a value still holding the template's REPLACE_ME marker comes first) and exits 1, or says the
 * file would start. Reads only the file: nothing is sent anywhere and no database is touched.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hostMadeStandIns, productionConfigProblems } from '../lib/config-check';

/** KEY=value lines; blank lines and # comments skipped; quotes removed; later lines win. */
export function parseSettings(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    if (at <= 0) continue;
    const key = line.slice(0, at).trim().replace(/^export\s+/, '');
    let value = line.slice(at + 1).trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.indexOf(quote, 1) > 0) value = value.slice(1, value.indexOf(quote, 1));
    // Unquoted, a # after a space starts a comment, as docker compose reads it. Bun's loader also cuts at a # with no
    // space before it, so quote any value that holds a #.
    else value = value.replace(/\s+#.*$/, '');
    out[key] = value;
  }
  return out;
}

/**
 * The settings the API would see. deploy/compose.prod.yml adds a few of its own (NODE_ENV, TRUST_PROXY, DATABASE_URL
 * built from POSTGRES_PASSWORD, UPLOAD_DIR), so a compose file is checked with those too.
 */
export function settingsAsTheApiSeesThem(file: Record<string, string>): Record<string, string> {
  const compose = 'POSTGRES_PASSWORD' in file && !('DATABASE_URL' in file);
  // The host makes these itself (render.yaml, generateValue): stand in a distinct long value for each, as it would.
  const madeByHost = Object.fromEntries(hostMadeStandIns(file).map((name) => [name, `generated-by-the-host-${name}-${'x'.repeat(32)}`]));
  return {
    ...file,
    ...madeByHost,
    NODE_ENV: 'production',
    ...(compose
      ? {
          TRUST_PROXY: '1',
          DATABASE_URL: `postgres://hostels:${encodeURIComponent(file.POSTGRES_PASSWORD ?? '')}@postgres:5432/hostels`,
          UPLOAD_DIR: '/data/uploads',
        }
      : {}),
  };
}

if (import.meta.main) {
  const root = join(import.meta.dir, '..', '..', '..', '..');
  const arg = process.argv[2];
  if (arg === '--env') {
    const problems = productionConfigProblems(process.env);
    if (!problems.length) process.exit(0);
    console.error(`The settings would stop the API (${problems.length} to fix), so nothing else starts:`);
    for (const p of problems) console.error(`  - ${p}`);
    console.error('Fill them in deploy/.env.prod (bun run settings:check shows the same list), then start again.');
    process.exit(1);
  }
  const path = arg ? resolve(process.cwd(), arg) : join(root, 'deploy', '.env.prod');
  if (!existsSync(path)) {
    console.error(`No settings file at ${path}. Copy deploy/.env.prod.example to deploy/.env.prod and fill it in.`);
    process.exit(1);
  }
  const problems = productionConfigProblems(settingsAsTheApiSeesThem(parseSettings(readFileSync(path, 'utf8'))));
  if (!problems.length) {
    console.log(`${path}: the API would start with these settings.`);
    process.exit(0);
  }
  console.error(`${path}: the API would refuse to start (${problems.length} to fix):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
