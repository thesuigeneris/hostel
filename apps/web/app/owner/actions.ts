'use server';

import { revalidatePath } from 'next/cache';
import {
  ApiError,
  dateLabel,
  type GenderType,
  type HostelExpenseCategory,
  type HostelInput,
  type HostelTeamRole,
  istDate,
  type OwnerPlanTier,
  remindAllText,
  type RentMethod,
  type SharingType,
  VISIT_OUTCOME_LABEL,
  type VisitOutcome,
  type VisitStatus,
} from '@hostels/shared';
import { num, optional, run, runKeeping, safePath, str, withParam } from '@/lib/actions';
import { api } from '@/lib/api';
import { uploadPhoto } from '@/lib/upload';

const back = (form: FormData, fallback = '/owner') => safePath(str(form, '_back'), fallback);
const lines = (v: string) => v.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);

function hostelInput(form: FormData): HostelInput {
  return {
    name: str(form, 'name'),
    description: str(form, 'description'),
    area: str(form, 'area'),
    address: str(form, 'address'),
    lat: num(form, 'lat'),
    lng: num(form, 'lng'),
    genderType: str(form, 'genderType') as GenderType,
    amenities: [...form.getAll('amenities').map(String), ...lines(str(form, 'moreAmenities'))],
    rules: lines(str(form, 'rules')),
    contactPhone: str(form, 'contactPhone'),
    whatsappPhone: optional(form, 'whatsappPhone') ?? null,
    foodAvailable: form.get('foodAvailable') === 'on',
  };
}

/** What the listing form shows after a refused save: the reason, and what the owner sent, so no edit is lost. */
export type HostelFormState = { error: string; values: HostelInput } | null;

export async function createHostelAction(_prev: HostelFormState, form: FormData): Promise<HostelFormState> {
  const values = hostelInput(form);
  const failed = await runKeeping('/owner/hostels/new', async () => (await api()).owner.create(values), {
    to: (h) => `/owner/hostels/${h.id}/rooms?ok=${encodeURIComponent('Listing created. Add your rooms next.')}`,
  });
  return { ...failed, values };
}

export async function updateHostelAction(_prev: HostelFormState, form: FormData): Promise<HostelFormState> {
  const id = str(form, 'hostelId');
  const values = hostelInput(form);
  const failed = await runKeeping(`/owner/hostels/${id}`, async () => (await api()).owner.update(id, values), { ok: 'Saved' });
  return { ...failed, values };
}

export async function submitHostelAction(form: FormData) {
  const id = str(form, 'hostelId');
  await run(`/owner/hostels/${id}`, async () => (await api()).owner.submit(id), { ok: 'Sent for review. We usually approve within a day.' });
}

export async function uploadPhotoAction(form: FormData) {
  const id = str(form, 'hostelId');
  await run(`/owner/hostels/${id}`, async () => {
    const client = await api();
    const photo = await uploadPhoto(client, form, 'listing');
    if (!photo) throw new ApiError(400, 'validation', 'Choose a photo first');
    return client.owner.addPhoto(id, photo);
  }, { ok: 'Photo added' });
}

export async function deletePhotoAction(form: FormData) {
  const id = str(form, 'hostelId');
  await run(`/owner/hostels/${id}`, async () => (await api()).owner.deletePhoto(id, str(form, 'photoId')));
}

export async function coverPhotoAction(form: FormData) {
  const id = str(form, 'hostelId');
  const order = str(form, 'order').split(',');
  const first = str(form, 'photoId');
  await run(`/owner/hostels/${id}`, async () => (await api()).owner.reorderPhotos(id, [first, ...order.filter((p) => p !== first)]), { ok: 'Cover photo set' });
}

export async function addRoomAction(form: FormData) {
  const id = str(form, 'hostelId');
  await run(`/owner/hostels/${id}/rooms`, async () => (await api()).owner.addRoom(id, {
    sharing: str(form, 'sharing') as SharingType,
    monthlyRent: num(form, 'monthlyRent'),
    advanceAmount: num(form, 'advanceAmount'),
    totalBeds: num(form, 'totalBeds'),
    bedsAvailable: num(form, 'bedsAvailable'),
  }), { ok: 'Room added' });
}

export async function updateRoomAction(form: FormData) {
  await run(back(form), async () => (await api()).owner.updateRoom(str(form, 'roomId'), {
    monthlyRent: num(form, 'monthlyRent'),
    advanceAmount: num(form, 'advanceAmount'),
    totalBeds: num(form, 'totalBeds'),
    bedsAvailable: num(form, 'bedsAvailable'),
    totalBedsWas: num(form, 'totalBedsWas'),
    bedsAvailableWas: num(form, 'bedsAvailableWas'),
    saveId: str(form, 'saveId') || undefined,
  }), { ok: 'Room updated' });
}

export async function deleteRoomAction(form: FormData) {
  await run(back(form), async () => (await api()).owner.deleteRoom(str(form, 'roomId')), { ok: 'Room removed' });
}

