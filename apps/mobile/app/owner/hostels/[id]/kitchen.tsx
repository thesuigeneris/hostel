import { accessAllows, addDays, dateLabel, FOOD_PLANS, istDate, OVERDUE_BILLS_TO_END_PLAN, rupees, SHARING_LABEL, weekday } from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { RoleGate } from '@/components/owner/Gate';
import { HostelHeader, Muted, PausedPartnerNotice, Stat, StatGrid, Stepper, Upsell, whileLoading } from '@/components/owner/parts';
import { Button, Card, Empty, ErrorText, H2, Loading, Notice, P, Row, Screen, StatusBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { hasPlan } from '@/lib/owner';
import { confirm, useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

export default function KitchenScreen() {
  return (
    <RoleGate need="hostel">
      <Stack.Screen options={{ title: 'Kitchen and subscribers' }} />
      <Kitchen />
    </RoleGate>
  );
}

function Kitchen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const today = istDate();
  const [date, setDate] = useState(today);
  const a = useAction();
  const s = useLoad(async () => {
    const h = await api.owner.hostel(id);
    // The plan tier, not the effective plan: a paused Partner still feeds its existing subscribers.
    if (!hasPlan(h.plan.plan, 'partner')) return { h, count: null, subs: null, date };
    // A warden sees the headcount; the subscriber list is for the owner and a manager (PRP-23).
    const [count, subs] = await Promise.all([api.owner.headcount(id, date), accessAllows(h.access, 'subscribers') ? api.owner.subscribers(id) : Promise.resolve(null)]);
    return { h, count, subs, date };
  }, [id, date]);
  const gate = whileLoading(s);
  if (gate) return gate;
  const { h, count, subs } = s.data!;
  // The counts on screen always belong to the date in the label; another date's counts wait for their own load.
  const counted = s.data!.date === date;

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <HostelHeader h={h} />
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      {!count ? <Upsell hostelId={id} plan="partner" feature="Subscriptions and kitchen headcount" /> : (
        <>
          {h.plan.suspended && <PausedPartnerNotice hostelId={id} />}
          <H2>Headcount</H2>
          <Stepper label={`${weekday(date)}, ${dateLabel(date)}${date === today ? ' (today)' : ''}`} onPrev={() => setDate(addDays(date, -1))} onNext={() => setDate(addDays(date, 1))} />
          {counted ? (
            <StatGrid>
              {count.meals.map((m) => (
                <Stat key={m.meal} label={m.meal} value={m.total} hint={`${m.veg} veg · ${m.nonVeg} non-veg${m.skipped > 0 ? ` · ${m.skipped} skipped` : ''}`} />
              ))}
            </StatGrid>
          ) : (
            <Loading />
          )}
          <Muted>Counts lock at each meal's cut-off, so the number you see after it is final.</Muted>

          {subs && <H2>Subscribers</H2>}
          {!subs ? null : subs.length === 0 ? <Empty title="No subscribers yet">Verified partner hostels appear first in search with a Subscribe button.</Empty> : subs.map((sub) => (
            <Card key={sub.subscription.id}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ color: theme.colors.text, fontWeight: '600', flex: 1 }}>{sub.user.name || '—'}</Text>
                <StatusBadge status={sub.subscription.cancelAt ? 'cancelled' : sub.subscription.status} />
              </Row>
              <P muted>
                +91 {sub.user.phone} · {SHARING_LABEL[sub.sharing]} · {FOOD_PLANS[sub.subscription.mealPlan].label}
                {sub.subscription.mealPlan !== 'none' ? ` · ${sub.subscription.diet}` : ''} · since {dateLabel(sub.subscription.startDate)}
                {sub.subscription.cancelAt ? ` · ends ${dateLabel(sub.subscription.cancelAt)}` : ''}
              </P>
              {sub.overdue && (
                <Text style={{ color: theme.colors.danger, fontWeight: '600' }}>
                  Overdue: {rupees(sub.overdue.amount)}, {sub.overdue.bills === 1 ? '1 bill' : `${sub.overdue.bills} bills`} since {dateLabel(sub.overdue.since)}
                </Text>
              )}
              {sub.overdue && sub.overdue.bills >= OVERDUE_BILLS_TO_END_PLAN && !sub.subscription.cancelAt && (h.access === 'owner' || h.access === 'admin') && (
                <Button
                  small
                  variant="secondary"
                  title="End plan for unpaid bills"
                  busy={a.busy === sub.subscription.id}
                  onPress={async () => {
                    if (!(await confirm('End this plan? It stops with the current month and the bed is free after that. What is owed stays owed. If the resident pays it before the last day, the plan goes on.', 'End plan'))) return;
                    await a.run(sub.subscription.id, async () => { await api.owner.endUnpaidPlan(id, sub.subscription.id); await s.reload(); }, 'Plan ended for unpaid bills');
                  }}
                />
              )}
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}
