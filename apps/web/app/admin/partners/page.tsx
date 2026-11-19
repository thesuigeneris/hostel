import { DEFAULT_PLATFORM_FEE_PCT, standardsFor } from '@hostels/shared';
import Link from 'next/link';
import { SubmitButton } from '@/components/SubmitButton';
import { Back, Badge, Card, Checkbox, Empty, Field, Flash, Input, PageHeader, pageParam, PrevNext, Table, Td, Textarea } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { dateLabel, rupees } from '@/lib/format';
import { rejectPartnerAction, saveChecklistAction, setFeeAction, verifyPartnerAction } from '../actions';

type Props = { searchParams: Promise<{ q?: string; page?: string; error?: string; ok?: string }> };

const PAGE = 50;

export default async function AdminPartners({ searchParams }: Props) {
  const q = await searchParams;
  const client = await api();
  // Staff tick the checklist; verifying, declining and fees are an admin's call.
  const isAdmin = (await requireUser('/admin/partners', 'admin', 'staff')).role === 'admin';
  const page = pageParam(q.page);
  const [applications, found] = await Promise.all([
    client.admin.partnerApplications('applied'),
    // One more than a page, to know whether there is a next one.
    client.admin.hostels({ partnerStatus: 'verified', q: q.q, limit: PAGE + 1, offset: (page - 1) * PAGE }),
  ]);
  const verified = found.slice(0, PAGE);
  const base = q.q ? `/admin/partners?q=${encodeURIComponent(q.q)}` : '/admin/partners';
  const pageHref = (p: number) => `${base}${base.includes('?') ? '&' : '?'}page=${p}`;
  const path = page > 1 ? pageHref(page) : base;
  return (
    <>
      <PageHeader title="Partners" subtitle="Visit in person before verifying. Tick each brand standard as you check it; progress is saved between visits." />
      <Flash error={q.error} ok={q.ok} />
      <h2 className="mb-3 text-lg font-semibold">Applications ({applications.length})</h2>
      {applications.length === 0 ? <Empty title="No pending applications" /> : (
        <div className="space-y-4">
          {applications.map((a) => {
            const standards = standardsFor(a.hostel.foodAvailable);
            const done = standards.filter((s) => a.checklist.includes(s.id)).length;
            return (
              <Card key={a.id}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-medium">{a.hostel.name}</h3>
                    <p className="text-sm text-ink-soft [overflow-wrap:anywhere]">
                      {a.hostel.area} · owner {a.owner.name || '—'} +91 {a.owner.phone} · hostel +91 {a.hostel.contactPhone} · applied {dateLabel(a.appliedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <Badge tone={done === standards.length ? 'green' : 'food'}>{done} of {standards.length} checked</Badge>
                    {a.hostel.status === 'live' && <Link href={`/hostels/${a.hostel.slug}`}>Public page</Link>}
                  </div>
                </div>
                <form action={isAdmin ? verifyPartnerAction : saveChecklistAction} className="mt-4 space-y-3">
                  <Back to={path} /><input type="hidden" name="hostelId" value={a.hostelId} />
                  <fieldset className="grid gap-x-4 sm:grid-cols-2">
                    <legend className="mb-1 text-sm font-medium">Brand standards for {a.hostel.name}</legend>
                    {standards.map((s) => (
                      <Checkbox key={s.id} name="checklist" value={s.id} defaultChecked={a.checklist.includes(s.id)} label={s.label} />
                    ))}
                  </fieldset>
                  <Field label="Visit notes" optional hint="Only our team sees these.">
                    <Textarea name="note" rows={2} maxLength={1000} defaultValue={a.note} />
                  </Field>
                  <div className="flex flex-wrap items-end gap-2">
                    <SubmitButton variant="secondary" formAction={saveChecklistAction}>Save progress</SubmitButton>
                    {isAdmin && (
                      <>
                        <div className="ml-auto w-28">
                          <Field label="Fee %">
                            <Input type="number" name="platformFeePct" min={0} max={50} step="0.5" defaultValue={DEFAULT_PLATFORM_FEE_PCT} />
                          </Field>
                        </div>
                        <SubmitButton>Verify</SubmitButton>
                      </>
                    )}
                  </div>
                </form>
                {isAdmin && (
                  <form action={rejectPartnerAction} className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                    <Back to={path} /><input type="hidden" name="hostelId" value={a.hostelId} />
                    <Input
                      name="reason"
                      required
                      minLength={3}
                      placeholder="Reason for declining (the owner sees this)"
                      aria-label={`Reason for declining ${a.hostel.name} (the owner sees this)`}
                      className="min-w-0 flex-1"
                    />
                    <SubmitButton variant="danger">Decline</SubmitButton>
                  </form>
                )}
              </Card>
            );
          })}
        </div>
      )}
      <div className="mb-3 mt-8 flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg font-semibold">Verified partners{page === 1 && found.length <= PAGE ? ` (${verified.length})` : ''}</h2>
        <form className="flex w-full items-end gap-2 sm:w-auto">
          <div className="min-w-0 flex-1 sm:w-64">
            <Field label="Search partners">
              <Input name="q" defaultValue={q.q} placeholder="Name, area or phone" />
            </Field>
          </div>
          <SubmitButton variant="secondary">Search</SubmitButton>
        </form>
      </div>
      {verified.length === 0 ? <p className="text-sm text-ink-soft">{q.q ? 'No matches.' : 'None yet.'}</p> : (
        <Table head={isAdmin ? ['Hostel', 'Area', 'Platform fee', ''] : ['Hostel', 'Area']}>
          {verified.map((h) => {
            // Null for staff: the API never sends them the fee.
            const fee = h.platformFeePct;
            return (
              <tr key={h.id}>
                <Td className="font-medium"><Link href={`/hostels/${h.slug}`}>{h.name}</Link></Td>
                <Td>{h.area}</Td>
                {fee !== null && (
                  <Td colSpan={2}>
                    <form action={setFeeAction} className="flex items-center gap-2">
                      <Back to={path} /><input type="hidden" name="hostelId" value={h.id} />
                      <Input type="number" name="platformFeePct" min={0} max={50} step="0.5" defaultValue={fee} className="h-9 w-20" aria-label={`Platform fee percent for ${h.name}`} />
                      <span className="text-xs text-ink-muted">% · on {rupees(10000)} rent = {rupees(Math.round(fee * 100))}</span>
                      <SubmitButton size="sm" variant="secondary">Save</SubmitButton>
                    </form>
                  </Td>
                )}
              </tr>
            );
          })}
        </Table>
      )}
      <PrevNext page={page} hasMore={found.length > PAGE} href={pageHref} label="Verified partner pages" />
    </>
  );
}
