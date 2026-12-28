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
 * 2. With `TRUST_PROXY=1` (production behind Caddy, and the website forwarding its visitors) it is the rightmost
 *    `X-Forwarded-For` entry: the one our own proxy wrote. Entries further left come from the client and are ignored,
 *    so a made-up header can't buy a fresh limit. With `TRUST_PROXY=first` it is the leftmost entry, for a platform
 *    whose edge writes the real client there (Render, docs/DEPLOY-FREE.md).
 * 3. Otherwise the header is ignored entirely and the connection's address is used, so on a directly exposed API
 *    nobody can claim to be someone else.
 */
export function clientAddress(c: Context): { address: string; source: AddressSource } {
  const secret = env.webForwardSecret;
  if (secret && secretMatches(c.req.header(WEB_FORWARD_HEADERS.secret), secret)) {
    const visitor = stripPort(c.req.header(WEB_FORWARD_HEADERS.visitor)?.trim() ?? '');
    if (isIP(visitor)) return { address: normalizeIp(visitor), source: 'website' };
  }
  const mode = env.trustProxyMode;
  if (mode !== 'off') {
    const entries = c.req.header('x-forwarded-for')?.split(',').map((s) => s.trim()).filter(Boolean) ?? [];
    const picked = mode === 'first' ? entries[0] : entries.at(-1);
    if (picked && isIP(stripPort(picked))) return { address: normalizeIp(stripPort(picked)), source: 'forwarded' };
  }
  const socket = socketAddress(c);
  return { address: socket ? normalizeIp(socket) : 'unknown', source: 'connection' };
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
