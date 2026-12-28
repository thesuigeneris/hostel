/** Which ports the API and website use, and the addresses each is told, so all of them always agree. */

export const DEFAULT_API_PORT = 4000;
export const DEFAULT_WEB_PORT = 3000;

export type Ports = { apiPort: number; webPort: number };

function parsePort(value: string | undefined, name: string): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`${name}=${value} is not a port number (1 to 65535).`);
  return n;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** The port of a localhost address such as `http://localhost:3300`, or undefined for any other address. */
export function localPort(url: string | undefined): number | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (!LOCAL_HOSTS.has(u.hostname)) return undefined;
    return u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80;
  } catch {
    return undefined;
  }
}

/**
 * The shell's `PORT` and `WEB_PORT` come first, then what `apps/api/.env` says (`PORT`, and the port in a localhost
 * `WEB_URL`), then 4000 and 3000.
 */
export function resolvePorts(shell: Record<string, string | undefined>, apiFile: Record<string, string>): Ports {
  const apiPort = parsePort(shell.PORT, 'PORT') ?? parsePort(apiFile.PORT, 'PORT in apps/api/.env') ?? DEFAULT_API_PORT;
  const webPort = parsePort(shell.WEB_PORT, 'WEB_PORT') ?? localPort(apiFile.WEB_URL) ?? DEFAULT_WEB_PORT;
  if (apiPort === webPort) throw new Error(`The API and the website can't both use port ${apiPort}. Set PORT or WEB_PORT to another number.`);
  return { apiPort, webPort };
}

export type ChildEnvs = { api: Record<string, string>; web: Record<string, string> };

/**
 * Settings handed to the two servers on top of their own files (the shell's values win over a `.env` file in both
 * Bun and Next.js). Every address points at the chosen ports on this computer: the API builds photo links from
 * API_PUBLIC_URL, the website calls API_URL from its server, and CORS_ORIGINS keeps the owner's own extra origins.
 */
export function childEnvs(ports: Ports, databaseUrl: string, apiFile: Record<string, string>): ChildEnvs {
  const apiUrl = `http://localhost:${ports.apiPort}`;
  const webUrl = `http://localhost:${ports.webPort}`;
  const fileOrigins = (apiFile.CORS_ORIGINS ?? 'http://localhost:8081')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  // A localhost origin for the website on another port is a leftover of the default; the chosen one replaces it.
  const oldWeb = localPort(apiFile.WEB_URL);
  const kept = fileOrigins.filter((o) => !(oldWeb !== undefined && localPort(o) === oldWeb && oldWeb !== ports.webPort));
  const origins = [webUrl, ...kept.filter((o) => o !== webUrl)];
  return {
    api: {
      NODE_ENV: 'development',
      DATABASE_URL: databaseUrl,
      PORT: String(ports.apiPort),
      API_PUBLIC_URL: apiUrl,
      WEB_URL: webUrl,
      CORS_ORIGINS: origins.join(','),
    },
    web: {
      API_URL: apiUrl,
      API_PUBLIC_URL: apiUrl,
      NEXT_PUBLIC_SITE_URL: webUrl,
      NEXT_TELEMETRY_DISABLED: '1',
    },
  };
}

/** How to pick other ports, in the owner's own shell. */
export function otherPortHint(name: 'PORT' | 'WEB_PORT', suggestion: number, platform = process.platform): string {
  return platform === 'win32'
    ? `In PowerShell: $env:${name}="${suggestion}"; bun run start:demo`
    : `${name}=${suggestion} bun run start:demo`;
}
