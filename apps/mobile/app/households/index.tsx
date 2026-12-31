import { HOUSEHOLD_KIND_LABEL, HOUSEHOLD_KINDS, type HouseholdKind, rupees } from '@hostels/shared';
import { Stack } from 'expo-router';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Choice, whileLoading } from '@/components/owner/parts';
import { Button, Card, Empty, ErrorText, Field, H2, Loading, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction } from '@/lib/ownerAction';
import { useLoad } from '@/lib/useLoad';

/** Shared homes (PRP-15): who paid what and who owes whom. Records only; money moves in people's own UPI apps. */
export default function HouseholdsScreen() {
  const { user, ready } = useAuth();
  return (
    <>
      <Stack.Screen options={{ title: 'Shared home' }} />
      {!ready ? (
        <Loading />
      ) : user ? (
        <Households />
      ) : (
        <Screen>
          <Empty title="Log in first">Log in to share rent and bills with the people you live with.</Empty>
          <Button title="Log in" onPress={() => router.push('/login')} />
        </Screen>
      )}
    </>
  );
}

const balanceLine = (rent: number, expenses: number) => {
  const total = rent + expenses;
  if (total === 0) return 'All settled';
  return total > 0 ? `You're owed ${rupees(total)}` : `You owe ${rupees(-total)}`;
};

function Households() {
  const s = useLoad(() => api.households.mine());
  const a = useAction();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<HouseholdKind>('flat');
  const gate = whileLoading(s);
  if (gate) return gate;
  const { households, invites } = s.data!;

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <P muted>Rent, groceries and bills you share: who paid, and who owes whom.</P>
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>

      {invites.map((i) => (
        <Card key={i.memberId}>
          <P>{i.invitedBy} invited you to {i.name} ({HOUSEHOLD_KIND_LABEL[i.kind].toLowerCase()})</P>
          <Row>
            <Button
              small
              title={`Join ${i.name}`}
              busy={a.busy === `join${i.memberId}`}
              onPress={async () => {
                const h = await a.run(`join${i.memberId}`, () => api.households.accept(i.memberId));
                if (!h) return;
                // The accepted invite leaves the list now, not on the next visit.
                s.reload();
                router.push(`/households/${h.id}`);
              }}
            />
            <Button small variant="ghost" title="Decline" onPress={() => a.run(`no${i.memberId}`, async () => { await api.households.decline(i.memberId); await s.reload(); }, 'Invite declined')} />
          </Row>
        </Card>
      ))}

      <H2>Your homes</H2>
      {households.length === 0 ? (
        <Empty title="No shared home yet">Start one below, then invite the people you live with by their phone number.</Empty>
      ) : (
        households.map((h) => (
          <Card key={h.id}>
            <Button variant="ghost" title={h.name} label={`Open ${h.name}`} onPress={() => router.push(`/households/${h.id}`)} />
            <P muted>{HOUSEHOLD_KIND_LABEL[h.kind]} · {h.members} {h.members === 1 ? 'person' : 'people'}</P>
            <P>{balanceLine(h.myBalance.rent, h.myBalance.expenses)}</P>
          </Card>
        ))
      )}

      <Card>
        <H2>Start a shared home</H2>
        <P muted>A flat, a shared room, or your family. Hostels only keeps the record: you pay each other in your own UPI apps.</P>
        <Field label="Name" value={name} onChangeText={setName} maxLength={60} placeholder="Flat 302, Madhapur" />
        <Choice label="Kind" value={kind} options={HOUSEHOLD_KINDS.map((k) => ({ value: k, label: HOUSEHOLD_KIND_LABEL[k] }))} onChange={setKind} />
        <Button
          title="Create"
          disabled={!name.trim()}
          busy={a.busy === 'create'}
          onPress={async () => {
            const h = await a.run('create', () => api.households.create({ name: name.trim(), kind }));
            if (!h) return;
            // Coming back to this list shows the new home, never a filled form that would make a second one.
            setName('');
            s.reload();
            router.push(`/households/${h.id}`);
          }}
        />
      </Card>
    </Screen>
  );
}
