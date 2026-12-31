import { type AdminListing, dateLabel, GENDER_LABEL, HOSTEL_STATUSES, type HostelStatus, titleCase } from '@hostels/shared';
import { Stack } from 'expo-router';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Image, ScrollView, Text } from 'react-native';
import { RoleGate } from '@/components/owner/Gate';
import { Choice, whileLoading } from '@/components/owner/parts';
import { Button, Card, Empty, ErrorText, Field, Loading, Notice, P, Row, Screen, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

export default function AdminListingsScreen() {
  return (
    <RoleGate need="team">
      <Stack.Screen options={{ title: 'Listings' }} />
      <AdminListings />
    </RoleGate>
  );
}

function AdminListings() {
  const [status, setStatus] = useState<HostelStatus>('pending');
  // One call: each listing with its photos and rooms.
  const s = useLoad(async () => ({ list: await api.admin.listingQueue({ status }), status }), [status]);
  const a = useAction();
  const gate = whileLoading(s);
  if (gate) return gate;
  const { list } = s.data!;
  // Cards on screen always belong to the chosen status, so Approve or Reject never shows on a card from the previous tab.
  const current = s.data!.status === status;
  const pick = (next: HostelStatus) => {
    a.setError(null);
    setStatus(next);
  };

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <Choice value={status} options={HOSTEL_STATUSES.map((v) => ({ value: v, label: titleCase(v) }))} onChange={pick} />
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      {!current ? (s.error ? null : <Loading />) : list.length === 0 ? <Empty title={`No ${status} listings`} /> : list.map((h) => <ListingCard key={h.id} h={h} a={a} onDone={s.reload} />)}
    </Screen>
  );
}

function ListingCard({ h, a, onDone }: { h: AdminListing; a: ReturnType<typeof useAction>; onDone: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 17, fontWeight: '700', color: theme.colors.text, flex: 1 }}>{h.name}</Text>
        <StatusBadge status={h.status} />
      </Row>
      <P muted>{h.area} · {GENDER_LABEL[h.genderType]} · +91 {h.contactPhone} · created {dateLabel(h.createdAt)}</P>
      {h.address ? <P muted>{h.address}</P> : null}
      {h.photos.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: theme.spacing.sm }}>
          {h.photos.map((p) => <Image key={p.id} source={{ uri: p.url }} style={{ width: 128, height: 96, borderRadius: theme.radius.sm }} accessibilityLabel={h.name} />)}
        </ScrollView>
      )}
      <P numberOfLines={3}>{h.description || 'No description'}</P>
      <P muted>{h.roomTypes.map((r) => `${r.sharing} ₹${r.monthlyRent} (${r.bedsAvailable}/${r.totalBeds})`).join(' · ') || 'No rooms'}</P>
      {h.status === 'live' && <Button small variant="ghost" title="Public page" onPress={() => router.push(`/hostel/${h.slug}`)} />}
      {h.status === 'pending' && (
        <>
          <Button title="Approve" busy={a.busy === `ok-${h.id}`} onPress={() => a.run(`ok-${h.id}`, async () => { await api.admin.approve(h.id); await onDone(); }, 'Listing is live')} />
          <Field label="Reason to reject" hint="The owner sees this." value={reason} onChangeText={setReason} maxLength={500} placeholder="Why it can't go live" />
          <Button
            title="Reject"
            variant="danger"
            disabled={reason.trim().length < 3}
            busy={a.busy === `no-${h.id}`}
            onPress={() => a.run(`no-${h.id}`, async () => { await api.admin.reject(h.id, reason.trim()); await onDone(); }, 'Listing sent back to the owner')}
          />
        </>
      )}
    </Card>
  );
}
