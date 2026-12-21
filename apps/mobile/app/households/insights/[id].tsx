import { budgetStatus, EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, type ExpenseCategory, istDate, MERCHANT_LABEL, monthLabel, nudgeText, rupees } from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { MerchantMark, ShareBar } from '@/components/households/parts';
import { Choice, Stat, StatGrid, Stepper, whileLoading } from '@/components/owner/parts';
import { Button, Card, ErrorText, Field, H2, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { checkBudget } from '@/lib/households';
import { shiftMonth } from '@/lib/owner';
import { useAction } from '@/lib/ownerAction';
import { router } from '@/lib/router';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

const BAR_COLORS = { over: theme.colors.danger, near: theme.colors.food, within: theme.colors.brand } as const;

/** A month of the household's spending (PRP-25): what stands out, each kind against its budget, and where it went. */
export default function HouseholdInsightsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const thisMonth = istDate().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const s = useLoad(() => api.households.insights(id, month), [id, month]);
  const a = useAction();
  const [category, setCategory] = useState<ExpenseCategory>('groceries');
  const [amount, setAmount] = useState('');
  const gate = whileLoading(s);
  if (gate) return <>{<Stack.Screen options={{ title: 'Spending' }} />}{gate}</>;
  const v = s.data!;
  const barMax = Math.max(1, ...v.categories.map((c) => Math.max(c.amount, c.budget ?? 0)));
  const budgeted = v.categories.filter((c) => c.budget !== null);

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <Stack.Screen options={{ title: 'Spending' }} />
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      <Stepper
        label={monthLabel(month)}
        onPrev={() => setMonth(shiftMonth(month, -1))}
        onNext={() => {
          if (month < thisMonth) setMonth(shiftMonth(month, 1));
        }}
      />
      <StatGrid>
        <Stat label="Spent" value={rupees(v.total)} />
        <Stat label="Last month" value={rupees(v.lastMonthTotal)} />
      </StatGrid>

      <H2>What stands out</H2>
      {v.nudges.length === 0 ? <P muted>Nothing stands out this month.</P> : null}
      {v.nudges.map((n) => {
        const text = nudgeText(n);
        return (
          <Card key={text} tone={n.kind === 'over_budget' ? 'danger' : 'food'}>
            <P>{text}</P>
          </Card>
        );
      })}

      <H2>By kind</H2>
      {v.categories.length === 0 ? <P muted>Nothing recorded for this month or the one before.</P> : null}
      {v.categories.map((c) => (
        <View key={c.category} style={{ gap: 4 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <P>{EXPENSE_CATEGORY_LABEL[c.category]}</P>
            <P>{rupees(c.amount)}</P>
          </Row>
          <ShareBar
            fraction={c.amount / barMax}
            color={BAR_COLORS[c.budget === null ? 'within' : budgetStatus(c.amount, c.budget)]}
            marker={c.budget === null ? undefined : c.budget / barMax}
          />
          <P muted>
            Last month {rupees(c.lastMonth)} · {c.budget === null ? 'No budget' : `Budget ${rupees(c.budget)}`}
          </P>
        </View>
      ))}

      <H2>Where it went</H2>
      {v.merchants.length === 0 ? <P muted>Say where each expense was bought, and the shops show here.</P> : null}
      {v.merchants.map((m) => (
        <Row key={m.merchant}>
          <MerchantMark merchant={m.merchant} />
          <View style={{ flex: 1 }}>
            <P>{MERCHANT_LABEL[m.merchant]}</P>
            <P muted>{m.orders === 1 ? '1 order' : `${m.orders} orders`}</P>
          </View>
          <P>{rupees(m.amount)}</P>
        </Row>
      ))}

      <Card>
        <H2>Monthly budgets</H2>
        <Choice label="Kind" value={category} options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_CATEGORY_LABEL[c] }))} onChange={setCategory} />
        <Field label="Budget for a month (₹)" value={amount} onChangeText={setAmount} keyboardType="number-pad" maxLength={8} />
        <Button
          variant="secondary"
          title="Save budget"
          busy={a.busy === 'budget'}
          onPress={() => {
            const checked = checkBudget(category, amount);
            if (!checked.ok) return a.setError(checked.error);
            return a.run(
              'budget',
              async () => {
                await api.households.setBudget(id, checked.value);
                setAmount('');
                await s.reload();
              },
              'Budget saved',
            );
          }}
        />
        {budgeted.map((c) => (
          <Row key={c.category} style={{ justifyContent: 'space-between' }}>
            <P>
              {EXPENSE_CATEGORY_LABEL[c.category]}: {rupees(c.budget)}
            </P>
            <Button
              small
              variant="ghost"
              title="Clear"
              label={`Clear the ${EXPENSE_CATEGORY_LABEL[c.category]} budget`}
              busy={a.busy === `clear-${c.category}`}
              onPress={() =>
                a.run(
                  `clear-${c.category}`,
                  async () => {
                    await api.households.setBudget(id, { category: c.category, amount: null });
                    await s.reload();
                  },
                  'Budget cleared',
                )
              }
            />
          </Row>
        ))}
      </Card>

      {v.offers.length > 0 ? <H2>Offers for what you spend on</H2> : null}
      {v.offers.map((o) => (
        <Card key={o.id}>
          <P muted>
            {o.brand.name} · matches your {EXPENSE_CATEGORY_LABEL[o.category].toLowerCase()} spending
          </P>
          <P>{o.title}</P>
          {o.details ? <P muted>{o.details}</P> : null}
          <Button small variant="secondary" title="See the offer" label={`See the offer: ${o.title}`} onPress={() => router.push('/offers')} />
        </Card>
      ))}
    </Screen>
  );
}
