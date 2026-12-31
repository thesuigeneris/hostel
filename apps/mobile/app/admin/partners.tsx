import { type AdminHostel, type AdminPartnerApplication, DEFAULT_PLATFORM_FEE_PCT, dateLabel, type PartnerStandardId, rupees, standardsFor } from '@hostels/shared';
import { Stack } from 'expo-router';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Text } from 'react-native';
import { RoleGate } from '@/components/owner/Gate';
import { Muted, Toggle, whileLoading } from '@/components/owner/parts';
import { Button, Card, Empty, ErrorText, Field, H2, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { feeOn, parseFee } from '@/lib/owner';
import { useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

export default function AdminPartnersScreen() {
  return (
    <RoleGate need="team">
      <Stack.Screen options={{ title: 'Partners' }} />
      <AdminPartners />
    </RoleGate>
  );
}

function AdminPartners() {
  const s = useLoad(async () => {
    const [applied, verified, recheck] = await Promise.all([
      api.admin.partnerApplications('applied'),
      api.admin.hostels({ partnerStatus: 'verified' }),
      api.admin.hostels({ partnerStatus: 'verified', recheck: true }),
    ]);
    return { applied, verified, recheck };
  });
  const a = useAction();
  // Staff tick the checklist; verifying, declining and fees are an admin's call.
  const isAdmin = useAuth().user?.role === 'admin';
  const gate = whileLoading(s);
  if (gate) return gate;
  const { applied, verified, recheck } = s.data!;

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <P muted>Visit in person before verifying. Tick each brand standard as you check it; progress is saved between visits.</P>
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      <H2>Applications</H2>
      {applied.length === 0 ? <Empty title="No pending applications" /> : applied.map((app) => <Application key={app.id} app={app} a={a} onDone={s.reload} isAdmin={isAdmin} />)}
      {recheck.length > 0 && (
        <>
          <H2>Moved: check again ({recheck.length})</H2>
          <P muted>These partners changed their address, map pin or started serving food after their check. They keep the badge; visit and record the new check.</P>
          {recheck.map((h) => <Recheck key={h.id} h={h} a={a} onDone={s.reload} />)}
        </>
      )}
      <H2>Verified partners</H2>
      {verified.length === 0 ? <P muted>None yet.</P> : verified.map((h) => {
        // Null for staff: the API never sends them the fee.
        const fee = h.platformFeePct;
        return fee === null ? (
          <Card key={h.id}>
            <Text style={{ fontWeight: '600', color: theme.colors.text }}>{h.name}</Text>
            <P muted>{h.area}</P>
          </Card>
        ) : (
          <FeeRow key={`${h.id}-${fee}`} h={h} fee={fee} a={a} onDone={s.reload} />
        );
      })}
    </Screen>
  );
}

function Application({ app, a, onDone, isAdmin }: { app: AdminPartnerApplication; a: ReturnType<typeof useAction>; onDone: () => void; isAdmin: boolean }) {
  const h = app.hostel;
  const standards = standardsFor(h.foodAvailable);
  const [checked, setChecked] = useState<PartnerStandardId[]>(app.checklist);
  const [note, setNote] = useState(app.note);
  const [fee, setFee] = useState(String(DEFAULT_PLATFORM_FEE_PCT));
  const [reason, setReason] = useState('');
  const pct = parseFee(fee);
  const done = standards.filter((st) => checked.includes(st.id)).length;
  const toggle = (id: PartnerStandardId, on: boolean) => setChecked((c) => (on ? [...c, id] : c.filter((x) => x !== id)));
  return (
    <Card>
      <Text style={{ fontWeight: '700', color: theme.colors.text, fontSize: 16 }}>{h.name}</Text>
      <P muted>{h.area} · owner {app.owner.name || '—'} +91 {app.owner.phone} · applied {dateLabel(app.appliedAt)}</P>
      {h.status === 'live' && <Button small variant="ghost" title="Public page" onPress={() => router.push(`/hostel/${h.slug}`)} />}
      <Text style={{ fontWeight: '600', color: theme.colors.text }}>Brand standards · {done} of {standards.length} checked</Text>
      {standards.map((st) => <Toggle key={st.id} label={st.label} value={checked.includes(st.id)} onChange={(on) => toggle(st.id, on)} />)}
      <Field label="Visit notes" hint="Only our team sees these." value={note} onChangeText={setNote} multiline maxLength={1000} />
      <Button
        title="Save progress"
        variant="secondary"
        busy={a.busy === `c-${h.id}`}
        onPress={() => a.run(`c-${h.id}`, async () => { await api.admin.saveChecklist(h.id, checked, note); await onDone(); }, 'Inspection progress saved')}
      />
      {isAdmin && (
        <>
          <Field label="Platform fee %" hint="0 to 50, in steps of 0.5." value={fee} onChangeText={setFee} keyboardType="decimal-pad" maxLength={4} />
          <Button
            title="Verify partner"
            disabled={pct === null || done < standards.length}
            busy={a.busy === `v-${h.id}`}
            onPress={() => a.run(`v-${h.id}`, async () => { await api.admin.verifyPartner(h.id, pct!, { checklist: checked, note }); await onDone(); }, 'Partner verified')}
          />
          {done < standards.length && <Muted>Tick every standard to verify.</Muted>}
          <Field label="Reason to decline" hint="The owner sees this." value={reason} onChangeText={setReason} maxLength={500} />
          <Button
            title="Decline"
            variant="danger"
            disabled={reason.trim().length < 3}
            busy={a.busy === `r-${h.id}`}
            onPress={() => a.run(`r-${h.id}`, async () => { await api.admin.rejectPartner(h.id, reason.trim()); await onDone(); }, 'Application declined')}
          />
        </>
      )}
    </Card>
  );
}

function FeeRow({ h, fee: current, a, onDone }: { h: AdminHostel; fee: number; a: ReturnType<typeof useAction>; onDone: () => void }) {
  const [fee, setFee] = useState(String(current));
  const pct = parseFee(fee);
  return (
    <Card>
      <Text style={{ fontWeight: '600', color: theme.colors.text }}>{h.name}</Text>
      <P muted>{h.area}</P>
      <Row style={{ flexWrap: 'nowrap', alignItems: 'flex-end' }}>
        <Field label="Fee %" value={fee} onChangeText={setFee} keyboardType="decimal-pad" maxLength={4} style={{ width: 90 }} />
        <Button small title="Save" variant="secondary" disabled={pct === null || pct === current} busy={a.busy === `f-${h.id}`} onPress={() => a.run(`f-${h.id}`, async () => { await api.admin.setFee(h.id, pct!); await onDone(); }, 'Fee updated')} />
      </Row>
      {pct !== null && <Muted>On {rupees(10000)} rent = {rupees(feeOn(10000, pct))}</Muted>}
    </Card>
  );
}

function Recheck({ h, a, onDone }: { h: AdminHostel; a: ReturnType<typeof useAction>; onDone: () => void }) {
  const standards = standardsFor(h.foodAvailable);
  const [checked, setChecked] = useState<PartnerStandardId[]>([]);
  const [note, setNote] = useState('');
  const done = standards.filter((st) => checked.includes(st.id)).length;
  const toggle = (id: PartnerStandardId, on: boolean) => setChecked((c) => (on ? [...c, id] : c.filter((x) => x !== id)));
  return (
    <Card>
      <Text style={{ fontWeight: '700', color: theme.colors.text, fontSize: 16 }}>{h.name}</Text>
      <P muted>{h.area} · {h.address || 'no address'} · check due since {h.partnerRecheckSince ? dateLabel(h.partnerRecheckSince) : '—'}</P>
      <Button small variant="ghost" title="See what changed" onPress={() => router.push('/admin/changes')} />
      <Text style={{ fontWeight: '600', color: theme.colors.text }}>Brand standards at the new place · {done} of {standards.length} checked</Text>
      {standards.map((st) => <Toggle key={st.id} label={st.label} value={checked.includes(st.id)} onChange={(on) => toggle(st.id, on)} />)}
      <Field label="What you checked" hint="Saved with the check; only our team sees it." value={note} onChangeText={setNote} multiline maxLength={1000} />
      <Button
        title="Record the new check"
        disabled={done < standards.length || note.trim().length < 3}
        busy={a.busy === `r-${h.id}`}
        onPress={() => a.run(`r-${h.id}`, async () => { await api.admin.recheckPartner(h.id, checked, note.trim()); await onDone(); }, 'New check recorded')}
      />
      {done < standards.length && <Muted>Tick every standard to record the check.</Muted>}
    </Card>
  );
}
