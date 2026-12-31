import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { HTTPException } from 'hono/http-exception';
import { logger } from 'hono/logger';
import { loggable } from './lib/db-errors';
import { env } from './lib/env';
import { AppError } from './lib/errors';
import { redactRequestLine } from './lib/log-redact';
import { auditAdminActing } from './middleware/admin-audit';
import type { AppEnv } from './middleware/auth';
import { applyRateLimits } from './middleware/rate-limit';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { ownerRoutes } from './routes/owner';
import { paymentRoutes, webhookRoutes } from './routes/payments';
import { residentRoutes } from './routes/resident';
import { householdRoutes } from './routes/households';
import { offerRoutes } from './routes/offers';
import { roommateRoutes } from './routes/roommates';
import { flatRoutes } from './routes/flats';
import { internalRoutes } from './routes/internal';
import { uploadRoutes } from './routes/uploads';
import { publicRoutes } from './routes/public';
import { tenantRoutes } from './routes/tenant';

export function createApp(opts: { log?: boolean } = {}) {
  const app = new Hono<AppEnv>();

  // Invite link tokens and signed link signatures grant access, so the request log masks them.
  if (opts.log ?? true) app.use('*', logger((line) => console.log(redactRequestLine(line))));
  // Photos under /uploads are shown on the website and in the app, so they may be loaded cross-origin.
  app.use('*', secureHeaders({ crossOriginResourcePolicy: 'cross-origin' }));
  app.use('*', cors({ origin: env.corsOrigins, allowHeaders: ['Authorization', 'Content-Type'], credentials: true }));
  // Postgres text cannot hold a null character, so an address carrying one is refused before any lookup.
  app.use('*', async (c, next) => (c.req.url.includes('%00') ? c.json({ error: 'validation', message: 'The request address contains a null character' }, 400) : next()));
  app.use('*', async (c, next) => {
    // Uploads carry their own, larger limit.
    if (c.req.path === '/uploads') return next();
    return bodyLimit({ maxSize: 1024 * 1024, onError: (cx) => cx.json({ error: 'validation', message: 'Request body is too large' }, 413) })(c, next);
  });
  // Admins working in an owner's workspace are audited here, whichever route they used.
  app.use('*', auditAdminActing);
  // Request limits for sign-up, login, writes, uploads, search and views (middleware/rate-limit.ts).
  applyRateLimits(app);

  app.route('/', publicRoutes);
  app.route('/', authRoutes);
  app.route('/', tenantRoutes);
  app.route('/', ownerRoutes);
  app.route('/', adminRoutes);
  app.route('/', residentRoutes);
  app.route('/', householdRoutes);
  app.route('/', offerRoutes);
  app.route('/', roommateRoutes);
  app.route('/', flatRoutes);
  app.route('/', paymentRoutes);
  app.route('/', webhookRoutes);
  app.route('/', uploadRoutes);
  app.route('/', internalRoutes);

  app.notFound((c) => c.json({ error: 'not_found', message: 'Route not found' }, 404));
  app.onError((err, c) => {
    if (err instanceof AppError) return c.json(err.toBody(), err.status);
    if (err instanceof HTTPException) return c.json({ error: 'validation', message: err.message }, err.status);
    console.error(loggable(err));
    return c.json({ error: 'internal', message: 'Something went wrong' }, 500);
  });

  return app;
}
