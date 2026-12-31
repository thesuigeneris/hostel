'use server';

import { run, str } from '@/lib/actions';
import { api } from '@/lib/api';

/** Claims an owner's invite link (PRP-24): a stay then waits for "Accept"; a team place opens the owner area. */
export async function claimInviteAction(form: FormData) {
  const token = str(form, 'token');
  await run(`/join/${encodeURIComponent(token)}`, async () => (await api()).me.claimInvite(token), {
    to: (c) => (c.kind === 'stay' ? `/stay?ok=${encodeURIComponent('Invite claimed. Accept it below to join your hostel.')}` : '/owner'),
  });
}
