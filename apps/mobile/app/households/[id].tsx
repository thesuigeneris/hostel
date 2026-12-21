import {
  dateLabel,
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABEL,
  EXPENSE_MERCHANTS,
  type ExpenseCategory,
  type ExpenseMerchant,
  HOUSEHOLD_KIND_LABEL,
  istDate,
  LEDGER_BUCKETS,
  MERCHANT_LABEL,
  rupees,
  upiPayLink,
} from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Choice, NavRow, Toggle, whileLoading } from '@/components/owner/parts';
import { Button, Card, ErrorText, Field, H2, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { openLink } from '@/lib/links';
import { confirm, useAction } from '@/lib/ownerAction';
import { useLoad } from '@/lib/useLoad';

const BUCKET_TITLE = { rent: 'Rent', expenses: 'Everything else' } as const;

/** One shared home (PRP-15): who owes whom, adding what was spent, people and UPI ID. */
export default function HouseholdScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useLoad(async () => {
    const [h, month] = await Promise.all([api.households.get(id), api.households.month(id)]);
    return { h, month };
  }, [id]);
  const a = useAction();
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('groceries');
  const [merchant, setMerchant] = useState<ExpenseMerchant | 'none'>('none');
  const [paidBy, setPaidBy] = useState<string | null>(null);
  const [left, setLeft] = useState<string[]>([]);
  const [inviteName, setInviteName] = useState('');
  const [invitePhone, setInvitePhone] = useState('');
  const [upi, setUpi] = useState<string | null>(null);
  const gate = whileLoading(s);
  if (gate) return <>{<Stack.Screen options={{ title: 'Shared home' }} />}{gate}</>;
  const { h, month } = s.data!;
  const nameOf = (memberId: string) => h.members.find((m) => m.id === memberId)?.name ?? 'Former member';
  const active = h.members.filter((m) => m.status === 'active');
  const me = h.members.find((m) => m.id === h.me)!;
  const sharers = active.filter((m) => !left.includes(m.id)).map((m) => m.id);
  const rupeesIn = Number.parseInt(amount, 10);
  const today = istDate();
  const done = async () => {
    await s.reload();
  };

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <Stack.Screen options={{ title: h.name }} />
      <P muted>{HOUSEHOLD_KIND_LABEL[h.kind]} · Hostels keeps the record; you pay each other in your own UPI apps.</P>
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      <NavRow title="Spending" hint="Budgets, what stands out, and offers" onPress={() => router.push(`/households/insights/${h.id}`)} />
      <NavRow title="Prices" hint="One item on each app, side by side" onPress={() => router.push(`/households/prices/${h.id}`)} />
      <NavRow title="Group orders" hint="One delivery for everyone, split fairly" onPress={() => router.push(`/households/orders/${h.id}`)} />

      <H2>Who owes whom</H2>
      {LEDGER_BUCKETS.map((bucket) => (
        <Card key={bucket}>
          <P>{BUCKET_TITLE[bucket]}</P>
          {h.settle[bucket].length === 0 ? (
            <P muted>All settled.</P>
          ) : (
            h.settle[bucket].map((t) => {
              const payee = h.members.find((m) => m.id === t.to);
              return (
                <Card key={`${t.from}-${t.to}`}>
                  <P>
                    {nameOf(t.from)} pays {nameOf(t.to)} {rupees(t.amount)}
                  </P>
                  <Row>
                    {t.from === h.me && payee?.upiId ? (
                      <Button small title={`Pay ${payee.name} in your UPI app`} onPress={() => openLink(upiPayLink({ upiId: payee.upiId!, name: payee.name }, t.amount, `${h.name}: ${BUCKET_TITLE[bucket]}`), a.setError, 'a UPI app')} />
                    ) : null}
                    {t.from === h.me || t.to === h.me ? (
                      <Button
                        small
                        variant="secondary"
                        title="Record as paid"
                        label={`Record ${nameOf(t.from)} paid ${nameOf(t.to)} ${rupees(t.amount)}`}
                        busy={a.busy === `pay-${bucket}-${t.from}-${t.to}`}
                        onPress={async () => {
                          if (!(await confirm(`Record that ${nameOf(t.from)} paid ${nameOf(t.to)} ${rupees(t.amount)}? It can't be undone.`, 'Record'))) return;
                          await a.run(`pay-${bucket}-${t.from}-${t.to}`, async () => { await api.households.recordPayment(h.id, { ...t, bucket, paidOn: today }); await done(); }, 'Payment recorded');
                        }}
                      />
                    ) : null}
                  </Row>
                </Card>
              );
            })
          )}
        </Card>
      ))}

      <Card>
        <H2>Add an expense</H2>
        <Field label="What was it" value={description} onChangeText={setDescription} maxLength={120} placeholder="Groceries, power bill, rent…" />
        <Field label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="number-pad" maxLength={8} />
        <Choice label="Kind" value={category} options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: EXPENSE_CATEGORY_LABEL[c] }))} onChange={setCategory} />
        <Choice
          label="Where"
          value={merchant}
          options={[{ value: 'none', label: 'Not saying' }, ...EXPENSE_MERCHANTS.map((m) => ({ value: m, label: MERCHANT_LABEL[m] }))]}
          onChange={setMerchant}
        />
        <Choice label="Paid by" value={paidBy ?? h.me} options={active.map((m) => ({ value: m.id, label: m.isMe ? `${m.name} (you)` : m.name }))} onChange={setPaidBy} />
        <P>Who used it (split equally)</P>
        {active.map((m) => (
          <Toggle key={m.id} label={m.isMe ? `${m.name} (you)` : m.name} value={!left.includes(m.id)} onChange={(on) => setLeft((x) => (on ? x.filter((y) => y !== m.id) : [...x, m.id]))} />
        ))}
        <Button
          title="Add expense"
          disabled={!description.trim() || !(rupeesIn > 0) || sharers.length === 0}
          busy={a.busy === 'add'}
          onPress={() =>
            a.run(
              'add',
              async () => {
                await api.households.addExpense(h.id, {
                  description: description.trim(),
                  amount: rupeesIn,
                  category,
                  merchant: merchant === 'none' ? null : merchant,
                  spentOn: today,
                  paidBy: paidBy ?? h.me,
                  split: { type: 'equal', members: sharers },
                });
                setDescription('');
                setAmount('');
                await done();
              },
              'Expense added',
            )
          }
        />
      </Card>

      <H2>This month · {rupees(month.total)}</H2>
      {month.byCategory.map((c) => (
        <P key={c.category}>
          {EXPENSE_CATEGORY_LABEL[c.category]}: {rupees(c.amount)}
        </P>
      ))}

      <H2>Expenses</H2>
      {h.expenses.length === 0 ? <P muted>No expenses yet.</P> : null}
      {h.expenses.slice(0, 30).map((x) => (
        <Card key={x.id}>
          <P>
            {dateLabel(x.spentOn)} · {x.description} · {rupees(x.amount)}
            {x.removed ? ' (removed)' : ''}
          </P>
          <P muted>Paid by {nameOf(x.paidBy)} · {x.shares.length} sharing</P>
          {!x.removed && x.addedBy === h.me ? (
            <Button small variant="ghost" title="Remove" label={`Remove ${x.description}`} onPress={() => a.run(`rm${x.id}`, async () => { await api.households.removeExpense(h.id, x.id); await done(); }, 'Expense removed')} />
          ) : null}
        </Card>
      ))}

      <Card>
        <H2>People</H2>
        {h.members.map((m) => (
          <P key={m.id}>
            {m.isMe ? `${m.name} (you)` : m.name}
            {m.status === 'invited' ? ' · invited' : m.status === 'left' ? ' · left' : ''}
          </P>
        ))}
        <Field label="Their name" value={inviteName} onChangeText={setInviteName} maxLength={80} />
        <Field label="Their mobile number" value={invitePhone} onChangeText={setInvitePhone} keyboardType="phone-pad" maxLength={14} />
        <Button
          variant="secondary"
          title="Invite"
          disabled={!inviteName.trim() || !invitePhone.trim()}
          onPress={() => a.run('invite', async () => { await api.households.invite(h.id, { name: inviteName.trim(), phone: invitePhone.trim() }); setInviteName(''); setInvitePhone(''); await done(); }, 'Invited. They join once they accept from their own phone.')}
        />
      </Card>

      <Card>
        <H2>Your UPI ID</H2>
        <P muted>Shared only with this household, so they can pay you in one tap.</P>
        <Field label="UPI ID" value={upi ?? me.upiId ?? ''} onChangeText={setUpi} autoCapitalize="none" maxLength={300} placeholder="name@bank" />
        <Button variant="secondary" title="Save" onPress={() => a.run('upi', async () => { await api.households.setUpi(h.id, (upi ?? me.upiId ?? '').trim() || null); await done(); }, 'UPI ID saved')} />
        <Button
          small
          variant="ghost"
          title={`Leave ${h.name}`}
          busy={a.busy === 'leave'}
          onPress={async () => {
            if (!(await confirm(`Leave ${h.name}? Its shared ledger is no longer visible to you.`, 'Leave'))) return;
            a.run('leave', async () => { await api.households.leave(h.id); router.replace('/households'); });
          }}
        />
      </Card>
    </Screen>
  );
}
