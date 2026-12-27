import {
  dateLabel,
  FOOD_PLANS,
  type Invoice,
  type IssueView,
  type MyMenu,
  type MyResidency,
  type MySubscription,
  NO_CREDIT_REASON,
  rupees,
  SHARING_LABEL,
  weekday,
  rentChangeText,
} from '@hostels/shared';
import { router } from '@/lib/router';
import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, Empty, ErrorState, ErrorText, H2, Loading, Notice, P, Row, Screen, StatusBadge } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirm } from '@/lib/confirm';
import { openPayment } from '@/lib/pay';
import { hasUnseenRent, newUpdatesAt } from '@/lib/signals';
import { groupStays, skipControl } from '@/lib/stay';
import { theme } from '@/lib/theme';
import { useClearOnLeave } from '@/lib/useClearOnLeave';
import { useLoad, useReloadOnReturn } from '@/lib/useLoad';

type Data = { mine: MySubscription | null; menu: MyMenu | null; invoices: Invoice[]; stays: MyResidency[]; myIssues: IssueView[]; userId: string };

const lifeTab = (hostelId: string, tab: string) => router.push({ pathname: '/home/[hostelId]', params: { hostelId, tab } });

export default function MyStay() {
  const { user, ready } = useAuth();
  const { data, error, loading, refreshing, refresh, reload } = useLoad<Data | null>(async () => {
    if (!user) return null;
    // Any role can hold a plan: an owner may live in someone else's hostel.
    const [mine, stays, invoices, myIssues] = await Promise.all([
      api.me.subscription(),
      api.me.residencies(),
      api.me.invoices(),
      api.resident.myIssues().catch(() => []),
    ]);
    const active = mine?.subscription.status === 'active';
    const menu = active && mine.subscription.mealPlan !== 'none' ? await api.me.menu(7).catch(() => null) : null;
    return { mine, menu, invoices, stays, myIssues, userId: user.id };
  }, [user?.id]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  useClearOnLeave(setActionError, setOk);
  useReloadOnReturn(reload);
  const inFlight = useRef(false);

  async function act(key: string, fn: () => Promise<unknown>, done?: string) {
    // One change at a time: a second tap, or another button, waits until this one has finished.
    if (inFlight.current) return;
    inFlight.current = true;
    setBusyKey(key);
    setActionError(null);
    setOk(null);
    try {
      await fn();
      if (done) setOk(done);
      await reload();
    } catch (e) {
      setActionError(errorMessage(e));
      // The screen may be out of date (answered elsewhere, cut-off passed): show what is true now.
      await reload();
    } finally {
      inFlight.current = false;
      setBusyKey(null);
    }
  }

  // Data loaded for someone else, such as before this person logged in, is not shown while theirs loads.
  const stale = !!user && data?.userId !== user.id;
  if (!ready || (user && loading) || (stale && !error)) return <Loading />;
  if (!user) {
    return (
      <Screen>
        <Empty title="Your stay lives here">Log in to see your plan, this week's menu, bills and your hostel community.</Empty>
        <Button title="Log in" onPress={() => router.push({ pathname: '/login', params: { next: '/stay' } })} />
      </Screen>
    );
  }
  if (!data || stale) return <Screen refreshing={refreshing} onRefresh={refresh}><ErrorState message={error} onRetry={reload} /></Screen>;
  const { mine, menu, invoices, stays } = data;
  const sub = mine?.subscription;
  const due = invoices.find((i) => i.status === 'due');
  const { invites, current, past } = groupStays(stays);
  const pay = (i: Invoice) => act(`pay${i.id}`, () => openPayment(i.id));
  const noCredit = menu?.noCreditFrom && menu.days.some((d) => d.date >= menu.noCreditFrom!);

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <ErrorText>{actionError ?? error}</ErrorText>
      <Notice>{ok}</Notice>

      {due && (
        <Card tone="food">
          <Text style={{ fontWeight: '700', color: theme.colors.text }}>{due.isOverdue ? 'Your bill is overdue' : 'A bill is ready'}</Text>
          <P>{rupees(due.totalAmount)} for {dateLabel(due.periodStart)} – {dateLabel(due.periodEnd)}, due {dateLabel(due.dueDate)}</P>
          <Button title={`Pay ${rupees(due.totalAmount)}`} variant="food" busy={busyKey === `pay${due.id}`} disabled={!!busyKey} onPress={() => pay(due)} />
          <P muted>Payment opens in your browser. Pull down to refresh when you're back.</P>
        </Card>
      )}

      {invites.map((s) => (
        <Card key={s.id} tone="brand">
          <Text accessibilityRole="header" style={{ fontWeight: '700', color: theme.colors.text }}>{s.hostel.name} added you as a resident</Text>
          <P>Since {dateLabel(s.startDate)}, in {s.hostel.area}. Accept to join the hostel community and report issues. You can review the hostel after two weeks here.</P>
          <Row>
            <Button
              small
              title="Accept"
              label={`Accept: join ${s.hostel.name}`}
              busy={busyKey === `acc${s.id}`}
              disabled={!!busyKey}
              onPress={() => act(`acc${s.id}`, () => api.me.acceptResidency(s.id), 'Welcome! You can now see your hostel community.')}
            />
            <Button
              small
              variant="ghost"
              title="Not me"
              label={`Not me: decline the invite from ${s.hostel.name}`}
              busy={busyKey === `dec${s.id}`}
              disabled={!!busyKey}
              onPress={() =>
                confirm(`Decline the invite from ${s.hostel.name}?`, 'They would have to add you again.', () => act(`dec${s.id}`, () => api.me.declineResidency(s.id), 'Invite declined'), 'Decline')
              }
            />
          </Row>
        </Card>
      ))}

      {mine && sub ? (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Pressable accessibilityRole="link" onPress={() => router.push(`/hostel/${mine.hostel.slug}`)}><H2>{mine.hostel.name}</H2></Pressable>
            <StatusBadge status={sub.status} />
          </Row>
          <P>{mine.hostel.area} · {SHARING_LABEL[mine.roomType.sharing]} · {FOOD_PLANS[sub.mealPlan].label}{sub.mealPlan !== 'none' ? ` (${sub.diet})` : ''}</P>
          <P muted>Member since {dateLabel(sub.startDate)} · this period {dateLabel(mine.currentPeriod.start)} – {dateLabel(mine.currentPeriod.end)} · rent {rupees(mine.rent)} /month</P>
          {mine.rentChanges.map((c) => (
            <Card key={`${c.room} ${c.from}`} tone="brand">
              <P>{rentChangeText(c)}</P>
            </Card>
          ))}
          {sub.cancelAt && <Badge label={`Ends ${dateLabel(sub.cancelAt)} · ${sub.endReason === 'unpaid' ? 'unpaid bills' : 'no more bills'}`} tone="food" />}
          {sub.endReason === 'unpaid' && <P>The hostel ended your plan for unpaid bills. Pay every overdue bill by that day and your plan goes on.</P>}
          {sub.status === 'active' && sub.endReason === 'unpaid' && (
            <Row>
              <Button
                small
                variant="ghost"
                title="Leave anyway"
                busy={busyKey === 'cancel'}
                disabled={!!busyKey}
                onPress={() =>
                  confirm('Leave on that day anyway?', "Paying what you owe then settles it and won't keep your plan.", () =>
                    act('cancel', () => api.me.cancelSubscription(), 'Your plan ends on that day.'),
                  )
                }
              />
            </Row>
          )}
          {sub.status === 'pending' && due && <P>Pay the first bill to confirm your bed. Unpaid holds are released after 30 minutes.</P>}
          {mine.cancelledMove && (
            <Card tone="brand">
              <P>
                Your move to {mine.cancelledMove.toHostelName} on {dateLabel(mine.cancelledMove.moveDate)} was cancelled — {mine.cancelledMove.cancelReason}. You're
                staying at {mine.hostel.name}, and your bills are for this room.
              </P>
            </Card>
          )}
          {mine.scheduledMove && (
            <View style={{ gap: theme.spacing.xs }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <P>
                  Moving to {mine.scheduledMove.toHostelName}
                  {mine.scheduledMove.toSharing ? ` (${SHARING_LABEL[mine.scheduledMove.toSharing]})` : ''} on {dateLabel(mine.scheduledMove.moveDate)}
                </P>
                <Button
                  small
                  variant="secondary"
                  title="Cancel move"
                  busy={busyKey === 'move'}
                  disabled={!!busyKey}
                  onPress={() =>
                    confirm('Cancel this move?', 'The bed held for you there is released.', () => act('move', () => api.me.cancelMove(mine.scheduledMove!.id), 'Move cancelled'), 'Cancel move')
                  }
                />
              </Row>
              {!mine.scheduledMove.toHostelOpen && (
                <P muted>{mine.scheduledMove.toHostelName} isn't taking new residents right now. If that's still so on the move date, the move is cancelled and you stay here.</P>
              )}
            </View>
          )}
          {mine.scheduledFoodChange && (
            <Row style={{ justifyContent: 'space-between' }}>
              <P>
                Food plan changes to {FOOD_PLANS[mine.scheduledFoodChange.mealPlan].label}
                {mine.scheduledFoodChange.mealPlan !== 'none' ? ` (${mine.scheduledFoodChange.diet})` : ''} from {dateLabel(mine.scheduledFoodChange.effectiveFrom)}, with that bill.
              </P>
              <Button
                small
                variant="secondary"
                title="Keep my current plan"
                busy={busyKey === 'food'}
                disabled={!!busyKey}
                onPress={() => act('food', () => api.me.cancelFoodPlanChange(mine.scheduledFoodChange!.id), 'Food plan change cancelled. Your plan stays as it is.')}
              />
            </Row>
          )}
          {sub.status === 'active' && !sub.cancelAt && (
            <Row>
              {!mine.scheduledMove && <Button small variant="secondary" title="Move hostel or room" onPress={() => router.push('/move')} />}
              <Button small variant="secondary" title="Change food plan" onPress={() => router.push('/food-plan')} />
              <Button small variant="secondary" title="Hostel community" onPress={() => router.push(`/home/${mine.hostel.id}`)} />
              <Button
                small
                variant="ghost"
                title="Cancel plan"
                busy={busyKey === 'cancel'}
                disabled={!!busyKey}
                onPress={() => confirm('Cancel your plan?', 'It ends at the close of this billing period. Your bed is released then.', () => act('cancel', () => api.me.cancelSubscription(), 'Your plan will end at the close of the current billing period.'))}
              />
            </Row>
          )}
        </Card>
      ) : user.role === 'tenant' && current.length === 0 && invites.length === 0 ? (
        <Card>
          <Empty title="You're not linked to a hostel yet">Subscribe to a verified hostel for one monthly bill with no advance, or ask your hostel owner to add your phone number.</Empty>
          <Button title="Browse verified hostels" onPress={() => router.push({ pathname: '/', params: { verified: 'true' } })} />
        </Card>
      ) : null}

      {menu && (
        <View style={{ gap: theme.spacing.sm }}>
          <H2>Meals</H2>
          <P muted>Skip before the cut-off (IST) and the credit comes off your next bill.</P>
          {noCredit ? (
            <Card tone="food">
              <P>{NO_CREDIT_REASON}. Skipping still tells the kitchen to cook less.</P>
            </Card>
          ) : null}
          {menu.days.map((d) => (
            <Card key={d.date}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '700', color: theme.colors.text }}>{weekday(d.date)}, {dateLabel(d.date)}</Text>
                {d.theme ? <Badge label={d.theme} tone="food" /> : null}
              </Row>
              {d.meals.filter((m) => m.inPlan).map((m) => {
                const key = `${d.date}|${m.meal}`;
                const dish = (menu.diet === 'non-veg' && m.nonVegDish) || m.vegDish || 'Menu not posted yet';
                const skip = skipControl(d, m);
                return (
                  <Row key={m.meal} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '600', color: theme.colors.text, textTransform: 'capitalize' }}>{m.meal}</Text>
                      <Text style={{ color: m.skipped ? theme.colors.muted : theme.colors.soft, textDecorationLine: m.skipped ? 'line-through' : 'none' }}>{dish}</Text>
                      <Text style={{ color: theme.colors.muted, fontSize: 12 }}>{m.skipped ? `${skip.skippedNote} · ` : ''}{skip.until}</Text>
                    </View>
                    {m.canChange ? (
                      <Button
                        small
                        variant={m.skipped ? 'secondary' : 'ghost'}
                        title={skip.title}
                        label={skip.a11y}
                        busy={busyKey === key}
                        disabled={!!busyKey}
                        onPress={() => act(key, () => (m.skipped ? api.me.unskip(d.date, m.meal) : api.me.skip({ date: d.date, meal: m.meal })))}
                      />
                    ) : (
                      <Text style={{ color: theme.colors.muted, fontSize: 12 }}>Locked</Text>
                    )}
                  </Row>
                );
              })}
            </Card>
          ))}
        </View>
      )}

      {current.length > 0 && (
        <View style={{ gap: theme.spacing.sm }}>
          <H2>Hostel life</H2>
          {current.map((s) => (
            <Card key={s.id}>
              <Pressable accessibilityRole="link" onPress={() => router.push(`/home/${s.hostel.id}`)}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text style={{ fontWeight: '700', color: theme.colors.text }}>{s.hostel.name}</Text>
                  <StatusBadge status={s.status} />
                </Row>
                <P muted>{s.hostel.area} · since {dateLabel(s.startDate)} · community, issues and neighbours</P>
              </Pressable>
              <Row>
                <Button small title="Open" label={`Open ${s.hostel.name}`} onPress={() => router.push(`/home/${s.hostel.id}`)} />
                {hasUnseenRent(s) && <Button small variant="food" title="Rent reminder" label={`Rent reminder from ${s.hostel.name}`} onPress={() => router.push(`/home/${s.hostel.id}`)} />}
                {newUpdatesAt(data.myIssues, s.hostel.id) > 0 && (
                  <Button
                    small
                    title={`${newUpdatesAt(data.myIssues, s.hostel.id)} new on your issues`}
                    label={`${newUpdatesAt(data.myIssues, s.hostel.id)} of your issues at ${s.hostel.name} have new updates`}
                    onPress={() => lifeTab(s.hostel.id, 'issues')}
                  />
                )}
                <Button small variant="secondary" title="Report an issue" onPress={() => lifeTab(s.hostel.id, 'issues')} />
                {s.canReview && <Button small variant="secondary" title={s.hasReview ? 'Edit review' : 'Write a review'} onPress={() => lifeTab(s.hostel.id, 'review')} />}
                {s.source === 'owner' && (
                  <Button
                    small
                    variant="ghost"
                    title="I've moved out"
                    busy={busyKey === `out${s.id}`}
                    disabled={!!busyKey}
                    onPress={() =>
                      confirm(
                        `Mark yourself as moved out of ${s.hostel.name}?`,
                        'You leave its community board. You can still review your stay and read issues you reported.',
                        () => act(`out${s.id}`, () => api.me.moveOut(s.id), 'Marked as moved out. You can still review your stay.'),
                      )
                    }
                  />
                )}
              </Row>
              {!s.canReview && s.reviewBlockedReason ? <P muted>Reviews: {s.reviewBlockedReason}.</P> : null}
            </Card>
          ))}
        </View>
      )}

      {invoices.length > 0 && (
        <View style={{ gap: theme.spacing.sm }}>
          <H2>Bills</H2>
          {invoices.map((i) => (
            <Card key={i.id}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '600', color: theme.colors.text }}>{dateLabel(i.periodStart)} – {dateLabel(i.periodEnd)}</Text>
                <StatusBadge status={i.isOverdue ? 'overdue' : i.status} />
              </Row>
              <P muted>Rent {rupees(i.rentAmount)} · food {rupees(i.foodAmount)}{i.creditAmount ? ` · skipped-meal credit −${rupees(i.creditAmount)}` : ''}</P>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ fontWeight: '700', color: theme.colors.text }}>{rupees(i.totalAmount)}</Text>
                {i.status === 'due' ? (
                  <Button small variant="food" title="Pay" label={`Pay ${rupees(i.totalAmount)} for ${dateLabel(i.periodStart)} – ${dateLabel(i.periodEnd)}`} busy={busyKey === `pay${i.id}`} disabled={!!busyKey} onPress={() => pay(i)} />
                ) : (
                  <P muted>{i.status === 'paid' ? `Paid${i.paidAt ? ` ${dateLabel(i.paidAt)}` : ''}` : 'Replaced by a newer bill'}</P>
                )}
              </Row>
              {i.status === 'paid' && (
                <Button small variant="ghost" title="Receipt" label={`Receipt for ${dateLabel(i.periodStart)} – ${dateLabel(i.periodEnd)}`} onPress={() => router.push(`/receipt/${i.id}`)} />
              )}
            </Card>
          ))}
        </View>
      )}

      {past.length > 0 && (
        <View style={{ gap: theme.spacing.sm }}>
          <H2>Places you've lived</H2>
          {past.map((s) => (
            <Card key={s.id}>
              <Pressable accessibilityRole="link" onPress={() => router.push(`/hostel/${s.hostel.slug}`)}>
                <Text style={{ fontWeight: '700', color: theme.colors.text }}>{s.hostel.name}</Text>
                <P muted>{dateLabel(s.startDate)} – {dateLabel(s.endDate)}</P>
              </Pressable>
              <Row>
                {hasUnseenRent(s) && <Button small variant="food" title="Rent reminder" label={`Rent reminder from ${s.hostel.name}`} onPress={() => router.push(`/home/${s.hostel.id}`)} />}
                <Button
                  small
                  variant={newUpdatesAt(data.myIssues, s.hostel.id) > 0 ? 'secondary' : 'ghost'}
                  title={newUpdatesAt(data.myIssues, s.hostel.id) > 0 ? `Your issues (${newUpdatesAt(data.myIssues, s.hostel.id)} new)` : 'Your issues'}
                  label={`Your issues at ${s.hostel.name}${newUpdatesAt(data.myIssues, s.hostel.id) > 0 ? `, ${newUpdatesAt(data.myIssues, s.hostel.id)} with new updates` : ''}`}
                  onPress={() => lifeTab(s.hostel.id, 'issues')}
                />
                {s.canReview ? (
                  <Button small variant="secondary" title={s.hasReview ? 'Edit review' : 'Review your stay'} onPress={() => lifeTab(s.hostel.id, 'review')} />
                ) : s.hasReview ? <Badge label="Reviewed" tone="green" /> : null}
              </Row>
              {!s.canReview && !s.hasReview && s.reviewBlockedReason ? <P muted>Reviews: {s.reviewBlockedReason}.</P> : null}
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}
