import { accessAllows, istDate, phoneLabel, residencyLabel } from '@hostels/shared';
import { addResidentAction, endResidentAction, shareStayInviteAction } from '@/app/owner/actions';
import { InviteLinkPanel } from '@/components/InviteLinkPanel';
import { SubmitButton } from '@/components/SubmitButton';
import { Upsell } from '@/components/Upsell';
import { Badge, Card, Field, Flash, Input, Select, Table, Td } from '@/components/ui';
import { api } from '@/lib/api';
import { dateLabel, rupees, SHARING_LABEL } from '@/lib/format';
import { hasPlan, hostelFor } from '@/lib/owner';
import { Deposits } from './Deposits';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string; for?: string; link?: string }> };

export default async function ResidentsPage({ params, searchParams }: Props) {
  const { id } = await params;
  const q = await searchParams;
  const h = await hostelFor(id, 'residents');
  const pro = hasPlan(h.plan.effective, 'pro');
  // A warden sees the register only; adding people and deposits are for the owner and a manager (PRP-23).
  const canAdd = pro && accessAllows(h.access, 'residents.edit');
  const client = await api();
  const [residents, deposits] = await Promise.all([
    client.owner.residents(id),
    pro && accessAllows(h.access, 'deposits') ? client.owner.deposits(id) : Promise.resolve(null),
  ]);
  const today = istDate();
  const room = (rid: string | null) => h.roomTypes.find((r) => r.id === rid);
  const current = residents.filter((r) => r.status === 'active' || r.status === 'invited');
  const past = residents.filter((r) => r.status === 'ended' || r.status === 'declined');

  return (
    <div className="space-y-6">
      <Flash error={q.error} ok={q.ok} />
      {(() => {
        const r = q.link && residents.find((x) => x.id === q.for);
        return r ? <InviteLinkPanel kind="stay" hostelName={h.name} name={r.name} phone={r.phone} url={q.link!} /> : null;
      })()}
      {!pro ? (
        <Upsell hostelId={id} plan="pro" feature="The resident register" suspended={h.plan.suspended} />
      ) : canAdd ? (
        <Card>
          <h2 className="font-semibold">Add a resident</h2>
          <p className="mt-1 text-sm text-ink-soft">They get an invite in the Hostels app when they log in with this number. Accepted residents can report issues, join the community and review after two weeks.</p>
          <form action={addResidentAction} className="mt-4 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_160px_120px_160px_auto]">
            <input type="hidden" name="hostelId" value={id} />
            <Field label="Phone"><Input name="phone" inputMode="tel" autoComplete="off" required placeholder="98765 43210" /></Field>
            <Field label="Name" optional><Input name="name" maxLength={80} /></Field>
            <Field label="Room" optional>
              <Select name="roomTypeId" defaultValue="">
                <option value="">Not set</option>
                {h.roomTypes.map((r) => <option key={r.id} value={r.id}>{SHARING_LABEL[r.sharing]}</option>)}
              </Select>
            </Field>
            <Field label="Rent (₹/month)"><Input type="number" name="monthlyRent" min={0} required defaultValue={h.roomTypes[0]?.monthlyRent} /></Field>
            <Field label="Living here since"><Input type="date" name="startDate" required defaultValue={today} max={today} /></Field>
            <SubmitButton pendingText="Adding…">Add</SubmitButton>
          </form>
        </Card>
      ) : null}

      <section aria-labelledby="current-heading">
        <h2 id="current-heading" className="mb-1 text-lg font-semibold">Current residents ({current.length})</h2>
        <p className="mb-3 text-sm text-ink-soft">
          For a move-out date ahead, the resident keeps access to the board and issues until that day, then the stay ends on its own.
        </p>
        <Table head={['Resident', 'Room', 'Rent', 'Since', 'Status', 'Move out']}>
          {current.map((r) => {
            const label = residencyLabel(r, today);
            const leaving = label.startsWith('Leaving');
            return (
              <tr key={r.id}>
                <Td>
                  <div className="font-medium [overflow-wrap:anywhere]">{r.name || '—'}</div>
                  <div className="text-xs text-ink-muted">{phoneLabel(r.phone)}</div>
                </Td>
                <Td>{room(r.roomTypeId) ? SHARING_LABEL[room(r.roomTypeId)!.sharing] : '—'}</Td>
                <Td className="tabular-nums">{rupees(r.monthlyRent)}</Td>
                <Td className="whitespace-nowrap">{dateLabel(r.startDate)}</Td>
                <Td>
                  <span className="flex flex-wrap gap-1">
                    <Badge tone={r.status === 'invited' || leaving ? 'food' : 'green'}>{label}</Badge>
                    {r.source === 'subscription' && <Badge tone="green">Subscriber</Badge>}
                  </span>
                </Td>
                <Td>
                  {canAdd &&
                    r.source === 'owner' &&
                    (r.status === 'invited' ? (
                      <div className="flex flex-wrap items-center gap-2">
                      {!r.userId && (
                        <form action={shareStayInviteAction}>
                          <input type="hidden" name="hostelId" value={id} />
                          <input type="hidden" name="residencyId" value={r.id} />
                          <SubmitButton size="sm" variant="secondary" aria-label={`Share an invite link with ${r.name || phoneLabel(r.phone)}`}>Share invite link</SubmitButton>
                        </form>
                      )}
                      <form action={endResidentAction}>
                        <input type="hidden" name="hostelId" value={id} />
                        <input type="hidden" name="residencyId" value={r.id} />
                        <input type="hidden" name="status" value="invited" />
                        <input type="hidden" name="endDate" value={today} />
                        <SubmitButton size="sm" variant="ghost" confirm={`Withdraw the invite to +91 ${r.phone}?`}>Withdraw invite</SubmitButton>
                      </form>
                      </div>
                    ) : (
                      <form action={endResidentAction} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="hostelId" value={id} />
                        <input type="hidden" name="residencyId" value={r.id} />
                        <Input
                          type="date"
                          name="endDate"
                          required
                          min={r.startDate}
                          defaultValue={r.endDate ?? today}
                          aria-label={`Move-out date for ${r.name || `+91 ${r.phone}`}`}
                          className="h-9 w-40"
                        />
                        <SubmitButton size="sm" variant="secondary">{leaving ? 'Change date' : 'Set move-out'}</SubmitButton>
                      </form>
                    ))}
                  {r.source === 'subscription' && <span className="text-xs text-ink-muted">Ends with their plan</span>}
                </Td>
              </tr>
            );
          })}
          {current.length === 0 && (
            <tr>
              <Td colSpan={6} className="text-center text-ink-soft">No residents yet.{canAdd && ' Add the first one above.'}</Td>
            </tr>
          )}
        </Table>
      </section>

      {deposits && <Deposits hostelId={id} residents={residents} deposits={new Map(deposits.deposits.map((d) => [d.residencyId, d]))} held={deposits.held} />}

      {past.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-ink-soft">Past residents ({past.length})</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {past.map((r) => (
              <li key={r.id} className="[overflow-wrap:anywhere]">
                {r.name || `+91 ${r.phone}`} · {dateLabel(r.startDate)}
                {r.endDate && ` – ${dateLabel(r.endDate)}`} · {residencyLabel(r, today)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
