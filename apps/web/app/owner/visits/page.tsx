import {
  addDays,
  ApiError,
  istDate,
  type OwnerVisit,
  VISIT_ACTION_LABEL,
  VISIT_NEXT,
  VISIT_NOTE_MAX,
  VISIT_OUTCOME_LABEL,
  VISIT_OUTCOMES,
  VISIT_STATUSES,
  type VisitStatus,
} from '@hostels/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { setVisitAction, visitFollowUpAction } from '@/app/owner/actions';
import { SubmitButton } from '@/components/SubmitButton';
import { Back, Badge, Card, Empty, Field, Flash, Input, PageHeader, pillClass, Select, StatusBadge, Textarea } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { dateLabel, phoneLink, timeAgo, whatsappLink } from '@/lib/format';

type Props = { searchParams: Promise<{ status?: string; due?: string; error?: string; ok?: string }> };

const FILTER_LABEL: Record<VisitStatus, string> = { new: 'New', contacted: 'Contacted', closed: 'Closed' };

export default async function VisitsPage({ searchParams }: Props) {
  await requireUser('/owner');
  const q = await searchParams;
  const due = q.due === 'true';
  const status = !due && VISIT_STATUSES.includes(q.status as VisitStatus) ? (q.status as VisitStatus) : undefined;
  const client = await api();
  // A warden's role does not cover enquiries (PRP-23): the page is not theirs.
  const notTheirs = (e: unknown) => (e instanceof ApiError && e.status === 403 ? notFound() : Promise.reject(e));
  const [visits, summary] = await Promise.all([client.owner.visits(status, { due }).catch(notTheirs), client.owner.visitSummary().catch(notTheirs)]);
  const here = due ? '/owner/visits?due=true' : status ? `/owner/visits?status=${status}` : '/owner/visits';
  const today = istDate();
  return (
    <>
      <PageHeader title="Visit requests" subtitle="Call or WhatsApp back quickly; most tenants decide within a day. A closed request stays closed; the seeker can send a new one." />
      <Flash error={q.error} ok={q.ok} />
      <p className="mb-4 text-sm text-ink-soft">
        Last 90 days: {summary.received} {summary.received === 1 ? 'enquiry' : 'enquiries'}, {summary.joined} joined
        {summary.received > 0 && ` (${Math.round((summary.joined / summary.received) * 100)}%)`}.
      </p>
      <nav aria-label="Filter visit requests" className="mb-4 flex flex-wrap gap-2">
        {[undefined, ...VISIT_STATUSES].map((s) => (
          <Link key={s ?? 'all'} href={s ? `/owner/visits?status=${s}` : '/owner/visits'} aria-current={!due && s === status ? 'page' : undefined} className={pillClass(!due && s === status)}>
            {s ? FILTER_LABEL[s] : 'All'}
          </Link>
        ))}
        <Link href="/owner/visits?due=true" aria-current={due ? 'page' : undefined} className={pillClass(due)}>
          Call back today ({summary.due})
        </Link>
      </nav>
      {visits.length === 0 ? (
        <Empty title={due ? 'No call-backs due' : status ? `No ${FILTER_LABEL[status].toLowerCase()} requests` : 'No visit requests yet'}>
          {due || status ? <Link href="/owner/visits">See all requests</Link> : 'Requests appear here when seekers ask to see your hostel. Keep photos and free beds current to get more.'}
        </Empty>
      ) : (
        <div className="space-y-3">{visits.map((v) => <Enquiry key={v.id} v={v} back={here} today={today} />)}</div>
      )}
    </>
  );
}

