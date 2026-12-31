import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const WEB = join(import.meta.dir, '..');

/** Every page in a signed-in area, as a path under `app`. */
const pages = (area: string) =>
  readdirSync(join(WEB, 'app', area), { recursive: true, encoding: 'utf8' })
    .map((f) => `${area}/${f.replaceAll('\\', '/')}`)
    .filter((f) => f.endsWith('/page.tsx'));

// Building the client sends nothing; the first request is a call on it.
const firstRead = (source: string) => source.search(/\(await api\(\)\)\.\w+\.|\bclient\.\w+\.\w+\(/);

/** Pages that read from the API before their own check of the session. */
const unguarded = (area: string, guard: RegExp) =>
  pages(area).filter((file) => {
    const source = readFileSync(join(WEB, 'app', file), 'utf8');
    const checked = source.search(guard);
    const read = firstRead(source);
    return read !== -1 && (checked === -1 || read < checked);
  });

describe('pages in signed-in areas check the session before they read from the API', () => {
  test('admin console pages', () => {
    expect(pages('admin').length).toBeGreaterThan(10);
    expect(unguarded('admin', /await require(User|Admin)\(/)).toEqual([]);
  });

  test('owner pages, directly or through the owner hostel helpers', () => {
    expect(pages('owner').length).toBeGreaterThan(15);
    expect(unguarded('owner', /await (requireUser|requireOwnerRole|ownerHostel|ownerOnlyHostel|hostelFor)\(/)).toEqual([]);
    const helpers = readFileSync(join(WEB, 'lib', 'owner.ts'), 'utf8');
    const ownerHostel = helpers.slice(helpers.indexOf('export const ownerHostel'));
    const guard = ownerHostel.indexOf("await requireUser('/owner')");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(ownerHostel.indexOf('api()'));
  });
});
