/**
 * Checks a production settings file before you deploy it, with the same rules the API applies when it starts.
 *   bun run settings:check                       # deploy/.env.prod
 *   bun run settings:check path/to/settings.env  # any other file, e.g. what you will paste into a host's dashboard
 * Prints every problem (a value still holding the template's REPLACE_ME marker comes first) and exits 1, or says the
 * file would start. Reads only the file: nothing is sent anywhere and no database is touched.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { placeholderSettings, productionConfigProblems } from '../lib/config-check';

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
    // Unquoted, a # after a space starts a comment, as in Bun's own loader and the quickstart's.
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
  // An unfilled POSTGRES_PASSWORD is already reported under its own name, not again through the address built from it.
  const password = placeholderSettings({ POSTGRES_PASSWORD: file.POSTGRES_PASSWORD }).length ? 'unfilled' : (file.POSTGRES_PASSWORD ?? '');
  return {
    ...file,
    NODE_ENV: 'production',
    ...(compose
      ? {
          TRUST_PROXY: '1',
          DATABASE_URL: `postgres://hostels:${encodeURIComponent(password)}@postgres:5432/hostels`,
          UPLOAD_DIR: '/data/uploads',
        }
      : {}),
  };
}

if (import.meta.main) {
  const root = join(import.meta.dir, '..', '..', '..', '..');
  const arg = process.argv[2];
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
