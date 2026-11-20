'use server';

import type { PersonGender, RoommateProfileInput } from '@hostels/shared';
import { num, run, str } from '@/lib/actions';
import { api } from '@/lib/api';

// PRP-16: finding a roommate. Each action posts back to /roommates with `?ok=` or `?error=`.

const back = '/roommates';

export async function saveProfileAction(form: FormData) {
  const input: RoommateProfileInput = {
    gender: str(form, 'gender') as PersonGender,
    sameGenderOnly: form.get('sameGenderOnly') === 'on',
    areas: form.getAll('areas').map(String),
    budget: num(form, 'budget'),
    moveIn: str(form, 'moveIn'),
    food: str(form, 'food') as RoommateProfileInput['food'],
    smoking: str(form, 'smoking') as RoommateProfileInput['smoking'],
    sleep: str(form, 'sleep') as RoommateProfileInput['sleep'],
    occupation: str(form, 'occupation') as RoommateProfileInput['occupation'],
    languages: str(form, 'languages')
      .split(',')
      .map((l) => l.trim())
      .filter(Boolean),
    note: str(form, 'note'),
  };
  await run(back, async () => (await api()).roommates.save(input), { ok: 'Profile saved' });
}

export async function pauseAction(form: FormData) {
  const paused = str(form, 'paused') === 'true';
  await run(back, async () => (await api()).roommates.pause(paused), { ok: paused ? 'Profile paused: nobody sees it' : 'Profile shown again' });
}

export async function removeProfileAction() {
  await run(back, async () => (await api()).roommates.remove(), { ok: 'Profile deleted' });
}

export async function askAction(form: FormData) {
  await run(back, async () => (await api()).roommates.ask(str(form, 'profileId'), str(form, 'note')), { ok: 'Request sent' });
}

export async function answerAction(form: FormData) {
  const accept = str(form, 'answer') === 'accept';
  const id = str(form, 'requestId');
  await run(back, async () => (accept ? (await api()).roommates.accept(id) : (await api()).roommates.decline(id)), {
    ok: accept ? 'Connected. You can now call each other.' : 'Declined',
  });
}

export async function blockAction(form: FormData) {
  await run(back, async () => (await api()).roommates.block(str(form, 'profileId')), { ok: 'Blocked. You won’t see each other again.' });
}

export async function reportAction(form: FormData) {
  await run(back, async () => (await api()).roommates.report(str(form, 'profileId'), str(form, 'reason')), { ok: 'Reported. Our team will look at it.' });
}
