/**
 * Who the website is speaking for when it calls the API. The API counts its limits per address for people who are
 * signed out, so every call this server makes for a visitor names that visitor; otherwise all visitors would share the
 * limits of this one server.
 *
 * Two layouts (docs/DEPLOY.md, docs/DEPLOY-FREE.md):
 * - Same machine as the API (Docker, behind Caddy): the visitor is the last X-Forwarded-For entry, which Caddy writes
 *   (Next.js fills it with the connection's address when nothing is in front). Sent on as X-Forwarded-For, which the
 *   API believes with TRUST_PROXY=1.
 * - Another host (a free website host in front of a free API host): the host's own client header names the visitor
 *   (`VISITOR_ADDRESS_HEADER`, for example `x-nf-client-connection-ip` on Netlify), and the website sends it with the
 *   shared `WEB_FORWARD_SECRET`, because the API's platform edge would otherwise record this server as the client.
 */

/** Must match the API's `WEB_FORWARD_HEADERS` (apps/api/src/lib/client-ip.ts). */
export const WEB_FORWARD_HEADERS = { secret: 'x-hostels-web-secret', visitor: 'x-hostels-visitor' } as const;

type Settings = { visitorHeader?: string; forwardSecret?: string };

const settingsFromEnv = (): Settings => ({
  visitorHeader: process.env.VISITOR_ADDRESS_HEADER?.trim().toLowerCase() || undefined,
  forwardSecret: process.env.WEB_FORWARD_SECRET?.trim() || undefined,
});

/** The visitor's address from the request that reached this server, or null when there is none to name. */
export function pickVisitorAddress(incoming: Headers, settings: Settings = settingsFromEnv()): string | null {
  if (settings.visitorHeader) {
    // A host's own client header holds one address. Should it ever hold a list, the last entry is the one the host
    // wrote; anything before it could have come from the visitor.
    return incoming.get(settings.visitorHeader)?.split(',').map((s) => s.trim()).filter(Boolean).pop() ?? null;
  }
  return incoming.get('x-forwarded-for')?.split(',').map((s) => s.trim()).filter(Boolean).pop() ?? null;
}

/** The headers of an API call made for this visitor. The secret goes only to the API, never to a browser. */
export function visitorHeaders(init: HeadersInit | undefined, address: string | null, settings: Settings = settingsFromEnv()): Headers {
  const h = new Headers(init);
  if (!address) return h;
  h.set('X-Forwarded-For', address);
  if (settings.forwardSecret) {
    h.set(WEB_FORWARD_HEADERS.secret, settings.forwardSecret);
    h.set(WEB_FORWARD_HEADERS.visitor, address);
  }
  return h;
}
