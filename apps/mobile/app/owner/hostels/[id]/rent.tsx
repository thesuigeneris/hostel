import {
  ApiError,
  canRemindInApp,
  istDate,
  monthLabel,
  monthOf,
  phoneLabel,
  remindAllText,
  reminderStatusLabel,
  RENT_METHODS,
  RENT_REMINDER_MESSAGE_MAX,
  type RentSheet,
  rupees,
  titleCase,
} from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { RoleGate } from '@/components/owner/Gate';
import { Choice, HostelHeader, Stat, StatGrid, Stepper, Upsell, whileLoading } from '@/components/owner/parts';
import { Button, Card, Empty, ErrorText, Field, H2, Loading, Notice, P, Row, Screen, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { openLink } from '@/lib/links';
import { rentDraft, rentInput, shiftMonth, whatsappLink } from '@/lib/owner';
import { useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

export default function RentScreen() {
  return (
    <RoleGate need="hostel">
      <Stack.Screen options={{ title: 'Rent tracker' }} />
      <Rent />
    </RoleGate>
  );
}

function Rent() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const today = istDate();
  const [month, setMonth] = useState(monthOf(today));
  const [note, setNote] = useState('');
  const s = useLoad(async () => {
    const [h, sheet] = await Promise.all([
      api.owner.hostel(id),
      api.owner.rent(id, month).catch((e) => (e instanceof ApiError && e.code === 'plan_required' ? null : Promise.reject(e))),
    ]);
    return { h, sheet, month };
  }, [id, month]);
  const a = useAction();
  const gate = whileLoading(s);
  if (gate) return gate;
  // Payments and reminders are recorded only against the month whose sheet is on screen.
  if (s.data!.month !== month) return <Loading />;
  const { h, sheet } = s.data!;
  const dueNow = month <= today.slice(0, 7);
  const unpaid = sheet ? sheet.rows.filter((r) => r.status !== 'paid').length : 0;
  const rowAction = !!a.last && a.last !== 'remind-all';

  async function remindAll() {
    const result = await a.run('remind-all', () => api.owner.remindAllRent(id, { month, message: note }));
    if (!result) return;
    a.setOk(remindAllText(result));
    setNote('');
    await s.reload();
  }

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <HostelHeader h={h} />
      {!sheet ? <Upsell hostelId={id} plan="pro" feature="The rent tracker" suspended={h.plan.suspended} /> : (
        <>
          <Stepper label={monthLabel(month)} onPrev={() => setMonth(shiftMonth(month, -1))} onNext={() => setMonth(shiftMonth(month, 1))} />
          <P muted>Tracks rent you collect yourself. Subscribers of partner hostels pay online and aren't listed here.</P>
          <StatGrid>
            <Stat label={`Due in ${monthLabel(month)}`} value={rupees(sheet.totals.due)} />
            <Stat label="Collected" value={rupees(sheet.totals.collected)} />
            <Stat label="Still unpaid" value={rupees(Math.max(0, sheet.totals.due - sheet.totals.collected))} hint={`${sheet.totals.unpaid} of ${sheet.rows.length} residents`} />
          </StatGrid>
          <ErrorText>{(rowAction ? null : a.error) ?? s.error}</ErrorText>
          <Notice>{rowAction ? null : a.ok}</Notice>
          {unpaid > 0 && dueNow && (
            <Card>
              <H2>Remind in the app</H2>
              <P muted>
                {unpaid} {unpaid === 1 ? 'resident has' : 'residents have'} not paid in full. A reminder shows on their stay with the amounts you recorded, and you see
                here when they have seen it. Residents who haven't accepted their stay yet can be reminded on WhatsApp.
              </P>
              <Field label="Note to residents (optional)" value={note} onChangeText={setNote} maxLength={RENT_REMINDER_MESSAGE_MAX} placeholder="Please pay by the 5th" />
              <Button small variant="secondary" title="Remind all unpaid in the app" busy={a.busy === 'remind-all'} disabled={!!a.busy} onPress={remindAll} />
            </Card>
          )}
          {sheet.rows.length === 0 ? <Empty title="No residents for this month">Add them in Residents.</Empty> : sheet.rows.map((r) => (
            <RentRow key={`${month}-${r.residencyId}-${r.amountPaid}-${r.paidOn}`} row={r} month={month} today={today} hostel={h} a={a} onSaved={s.reload} />
          ))}
        </>
      )}
    </Screen>
  );
}

