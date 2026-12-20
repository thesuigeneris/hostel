import type { Context } from 'hono';
import type { ZodType, ZodTypeDef } from 'zod';
import { AppError } from './errors';

function toAppError(error: { issues: { path: (string | number)[]; message: string }[] }) {
  return new AppError(
    'validation',
    'Some fields are invalid',
    400,
    error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  );
}

export function parse<O, I>(schema: ZodType<O, ZodTypeDef, I>, value: unknown): O {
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

export async function parseBody<O, I>(c: Context, schema: ZodType<O, ZodTypeDef, I>): Promise<O> {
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

export function parseQuery<O, I>(c: Context, schema: ZodType<O, ZodTypeDef, I>): O {
  return parse(schema, c.req.query());
}
