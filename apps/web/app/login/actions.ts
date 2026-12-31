'use server';

import { ApiError } from '@hostels/shared';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { safePath, str } from '@/lib/actions';
import { api, SESSION_COOKIE, startSession, visitorOnlyApi } from '@/lib/api';
import { errorText, UNREACHABLE } from '@/lib/errors';

function back(params: Record<string, string | undefined>) {
  const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1]));
  return `/login?${q.toString()}`;
}

export async function requestOtpAction(form: FormData) {
  const phone = str(form, 'phone');
  const next = safePath(str(form, 'next'), '');
  const role = str(form, 'role') === 'owner' ? 'owner' : undefined;
  try {
    const res = await (await visitorOnlyApi()).auth.requestOtp({ phone });
    redirect(back({ step: 'otp', phone, next, role, dev: res.devOtp }));
  } catch (e) {
    if (e instanceof ApiError) redirect(back({ phone, next, role, error: e.issues?.[0]?.message ?? e.message }));
    if (e instanceof TypeError) redirect(back({ phone, next, role, error: UNREACHABLE }));
    throw e;
  }
}

/** Passwords are used exactly as typed: never trimmed (OWASP: no silent changes). */
function rawPassword(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === 'string' ? v : '';
}

/** The first field problem or the API's message; a network failure in plain words; null for real bugs. */
function apiMessage(e: unknown) {
  return e instanceof ApiError ? (e.issues?.[0]?.message ?? e.message) : errorText(e);
}

export async function verifyOtpAction(form: FormData) {
  const phone = str(form, 'phone');
  const next = safePath(str(form, 'next'), '');
  const role = str(form, 'role') === 'owner' ? 'owner' : undefined;
  let destination = '/';
  try {
    const session = await (await visitorOnlyApi()).auth.verifyOtp({ phone, otp: str(form, 'otp'), role, name: str(form, 'name') || undefined });
    destination = await startSession(session, next);
  } catch (e) {
    const error = apiMessage(e);
    if (error) redirect(back({ step: 'otp', phone, next, role, error }));
    throw e;
  }
  redirect(destination);
}

export async function passwordLoginAction(form: FormData) {
  const phone = str(form, 'phone');
  const next = safePath(str(form, 'next'), '');
  let destination = '/';
  try {
    const session = await (await visitorOnlyApi()).auth.login({ phone, password: rawPassword(form, 'password') });
    destination = await startSession(session, next);
  } catch (e) {
    const error = apiMessage(e);
    if (error) redirect(back({ view: 'password', phone, next, error }));
    throw e;
  }
  redirect(destination);
}

export async function registerAction(form: FormData) {
  const phone = str(form, 'phone');
  const name = str(form, 'name');
  const next = safePath(str(form, 'next'), '');
  const role = str(form, 'role') === 'owner' ? 'owner' : undefined;
  let destination = '/';
  try {
    const session = await (await visitorOnlyApi()).auth.register({ phone, name, role, password: rawPassword(form, 'password') });
    destination = await startSession(session, next);
  } catch (e) {
    const error = apiMessage(e);
    if (error) redirect(back({ view: 'signup', phone, name, next, role, error }));
    throw e;
  }
  redirect(destination);
}

export async function demoLoginAction(form: FormData) {
  const next = safePath(str(form, 'next'), '');
  let destination = '/';
  try {
    const session = await (await visitorOnlyApi()).auth.demo(str(form, 'demoPhone'));
    destination = await startSession(session, next);
  } catch (e) {
    const error = apiMessage(e);
    if (error) redirect(back({ next, error }));
    throw e;
  }
  redirect(destination);
}

export async function logoutAction() {
  const jar = await cookies();
  if (jar.get(SESSION_COOKIE)) {
    await (await api()).auth.logout().catch(() => undefined);
    jar.delete(SESSION_COOKIE);
  }
  redirect('/');
}

/** Deletes the session cookie only when the API refuses it, so later pages stop sending a session that has ended. */
export async function forgetRefusedSessionAction() {
  const jar = await cookies();
  if (!jar.get(SESSION_COOKIE)) return;
  try {
    await (await api()).me.get();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) jar.delete(SESSION_COOKIE);
  }
}
