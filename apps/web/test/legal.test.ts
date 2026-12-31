import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_MAP_TILES, FREE_TIER_HOSTS, hostCovered, LEAFLET_CDN, LEGAL_PAGES, LEGAL_PROVIDERS } from '@hostels/shared';
import { contentSecurityPolicy } from '../lib/csp';

const WEB = join(import.meta.dir, '..');
const API_SRC = join(WEB, '..', 'api', 'src');
const ROOT = join(WEB, '..', '..');
const API_ORIGIN = 'https://api.example.in';

const hostOf = (url: string) => new URL(url.replace('{s}', 'a')).host;

/** Hosts the server calls directly, read from every `fetch('https://...')` in the API source. */
function apiOutboundHosts(): string[] {
  const files = readdirSync(API_SRC, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  const hosts = files.flatMap((f) => [...readFileSync(join(API_SRC, f), 'utf8').matchAll(/fetch\(\s*['"`]https:\/\/([^/'"`$]+)/g)].map((m) => m[1] as string));
  return [...new Set(hosts)];
}

/** Third-party hosts a website page may reach, read from the production Content Security Policy. */
function cspHosts(): string[] {
  const policy = contentSecurityPolicy('n', { dev: false, apiOrigin: API_ORIGIN });
  const origins = policy.split(/[;\s]+/).filter((t) => t.startsWith('https://') && t !== API_ORIGIN);
  return [...new Set(origins.map((o) => o.slice('https://'.length)))];
}

describe('legal pages and the providers they name', () => {
  test('every host the API calls is named by a provider', () => {
    const hosts = apiOutboundHosts();
    expect(hosts).toEqual(expect.arrayContaining(['control.msg91.com', 'api.razorpay.com']));
    for (const h of hosts) expect({ host: h, covered: hostCovered(h) }).toEqual({ host: h, covered: true });
  });

  test('every third-party origin in the website policy is named by a provider', () => {
    const hosts = cspHosts();
    expect(hosts.length).toBeGreaterThanOrEqual(4);
    for (const h of hosts) expect({ host: h, covered: hostCovered(h) }).toEqual({ host: h, covered: true });
  });

  test('the default map tiles and the app map library are named by a provider', () => {
    for (const url of [DEFAULT_MAP_TILES.url, LEAFLET_CDN.js, LEAFLET_CDN.css]) {
      expect({ url, covered: hostCovered(hostOf(url)) }).toEqual({ url, covered: true });
    }
  });

  test('a wildcard host matches subdomains only, never a look-alike domain', () => {
    expect(hostCovered('a.tile.openstreetmap.org')).toBe(true);
    expect(hostCovered('notrazorpay.com')).toBe(false);
    expect(hostCovered('x.razorpay.com.example.com')).toBe(false);
    expect(hostCovered('example.com')).toBe(false);
  });

  test('every provider names a purpose, the data it receives and at least one host', () => {
    expect(new Set(LEGAL_PROVIDERS.map((p) => p.name)).size).toBe(LEGAL_PROVIDERS.length);
    for (const p of LEGAL_PROVIDERS) {
      expect(p.purpose.trim().length).toBeGreaterThan(0);
      expect(p.data.trim().length).toBeGreaterThan(0);
      expect(p.hosts.length).toBeGreaterThan(0);
    }
  });

  test('the free-tier hosts are the services docs/DEPLOY-FREE.md sets up, each with its data and location', () => {
    // Steps read "### 1. Database: Supabase" ... "### 5. Jobs: cron-job.org".
    const doc = readFileSync(join(ROOT, 'docs', 'DEPLOY-FREE.md'), 'utf8');
    const steps = [...doc.matchAll(/^### \d+\. [^:\n]+: (.+)$/gm)].map((m) => (m[1] as string).trim());
    expect(FREE_TIER_HOSTS.map((h) => h.name).sort()).toEqual([...steps].sort());
    for (const h of FREE_TIER_HOSTS) {
      expect(h.purpose.trim().length).toBeGreaterThan(0);
      expect(h.data.trim().length).toBeGreaterThan(0);
      expect(h.where.trim().length).toBeGreaterThan(0);
    }
    // The region render.yaml picks is the one the list states.
    const render = readFileSync(join(ROOT, 'render.yaml'), 'utf8');
    expect(render).toMatch(/region: singapore/);
    expect(FREE_TIER_HOSTS.find((h) => h.name === 'Render')?.where).toBe('Singapore');
  });

  test('each legal page exists and holds no unfilled placeholder', () => {
    const pending = readFileSync(join(WEB, 'components', 'LegalPending.tsx'), 'utf8');
    expect(pending).not.toContain('{{');
    for (const p of LEGAL_PAGES) {
      const file = join(WEB, 'app', p.path.slice(1), 'page.tsx');
      expect({ path: p.path, exists: existsSync(file) }).toEqual({ path: p.path, exists: true });
      const source = readFileSync(file, 'utf8');
      expect(source).not.toContain('{{');
      expect(source).toContain('index: false');
    }
  });
});