function Enquiry({ v, back, today }: { v: OwnerVisit; back: string; today: string }) {
  const who = v.visitor.name || 'Someone';
  const open = v.status !== 'closed';
  const overdue = open && v.followUpOn !== null && v.followUpOn <= today;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium [overflow-wrap:anywhere]">{who} wants to visit {v.hostelName}</div>
          <div className="text-sm text-ink-soft [overflow-wrap:anywhere]">On {dateLabel(v.preferredDate)} · asked {timeAgo(v.createdAt)}{v.message && ` · “${v.message}”`}</div>
          {open && (
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <a href={phoneLink(v.visitor.phone)}>Call +91 {v.visitor.phone}</a>
              <a href={whatsappLink(v.visitor.phone, `Hi ${v.visitor.name}, this is ${v.hostelName} about your visit.`)} target="_blank" rel="noopener noreferrer">
                WhatsApp<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge kind="visit" status={v.status} />
          {v.outcome && <Badge tone={v.outcome === 'joined' ? 'green' : 'gray'}>{VISIT_OUTCOME_LABEL[v.outcome]}</Badge>}
          {open && v.followUpOn && <Badge tone={overdue ? 'red' : 'info'}>Call back {dateLabel(v.followUpOn)}</Badge>}
        </div>
      </div>

      {open && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          {VISIT_NEXT[v.status]
            .filter((s) => s !== 'closed')
            .map((s) => (
              <form key={s} action={setVisitAction}>
                <Back to={back} />
                <input type="hidden" name="visitId" value={v.id} />
                <input type="hidden" name="status" value={s} />
                <SubmitButton size="sm">{VISIT_ACTION_LABEL[s]}</SubmitButton>
              </form>
            ))}
          <form action={setVisitAction} className="flex flex-wrap items-end gap-2">
            <Back to={back} />
            <input type="hidden" name="visitId" value={v.id} />
            <input type="hidden" name="status" value="closed" />
            {v.followUps && <OutcomeSelect who={who} />}
            <SubmitButton size="sm" variant="secondary" confirm={`Close ${who}'s request? A closed request stays closed; they can send a new one.`}>Close</SubmitButton>
          </form>
        </div>
      )}
      {!open && v.followUps && !v.outcome && (
        <form action={setVisitAction} className="mt-3 flex flex-wrap items-end gap-2">
          <Back to={back} />
          <input type="hidden" name="visitId" value={v.id} />
          <input type="hidden" name="status" value="closed" />
          <OutcomeSelect who={who} />
          <SubmitButton size="sm" variant="secondary">Save result</SubmitButton>
        </form>
      )}

      <details className="mt-3" open={!!v.note || overdue}>
        <summary className="cursor-pointer text-sm font-medium">{v.note ? 'Your note' : 'Add a note'}{v.followUps && open ? ' or a call-back' : ''}</summary>
        <form action={visitFollowUpAction} className="mt-2 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Back to={back} />
          <input type="hidden" name="visitId" value={v.id} />
          <Field label={`Note about ${who}`} hint="Only you see this. The seeker does not.">
            <Textarea name="note" maxLength={VISIT_NOTE_MAX} defaultValue={v.note} className="min-h-16" />
          </Field>
          <div className="grid gap-2">
            {open &&
              (v.followUps ? (
                <Field label="Call back on" optional>
                  <Input type="date" name="followUpOn" min={today} max={addDays(today, 90)} defaultValue={v.followUpOn ?? ''} />
                </Field>
              ) : (
                <p className="text-xs text-ink-muted">
                  Call-back dates come with <Link href={`/owner/hostels/${v.hostelId}/plan`}>Pro</Link>.
                </p>
              ))}
            <SubmitButton size="sm" variant="secondary">Save note</SubmitButton>
          </div>
        </form>
      </details>
    </Card>
  );
}

function OutcomeSelect({ who }: { who: string }) {
  return (
    <Select name="outcome" defaultValue="" className="h-9 w-auto" aria-label={`How the request from ${who} ended`}>
      <option value="">How did it end?</option>
      {VISIT_OUTCOMES.map((o) => <option key={o} value={o}>{VISIT_OUTCOME_LABEL[o]}</option>)}
    </Select>
  );
}
