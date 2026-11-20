import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

// The API's import rules, checked on every run. Known exceptions are listed with a reason;
// fixing one means deleting its line, and a new one fails the test.

/** What each folder may import besides itself. Lower layers never reach up. */
const MAY_IMPORT: Record<string, string[]> = {
  lib: [],
  db: ['lib'],
  services: ['db', 'lib'],
  middleware: ['db', 'lib', 'services'],
  routes: ['lib', 'middleware', 'services'],
  scripts: ['db', 'lib', 'services'],
  '(root)': ['db', 'lib', 'middleware', 'routes', 'services'],
};

/** Import loops we know about. */
const ALLOWED_CYCLES: Record<string, string> = {
  'services/listings.ts <-> services/plans.ts': 'Owner tier and partner application are one context; merge them into one module',
};

/** Routes that still query the database themselves instead of calling a service. */
const ROUTES_USING_DB: Record<string, string> = {
  'routes/admin.ts': 'Overview counts, hostel lookup and food-partner writes; move into services',
  'routes/auth.ts': 'PATCH /me updates the name inline',
  'routes/owner.ts': 'GET /owner/hostels lists inline',
  'routes/public.ts': 'liveHostel lookup by slug',
};

/** Every .ts file under a folder, keyed by its path relative to that folder. */
function sources(root: string, dir = ''): Map<string, string> {
  const files = new Map<string, string>();
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) for (const [k, v] of sources(root, rel)) files.set(k, v);
    else if (/\.tsx?$/.test(entry.name)) files.set(rel, readFileSync(join(root, rel), 'utf8'));
  }
  return files;
}

const IMPORT = /^\s*(?:import|export)\s+(type\s+)?([^;]*?)\s+from\s+'(\.[^']+)'/gm;

/** True when every imported name is a type: those vanish at runtime, so they can't form a loop. */
function typeOnly(names: string) {
  const inner = /\{([^}]*)\}/.exec(names);
  if (!inner || names.replace(/\{[^}]*\}/, '').replace(/[\s,]/g, '')) return false;
  const parts = inner[1]!.split(',').map((p) => p.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((p) => p.startsWith('type '));
}

/** Runtime imports between the files: each file to the files it imports. */
function importGraph(files: Map<string, string>) {
  const graph = new Map<string, Set<string>>();
  for (const [file, text] of files) {
    const targets = new Set<string>();
    for (const [, typeKeyword, names, spec] of text.matchAll(IMPORT)) {
      if (typeKeyword || typeOnly(names!)) continue;
      const base = posix.normalize(posix.join(posix.dirname(file), spec!));
      const target = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((c) => files.has(c));
      if (target) targets.add(target);
    }
    graph.set(file, targets);
  }
  return graph;
}

/** Groups of files that import each other in a loop (Tarjan's strongly connected components). */
function cycles(graph: Map<string, Set<string>>): string[] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const found: string[] = [];
  const visit = (v: string) => {
    index.set(v, index.size);
    low.set(v, index.get(v)!);
    stack.push(v);
    onStack.add(v);
    for (const w of graph.get(v) ?? []) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
    }
    if (low.get(v) !== index.get(v)) return;
    const group: string[] = [];
    let w: string;
    do {
      w = stack.pop()!;
      onStack.delete(w);
      group.push(w);
    } while (w !== v);
    if (group.length > 1) found.push(group.sort().join(' <-> '));
  };
  for (const v of graph.keys()) if (!index.has(v)) visit(v);
  return found.sort();
}

const layerOf = (file: string) => (file.includes('/') ? file.split('/')[0]! : '(root)');

/** Imports that reach a folder the rules don't allow, as "from -> to". */
function layerBreaks(graph: Map<string, Set<string>>) {
  const breaks: string[] = [];
  for (const [file, targets] of graph) {
    const from = layerOf(file);
    for (const target of targets) {
      const to = layerOf(target);
      if (to !== from && !(MAY_IMPORT[from] ?? []).includes(to)) breaks.push(`${file} -> ${target}`);
    }
  }
  return breaks.sort();
}

describe('the checker itself', () => {
  test('finds a loop, ignores type-only imports, and flags a reach upward', () => {
    const graph = importGraph(
      new Map([
        ['services/a.ts', "import { b } from './b';"],
        ['services/b.ts', "import { a } from './a';"],
        ['services/c.ts', "import type { D } from './d';\nimport { type E } from './e';"],
        ['services/d.ts', "import { c } from './c';"],
        ['services/e.ts', "import { c } from './c';"],
        ['lib/f.ts', "import { a } from '../services/a';"],
      ]),
    );
    expect(cycles(graph)).toEqual(['services/a.ts <-> services/b.ts']);
    expect(layerBreaks(graph)).toEqual(['lib/f.ts -> services/a.ts']);
  });
});

describe('the API source', () => {
  const graph = importGraph(sources(join(import.meta.dir, '../src')));

  test('has no import loops beyond the ones written down', () => {
    expect(cycles(graph)).toEqual(Object.keys(ALLOWED_CYCLES).sort());
  });

  test('each folder imports only the layers below it; only the listed routes still query the database', () => {
    const routeDb = (b: string) => /^routes\/[^/]+ -> db\//.test(b);
    expect(layerBreaks(graph).filter((b) => !routeDb(b))).toEqual([]);
    const routesUsingDb = [...new Set(layerBreaks(graph).filter(routeDb).map((b) => b.split(' -> ')[0]!))].sort();
    expect(routesUsingDb).toEqual(Object.keys(ROUTES_USING_DB).sort());
  });
});
