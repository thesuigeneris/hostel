'use server';

import { run, str } from '@/lib/actions';
import { api } from '@/lib/api';

// PRP-16: admins act on roommate reports. Hiding a profile takes it off everyone's list.

const back = '/admin/roommates';

export async function hideAction(form: FormData) {
  await run(back, async () => (await api()).admin.hideRoommate(str(form, 'reportId')), { ok: 'Profile hidden' });
}

export async function dismissAction(form: FormData) {
  await run(back, async () => (await api()).admin.dismissRoommateReport(str(form, 'reportId')), { ok: 'Report dismissed' });
}
