import type { Health } from '@hostels/shared';
import { pingDb } from '../db';
import { otpMode } from '../lib/msg91';
import { instancePaymentMode, isRazorpayConfigured } from '../lib/razorpay';

export const API_VERSION = '0.2.0';

/** What this instance runs with, for the status page and deploy checks. */
export async function health(): Promise<Health> {
  const razorpay = isRazorpayConfigured() ? 'live' : 'stub';
  // `off` (production without SMS) is not dev mode: people log in with a password and no fixed code works.
  const msg91 = otpMode();
  return {
    ok: true,
    service: 'hostels-api',
    version: API_VERSION,
    db: (await pingDb()) ? 'up' : 'down',
    razorpay,
    payments: instancePaymentMode(),
    msg91,
    devMode: razorpay === 'stub' || msg91 === 'stub',
  };
}
