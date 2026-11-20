'use server';

import { run, str } from '@/lib/actions';
import { api } from '@/lib/api';

// PRP-18: taking a partner offer's code. The claim is recorded so the brand's report counts what was given out.

export async function claimOfferAction(form: FormData) {
  await run('/offers', async () => (await api()).offers.claim(str(form, 'offerId')), { ok: 'Your code is ready' });
}