type RowProps = { row: RentSheet['rows'][number]; month: string; today: string; hostel: { id: string; name: string }; a: ReturnType<typeof useAction>; onSaved: () => Promise<void> | void };

function RentRow({ row, month, today, hostel, a, onSaved }: RowProps) {
  const [d, setD] = useState(() => rentDraft(row));
  const [invalid, setInvalid] = useState<string | null>(null);
  const who = row.name || phoneLabel(row.phone);
  const mine = a.last === `rent-${row.residencyId}` || a.last === `remind-${row.residencyId}`;
  function save() {
    const c = rentInput(d, month);
    setInvalid(c.ok ? null : c.error);
    if (!c.ok) return;
    a.run(`rent-${row.residencyId}`, async () => {
      await api.owner.recordRent(hostel.id, row.residencyId, c.value);
      await onSaved();
    }, 'Rent recorded');
  }
  function remind() {
    a.run(`remind-${row.residencyId}`, async () => {
      await api.owner.remindRent(hostel.id, row.residencyId, { month });
      await onSaved();
    }, `Reminded ${who} in the app`);
  }
  const whatsappText = `Hi ${row.name.split(' ')[0] || 'there'}, a reminder from ${hostel.name}: rent for ${monthLabel(month)} is ${rupees(row.amountDue - row.amountPaid)}${row.amountPaid ? ` (after the ${rupees(row.amountPaid)} you paid)` : ''}. Please pay by UPI or cash at the office. Thank you!`;
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ color: theme.colors.text, fontWeight: '600', flex: 1 }}>{row.name || '—'}</Text>
        <StatusBadge status={row.status === 'unpaid' ? 'due' : row.status} />
      </Row>
      <P muted>{phoneLabel(row.phone)} · due {rupees(row.amountDue)}</P>
      {row.reminder ? <P muted>{reminderStatusLabel(row.reminder)}</P> : null}
      <Field label="Amount paid" keyboardType="number-pad" placeholder="0" value={d.amountPaid} onChangeText={(v) => setD({ ...d, amountPaid: v.replace(/\D/g, '') })} maxLength={7} />
      <Field label="Paid on" hint="YYYY-MM-DD. Left empty, a payment is dated today." value={d.paidOn} onChangeText={(v) => setD({ ...d, paidOn: v })} maxLength={10} />
      <Choice label="How" value={d.method} options={RENT_METHODS.map((m) => ({ value: m, label: m === 'upi' ? 'UPI' : titleCase(m) }))} onChange={(method) => setD({ ...d, method })} />
      <Field label="Note" value={d.note} onChangeText={(note) => setD({ ...d, note })} maxLength={300} />
      <Row>
        <Button small title="Save" variant="secondary" busy={a.busy === `rent-${row.residencyId}`} onPress={save} />
        {canRemindInApp(row, month, today) && (
          <Button small title="Remind in app" variant="ghost" label={`Remind ${who} in the app`} busy={a.busy === `remind-${row.residencyId}`} disabled={!!a.busy} onPress={remind} />
        )}
        {row.status !== 'paid' && month <= today.slice(0, 7) && (
          <Button small title="WhatsApp" variant="ghost" label={`Remind ${who} on WhatsApp`} onPress={() => openLink(whatsappLink(row.phone, whatsappText), a.setError, 'WhatsApp')} />
        )}
      </Row>
      <ErrorText>{invalid ?? (mine ? a.error : null)}</ErrorText>
      <Notice>{mine ? a.ok : null}</Notice>
    </Card>
  );
}
