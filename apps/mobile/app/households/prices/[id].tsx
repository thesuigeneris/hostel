import { DELIVERY_LABEL, DELIVERY_SPEEDS, type DeliverySpeed, dateLabel, EXPENSE_MERCHANTS, type ExpenseMerchant, MERCHANT_LABEL, rupees } from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { MerchantMark, ShareBar } from '@/components/households/parts';
import { Choice, whileLoading } from '@/components/owner/parts';
import { Badge, Button, Card, Empty, ErrorText, Field, H2, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { checkPrice } from '@/lib/households';
import { useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

/** The prices members noted for one item at each shop (PRP-25), cheapest first, with what waiting saves. */
export default function HouseholdPricesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [term, setTerm] = useState('');
  const [query, setQuery] = useState('');
  const home = useLoad(() => api.households.get(id), [id]);
  const board = useLoad(() => api.households.prices(id, query || undefined), [id, query]);
  const a = useAction();
  const [item, setItem] = useState('');
  const [merchant, setMerchant] = useState<ExpenseMerchant>('zepto');
  const [price, setPrice] = useState('');
  const [delivery, setDelivery] = useState<DeliverySpeed>('instant');
  const gate = whileLoading(home) ?? whileLoading(board);
  if (gate) return <>{<Stack.Screen options={{ title: 'Prices' }} />}{gate}</>;
  const h = home.data!;
  const items = board.data!;
  const names = new Map(h.members.map((m) => [m.id, m.name]));

  return (
    <Screen refreshing={board.refreshing} onRefresh={board.refresh}>
      <Stack.Screen options={{ title: 'Prices' }} />
      <ErrorText>{a.error ?? board.error ?? home.error}</ErrorText>
      <Notice>{a.ok}</Notice>

      <Card>
        <H2>Note a price</H2>
        <P muted>Hostels does not read prices from any shop. These are the prices members saw in each app.</P>
        <Field label="Item" value={item} onChangeText={setItem} maxLength={80} placeholder="Toned milk 1 litre" />
        <Choice label="Shop" value={merchant} options={EXPENSE_MERCHANTS.map((m) => ({ value: m, label: MERCHANT_LABEL[m] }))} onChange={setMerchant} />
        <Field label="Price (₹)" value={price} onChangeText={setPrice} keyboardType="number-pad" maxLength={7} />
        <Choice label="Delivery" value={delivery} options={DELIVERY_SPEEDS.map((d) => ({ value: d, label: DELIVERY_LABEL[d] }))} onChange={setDelivery} />
        <Button
          title="Note price"
          busy={a.busy === 'note'}
          onPress={() => {
            const checked = checkPrice({ item, merchant, price, delivery });
            if (!checked.ok) return a.setError(checked.error);
            return a.run(
              'note',
              async () => {
                await api.households.notePrice(id, checked.value);
                setItem('');
                setPrice('');
                await board.reload();
              },
              'Price noted',
            );
          }}
        />
      </Card>

      <Field label="Search items" value={term} onChangeText={setTerm} maxLength={80} returnKeyType="search" onSubmitEditing={() => setQuery(term.trim())} />
      <Row>
        <Button small variant="secondary" title="Search" onPress={() => setQuery(term.trim())} />
        {query ? (
          <Button
            small
            variant="ghost"
            title="Show every item"
            onPress={() => {
              setTerm('');
              setQuery('');
            }}
          />
        ) : null}
      </Row>

      {items.length === 0 ? <Empty title={query ? `No item matches "${query}"` : 'No prices yet'}>Note what an item costs on two or more apps and they line up here.</Empty> : null}
      {items.map((b) => {
        const maxPrice = b.quotes[b.quotes.length - 1]!.price;
        return (
          <Card key={b.key}>
            <H2>{b.item}</H2>
            {b.cheapestNow && b.waitSaving > 0 ? (
              <Card tone="brand">
                <P>
                  Need it now: {MERCHANT_LABEL[b.cheapestNow.merchant]} at {rupees(b.cheapestNow.price)}. Can wait: {MERCHANT_LABEL[b.cheapest.merchant]}{' '}
                  {DELIVERY_LABEL[b.cheapest.delivery].toLowerCase()} saves {rupees(b.waitSaving)}.
                </P>
              </Card>
            ) : null}
            {b.quotes.map((p) => (
              <View key={p.id} style={{ gap: 4 }}>
                <Row>
                  <MerchantMark merchant={p.merchant} />
                  <View style={{ flex: 1 }}>
                    <P>{MERCHANT_LABEL[p.merchant]}</P>
                    <P muted>
                      {DELIVERY_LABEL[p.delivery]} · {names.get(p.notedBy) ?? 'Former member'} · {dateLabel(p.notedOn)}
                    </P>
                  </View>
                  <P>{rupees(p.price)}</P>
                </Row>
                {p.id === b.cheapest.id ? <Badge label="Cheapest" tone="green" /> : null}
                {p.id === b.cheapestNow?.id && p.id !== b.cheapest.id ? <Badge label="Cheapest in minutes" tone="food" /> : null}
                <ShareBar fraction={p.price / maxPrice} color={p.id === b.cheapest.id ? theme.colors.brand : theme.colors.muted} />
                {p.notedBy === h.me ? (
                  <Button
                    small
                    variant="ghost"
                    title="Remove"
                    label={`Remove the ${MERCHANT_LABEL[p.merchant]} price for ${b.item}`}
                    busy={a.busy === `rm-${p.id}`}
                    onPress={() =>
                      a.run(
                        `rm-${p.id}`,
                        async () => {
                          await api.households.removePrice(id, p.id);
                          await board.reload();
                        },
                        'Price removed',
                      )
                    }
                  />
                ) : null}
              </View>
            ))}
          </Card>
        );
      })}
    </Screen>
  );
}
