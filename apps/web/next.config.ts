import path from 'node:path';
import type { NextConfig } from 'next';

// A production build refuses settings that still hold a launch template's marker (deploy/free-tier/web.env.example), so
// a site built from a half-filled copy never goes live pointing at replace-me addresses. Development is not checked.
const WEB_SETTINGS = ['API_URL', 'API_PUBLIC_URL', 'NEXT_PUBLIC_SITE_URL', 'WEB_FORWARD_SECRET', 'VISITOR_ADDRESS_HEADER', 'NEXT_PUBLIC_MAP_TILE_URL'];
if (process.env.NODE_ENV === 'production') {
  const unfilled = WEB_SETTINGS.filter((name) => /replace[_-]me/i.test(process.env[name] ?? ''));
  if (unfilled.length) {
    throw new Error(`The website will not build: ${unfilled.join(', ')} ${unfilled.length === 1 ? 'still holds' : 'still hold'} the template's REPLACE_ME value. See docs/LAUNCH-SETTINGS.md.`);
  }
}

// The API's origin, for the images the Content Security Policy allows (lib/csp.ts). Read when the site is built and
// compiled into the middleware, so changing API_PUBLIC_URL needs a rebuild, as before.
const api = new URL(process.env.API_PUBLIC_URL ?? process.env.API_URL ?? 'http://localhost:4000').origin;

// The Docker image (deploy/web.Dockerfile) sets NEXT_OUTPUT=standalone: a self-contained server with only the files it
// traces. Tracing starts at the repository root so the shared workspace package is included. Local runs and the
// browser tests keep `next start`.
const standalone = process.env.NEXT_OUTPUT === 'standalone';

// A site served over https tells browsers to keep to https (the API already sends this header). Read at build time;
// a local http build leaves it out, so a laptop isn't pinned to https for localhost.
const httpsSite = (process.env.NEXT_PUBLIC_SITE_URL ?? '').startsWith('https://');

const config: NextConfig = {
  env: { CSP_API_ORIGIN: api },
  ...(standalone ? { output: 'standalone' as const, outputFileTracingRoot: path.resolve(process.cwd(), '../..') } : {}),
  transpilePackages: ['@hostels/shared'],
  poweredByHeader: false,
  // Photo uploads pass through server actions on their way to the API.
  experimental: { serverActions: { bodySizeLimit: '6mb' } },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // The Content Security Policy is set per request by middleware.ts, with a fresh script nonce.
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
          ...(httpsSite ? [{ key: 'Strict-Transport-Security', value: 'max-age=15552000; includeSubDomains' }] : []),
        ],
      },
    ];
  },
};

export default config;
