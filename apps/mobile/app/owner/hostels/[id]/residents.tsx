import { accessAllows, dateLabel, type Deposit, istDate, phoneLabel, type Residency, residencyLabel, rupees, SHARING_LABEL } from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { DepositPanel } from '@/components/owner/DepositPanel';
import { Text } from 'react-native';
import { RoleGate } from '@/components/owner/Gate';
import { Choice, HostelHeader, Upsell, whileLoading } from '@/components/owner/parts';
import { Badge, Button, Card, Empty, ErrorText, Field, H2, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { shareInvite } from '@/lib/invites';
import { checkResident, hasPlan, isDate } from '@/lib/owner';
import { useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

export default function ResidentsScreen() {
  return (
    <RoleGate need="hostel">
      <Stack.Screen options={{ title: 'Residents' }} />
      <Residents />
    </RoleGate>
  );
}

function Residents() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const today = istDate();
  const s = useLoad(async () => {
    const [h, residents] = await Promise.all([api.owner.hostel(id), api.owner.residents(id)]);
    // Deposits come with Pro and Partner, like the register itself; a warden sees the register only (PRP-23).
    const deposits = hasPlan(h.plan.effective, 'pro') && accessAllows(h.access, 'deposits') ? await api.owner.deposits(id) : null;
    return { h, residents, deposits: new Map((deposits?.deposits ?? []).map((d) => [d.residencyId, d as Deposit])), held: deposits?.held ?? null };
  }, [id]);
  const a = useAction();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [roomTypeId, setRoomTypeId] = useState<string>('');
  const [rent, setRent] = useState<string | null>(null);
  const [since, setSince] = useState(today);
  const [showPast, setShowPast] = useState(false);
  const gate = whileLoading(s);
  if (gate) return gate;
  const { h, residents, deposits, held } = s.data!;
  const pro = hasPlan(h.plan.effective, 'pro');
  const canAdd = pro && accessAllows(h.access, 'residents.edit');
  const room = (rid: string | null) => h.roomTypes.find((r) => r.id === rid);
  const current = residents.filter((r) => r.status === 'active' || r.status === 'invited');
  const past = residents.filter((r) => r.status === 'ended' || r.status === 'declined');
  // The room's rent shows until the owner types, and a cleared field stays cleared.
  const rentValue = rent ?? String(room(roomTypeId || null)?.monthlyRent ?? h.roomTypes[0]?.monthlyRent ?? '');
  // Deposit and invite-link results show in the resident's row; a move-out leaves the list, so its result stays here.
  const rowAction = !!a.last && rowResultShown(a.last, a.error);

  function add() {
    if (!/^\d+$/.test(rentValue)) return a.setError('Enter the monthly rent in rupees');
    const input = { phone, name, roomTypeId: roomTypeId || null, monthlyRent: Number(rentValue), startDate: since.trim() };
    const c = checkResident(input);
    if (!c.ok) return a.setError(c.error);
    a.run('add', async () => {
      await api.owner.addResident(id, c.value);
      setPhone('');
      setName('');
      setRent(null);
      await s.reload();
    }, 'Resident added. They get an invite when they log in with this number.');
  }

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <HostelHeader h={h} />
      <ErrorText>{(rowAction ? null : a.error) ?? s.error}</ErrorText>
      <Notice>{rowAction ? null : a.ok}</Notice>
      {canAdd ? (
        <Card>
          <H2>Add a resident</H2>
          <P muted>They get an invite in the Hostels app when they log in with this number. Accepted residents can report issues, join the community and review after two weeks.</P>
          <Field label="Phone" keyboardType="phone-pad" value={phone} onChangeText={setPhone} placeholder="98765 43210" maxLength={14} />
          <Field label="Name" value={name} onChangeText={setName} maxLength={80} />
          {h.roomTypes.length > 0 && (
            <Choice label="Room" value={roomTypeId} options={[{ value: '', label: '—' }, ...h.roomTypes.map((r) => ({ value: r.id, label: SHARING_LABEL[r.sharing] }))]} onChange={setRoomTypeId} />
          )}
          <Field label="Rent" keyboardType="number-pad" value={rentValue} onChangeText={(v) => setRent(v.replace(/\D/g, ''))} maxLength={7} />
          <Field label="Since" hint="YYYY-MM-DD" value={since} onChangeText={setSince} maxLength={10} />
          <Button title="Add resident" busy={a.busy === 'add'} disabled={phone.replace(/\D/g, '').length < 10} onPress={add} />
        </Card>
      ) : !pro ? (
        <Upsell hostelId={id} plan="pro" feature="The resident register" suspended={h.plan.suspended} />
      ) : null}

      <H2>Current residents</H2>
      <P muted>For a move-out date ahead, the resident keeps access to the board and issues until that day, then the stay ends on its own.</P>
      {held !== null && <P muted>Deposits held now: {rupees(held)}. Each resident sees the same record.</P>}
      {current.length === 0 ? <Empty title="No residents yet" /> : current.map((r) => (
        <ResidentCard key={r.id} canEdit={canAdd} hostelName={h.name} r={r} roomLabel={room(r.roomTypeId) ? SHARING_LABEL[room(r.roomTypeId)!.sharing] : '—'} hostelId={id} a={a} onEnded={s.reload} today={today}>
          {held !== null && r.source === 'owner' && r.status === 'active' && <DepositPanel hostelId={id} r={r} d={deposits.get(r.id) ?? null} a={a} onSaved={s.reload} />}
        </ResidentCard>
      ))}

      {past.length > 0 && (
        <>
          <Button small variant="ghost" title={`${showPast ? 'Hide' : 'Show'} past residents (${past.length})`} onPress={() => setShowPast(!showPast)} />
          {showPast && past.map((r) => (
            <Card key={r.id}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ color: theme.colors.text, fontWeight: '600' }}>{r.name || `+91 ${r.phone}`}</Text>
                <Badge label={residencyLabel(r, today)} tone="gray" />
              </Row>
              <P muted>{dateLabel(r.startDate)}{r.endDate ? ` – ${dateLabel(r.endDate)}` : ''}</P>
              {held !== null && r.source === 'owner' && r.status === 'ended' && <DepositPanel hostelId={id} r={r} d={deposits.get(r.id) ?? null} a={a} onSaved={s.reload} />}
              <RowResult a={a} id={r.id} />
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}

function ResidentCard({ r, canEdit, hostelName, roomLabel, hostelId, a, onEnded, today, children }: { r: Residency; canEdit: boolean; hostelName: string; roomLabel: string; hostelId: string; a: ReturnType<typeof useAction>; onEnded: () => void; today: string; children?: ReactNode }) {
  const [end, setEnd] = useState(r.endDate ?? today);
  const [open, setOpen] = useState(false);
  const label = residencyLabel(r, today);
  const leaving = label.startsWith('Leaving');
  const key = `end-${r.id}`;
  const done = (date: string) => (r.status === 'invited' ? 'Invite withdrawn' : date > today ? `Leaving on ${dateLabel(date)}. They keep access until then.` : 'Marked as moved out');
  const submit = (date: string) =>
    a.run(key, async () => {
      await api.owner.endResident(hostelId, r.id, date);
      setOpen(false);
      await onEnded();
    }, done(date));
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ color: theme.colors.text, fontWeight: '600', flex: 1 }}>{r.name || '—'}</Text>
        <Badge label={label} tone={r.status === 'invited' || leaving ? 'food' : 'green'} />
        {r.source === 'subscription' && <Badge label="Subscriber" tone="green" />}
      </Row>
      <P muted>{[phoneLabel(r.phone), roomLabel, r.monthlyRent === null ? null : rupees(r.monthlyRent), `since ${dateLabel(r.startDate)}`].filter(Boolean).join(' · ')}</P>
      {r.source === 'subscription' && <P muted>Their stay ends with their plan.</P>}
      {canEdit && r.source === 'owner' && r.status === 'invited' && !r.userId && (
        <Button
          small
          variant="secondary"
          title="Share invite link"
          label={`Share an invite link with ${r.name || phoneLabel(r.phone)}`}
          busy={a.busy === `link-${r.id}`}
          onPress={() =>
            a.run(`link-${r.id}`, async () => {
              if (await shareInvite('stay', hostelName, r.phone, await api.owner.stayInviteLink(hostelId, r.id))) a.setOk('Invite link made. It works once, for 7 days.');
            })
          }
        />
      )}
      {canEdit && r.source === 'owner' && r.status === 'invited' && (
        <Button small title="Withdraw invite" variant="secondary" busy={a.busy === key} onPress={() => submit(today)} />
      )}
      {canEdit && r.source === 'owner' && r.status === 'active' && (open ? (
        <>
          <Field label="Move-out date" hint="YYYY-MM-DD. A date ahead keeps them here until then." value={end} onChangeText={setEnd} maxLength={10} />
          <Row>
            <Button small title={end.trim() > today ? 'Set move-out date' : 'Mark moved out'} variant="danger" disabled={!isDate(end)} busy={a.busy === key} onPress={() => submit(end.trim())} />
            <Button small title="Cancel" variant="ghost" onPress={() => setOpen(false)} />
          </Row>
        </>
      ) : (
        <Button
          small
          title={leaving ? 'Change move-out date' : 'Moving out'}
          variant="secondary"
          onPress={() => {
            // The form starts from the date as last loaded, not the one this card first showed.
            setEnd(r.endDate ?? today);
            setOpen(true);
          }}
        />
      ))}
      {children}
      <RowResult a={a} id={r.id} />
    </Card>
  );
}

/** Whether a result shows in its row; a move-out success can remove the row, so only a move-out error stays there. */
function rowResultShown(key: string, error: string | null) {
  return /^(dep|link)-/.test(key) || (/^end-/.test(key) && !!error);
}

/** The result of a deposit or invite-link action, shown in the resident's row where it was taken. */
function RowResult({ a, id }: { a: ReturnType<typeof useAction>; id: string }) {
  const mine = !!a.last && a.last.endsWith(`-${id}`) && rowResultShown(a.last, a.error);
  return (
    <>
      <ErrorText>{mine ? a.error : null}</ErrorText>
      <Notice>{mine ? a.ok : null}</Notice>
    </>
  );
}
