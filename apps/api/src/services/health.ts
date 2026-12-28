import type { Health } from '@hostels/shared';
import { pingDb } from '../db';
import { otpMode } from '../lib/msg91';
import { isRazorpayConfigured, paymentsStatus } from '../lib/razorpay';

export const API_VERSION = '0.2.0';

/** Whether this instance can serve: the database answers. */
export async function readiness() {
  const up = await pingDb();
  return { ok: up, db: up ? ('up' as const) : ('down' as const) };
}

/** What this instance runs with, for the status page and deploy checks. */
export async function health(): Promise<Health> {
  // `off` is not dev mode: a production standard instance without keys refuses simulated payments and the fixed code,
  // so neither may be reported as available (people log in with a password; nothing can be paid until keys are set).
  const payments = paymentsStatus();
  const razorpay = isRazorpayConfigured() ? 'live' : payments === 'off' ? 'off' : 'stub';
  const msg91 = otpMode();
  const db = (await pingDb()) ? 'up' : 'down';
  return {
    ok: db === 'up',
    service: 'hostels-api',
    version: API_VERSION,
    db,
    razorpay,
    payments,
    msg91,
    devMode: razorpay === 'stub' || msg91 === 'stub',
  };
}
