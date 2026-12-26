import { dateLabel, istDate, moveDates } from '@hostels/shared';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { scheduleMoveAction } from '@/app/account/actions';
import { SubmitButton } from '@/components/SubmitButton';
import { Card, Empty, Field, Flash, LinkButton, PageHeader, Select } from '@/components/ui';
import { api, publicApi, requireUser, visitorApi } from '@/lib/api';
import { rupees, SHARING_LABEL } from '@/lib/format';

export const metadata: Metadata = { title: 'Move', robots: { index: false } };

type Props = { searchParams: Promise<{ to?: string; error?: string }> };

export default async function MovePage({ searchParams }: Props) {
  const q = await searchParams;
  await requireUser('/account/move');
  const mine = await (await api()).me.subscription();
  if (!mine || mine.subscription.status !== 'active') redirect('/account');
  const verified = await (await visitorApi(60)).hostels.search({ verified: 'true', limit: 50 });
  const slug = q.to ?? mine.hostel.slug;
  const dest = await publicApi(0).hostels.get(slug).catch(() => null);
  const rooms = (dest?.roomTypes ?? []).filter((r) => r.id !== mine.roomType.id && r.bedsAvailable > 0);
  const dates = moveDates(mine.subscription, mine.invoices, istDate());

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <PageHeader
        title="Move hostel or room"
        subtitle="Your bed at the new place is held as soon as you schedule. You move on the first day of a billing month, and that month’s bill uses the new rent. No fee."
      />
      <Flash error={q.error} />
      <Card>
        <form className="flex items-end gap-2">
          <div className="flex-1">
            <Field label="Where to">
              <Select name="to" defaultValue={slug}>
                {verified.items.map((h) => <option key={h.id} value={h.slug}>{h.name} · {h.area}{h.slug === mine.hostel.slug ? ' (current)' : ''}</option>)}
              </Select>
            </Field>
          </div>
          <SubmitButton variant="secondary">Show rooms</SubmitButton>
        </form>
      </Card>

      <div className="mt-6">
        {dates.length === 0 ? (
          <Empty title="Your plan ends before a move could start">Subscribe at the new hostel when it ends.</Empty>
        ) : rooms.length === 0 ? (
          <Empty title="No free beds here">Try another hostel.</Empty>
        ) : (
          <form action={scheduleMoveAction} className="space-y-4">
            <div className="space-y-2">
              {rooms.map((r, i) => (
                <label key={r.id} className="flex cursor-pointer items-center justify-between rounded-2xl border border-line bg-surface p-4 has-[:checked]:border-brand">
                  <span className="flex items-center gap-3">
                    <input type="radio" name="toRoomTypeId" value={r.id} defaultChecked={i === 0} required />
                    <span className="font-medium">{SHARING_LABEL[r.sharing]}</span>
                  </span>
                  <span className="text-sm">{rupees(r.monthlyRent)} /month · {r.bedsAvailable} free</span>
                </label>
              ))}
            </div>
            <Field label="Move date" hint="The first day of a month you haven’t paid for yet.">
              <Select name="moveDate" defaultValue={dates[0]}>
                {dates.map((d) => <option key={d} value={d}>{dateLabel(d)}</option>)}
              </Select>
            </Field>
            <p className="text-xs text-ink-muted">
              If that hostel stops taking residents before your move date, we cancel the move, release the bed and you stay where you are.
            </p>
            <div className="flex gap-2">
              <SubmitButton pendingText="Scheduling…">Schedule move</SubmitButton>
              <LinkButton href="/account" variant="ghost">Back</LinkButton>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
