import type { Context } from 'hono';
import { isIP } from 'node:net';
import { safeEqual, sha256Hex } from './crypto';
import { env } from './env';

type BunServerLike = { requestIP?: (req: Request) => { address: string } | null };

/** The address of whoever opened the connection to this process (Bun passes its server as the fetch `env`). */
function socketAddress(c: Context): string | null {
  const e = c.env as (BunServerLike & { server?: BunServerLike }) | undefined;
  const server = e?.server ?? e;
  try {
    return server?.requestIP?.(c.req.raw)?.address ?? null;
  } catch {
    return null;
  }
}

/** Headers the website adds when it runs on another host and speaks for a visitor (`WEB_FORWARD_SECRET`). */
export const WEB_FORWARD_HEADERS = { secret: 'x-hostels-web-secret', visitor: 'x-hostels-visitor' } as const;

/** Where the address came from: the website speaking for a visitor, a trusted proxy's header, or the connection. */
export type AddressSource = 'website' | 'forwarded' | 'connection';

/** Constant time, whatever the lengths: both sides are hashed to the same size first. */
function secretMatches(given: string | undefined, secret: string): boolean {
  return !!given && safeEqual(sha256Hex(given), sha256Hex(secret));
}

/**
 * The client's address, for rate limits and view counting, and where it came from.
 *
 * 1. With `WEB_FORWARD_SECRET` set, a request that carries that secret comes from our website on another host, and the
 *    visitor address it names is used. Without the secret nobody can name an address this way.
 * 2. With `CLIENT_IP_HEADER` set, the header the platform in front of the API writes itself (and overwrites when a
 *    client sends it), such as `cf-connecting-ip`.
 * 3. With `TRUST_PROXY=<n>`, the n-th `X-Forwarded-For` entry from the right: the one the outermost of our n proxies
 *    wrote (n=1 behind Caddy). Every proxy appends, so the entries further left come from the client and are ignored,
 *    and a made-up header can't buy a fresh limit. A header with fewer than n entries didn't come the expected way and
 *    is ignored too. The leftmost entry is never believed: whenever an edge appends, the client wrote it.
 * 4. Otherwise the connection's address, so on a directly exposed API nobody can claim to be someone else.
 */
export function clientAddress(c: Context): { address: string; source: AddressSource } {
  const secret = env.webForwardSecret;
  if (secret && secretMatches(c.req.header(WEB_FORWARD_HEADERS.secret), secret)) {
    const visitor = stripPort(c.req.header(WEB_FORWARD_HEADERS.visitor)?.trim() ?? '');
    if (isIP(visitor)) return { address: normalizeIp(visitor), source: 'website' };
  }
  const named = env.clientIpHeader;
  if (named) {
    const value = stripPort(c.req.header(named)?.trim() ?? '');
    if (isIP(value)) return { address: normalizeIp(value), source: 'forwarded' };
  }
  const hops = env.trustedProxyHops;
  if (hops > 0) {
    const entries = forwardedFor(c);
    const picked = entries.length >= hops ? stripPort(entries[entries.length - hops]!) : '';
    if (isIP(picked)) return { address: normalizeIp(picked), source: 'forwarded' };
  }
  const socket = socketAddress(c);
  return { address: socket ? normalizeIp(socket) : 'unknown', source: 'connection' };
}

function forwardedFor(c: Context): string[] {
  return c.req.header('x-forwarded-for')?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
}

/** Headers that proxies use to name a client; the deploy check says which arrived, never what they claimed. */
const FORWARDING_HEADERS = ['x-forwarded-for', 'forwarded', 'x-real-ip', 'true-client-ip', 'cf-connecting-ip', 'fly-client-ip', 'x-client-ip'] as const;

/**
 * For the deploy check (`GET /client-address`): what the API resolved, which forwarding headers came in and how many
 * X-Forwarded-For entries, so the operator can tell an edge that replaces the header from one that appends to it and
 * set `TRUST_PROXY` to the right count. The header values are not echoed.
 */
export function clientAddressReport(c: Context) {
  const named = env.clientIpHeader;
  const names = new Set<string>(FORWARDING_HEADERS);
  if (named) names.add(named);
  return {
    ...clientAddress(c),
    forwardedHeaders: [...names].filter((h) => c.req.header(h) !== undefined).sort(),
    forwardedForEntries: forwardedFor(c).length,
  };
}

export function clientIp(c: Context): string {
  return clientAddress(c).address;
}

function stripPort(value: string): string {
  // "203.0.113.5:443" or "[2001:db8::1]:443"
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(value);
  if (bracketed) return bracketed[1]!;
  return /^\d+\.\d+\.\d+\.\d+:\d+$/.test(value) ? value.split(':')[0]! : value;
}

/**
 * One key per client: IPv4 as is (IPv4-mapped IPv6 unwrapped), IPv6 cut to its /64, since one home or phone gets a
 * whole /64 and could otherwise rotate through addresses to dodge a limit.
 */
export function normalizeIp(address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return mapped[1]!;
  if (isIP(address) !== 6) return address;
  const [head, tail = ''] = address.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = address.includes('::') ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left;
  return `${full.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}
