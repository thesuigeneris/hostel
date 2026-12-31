import type { Context } from 'hono';
import type { z } from 'zod';
import { AppError } from './errors';

function toAppError(error: { issues: { path: PropertyKey[]; message: string }[] }) {
  return new AppError(
    'validation',
    'Some fields are invalid',
    400,
    error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  );
}

export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw toAppError(result.error);
  return result.data;
}

/** Dotted paths of the string values that hold a null character, which Postgres text cannot store. */
function nullCharacterPaths(value: unknown): string[] {
  const found: string[] = [];
  const pending: [unknown, string][] = [[value, '']];
  while (pending.length) {
    const [item, path] = pending.pop()!;
    if (typeof item === 'string' && item.includes('\u0000')) found.push(path);
    else if (item && typeof item === 'object') for (const [key, child] of Object.entries(item)) pending.push([child, path ? `${path}.${key}` : key]);
  }
  return found;
}

export async function parseBody<S extends z.ZodType>(c: Context, schema: S): Promise<z.output<S>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new AppError('validation', 'Request body must be JSON', 400);
  }
  const nul = nullCharacterPaths(body);
  if (nul.length) throw new AppError('validation', 'Some fields are invalid', 400, nul.map((path) => ({ path, message: 'Must not contain a null character' })));
  return parse(schema, body);
}

export function parseQuery<S extends z.ZodType>(c: Context, schema: S): z.output<S> {
  return parse(schema, c.req.query());
}
