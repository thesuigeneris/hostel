import { type Deposit, depositSummary, istDate, RENT_METHOD_LABEL, RENT_METHODS, type RentMethod, type Residency } from '@hostels/shared';
import { useState } from 'react';
import { Choice } from '@/components/owner/parts';
import { Button, Field, P, Row } from '@/components/ui';
import { api } from '@/lib/api';
import { isDate } from '@/lib/owner';
import { confirm, type useAction } from '@/lib/ownerAction';

const methods = RENT_METHODS.map((m) => ({ value: m, label: RENT_METHOD_LABEL[m] }));

/** A resident's deposit (PRP-20): record or correct it, then refund it with one deduction or none. A refund is final. */
export function DepositPanel({ hostelId, r, d, a, onSaved }: { hostelId: string; r: Residency; d: Deposit | null; a: ReturnType<typeof useAction>; onSaved: () => unknown }) {
  const today = istDate();
  const who = r.name || `+91 ${r.phone}`;
  const [mode, setMode] = useState<'view' | 'record' | 'refund'>('view');
  const [amount, setAmount] = useState(d ? String(d.amount) : '');
  const [receivedOn, setReceivedOn] = useState(d?.receivedOn ?? r.startDate);
  const [method, setMethod] = useState<RentMethod>(d?.method ?? 'upi');
  const [reason, setReason] = useState('');
  const [kept, setKept] = useState('');
  const [refundedOn, setRefundedOn] = useState(today);
  const [refundMethod, setRefundMethod] = useState<RentMethod>('upi');
  const key = `dep-${r.id}`;
  const done = async () => {
    setMode('view');
    await onSaved();
  };
  // The correction form starts from the deposit as last loaded, so a change made elsewhere is never overwritten.
  const startRecord = () => {
    setAmount(d ? String(d.amount) : '');
    setReceivedOn(d?.receivedOn ?? r.startDate);
    setMethod(d?.method ?? 'upi');
    setMode('record');
  };

  const save = () =>
    a.run(key, async () => {
      await api.owner.recordDeposit(hostelId, r.id, { amount: Number(amount), receivedOn: receivedOn.trim(), method });
      await done();
    }, 'Deposit saved');

  async function refund() {
    if (!(await confirm(`Record the refund for ${who}? It can’t be changed afterwards.`, 'Record refund'))) return;
    const deductions = reason.trim() || kept ? [{ reason: reason.trim(), amount: Number(kept) }] : [];
    await a.run(key, async () => {
      await api.owner.refundDeposit(hostelId, r.id, { deductions, refundedOn: refundedOn.trim(), method: refundMethod });
      await done();
    }, 'Refund recorded');
  }

  if (d?.refundedOn) {
    const s = depositSummary(d);
    return <P muted>Deposit: {s.received}. {s.outcome}</P>;
  }
  if (mode === 'record') {
    return (
      <>
        <Field label={`Deposit from ${who} (₹)`} keyboardType="number-pad" value={amount} onChangeText={(v) => setAmount(v.replace(/\D/g, ''))} maxLength={7} />
        <Field label="Received on" hint="YYYY-MM-DD" value={receivedOn} onChangeText={setReceivedOn} maxLength={10} />
        <Choice label="How" value={method} options={methods} onChange={setMethod} />
        <Row>
          <Button small title="Save deposit" disabled={!Number(amount) || !isDate(receivedOn)} busy={a.busy === key} onPress={save} />
          <Button small variant="ghost" title="Cancel" onPress={() => setMode('view')} />
        </Row>
      </>
    );
  }
  if (mode === 'refund' && d) {
    return (
      <>
        <P muted>Anything you keep, with the reason. The rest is the refund.</P>
        <Field label="Kept for" value={reason} onChangeText={setReason} maxLength={200} placeholder="Broken cupboard lock" />
        <Field label="Amount kept (₹)" keyboardType="number-pad" value={kept} onChangeText={(v) => setKept(v.replace(/\D/g, ''))} maxLength={7} />
        <Field label="Refunded on" hint="YYYY-MM-DD" value={refundedOn} onChangeText={setRefundedOn} maxLength={10} />
        <Choice label="How" value={refundMethod} options={methods} onChange={setRefundMethod} />
        <Row>
          <Button small variant="danger" title="Record refund" disabled={!isDate(refundedOn)} busy={a.busy === key} onPress={refund} />
          <Button small variant="ghost" title="Cancel" onPress={() => setMode('view')} />
        </Row>
      </>
    );
  }
  return (
    <Row>
      {d ? <P muted>Deposit: {depositSummary(d).received}</P> : <P muted>No deposit recorded</P>}
      <Button small variant="secondary" title={d ? 'Correct deposit' : 'Record deposit'} label={`${d ? 'Correct the deposit for' : 'Record a deposit for'} ${who}`} onPress={startRecord} />
      {d ? <Button small variant="secondary" title="Refund" label={`Refund the deposit for ${who}`} onPress={() => setMode('refund')} /> : null}
    </Row>
  );
}
