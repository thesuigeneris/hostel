import { OWNER_PLANS } from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { RoleGate } from '@/components/owner/Gate';
import { HostelHeader, NavRow, whileLoading } from '@/components/owner/parts';
import { Badge, Button, Card, ErrorText, H2, Notice, P, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { missingForSubmit, sectionLocked, sectionsFor, waitingLabel } from '@/lib/owner';
import { useAction } from '@/lib/ownerAction';
import { useLoad } from '@/lib/useLoad';

export default function OwnerHostelScreen() {
  return (
    <RoleGate need="hostel">
      <Stack.Screen options={{ title: 'Manage hostel' }} />
      <OwnerHostel />
    </RoleGate>
  );
}

function OwnerHostel() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useLoad(async () => {
    const [h, summary] = await Promise.all([api.owner.hostel(id), api.owner.issueSummary().catch(() => null)]);
    return { ...h, waiting: summary?.byHostel[id] ?? 0 };
  }, [id]);
  const a = useAction();
  const gate = whileLoading(s);
  if (gate) return gate;
  const h = s.data!;
  const missing = missingForSubmit(h);
  // A manager or warden sees only their sections, and none of the listing steps (PRP-23).
  const owner = h.access === 'owner' || h.access === 'admin';

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <Stack.Screen options={{ title: h.name }} />
      <HostelHeader h={h} />
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>

      {owner && (h.status === 'draft' || h.status === 'rejected') && (
        <Card tone="brand">
          <H2>{h.status === 'rejected' ? 'Fix and resubmit' : 'Ready to go live?'}</H2>
          <P>
            {h.status === 'rejected' && h.rejectionReason ? `Our team said: ${h.rejectionReason}. ` : ''}
            {missing.length ? `Add ${missing.join(' and ')} first.` : 'Send it for review. We usually approve within a day.'}
          </P>
          <Button
            title="Submit for review"
            disabled={missing.length > 0}
            busy={a.busy === 'submit'}
            onPress={() => a.run('submit', async () => s.setData({ ...h, ...(await api.owner.submit(id)) }), 'Sent for review. We usually approve within a day.')}
          />
        </Card>
      )}
      {owner && h.status === 'pending' && <Card tone="food"><P>Your listing is in review. You can keep editing meanwhile.</P></Card>}

      {sectionsFor(h.access).map((sec) => (
        <NavRow
          key={sec.path}
          title={sec.label}
          hint={sec.hint}
          locked={sectionLocked(sec, h.plan) ? OWNER_PLANS[sec.needs!].label : undefined}
          badge={sec.path === 'community' && h.waiting > 0 ? <Badge label={`${h.waiting} waiting`} tone="red" /> : undefined}
          accessibilityHint={sec.path === 'community' && h.waiting > 0 ? waitingLabel(h.waiting) : undefined}
          onPress={() => router.push(`/owner/hostels/${id}/${sec.path}`)}
        />
      ))}
      {h.status === 'live' && (
        <Button title="View public page" variant="secondary" onPress={() => router.push(`/hostel/${h.slug}`)} />
      )}
    </Screen>
  );
}
