/**
 * Serves the app's web export for the browser tests (playwright.config.ts).
 * Unknown paths get index.html, so expo-router resolves the route in the page.
 */
import { existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const DIST = process.env.MOBILE_DIST ?? 'dist/e2e';
const PORT = Number(process.env.MOBILE_PORT ?? 8081);
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

Bun.serve({
  port: PORT,
  fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    // normalize() drops "..", so a request can't leave the export folder.
    let file = join(DIST, normalize(path === '/' ? '/index.html' : path));
    if (!existsSync(file) || !statSync(file).isFile()) file = join(DIST, 'index.html');
    return new Response(Bun.file(file), { headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' } });
  },
});
console.log(`app web export at http://localhost:${PORT}`);
