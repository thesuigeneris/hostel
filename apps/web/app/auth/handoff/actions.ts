'use server';

import { redirect } from 'next/navigation';
import { safePath, str } from '@/lib/actions';
import { startSession, visitorOnlyApi } from '@/lib/api';
import { errorText } from '@/lib/errors';

/**
 * Redeems the one-time code the app handed over. Only a POST from our own page does this, so a
 * link from another site cannot sign a visitor in as whoever minted the code.
 */
export async function continueSignIn(form: FormData) {
  const next = safePath(str(form, 'next'), '');
  let destination: string;
  try {
    // The visitor's own address, so one busy evening of hand-offs doesn't rate-limit everyone.
    const session = await (await visitorOnlyApi()).auth.redeemHandoff(str(form, 'code'));
    destination = await startSession(session, next);
  } catch (e) {
    const detail = errorText(e);
    if (detail) redirect(`/login?next=${encodeURIComponent(next)}&error=${encodeURIComponent(detail)}`);
    throw e;
  }
  redirect(destination);
}
