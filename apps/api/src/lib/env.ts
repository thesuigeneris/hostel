import { phoneSchema } from '@hostels/shared';

/** Development fallbacks. They are public, so a production instance refuses to start with any of them. */
export const DEV_SECRETS = {
  OTP_PEPPER: 'dev-otp-pepper',
  UPLOAD_SIGNING_SECRET: 'dev-upload-signing-secret',
} as const;

/** Runtime configuration. Read lazily so tests can set variables before use. */
export const env = {
  get databaseUrl() {
    return process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/hostels';
  },
  get port() {
    return Number(process.env.PORT ?? 4000);
  },
  get isProduction() {
    return process.env.NODE_ENV === 'production';
  },
  /**
   * `standard` serves real users. `demo` is a public demo instance: only seeded demo accounts can sign in,
   * nobody can sign up, no SMS is sent and payments are always simulated.
   */
  get appMode(): 'standard' | 'demo' {
    return process.env.APP_MODE === 'demo' ? 'demo' : 'standard';
  },
  /** Demo accounts may sign in on demo instances and in development, never on a production standard instance. */
  get demoLoginEnabled() {
    if (this.appMode === 'demo') return true;
    return !this.isProduction && process.env.DEMO_LOGIN !== 'off';
  },
  get adminPhones(): string[] {
    // Normalised like every phone people sign in with, so "+91 98765 43210" matches 9876543210.
    return (process.env.ADMIN_PHONES ?? '')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => {
        const parsed = phoneSchema.safeParse(p);
        return parsed.success ? parsed.data : p;
      });
  },
  /** Secret mixed into OTP hashes so a leaked table cannot be brute-forced offline. */
  get otpPepper() {
    return process.env.OTP_PEPPER ?? DEV_SECRETS.OTP_PEPPER;
  },
  /**
   * Signs upload receipts and private photo links. Kept apart from the OTP pepper so rotating one never
   * breaks or weakens the other.
   */
  get uploadSigningSecret() {
    return process.env.UPLOAD_SIGNING_SECRET ?? DEV_SECRETS.UPLOAD_SIGNING_SECRET;
  },
  get corsOrigins(): string[] {
    return (process.env.CORS_ORIGINS ?? 'http://localhost:3000,http://localhost:8081')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);
  },
  get publicUrl() {
    return process.env.API_PUBLIC_URL ?? `http://localhost:${this.port}`;
  },
  get webUrl() {
    return process.env.WEB_URL ?? 'http://localhost:3000';
  },
  /**
   * How many proxies of our own, each appending to X-Forwarded-For, stand between the client and the API
   * (`TRUST_PROXY=<n>`, 1 to 9; 1 behind Caddy). The client is then the n-th entry from the right: entries further left
   * were written by the client and are never believed. 0, unset or anything else (the old `first` included, which the
   * production check refuses): the header is ignored and the connection's address is used.
   */
  get trustedProxyHops(): number {
    const v = process.env.TRUST_PROXY?.trim() ?? '';
    return /^[0-9]$/.test(v) ? Number(v) : 0;
  },
  /**
   * A header that the platform in front of the API writes itself, replacing whatever the client sent
   * (`CLIENT_IP_HEADER`, for example `cf-connecting-ip` behind Cloudflare). Believed before X-Forwarded-For. A header
   * that carries a list the client can add to (X-Forwarded-For, Forwarded) is never accepted here.
   */
  get clientIpHeader(): string | null {
    const v = process.env.CLIENT_IP_HEADER?.trim().toLowerCase() ?? '';
    return clientIpHeaderAllowed(v) ? v : null;
  },
  /**
   * Shared with the website when it runs on another host (docs/DEPLOY-FREE.md). A request carrying it is the website
   * speaking for a visitor, so the visitor address it names is believed. Unset: no request is believed this way.
   */
  get webForwardSecret(): string | null {
    return process.env.WEB_FORWARD_SECRET?.trim() || null;
  },
  /** Lets an outside scheduler run the background jobs (`POST /internal/jobs/run`). Unset: that route refuses. */
  get jobsTriggerSecret(): string | null {
    return process.env.JOBS_TRIGGER_SECRET?.trim() || null;
  },
  /** Multiplies every rate limit (see lib/rate-limit.ts). Tests raise it; production leaves it at 1. */
  get rateLimitFactor() {
    const f = Number(process.env.RATE_LIMIT_FACTOR ?? 1);
    return Number.isFinite(f) && f > 0 ? f : 1;
  },
  /** Per-rule overrides, `rule=requests/seconds,...`. */
  get rateLimitOverrides() {
    return process.env.RATE_LIMITS;
  },
};

/** Header names a client can append to, so never a source of the client's address on their own. */
export const LIST_HEADERS = ['x-forwarded-for', 'forwarded'] as const;
/** The website's own headers to the API: believed only with WEB_FORWARD_SECRET, so never as CLIENT_IP_HEADER. */
const WEBSITE_HEADERS = ['x-hostels-visitor', 'x-hostels-web-secret'] as const;

/** A plain header name (RFC 9110 token) that is not one of the list headers. */
export function clientIpHeaderAllowed(name: string): boolean {
  return /^[a-z0-9!#$%&'*+.^_`|~-]+$/.test(name) && !([...LIST_HEADERS, ...WEBSITE_HEADERS] as readonly string[]).includes(name);
}
