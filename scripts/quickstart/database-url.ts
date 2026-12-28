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

/** The same server and login with another database name. */
export function withDatabase(url: string, db: string): string {
  return maintenanceUrl(url, db);
}

/** How to run the quickstart on another database, in the owner's own shell. */
export function otherDatabaseHint(url: string, platform = process.platform): string {
  return platform === 'win32' ? `In PowerShell: $env:DATABASE_URL="${url}"; bun run start:demo` : `DATABASE_URL=${url} bun run start:demo`;
}
