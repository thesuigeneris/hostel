import { type AdminFlat, FLAT_STATUS_LABEL, FLAT_STATUSES, type FlatStatus, flatSummary } from '@hostels/shared';
import Link from 'next/link';
import { Photo } from '@/components/Photo';
import { SubmitButton } from '@/components/SubmitButton';
import { Back, Badge, Card, Empty, Flash, PageHeader, pillClass, Table, Td, Textarea } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { dateLabel, phoneLink, rupees, timeAgo } from '@/lib/format';
import { approveFlatAction, dismissFlatReportAction, rejectFlatAction, takeDownFlatAction, visitedFlatAction } from './actions';

type Props = { searchParams: Promise<{ status?: string; error?: string; ok?: string }> };

/** Flats and rooms (PRP-17): the review queue for admins and field reps; reports for admins only. */
export default async function AdminFlats({ searchParams }: Props) {
  const user = await requireUser('/admin/flats', 'admin', 'staff');
  const q = await searchParams;
  const status: FlatStatus = FLAT_STATUSES.includes(q.status as FlatStatus) ? (q.status as FlatStatus) : 'pending';
  const client = await api();
  const isAdmin = user.role === 'admin';
  const [flats, reports] = await Promise.all([client.admin.flats(status), isAdmin ? client.admin.flatReports() : Promise.resolve([])]);
  const here = `/admin/flats?status=${status}`;
  return (
    <>
      <PageHeader title="Flats and rooms" subtitle="Approve a listing only if the photos look real and nobody is shut out by religion, caste or community." />
      <Flash error={q.error} ok={q.ok} />
      <nav aria-label="Listing status" className="mb-4 flex flex-wrap gap-2">
        {FLAT_STATUSES.map((s) => (
          <Link key={s} href={`/admin/flats?status=${s}`} className={pillClass(s === status)} aria-current={s === status ? 'page' : undefined}>
            {FLAT_STATUS_LABEL[s]}
          </Link>
        ))}
      </nav>
      {flats.length === 0 ? (
        <Empty title={status === 'pending' ? 'Nothing waiting for review' : 'None here'} />
      ) : (
        <div className="space-y-4">{flats.map((f) => <Review key={f.id} f={f} back={here} />)}</div>
      )}

      {isAdmin && (
        <section aria-labelledby="flat-reports" className="mt-10">
          <h2 id="flat-reports" className="mb-3 text-lg font-semibold">Reports</h2>
          {reports.length === 0 ? (
            <Empty title="No open reports" />
          ) : (
            <Table head={['Reported', 'Listing', 'Reason', '']}>
              {reports.map((r) => (
                <tr key={r.id}>
                  <Td className="whitespace-nowrap">{timeAgo(r.createdAt)}</Td>
                  <Td>
                    <p className="font-medium">{r.flat.title}</p>
                    <p className="text-sm text-ink-soft">{r.flat.area} · {FLAT_STATUS_LABEL[r.flat.status]}</p>
                  </Td>
                  <Td className="[overflow-wrap:anywhere]">{r.reason}</Td>
                  <Td>
                    <div className="flex gap-2">
                      <form action={takeDownFlatAction}>
                        <Back to={here} />
                        <input type="hidden" name="reportId" value={r.id} />
                        <SubmitButton size="sm" variant="danger" aria-label={`Take down ${r.flat.title}`}>Take down</SubmitButton>
                      </form>
                      <form action={dismissFlatReportAction}>
                        <Back to={here} />
                        <input type="hidden" name="reportId" value={r.id} />
                        <SubmitButton size="sm" variant="ghost" aria-label={`Dismiss the report about ${r.flat.title}`}>Dismiss</SubmitButton>
                      </form>
                    </div>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </section>
      )}
    </>
  );
}

function Review({ f, back }: { f: AdminFlat; back: string }) {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">{f.title}</h2>
          <p className="text-sm text-ink-soft">{flatSummary(f)} · {f.area}</p>
          <p className="text-sm">{f.address}</p>
        </div>
        <div className="flex flex-wrap gap-1">
          {f.visited && <Badge tone="green">Visited</Badge>}
          {f.reports > 0 && <Badge tone="red">{f.reports === 1 ? '1 report' : `${f.reports} reports`}</Badge>}
        </div>
      </div>
      <p className="mt-2 text-sm tabular-nums">
        {rupees(f.rent)} a month · deposit {rupees(f.deposit)} · maintenance {rupees(f.maintenance)} · from {dateLabel(f.availableFrom)}
      </p>
      <p className="mt-1 text-sm">
        Listed by {f.lister.name || 'someone'} · <a href={phoneLink(f.lister.phone)}>+91 {f.lister.phone}</a> · {timeAgo(f.createdAt)}
      </p>
      {f.photos.length > 0 && (
        <div className="mt-3 flex gap-2 overflow-x-auto">
          {f.photos.map((p, i) => <Photo key={p} src={p} alt={`${f.title}, photo ${i + 1}`} className="h-20 w-28 shrink-0 rounded-lg object-cover" />)}
        </div>
      )}
      {(f.description || f.rules) && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-ink-soft">Description and rules</summary>
          {f.description && <p className="mt-2 whitespace-pre-line">{f.description}</p>}
          {f.rules && <p className="mt-2 whitespace-pre-line"><strong>Rules:</strong> {f.rules}</p>}
        </details>
      )}
      {f.rejectReason && <p className="mt-2 text-sm text-danger">Refused: {f.rejectReason}</p>}
      <div className="mt-3 flex flex-wrap items-end gap-3">
        {f.status === 'pending' && (
          <form action={approveFlatAction}>
            <Back to={back} />
            <input type="hidden" name="flatId" value={f.id} />
            <SubmitButton size="sm" aria-label={`Approve ${f.title}`}>Approve</SubmitButton>
          </form>
        )}
        {!f.visited && f.status !== 'withdrawn' && (
          <form action={visitedFlatAction}>
            <Back to={back} />
            <input type="hidden" name="flatId" value={f.id} />
            <SubmitButton size="sm" variant="secondary" aria-label={`Mark ${f.title} as visited`}>Mark visited</SubmitButton>
          </form>
        )}
        {(f.status === 'pending' || f.status === 'live' || f.status === 'expired') && (
          <form action={rejectFlatAction} className="flex flex-wrap items-end gap-2">
            <Back to={back} />
            <input type="hidden" name="flatId" value={f.id} />
            <Textarea name="reason" required minLength={3} maxLength={500} aria-label={`Why ${f.title} is refused`} placeholder="Why (the lister sees this)" className="min-h-11 w-64" />
            <SubmitButton size="sm" variant="danger" aria-label={`Reject ${f.title}`}>Reject</SubmitButton>
          </form>
        )}
      </div>
    </Card>
  );
}
