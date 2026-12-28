/**
 * Database steps of `bun run start:demo` (scripts/start-demo.ts), kept here so they use this app's Postgres client.
 * Nothing in this file migrates, seeds or deletes: it checks a server, creates a missing database, reads what a
 * database holds and labels it. The decisions live in scripts/quickstart/demo-data.ts.
 */
import postgres from 'postgres';

export type Probe =
  | { ok: true }
  | { ok: false; reason: 'unreachable' | 'missing_database' | 'login_refused' | 'other'; message: string };

function connect(url: string) {
  return postgres(url, { max: 1, connect_timeout: 5, idle_timeout: 1, onnotice: () => {} });
}

function errorCode(e: unknown): string {
  return String((e as { code?: unknown })?.code ?? '');
}

/** Connects once and says why it couldn't, in terms the quickstart can act on. */
export async function probe(url: string): Promise<Probe> {
  const sql = connect(url);
  try {
    await sql`select 1`;
    return { ok: true };
  } catch (e) {
    const code = errorCode(e);
    const message = (e as Error).message;
    if (code === '3D000') return { ok: false, reason: 'missing_database', message };
    if (code === '28P01' || code === '28000') return { ok: false, reason: 'login_refused', message };
    if (/^(ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ETIMEDOUT|CONNECT_TIMEOUT|ECONNRESET|EAI_AGAIN)$/.test(code)) {
      return { ok: false, reason: 'unreachable', message };
    }
    return { ok: false, reason: 'other', message };
  } finally {
    await sql.end({ timeout: 2 }).catch(() => {});
  }
}

/**
 * `CREATE DATABASE`, from the server's maintenance database, labelled with `marker` as its comment. `name` must
 * already be checked as a plain identifier (scripts/quickstart/database-url.ts): DDL takes no parameters.
 * Returns false when another process created it first.
 */
export async function createDatabase(maintenanceUrl: string, name: string, marker: string): Promise<boolean> {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(name)) throw new Error(`not a plain database name: ${name}`);
  const sql = connect(maintenanceUrl);
  try {
    try {
      await sql.unsafe(`create database "${name}"`);
    } catch (e) {
      if (errorCode(e) === '42P04') return false; // already exists
      throw e;
    }
    await sql.unsafe(`comment on database "${name}" is '${marker.replace(/'/g, "''")}'`);
    return true;
  } finally {
    await sql.end({ timeout: 2 });
  }
}

/** Labels the database (its comment) so a later run knows it is the quickstart's own. False if not allowed. */
export async function setMarker(url: string, name: string, marker: string): Promise<boolean> {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(name)) throw new Error(`not a plain database name: ${name}`);
  const sql = connect(url);
  try {
    await sql.unsafe(`comment on database "${name}" is '${marker.replace(/'/g, "''")}'`);
    return true;
  } catch {
    return false;
  } finally {
    await sql.end({ timeout: 2 });
  }
}

export type Inspection = {
  comment: string | null;
  publicTables: number;
  hasUsersTable: boolean;
  hasDemoColumn: boolean;
  users: number;
  nonDemoUsers: number;
  nonSeedPhoneUsers: number;
};

/** What the database holds, read only. `seedPhonePattern` is a Postgres regular expression for the seed's phones. */
export async function inspect(url: string, seedPhonePattern: string): Promise<Inspection> {
  const sql = connect(url);
  try {
    const [db] = await sql<{ comment: string | null }[]>`
      select shobj_description(oid, 'pg_database') as comment from pg_database where datname = current_database()`;
    const [t] = await sql<{ n: number }[]>`
      select count(*)::int as n from information_schema.tables where table_schema = 'public'`;
    const [u] = await sql<{ users: boolean; demo: boolean }[]>`
      select to_regclass('public.users') is not null as users,
             exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'users' and column_name = 'is_demo') as demo`;
    const out: Inspection = {
      comment: db?.comment ?? null,
      publicTables: t?.n ?? 0,
      hasUsersTable: !!u?.users,
      hasDemoColumn: !!u?.demo,
      users: 0,
      nonDemoUsers: 0,
      nonSeedPhoneUsers: 0,
    };
    if (!out.hasUsersTable) return out;
    const [c] = await sql<{ n: number }[]>`select count(*)::int as n from users`;
    out.users = c?.n ?? 0;
    if (out.hasDemoColumn) {
      const [d] = await sql<{ nondemo: number; foreign: number }[]>`
        select count(*)::int as nondemo, count(*) filter (where phone !~ ${seedPhonePattern})::int as foreign
        from users where not is_demo`;
      out.nonDemoUsers = d?.nondemo ?? 0;
      out.nonSeedPhoneUsers = d?.foreign ?? 0;
    } else {
      // Without the flag nobody can be told apart: count everyone as not demo.
      const [d] = await sql<{ foreign: number }[]>`
        select count(*) filter (where phone !~ ${seedPhonePattern})::int as foreign from users`;
      out.nonDemoUsers = out.users;
      out.nonSeedPhoneUsers = d?.foreign ?? 0;
    }
    return out;
  } finally {
    await sql.end({ timeout: 2 });
  }
}

/** The demo accounts that are really in the database and can use one-tap demo login. */
export async function demoAccounts(url: string, phones: string[]): Promise<{ phone: string; role: string }[]> {
  const sql = connect(url);
  try {
    return await sql<{ phone: string; role: string }[]>`
      select phone, role from users where is_demo and deleted_at is null and phone = any(${phones})`;
  } finally {
    await sql.end({ timeout: 2 });
  }
}
