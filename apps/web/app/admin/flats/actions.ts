'use server';

import { run, safePath, str } from '@/lib/actions';
import { api } from '@/lib/api';

// PRP-17: reviewers approve, reject or mark a visit; admins also act on reports.

const back = (form: FormData) => safePath(str(form, '_back'), '/admin/flats');

export async function approveFlatAction(form: FormData) {
  await run(back(form), async () => (await api()).admin.approveFlat(str(form, 'flatId')), { ok: 'Approved: it shows in search for 30 days' });
}

export async function rejectFlatAction(form: FormData) {
  await run(back(form), async () => (await api()).admin.rejectFlat(str(form, 'flatId'), str(form, 'reason')), { ok: 'Rejected. The lister sees why.' });
}

export async function visitedFlatAction(form: FormData) {
  await run(back(form), async () => (await api()).admin.flatVisited(str(form, 'flatId')), { ok: 'Marked as visited' });
}

export async function takeDownFlatAction(form: FormData) {
  await run(back(form), async () => (await api()).admin.takeDownFlat(str(form, 'reportId')), { ok: 'Taken down. The lister sees the report as the reason.' });
}

export async function dismissFlatReportAction(form: FormData) {
  await run(back(form), async () => (await api()).admin.dismissFlatReport(str(form, 'reportId')), { ok: 'Report dismissed' });
}