export async function saveMenuAction(form: FormData) {
  const id = str(form, 'hostelId');
  const week = str(form, 'weekStart');
  const items = form.getAll('slot').map(String).flatMap((slot) => {
    const [date, meal] = slot.split('|') as [string, 'breakfast' | 'lunch' | 'dinner'];
    const vegDish = str(form, `veg:${slot}`);
    if (!vegDish) return [];
    return [{ date, meal, vegDish, nonVegDish: str(form, `nonveg:${slot}`) || null, foodPartnerId: str(form, `partner:${slot}`) || null }];
  });
  await run(`/owner/hostels/${id}/menu?week=${week}`, async () => (await api()).owner.saveMenu(id, week, { theme: str(form, 'theme'), items }), { ok: 'Menu saved' });
}

export async function copyMenuAction(form: FormData) {
  const id = str(form, 'hostelId');
  const week = str(form, 'weekStart');
  await run(`/owner/hostels/${id}/menu?week=${week}`, async () => (await api()).owner.copyLastWeek(id, week), { ok: "Copied last week's menu" });
}

export async function addResidentAction(form: FormData) {
  const id = str(form, 'hostelId');
  await run(`/owner/hostels/${id}/residents`, async () => (await api()).owner.addResident(id, {
    phone: str(form, 'phone'),
    name: str(form, 'name'),
    roomTypeId: optional(form, 'roomTypeId') ?? null,
    monthlyRent: num(form, 'monthlyRent'),
    startDate: str(form, 'startDate'),
  }), { ok: 'Resident added. They get an invite when they log in with this number.' });
}

export async function endResidentAction(form: FormData) {
  const id = str(form, 'hostelId');
  const endDate = str(form, 'endDate');
  const invited = str(form, 'status') === 'invited';
  await run(`/owner/hostels/${id}/residents`, async () => (await api()).owner.endResident(id, str(form, 'residencyId'), endDate), {
    ok: invited
      ? 'Invite withdrawn'
      : endDate > istDate()
        ? `Leaving on ${dateLabel(endDate)}. They keep access until then.`
        : 'Marked as moved out',
  });
}

export async function recordRentAction(form: FormData) {
  const id = str(form, 'hostelId');
  const month = str(form, 'month');
  await run(`/owner/hostels/${id}/rent?month=${month}`, async () => (await api()).owner.recordRent(id, str(form, 'residencyId'), {
    month,
    amountPaid: num(form, 'amountPaid'),
    paidOn: optional(form, 'paidOn') ?? null,
    method: (optional(form, 'method') as RentMethod | undefined) ?? null,
    note: str(form, 'note'),
  }), { ok: 'Rent recorded' });
}

/** A private invite link (PRP-24): the page shows it once, ready to send. */
export async function shareStayInviteAction(form: FormData) {
  const id = str(form, 'hostelId');
  const rid = str(form, 'residencyId');
  await run(`/owner/hostels/${id}/residents`, async () => (await api()).owner.stayInviteLink(id, rid), {
    to: (l) => `/owner/hostels/${id}/residents?for=${encodeURIComponent(rid)}&link=${encodeURIComponent(l.url)}`,
  });
}

export async function shareTeamInviteAction(form: FormData) {
  const id = str(form, 'hostelId');
  const mid = str(form, 'memberId');
  await run(`/owner/hostels/${id}/team`, async () => (await api()).owner.teamInviteLink(id, mid), {
    to: (l) => `/owner/hostels/${id}/team?for=${encodeURIComponent(mid)}&link=${encodeURIComponent(l.url)}`,
  });
}

/** The hostel's team (PRP-23): add, change role, remove. */
export async function addTeamMemberAction(form: FormData) {
  const id = str(form, 'hostelId');
  await run(`/owner/hostels/${id}/team`, async () => (await api()).owner.addTeamMember(id, { phone: str(form, 'phone'), name: str(form, 'name'), role: str(form, 'role') as HostelTeamRole }), {
    ok: 'Added to the team. They sign in with this number.',
  });
}

export async function setTeamRoleAction(form: FormData) {
  const id = str(form, 'hostelId');
  await run(`/owner/hostels/${id}/team`, async () => (await api()).owner.setTeamRole(id, str(form, 'memberId'), str(form, 'role') as HostelTeamRole), { ok: 'Role changed' });
}

export async function removeTeamMemberAction(form: FormData) {
  const id = str(form, 'hostelId');
  await run(`/owner/hostels/${id}/team`, async () => (await api()).owner.removeTeamMember(id, str(form, 'memberId')), { ok: 'Removed from the team' });
}

/** A manager or warden leaves a hostel's team themselves; the account page carries the result, as the owner area may close to them. */
export async function leaveTeamAction(form: FormData) {
  await run('/account', async () => (await api()).me.leaveTeam(str(form, 'memberId')), {
    to: (r) => withParam('/account', 'ok', `You left the team at ${r.hostelName}.`),
  });
}

