/** Reading the parts of DATABASE_URL that the quickstart needs. */

export const DEFAULT_DATABASE_URL = 'postgres://postgres:postgres@localhost:5432/hostels';

/** `postgres://postgres:secret@host:5432/db` with the password hidden, for messages. */
export function maskUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.password) u.password = '***';
    return u.toString();
  } catch {
    return '(not a valid address)';
  }
}

/**
 * The database's name. Only plain names (letters, digits, `_`) are accepted, because the quickstart puts the name
 * into `CREATE DATABASE`, which takes no query parameters.
 */
export function databaseName(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error('DATABASE_URL is not a valid address. It looks like postgres://user:password@localhost:5432/hostels');
  }
  if (u.protocol !== 'postgres:' && u.protocol !== 'postgresql:') throw new Error('DATABASE_URL must start with postgres://');
  const name = decodeURIComponent(u.pathname.replace(/^\//, ''));
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(name)) {
    throw new Error(`The database name "${name}" in DATABASE_URL must be letters, digits and _ only, such as hostels.`);
  }
  return name;
}

/** The same server and login, on the `postgres` maintenance database, from where a missing database is created. */
export function maintenanceUrl(url: string, db = 'postgres'): string {
  const u = new URL(url);
  u.pathname = `/${db}`;
  return u.toString();
}

/** Whether the project's Docker Postgres (docker-compose.yml: localhost:5432, postgres/postgres) can serve this URL. */
export function servedByComposePostgres(url: string): boolean {
  try {
    const u = new URL(url);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    return local && (u.port === '' || u.port === '5432');
  } catch {
    return false;
  }
}

/** Host names that are this computer, plus the Docker Compose service name (docker-compose.yml: `postgres`). */
const DEMO_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', 'postgres']);

/**
 * Why start:demo must not use this database, or null when it may. Only a database on this computer (or the project's
 * Docker Compose Postgres) qualifies: the shell's DATABASE_URL wins over apps/api/.env, and the deploy guide has the
 * owner put the live database's address there, which a demo seed and a development API must never touch.
 */
export function demoDatabaseRefusal(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'DATABASE_URL is not a valid address. It looks like postgres://user:password@localhost:5432/hostels';
  }
  // libpq-style parameters can send a local-looking address to another server.
  const redirected = ['host', 'hostaddr'].some((k) => u.searchParams.has(k));
  if (DEMO_HOSTS.has(u.hostname.toLowerCase()) && !redirected) return null;
  return [
    `DATABASE_URL (${maskUrl(url)}) is not on this computer, so start:demo won't use it.`,
    'start:demo loads demo data and runs a development API, which must never touch a live database.',
    'If your shell has the live DATABASE_URL set (for an admin grant or a backup), clear it first:',
    '  macOS/Linux: unset DATABASE_URL      PowerShell: Remove-Item Env:DATABASE_URL',
  ].join('\n');
}

/** Why start:demo must not run with this NODE_ENV, or null when it may: it never overrides production. */
export function demoNodeEnvRefusal(nodeEnv: string | undefined): string | null {
  if (nodeEnv !== 'production') return null;
  return [
    'NODE_ENV=production is set in this shell, so start:demo stops: it would run a development API and load demo data.',
    'Use start:demo in a shell without it (macOS/Linux: unset NODE_ENV; PowerShell: Remove-Item Env:NODE_ENV).',
  ].join('\n');
}

/** The same server and login with another database name. */
export function withDatabase(url: string, db: string): string {
  return maintenanceUrl(url, db);
}

/** How to run the quickstart on another database, in the owner's own shell. */
export function otherDatabaseHint(url: string, platform = process.platform): string {
  return platform === 'win32' ? `In PowerShell: $env:DATABASE_URL="${url}"; bun run start:demo` : `DATABASE_URL=${url} bun run start:demo`;
}
