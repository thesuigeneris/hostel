import { DrizzleQueryError } from 'drizzle-orm/errors';

/** Postgres unique_violation, optionally for one constraint or index. */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const e = error as { code?: string; constraint_name?: string; cause?: unknown } | null;
  if (!e) return false;
  if (e.code === '23505') return !constraint || e.constraint_name === constraint;
  return e.cause ? isUniqueViolation(e.cause, constraint) : false;
}

/**
 * An error as it may go to the log. Drizzle wraps a failed query in an error that holds every value sent with it (names,
 * phone numbers, password hashes, session tokens), so the log gets what Postgres said and the query's text without
 * values. Postgres's `detail` goes too: it quotes the row that was refused.
 */
export function loggable(error: unknown): unknown {
  if (!(error instanceof DrizzleQueryError)) return error;
  const cause = error.cause ?? new Error('Query failed');
  return Object.assign(cause, { sql: error.query, detail: undefined });
}
