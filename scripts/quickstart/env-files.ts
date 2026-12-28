/** Settings files the quickstart prepares, and the small `.env` reader it uses to see what they hold. */

export type EnvCopy = { example: string; target: string };

/** The example files the project ships and where each app reads its settings from. */
export const ENV_COPIES: EnvCopy[] = [
  { example: 'apps/api/.env.example', target: 'apps/api/.env' },
  { example: 'apps/web/.env.example', target: 'apps/web/.env.local' },
];

export type EnvCopyDecision = EnvCopy & { action: 'copy' | 'keep' | 'no_example' };

/**
 * What to do with each settings file. A file the owner already has is always kept as it is, so their own settings are
 * never overwritten; only a missing one is copied from its example.
 */
export function planEnvCopies(copies: EnvCopy[], exists: (path: string) => boolean): EnvCopyDecision[] {
  return copies.map((c) => {
    if (exists(c.target)) return { ...c, action: 'keep' };
    if (!exists(c.example)) return { ...c, action: 'no_example' };
    return { ...c, action: 'copy' };
  });
}

/**
 * Reads `KEY=value` lines the way the apps' `.env` files are written: `#` comments, blank lines, optional `export `,
 * optional single or double quotes. Later lines win, as in Bun's own loader.
 */
export function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2]!;
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.endsWith(quote) && value.length >= 2) {
      value = value.slice(1, -1);
    } else {
      // An unquoted value ends at a ` #` comment.
      value = value.replace(/\s+#.*$/, '').trim();
    }
    out[m[1]!] = value;
  }
  return out;
}