/** In-app rent reminder for one resident (PRP-22). */
export async function remindRentAction(form: FormData) {
  const id = str(form, 'hostelId');
  const month = str(form, 'month');
  await run(`/owner/hostels/${id}/rent?month=${month}`, async () => (await api()).owner.remindRent(id, str(form, 'residencyId'), { month, message: str(form, 'message') }), {
    ok: 'Reminder sent in the app',
  });
}

/** In-app rent reminder for every unpaid resident; the result says how many it reached. */
export async function remindAllRentAction(form: FormData) {
  const id = str(form, 'hostelId');
  const month = str(form, 'month');
  const back = `/owner/hostels/${id}/rent?month=${month}`;
  await run(back, async () => (await api()).owner.remindAllRent(id, { month, message: str(form, 'message') }), { to: (r) => withParam(back, 'ok', remindAllText(r)) });
}

export async function replyReviewAction(form: FormData) {
  const editing = str(form, 'mode') === 'edit';
  await run(
    back(form),
    async () => {
      const client = await api();
      const review = editing ? await client.owner.editReply(str(form, 'reviewId'), str(form, 'reply')) : await client.owner.reply(str(form, 'reviewId'), str(form, 'reply'));
      // Replies show on the public listing, which caches reviews briefly.
      revalidatePath('/hostels/[slug]', 'page');
      return review;
    },
    { ok: editing ? 'Reply updated. It now shows as edited.' : 'Reply posted' },
  );
}

export async function changePlanAction(form: FormData) {
  const id = str(form, 'hostelId');
  const plan = str(form, 'plan') as OwnerPlanTier;
  await run(`/owner/hostels/${id}/plan`, async () => (await api()).owner.changePlan(id, plan), {
    ok: plan === 'partner' ? 'Partner application sent. Our team will call you to schedule a visit.' : 'Plan updated',
  });
}

export async function setVisitAction(form: FormData) {
  const status = str(form, 'status') as VisitStatus;
  const outcome = optional(form, 'outcome') as VisitOutcome | undefined;
  await run(back(form, '/owner/visits'), async () => (await api()).owner.setVisit(str(form, 'visitId'), status, outcome), {
    ok: status === 'contacted' ? 'Marked as contacted' : outcome ? `Closed: ${VISIT_OUTCOME_LABEL[outcome].toLowerCase()}` : 'Request closed',
  });
}

/** Records an expense (PRP-21); back to the same month. */
export async function addExpenseAction(form: FormData) {
  const hostelId = str(form, 'hostelId');
  const input = { spentOn: str(form, 'spentOn'), category: str(form, 'category') as HostelExpenseCategory, amount: num(form, 'amount'), note: str(form, 'note') };
  await run(back(form, `/owner/hostels/${hostelId}/money`), async () => (await api()).owner.addExpense(hostelId, input), { ok: 'Expense added' });
}

export async function deleteExpenseAction(form: FormData) {
  const hostelId = str(form, 'hostelId');
  await run(back(form, `/owner/hostels/${hostelId}/money`), async () => (await api()).owner.deleteExpense(hostelId, str(form, 'expenseId')), { ok: 'Expense deleted' });
}

export async function endUnpaidPlanAction(form: FormData) {
  const hostelId = str(form, 'hostelId');
  await run(back(form, `/owner/hostels/${hostelId}/kitchen`), async () => (await api()).owner.endUnpaidPlan(hostelId, str(form, 'subscriptionId')), {
    ok: 'Plan ended for unpaid bills. The resident sees the last day and what is owed.',
  });
}

/** Records or corrects a resident's deposit (PRP-20). */
export async function recordDepositAction(form: FormData) {
  const hostelId = str(form, 'hostelId');
  const input = { amount: num(form, 'amount'), receivedOn: str(form, 'receivedOn'), method: str(form, 'method') as RentMethod, note: str(form, 'note') };
  await run(`/owner/hostels/${hostelId}/residents`, async () => (await api()).owner.recordDeposit(hostelId, str(form, 'residencyId'), input), { ok: 'Deposit saved' });
}

/** Records the refund with up to three deductions; rows left blank are ignored. Final once saved. */
export async function refundDepositAction(form: FormData) {
  const hostelId = str(form, 'hostelId');
  const deductions = [0, 1, 2]
    .map((i) => ({ reason: str(form, `reason${i}`), amount: num(form, `amount${i}`) }))
    .filter((d) => d.reason || d.amount);
  const input = { deductions, refundedOn: str(form, 'refundedOn'), method: str(form, 'method') as RentMethod };
  await run(`/owner/hostels/${hostelId}/residents`, async () => (await api()).owner.refundDeposit(hostelId, str(form, 'residencyId'), input), {
    ok: 'Refund recorded',
  });
}

/** The owner's note and call-back date on an enquiry (PRP-19); an empty date clears the call-back. */
export async function visitFollowUpAction(form: FormData) {
  const followUpOn = optional(form, 'followUpOn') ?? null;
  await run(back(form, '/owner/visits'), async () => (await api()).owner.setVisitFollowUp(str(form, 'visitId'), { note: str(form, 'note'), followUpOn }), {
    ok: followUpOn ? `Saved. Call back on ${dateLabel(followUpOn)}.` : 'Note saved',
  });
}
