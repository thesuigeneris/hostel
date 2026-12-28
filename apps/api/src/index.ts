import { createApp } from './app';
import { assertProductionConfig } from './lib/config-check';
import { env } from './lib/env';
import { otpMode } from './lib/msg91';
import { paymentsStatus } from './lib/razorpay';
import { startScheduler } from './services/jobs';

// Before anything listens or the scheduler runs: a production instance on public fallback secrets could have its
// private photo links and upload receipts forged.
assertProductionConfig();

const app = createApp();

console.log(`hostels-api listening on http://localhost:${env.port}`);
const PAYMENTS_LOG = {
  razorpay_live: 'razorpay_live (real money)',
  razorpay_test: 'razorpay_test (no real money moves)',
  simulated: 'simulated (no real money moves)',
  off: 'off (no Razorpay keys: nothing can be paid, and simulated payments are refused in production)',
} as const;
console.log(`  payments: ${PAYMENTS_LOG[paymentsStatus()]}`);
const OTP_LOG = { live: 'live (real texts)', stub: 'stub (OTP is 123456)', off: 'off (phone + password login only)' } as const;
console.log(`  msg91:    ${OTP_LOG[otpMode()]}`);
const CLIENTS_LOG = {
  last: 'last X-Forwarded-For entry (TRUST_PROXY=1, behind our proxy)',
  first: 'first X-Forwarded-For entry (TRUST_PROXY=first, behind a platform edge)',
  off: 'connection address (X-Forwarded-For ignored)',
} as const;
console.log(`  clients:  ${CLIENTS_LOG[env.trustProxyMode]}${env.webForwardSecret ? '; the website names its visitors (WEB_FORWARD_SECRET)' : ''}`);
console.log(`  jobs:     ${process.env.JOBS === 'off' ? 'timer off' : 'every 15 minutes while running'}${env.jobsTriggerSecret ? '; outside trigger on (POST /internal/jobs/run)' : ''}`);

if (process.env.JOBS !== 'off') startScheduler();

export default { port: env.port, fetch: app.fetch };
