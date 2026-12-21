import { dateLabel, EXPENSE_MERCHANTS, type ExpenseMerchant, GROUP_ORDER_MAX_ITEMS, type GroupOrder, istDate, MERCHANT_LABEL, rupees } from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { MerchantMark } from '@/components/households/parts';
import { Choice, whileLoading } from '@/components/owner/parts';
import { Badge, Button, Card, ErrorText, Field, H2, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { checkDeliveryFee, checkOrderItem, checkOrderStart } from '@/lib/households';
import { confirm, useAction } from '@/lib/ownerAction';
import { useLoad } from '@/lib/useLoad';

type ItemDraft = { item: string; amount: string };
const EMPTY_DRAFT: ItemDraft = { item: '', amount: '' };

/** Group orders (PRP-25): members add their items to one delivery, and placing it splits the bill in the ledger. */
export default function HouseholdGroupOrdersScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useLoad(async () => {
    const [h, orders] = await Promise.all([api.households.get(id), api.households.groupOrders(id)]);
    return { h, orders };
  }, [id]);
  const a = useAction();
  const [title, setTitle] = useState('');
  const [merchant, setMerchant] = useState<ExpenseMerchant>('zepto');
  const [drafts, setDrafts] = useState<Record<string, ItemDraft>>({});
  const [fees, setFees] = useState<Record<string, string>>({});
  const gate = whileLoading(s);
  if (gate) return <>{<Stack.Screen options={{ title: 'Group orders' }} />}{gate}</>;
  const { h, orders } = s.data!;
  const names = new Map(h.members.map((m) => [m.id, m.name]));
  const nameOf = (memberId: string) => names.get(memberId) ?? 'Former member';
  const open = orders.filter((o) => o.status === 'open');
  const closed = orders.filter((o) => o.status !== 'open');
  const draftOf = (orderId: string) => drafts[orderId] ?? EMPTY_DRAFT;
  const setDraft = (orderId: string, patch: Partial<ItemDraft>) => setDrafts((d) => ({ ...d, [orderId]: { ...(d[orderId] ?? EMPTY_DRAFT), ...patch } }));
  const shareList = (o: GroupOrder) => o.split.map((x) => `${nameOf(x.memberId)} ${rupees(x.amount)}`).join(' · ');
  const reload = async () => {
    await s.reload();
  };

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <Stack.Screen options={{ title: 'Group orders' }} />
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>

      <Card>
        <H2>Start a group order</H2>
        <P muted>Hostels keeps the list and splits the bill. Whoever starts the order places it in the shop's own app and pays there; each person's share then shows in who owes whom.</P>
        <Field label="What for" value={title} onChangeText={setTitle} maxLength={80} placeholder="Weekend groceries" />
        <Choice label="Shop" value={merchant} options={EXPENSE_MERCHANTS.map((m) => ({ value: m, label: MERCHANT_LABEL[m] }))} onChange={setMerchant} />
        <Button
          title="Start order"
          busy={a.busy === 'start'}
          onPress={() => {
            const checked = checkOrderStart(title, merchant);
            if (!checked.ok) return a.setError(checked.error);
            return a.run(
              'start',
              async () => {
                await api.households.openGroupOrder(id, checked.value);
                setTitle('');
                await reload();
              },
              'Order started. Everyone can add their items now.',
            );
          }}
        />
      </Card>

      <H2>Open orders</H2>
      {open.length === 0 ? <P muted>No open order. Start one and everyone can add what they need.</P> : null}
      {open.map((o) => {
        const isCreator = o.createdBy === h.me;
        const draft = draftOf(o.id);
        return (
          <Card key={o.id}>
            <Row>
              <MerchantMark merchant={o.merchant} />
              <View style={{ flex: 1 }}>
                <P>{o.title}</P>
                <P muted>
                  {MERCHANT_LABEL[o.merchant]} · started by {nameOf(o.createdBy)}
                </P>
              </View>
              <Badge label="Open" tone="food" />
            </Row>

            {o.items.map((i) => (
              <Row key={i.id}>
                <View style={{ flex: 1 }}>
                  <P>{i.item}</P>
                  <P muted>{nameOf(i.memberId)}</P>
                </View>
                <P>{rupees(i.amount)}</P>
                {i.memberId === h.me || isCreator ? (
                  <Button
                    small
                    variant="ghost"
                    title="Remove"
                    label={`Remove ${i.item}`}
                    busy={a.busy === `rm-${i.id}`}
                    onPress={() =>
                      a.run(
                        `rm-${i.id}`,
                        async () => {
                          await api.households.removeOrderItem(id, o.id, i.id);
                          await reload();
                        },
                        'Item removed',
                      )
                    }
                  />
                ) : null}
              </Row>
            ))}
            {o.items.length > 0 ? (
              <P>
                So far {rupees(o.total)} · {shareList(o)}
              </P>
            ) : null}

            {o.items.length < GROUP_ORDER_MAX_ITEMS ? (
              <>
                <Field label="Your item" value={draft.item} onChangeText={(v) => setDraft(o.id, { item: v })} maxLength={80} placeholder="Bread" />
                <Field label="Its price (₹)" value={draft.amount} onChangeText={(v) => setDraft(o.id, { amount: v })} keyboardType="number-pad" maxLength={5} />
                <Button
                  variant="secondary"
                  title="Add item"
                  label={`Add an item to ${o.title}`}
                  busy={a.busy === `add-${o.id}`}
                  onPress={() => {
                    const checked = checkOrderItem(draft.item, draft.amount);
                    if (!checked.ok) return a.setError(checked.error);
                    return a.run(
                      `add-${o.id}`,
                      async () => {
                        await api.households.addOrderItem(id, o.id, checked.value);
                        setDraft(o.id, EMPTY_DRAFT);
                        await reload();
                      },
                      'Item added',
                    );
                  }}
                />
              </>
            ) : (
              <P muted>This order holds the most items it can. Start another for the rest.</P>
            )}

            {isCreator ? (
              <>
                <Field label="Delivery fee (₹)" value={fees[o.id] ?? ''} onChangeText={(v) => setFees((f) => ({ ...f, [o.id]: v }))} keyboardType="number-pad" maxLength={5} placeholder="0" />
                <Row>
                  <Button
                    title="Record and split"
                    label={`Record and split ${o.title}`}
                    disabled={o.items.length === 0}
                    busy={a.busy === `place-${o.id}`}
                    onPress={async () => {
                      const fee = checkDeliveryFee(fees[o.id] ?? '');
                      if (!fee.ok) return a.setError(fee.error);
                      if (!(await confirm("Record this order and split it? Each person's share goes into who owes whom.", 'Record'))) return;
                      await a.run(
                        `place-${o.id}`,
                        async () => {
                          await api.households.placeGroupOrder(id, o.id, fee.value);
                          await reload();
                        },
                        'Order recorded and split. It shows in who owes whom.',
                      );
                    }}
                  />
                  <Button
                    variant="ghost"
                    title="Cancel order"
                    label={`Cancel ${o.title}`}
                    busy={a.busy === `cancel-${o.id}`}
                    onPress={async () => {
                      if (!(await confirm('Cancel this order? Its items are dropped.', 'Cancel order'))) return;
                      await a.run(
                        `cancel-${o.id}`,
                        async () => {
                          await api.households.cancelGroupOrder(id, o.id);
                          await reload();
                        },
                        'Order cancelled',
                      );
                    }}
                  />
                </Row>
              </>
            ) : (
              <P muted>{nameOf(o.createdBy)} places this order and records it once it is paid.</P>
            )}
          </Card>
        );
      })}

      {closed.length > 0 ? <H2>Past orders</H2> : null}
      {closed.map((o) => (
        <Card key={o.id}>
          <Row>
            <MerchantMark merchant={o.merchant} />
            <View style={{ flex: 1 }}>
              <P>{o.title}</P>
              <P muted>
                {MERCHANT_LABEL[o.merchant]}
                {o.placedAt ? ` · ${dateLabel(istDate(new Date(o.placedAt)))}` : ''}
              </P>
            </View>
            {o.status === 'placed' ? <Badge label="Recorded" tone="green" /> : <Badge label="Cancelled" tone="gray" />}
          </Row>
          {o.status === 'placed' ? (
            <>
              <P>
                {rupees(o.total)} · {shareList(o)}
              </P>
              {o.deliverySaving > 0 ? (
                <P muted>
                  One delivery instead of {o.split.length} saved {rupees(o.deliverySaving)} in fees.
                </P>
              ) : null}
            </>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
