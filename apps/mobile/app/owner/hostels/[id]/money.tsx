import { ApiError, dateLabel, HOSTEL_EXPENSE_CATEGORIES, HOSTEL_EXPENSE_CATEGORY_LABEL, type HostelExpenseCategory, istDate, monthLabel, monthOf, type ProfitLine, rupees } from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { RoleGate } from '@/components/owner/Gate';
import { Choice, HostelHeader, Stepper, Upsell, whileLoading } from '@/components/owner/parts';
import { Button, Card, Empty, ErrorText, Field, H2, Loading, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { isDate, shiftMonth } from '@/lib/owner';
import { confirm, useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

const categories = HOSTEL_EXPENSE_CATEGORIES.map((c) => ({ value: c, label: HOSTEL_EXPENSE_CATEGORY_LABEL[c] }));

export default function MoneyScreen() {
  return (
    <RoleGate need="owner">
      <Stack.Screen options={{ title: 'Expenses and profit' }} />
      <Money />
    </RoleGate>
  );
}

/** Expenses and a month's profit (PRP-21): only numbers the owner entered or Hostels recorded, each line named. */
function Money() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const today = istDate();
  const [month, setMonth] = useState(monthOf(today));
  const s = useLoad(async () => {
    const h = await api.owner.hostel(id);
    const locked = (e: unknown) => (e instanceof ApiError && e.code === 'plan_required' ? null : Promise.reject(e));
    const [profit, expenses] = await Promise.all([api.owner.profit(id, month).catch(locked), api.owner.expenses(id, month).catch(locked)]);
    return { h, profit, expenses, month };
  }, [id, month]);
  const a = useAction();
  const [spentOn, setSpentOn] = useState(today);
  const [category, setCategory] = useState<HostelExpenseCategory>('electricity');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const gate = whileLoading(s);
  if (gate) return gate;
  // Figures and expenses are shown and changed only for the month that was loaded.
  if (s.data!.month !== month) return <Loading />;
  const { h, profit, expenses } = s.data!;
  if (!profit || !expenses) {
    return (
      <Screen>
        <HostelHeader h={h} />
        <Upsell hostelId={id} plan="pro" feature="Expenses and profit" suspended={h.plan.suspended} />
      </Screen>
    );
  }

  const add = () =>
    a.run('add', async () => {
      await api.owner.addExpense(id, { spentOn: spentOn.trim(), category, amount: Number(amount), note: note.trim() });
      setAmount('');
      setNote('');
      await s.reload();
    }, 'Expense added');

  async function remove(expenseId: string) {
    if (!(await confirm('Delete this expense? Add it again if it was right.', 'Delete'))) return;
    a.run(`del-${expenseId}`, async () => {
      await api.owner.deleteExpense(id, expenseId);
      await s.reload();
    }, 'Expense deleted');
  }

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <HostelHeader h={h} />
      <Stepper label={monthLabel(month)} onPrev={() => setMonth(shiftMonth(month, -1))} onNext={() => setMonth(shiftMonth(month, 1))} />
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      <Card>
        <Lines title="Money in" lines={profit.income} total={profit.totalIncome} />
        <Lines title="Money out" lines={profit.costs} total={profit.totalCosts} />
        <Text style={{ fontSize: 18, fontWeight: '700', color: profit.profit < 0 ? theme.colors.danger : theme.colors.brand }}>
          {profit.profit < 0 ? 'Loss' : 'Profit'}: {rupees(Math.abs(profit.profit))}
        </Text>
        <P muted>A record of what you and Hostels entered, not accounts or tax advice.</P>
      </Card>

      <Card>
        <H2>Add an expense</H2>
        <Field label="Date" hint="YYYY-MM-DD" value={spentOn} onChangeText={setSpentOn} maxLength={10} />
        <Choice label="What for" value={category} options={categories} onChange={setCategory} />
        <Field label="Amount (₹)" keyboardType="number-pad" value={amount} onChangeText={(v) => setAmount(v.replace(/\D/g, ''))} maxLength={8} />
        <Field label="Note" value={note} onChangeText={setNote} maxLength={300} />
        <Button title="Add expense" disabled={!Number(amount) || !isDate(spentOn)} busy={a.busy === 'add'} onPress={add} />
      </Card>

      <H2>Expenses in {monthLabel(month)}</H2>
      {expenses.length === 0 ? (
        <Empty title="No expenses in this month yet" />
      ) : (
        expenses.map((x) => (
          <Card key={x.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '600', color: theme.colors.text, flex: 1 }}>{HOSTEL_EXPENSE_CATEGORY_LABEL[x.category]} · {rupees(x.amount)}</Text>
              <Button small variant="ghost" title="Delete" label={`Delete ${HOSTEL_EXPENSE_CATEGORY_LABEL[x.category]} ${rupees(x.amount)} on ${dateLabel(x.spentOn)}`} busy={a.busy === `del-${x.id}`} onPress={() => remove(x.id)} />
            </Row>
            <P muted>{dateLabel(x.spentOn)}{x.note ? ` · ${x.note}` : ''}</P>
          </Card>
        ))
      )}
    </Screen>
  );
}

function Lines({ title, lines, total }: { title: string; lines: ProfitLine[]; total: number }) {
  return (
    <>
      <Text style={{ fontWeight: '600', color: theme.colors.soft }}>{title}</Text>
      {lines.map((l) => (
        <Row key={l.label} style={{ justifyContent: 'space-between' }}>
          <P>{l.label}</P>
          <P>{rupees(l.amount)}</P>
        </Row>
      ))}
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ fontWeight: '700', color: theme.colors.text }}>Total</Text>
        <Text style={{ fontWeight: '700', color: theme.colors.text }}>{rupees(total)}</Text>
      </Row>
    </>
  );
}
