import { type Deposit, istDate, phoneLabel, RENT_METHOD_LABEL, RENT_METHODS, type Residency } from '@hostels/shared';
import { recordDepositAction, refundDepositAction } from '@/app/owner/actions';
import { SubmitButton } from '@/components/SubmitButton';
import { Card, Field, Input, Select } from '@/components/ui';
import { dateLabel, rupees } from '@/lib/format';

/** Three deduction rows (the same three `refundDepositAction` reads); blank rows are ignored. */
const DEDUCTION_ROWS = [0, 1, 2];

/** Deposits for residents the owner added (PRP-20): record, correct, refund with deductions. A refund is final. */
export function Deposits({ hostelId, residents, deposits, held }: { hostelId: string; residents: Residency[]; deposits: Map<string, Deposit>; held: number }) {
  const added = residents.filter((r) => r.source === 'owner' && r.status !== 'declined');
  return (
    <section aria-labelledby="deposits-heading">
      <h2 id="deposits-heading" className="mb-1 text-lg font-semibold">Deposits</h2>
      <p className="mb-3 text-sm text-ink-soft">
        Held now: <strong className="tabular-nums">{rupees(held)}</strong>. Each resident sees the same record, and every deduction with its reason.
      </p>
      {added.length === 0 ? (
        <p className="text-sm text-ink-soft">Residents you add appear here.</p>
      ) : (
        <div className="space-y-3">{added.map((r) => <Row key={r.id} hostelId={hostelId} r={r} d={deposits.get(r.id) ?? null} />)}</div>
      )}
    </section>
  );
}

function Row({ hostelId, r, d }: { hostelId: string; r: Residency; d: Deposit | null }) {
  const who = r.name || phoneLabel(r.phone);
  const today = istDate();
  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium [overflow-wrap:anywhere]">{who}</span>
        <span className="text-sm text-ink-soft">
          {!d ? 'No deposit recorded' : d.refundedOn ? `Refunded ${rupees(d.refundAmount)} on ${dateLabel(d.refundedOn)}` : `${rupees(d.amount)} held since ${dateLabel(d.receivedOn)}`}
        </span>
      </div>
      {d?.refundedOn && (
        <p className="mt-1 text-sm text-ink-soft">
          {rupees(d.amount)} received {dateLabel(d.receivedOn)} by {RENT_METHOD_LABEL[d.method]}
          {d.deductions.length > 0 ? ` · kept ${d.deductions.map((x) => `${rupees(x.amount)} for ${x.reason}`).join(', ')}` : ' · nothing kept'}
          {d.refundMethod && ` · refunded by ${RENT_METHOD_LABEL[d.refundMethod]}`}
        </p>
      )}
      {!d?.refundedOn && (
        <details className="mt-2" open={!d}>
          <summary className="cursor-pointer text-sm font-medium">{d ? 'Correct the deposit' : 'Record a deposit'}</summary>
          <form action={recordDepositAction} className="mt-2 grid items-end gap-3 sm:grid-cols-[140px_160px_140px_1fr_auto]">
            <input type="hidden" name="hostelId" value={hostelId} />
            <input type="hidden" name="residencyId" value={r.id} />
            <Field label={`Deposit from ${who} (₹)`}>
              <Input type="number" name="amount" min={1} required inputMode="numeric" defaultValue={d?.amount} />
            </Field>
            <Field label="Received on">
              <Input type="date" name="receivedOn" required max={today} defaultValue={d?.receivedOn ?? r.startDate} />
            </Field>
            <Field label="How">
              <Select name="method" defaultValue={d?.method ?? 'upi'}>
                {RENT_METHODS.map((m) => <option key={m} value={m}>{RENT_METHOD_LABEL[m]}</option>)}
              </Select>
            </Field>
            <Field label="Note" optional>
              <Input name="note" maxLength={500} defaultValue={d?.note} />
            </Field>
            <SubmitButton size="sm">Save</SubmitButton>
          </form>
        </details>
      )}
      {d && !d.refundedOn && (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-medium">Refund at move-out</summary>
          <form action={refundDepositAction} className="mt-2 grid gap-3">
            <input type="hidden" name="hostelId" value={hostelId} />
            <input type="hidden" name="residencyId" value={r.id} />
            <p className="text-sm text-ink-soft">List anything you keep, with the reason. The rest is the refund. This can’t be changed afterwards.</p>
            {DEDUCTION_ROWS.map((i) => (
              <div key={i} className="grid gap-3 sm:grid-cols-[1fr_160px]">
                <Field label={`Deduction ${i + 1} reason`} optional>
                  <Input name={`reason${i}`} maxLength={200} />
                </Field>
                <Field label={`Deduction ${i + 1} (₹)`} optional>
                  <Input type="number" name={`amount${i}`} min={1} inputMode="numeric" />
                </Field>
              </div>
            ))}
            <div className="grid items-end gap-3 sm:grid-cols-[160px_140px_auto]">
              <Field label="Refunded on">
                <Input type="date" name="refundedOn" required min={d.receivedOn} max={today} defaultValue={r.endDate && r.endDate <= today ? r.endDate : today} />
              </Field>
              <Field label="How">
                <Select name="method" defaultValue="upi">
                  {RENT_METHODS.map((m) => <option key={m} value={m}>{RENT_METHOD_LABEL[m]}</option>)}
                </Select>
              </Field>
              <SubmitButton size="sm" variant="secondary" confirm={`Record the refund for ${who}? It can’t be changed afterwards.`}>
                Record refund
              </SubmitButton>
            </div>
          </form>
        </details>
      )}
    </Card>
  );
}
