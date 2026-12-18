import { type AdminFlat, dateLabel, FLAT_STATUS_LABEL, FLAT_STATUSES, type FlatStatus, flatSummary, rupees } from '@hostels/shared';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Image, ScrollView, Text } from 'react-native';
import { RoleGate } from '@/components/owner/Gate';
import { Choice, whileLoading } from '@/components/owner/parts';
import { Badge, Button, Card, Empty, ErrorText, Field, H2, Loading, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirm, useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

type Act = (key: string, fn: () => Promise<unknown>, done: string) => void;

/** Flats and rooms (PRP-17): reviewers approve, reject or mark a visit; admins also act on reports. */
export default function AdminFlatsScreen() {
  return (
    <RoleGate need="team">
      <Stack.Screen options={{ title: 'Flats and rooms' }} />
      <AdminFlats />
    </RoleGate>
  );
}

function AdminFlats() {
  const isAdmin = useAuth().user?.role === 'admin';
  const [status, setStatus] = useState<FlatStatus>('pending');
  const s = useLoad(async () => {
    const [flats, reports] = await Promise.all([api.admin.flats(status), isAdmin ? api.admin.flatReports() : Promise.resolve([])]);
    return { flats, reports, status };
  }, [status, isAdmin]);
  const a = useAction();
  const gate = whileLoading(s);
  if (gate) return gate;
  const { flats, reports } = s.data!;
  // Cards on screen always belong to the chosen status, so an action never lands on a card from the previous tab.
  const current = s.data!.status === status;
  const act: Act = (key, fn, done) => a.run(key, async () => { await fn(); await s.reload(); }, done);
  const pick = (next: FlatStatus) => {
    a.setError(null);
    setStatus(next);
  };
  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <P muted>Approve a listing only if the photos look real and nobody is shut out by religion, caste or community.</P>
      <Choice value={status} options={FLAT_STATUSES.map((v) => ({ value: v, label: FLAT_STATUS_LABEL[v] }))} onChange={pick} />
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      {!current ? (s.error ? null : <Loading />) : flats.length === 0 ? <Empty title={status === 'pending' ? 'Nothing waiting for review' : 'None here'} /> : flats.map((f) => <Review key={f.id} f={f} busy={a.busy} act={act} />)}

      {isAdmin && (
        <>
          <H2>Reports</H2>
          {reports.length === 0 ? (
            <Empty title="No open reports" />
          ) : (
            reports.map((r) => (
              <Card key={r.id}>
                <P>{r.flat.title} · {r.flat.area}</P>
                <P muted>{r.reason}</P>
                <Row>
                  <Button
                    small
                    variant="danger"
                    title="Take down"
                    label={`Take down ${r.flat.title}`}
                    busy={a.busy === `down-${r.id}`}
                    onPress={async () => {
                      if (!(await confirm(`Take down ${r.flat.title}? It leaves search at once and the lister sees the report as the reason.`, 'Take down'))) return;
                      act(`down-${r.id}`, () => api.admin.takeDownFlat(r.id), 'Taken down. The lister sees the report as the reason.');
                    }}
                  />
                  <Button
                    small
                    variant="ghost"
                    title="Dismiss"
                    label={`Dismiss the report about ${r.flat.title}`}
                    busy={a.busy === `dismiss-${r.id}`}
                    onPress={async () => {
                      if (!(await confirm(`Dismiss the report about ${r.flat.title}? The listing stays up.`, 'Dismiss'))) return;
                      act(`dismiss-${r.id}`, () => api.admin.dismissFlatReport(r.id), 'Report dismissed');
                    }}
                  />
                </Row>
              </Card>
            ))
          )}
        </>
      )}
    </Screen>
  );
}

function Review({ f, busy, act }: { f: AdminFlat; busy: string | null; act: Act }) {
  const [reason, setReason] = useState('');
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 17, fontWeight: '700', color: theme.colors.text, flex: 1 }}>{f.title}</Text>
        {f.visited ? <Badge label="Visited" tone="green" /> : null}
        {f.reports > 0 ? <Badge label={f.reports === 1 ? '1 report' : `${f.reports} reports`} tone="red" /> : null}
      </Row>
      <P muted>{flatSummary(f)} · {f.area}</P>
      <P>{f.address}</P>
      <P muted>{rupees(f.rent)} a month · deposit {rupees(f.deposit)} · from {dateLabel(f.availableFrom)}</P>
      <P muted>Listed by {f.lister.name || 'someone'} · +91 {f.lister.phone}</P>
      {f.photos.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: theme.spacing.sm }}>
          {f.photos.map((p, i) => <Image key={p} source={{ uri: p }} style={{ width: 128, height: 96, borderRadius: theme.radius.sm }} accessibilityLabel={`${f.title}, photo ${i + 1}`} />)}
        </ScrollView>
      )}
      {f.rules ? <P muted>Rules: {f.rules}</P> : null}
      {f.rejectReason ? <P>Refused: {f.rejectReason}</P> : null}
      <Row>
        {f.status === 'pending' && <Button small title="Approve" label={`Approve ${f.title}`} busy={busy === `ok-${f.id}`} onPress={() => act(`ok-${f.id}`, () => api.admin.approveFlat(f.id), 'Approved: it shows in search for 30 days')} />}
        {!f.visited && f.status !== 'withdrawn' && (
          <Button small variant="secondary" title="Mark visited" label={`Mark ${f.title} as visited`} busy={busy === `visit-${f.id}`} onPress={() => act(`visit-${f.id}`, () => api.admin.flatVisited(f.id), 'Marked as visited')} />
        )}
      </Row>
      {(f.status === 'pending' || f.status === 'live' || f.status === 'expired') && (
        <>
          <Field label={`Why ${f.title} is refused`} hint="The lister sees this." maxLength={500} value={reason} onChangeText={setReason} />
          <Button
            small
            variant="danger"
            title="Reject"
            label={`Reject ${f.title}`}
            disabled={reason.trim().length < 3}
            busy={busy === `no-${f.id}`}
            onPress={async () => {
              // A live listing leaves search at once, so rejecting one asks first; a pending one is not public yet.
              if (f.status === 'live' && !(await confirm(`Reject ${f.title}? It leaves search at once and the lister sees why.`, 'Reject'))) return;
              act(`no-${f.id}`, () => api.admin.rejectFlat(f.id, reason.trim()), 'Rejected. The lister sees why.');
            }}
          />
        </>
      )}
    </Card>
  );
}
