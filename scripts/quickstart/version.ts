/** `1.4.5` >= `1.4.4`. Pre-release and build suffixes (`1.4.5-canary.3+abc`) are ignored. */
export function versionAtLeast(actual: string, required: string): boolean {
  const parts = (v: string) => v.replace(/^v/, '').split(/[-+]/)[0]!.split('.').map((p) => Number(p) || 0);
  const a = parts(actual);
  const r = parts(required);
  for (let i = 0; i < Math.max(a.length, r.length); i++) {
    const x = a[i] ?? 0;
    const y = r[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

/** The Bun version `packageManager` in package.json asks for (`bun@1.4.4` → `1.4.4`). */
export function requiredBun(packageManager: string | undefined): string | undefined {
  const m = /^bun@(\d+\.\d+\.\d+)/.exec(packageManager ?? '');
  return m?.[1];
}
