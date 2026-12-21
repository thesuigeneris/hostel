import { ApiError, EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, EXPENSE_MERCHANTS, HOUSEHOLD_KIND_LABEL, istDate, LEDGER_BUCKETS, MERCHANT_LABEL, upiPayLink } from '@hostels/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SubmitButton } from '@/components/SubmitButton';
import { Badge, Card, Checkbox, Field, Flash, Input, PageHeader, Select, Table, Td } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { dateLabel, rupees } from '@/lib/format';
import { addExpenseAction, inviteAction, leaveAction, recordPaymentAction, removeExpenseAction, setUpiAction } from '../actions';
import { HouseholdTabs } from './money-parts';

export const metadata: Metadata = { title: 'Shared home', robots: { index: false } };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> };

const BUCKET_TITLE = { rent: 'Rent', expenses: 'Everything else' } as const;

/** One shared home: who owes whom, adding what was spent, and the month's spending (PRP-15). */
export default async function HouseholdPage({ params, searchParams }: Props) {
  const [{ id }, q] = await Promise.all([params, searchParams]);
  await requireUser(`/households/${id}`);
  const client = await api();
  const [h, month] = await Promise.all([client.households.get(id), client.households.month(id)]).catch((e) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  const nameOf = (memberId: string) => h.members.find((m) => m.id === memberId)?.name ?? 'Former member';
  const active = h.members.filter((m) => m.status === 'active');
  const me = h.members.find((m) => m.id === h.me)!;
  const today = istDate();
  const hidden = <input type="hidden" name="householdId" value={h.id} />;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <PageHeader title={h.name} subtitle={`${HOUSEHOLD_KIND_LABEL[h.kind]} · Hostels keeps the record; you pay each other in your own UPI apps.`} />
      <HouseholdTabs id={h.id} active="" />
      <Flash error={q.error} ok={q.ok} />

      <section aria-labelledby="owes" className="mb-8">
        <h2 id="owes" className="mb-3 text-lg font-semibold">Who owes whom</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {LEDGER_BUCKETS.map((bucket) => (
            <Card key={bucket}>
              <h3 className="font-medium">{BUCKET_TITLE[bucket]}</h3>
              {h.settle[bucket].length === 0 ? (
                <p className="mt-2 text-sm text-ink-soft">All settled.</p>
              ) : (
                <ul className="mt-2 space-y-3">
                  {h.settle[bucket].map((t) => {
                    const payee = h.members.find((m) => m.id === t.to);
                    return (
                      <li key={`${t.from}-${t.to}`} className="text-sm">
                        <p>
                          {nameOf(t.from)} pays {nameOf(t.to)} <span className="font-semibold">{rupees(t.amount)}</span>
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-3">
                          {t.from === h.me && payee?.upiId && (
                            <a href={upiPayLink({ upiId: payee.upiId, name: payee.name }, t.amount, `${h.name}: ${BUCKET_TITLE[bucket]}`)}>
                              Pay {payee.name} in your UPI app
                            </a>
                          )}
                          {(t.from === h.me || t.to === h.me) && (
                            <form action={recordPaymentAction}>
                              {hidden}
                              <input type="hidden" name="from" value={t.from} />
                              <input type="hidden" name="to" value={t.to} />
                              <input type="hidden" name="amount" value={t.amount} />
                              <input type="hidden" name="bucket" value={bucket} />
                              <input type="hidden" name="paidOn" value={today} />
                              <SubmitButton size="sm" variant="secondary" confirm={`Record that ${nameOf(t.from)} paid ${nameOf(t.to)} ${rupees(t.amount)}? It can't be undone.`} aria-label={`Record ${nameOf(t.from)} paid ${nameOf(t.to)} ${rupees(t.amount)}`}>
                                Record as paid
                              </SubmitButton>
                            </form>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          ))}
        </div>
      </section>

      <Card className="mb-8">
        <h2 className="text-lg font-semibold">Add an expense</h2>
        <form action={addExpenseAction} className="mt-4 space-y-3">
          {hidden}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="What was it">
              <Input name="description" required maxLength={120} placeholder="Groceries, power bill, rent…" />
            </Field>
            <Field label="Amount (₹)">
              <Input name="amount" type="number" required min={1} step={1} inputMode="numeric" />
            </Field>
            <Field label="Kind">
              <Select name="category" defaultValue="groceries">
                {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{EXPENSE_CATEGORY_LABEL[c]}</option>)}
              </Select>
            </Field>
            <Field label="Paid by">
              <Select name="paidBy" defaultValue={h.me}>
                {active.map((m) => <option key={m.id} value={m.id}>{m.isMe ? `${m.name} (you)` : m.name}</option>)}
              </Select>
            </Field>
            <Field label="Date">
              <Input name="spentOn" type="date" required defaultValue={today} max={today} />
            </Field>
            <Field label="Where" optional>
              <Select name="merchant" defaultValue="">
                <option value="">Not saying</option>
                {EXPENSE_MERCHANTS.map((m) => <option key={m} value={m}>{MERCHANT_LABEL[m]}</option>)}
              </Select>
            </Field>
          </div>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Who used it (split equally)</legend>
            <div className="flex flex-wrap gap-x-6">
              {active.map((m) => <Checkbox key={m.id} name="members" value={m.id} defaultChecked label={m.isMe ? `${m.name} (you)` : m.name} />)}
            </div>
          </fieldset>
          <SubmitButton>Add expense</SubmitButton>
        </form>
      </Card>

      <section aria-labelledby="month" className="mb-8">
        <h2 id="month" className="mb-3 text-lg font-semibold">This month · {rupees(month.total)}</h2>
        {month.total === 0 ? (
          <p className="text-sm text-ink-soft">Nothing spent yet this month.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Card>
              <h3 className="font-medium">By kind</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {month.byCategory.map((c) => <li key={c.category}>{EXPENSE_CATEGORY_LABEL[c.category]}: {rupees(c.amount)}</li>)}
              </ul>
            </Card>
            <Card>
              <h3 className="font-medium">Each person's share</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {month.byMember.map((m) => <li key={m.memberId}>{nameOf(m.memberId)}: {rupees(m.amount)}</li>)}
              </ul>
            </Card>
          </div>
        )}
      </section>

      <section aria-labelledby="spent" className="mb-8">
        <h2 id="spent" className="mb-3 text-lg font-semibold">Expenses</h2>
        {h.expenses.length === 0 ? (
          <p className="text-sm text-ink-soft">No expenses yet.</p>
        ) : (
          <Table head={['Date', 'What', 'Paid by', 'Amount', '']}>
            {h.expenses.map((x) => (
              <tr key={x.id} className={x.removed ? 'text-ink-muted line-through' : ''}>
                <Td>{dateLabel(x.spentOn)}</Td>
                <Td>
                  {x.description}
                  <div className="text-xs text-ink-muted no-underline">{EXPENSE_CATEGORY_LABEL[x.category]} · {x.shares.length} sharing</div>
                </Td>
                <Td>{nameOf(x.paidBy)}</Td>
                <Td>{rupees(x.amount)}</Td>
                <Td>
                  {x.removed ? (
                    <span className="text-xs">Removed</span>
                  ) : (
                    x.addedBy === h.me && (
                      <form action={removeExpenseAction}>
                        {hidden}
                        <input type="hidden" name="expenseId" value={x.id} />
                        <SubmitButton size="sm" variant="ghost" aria-label={`Remove ${x.description}`}>Remove</SubmitButton>
                      </form>
                    )
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
        {h.payments.length > 0 && (
          <ul className="mt-4 space-y-1 text-sm text-ink-soft">
            {h.payments.map((p) => (
              <li key={p.id}>
                {dateLabel(p.paidOn)}: {nameOf(p.from)} paid {nameOf(p.to)} {rupees(p.amount)} ({BUCKET_TITLE[p.bucket].toLowerCase()}){p.note ? ` · ${p.note}` : ''}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="people" className="grid gap-3 sm:grid-cols-2">
        <Card>
          <h2 id="people" className="text-lg font-semibold">People</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {h.members.map((m) => (
              <li key={m.id} className="flex items-center gap-2">
                {m.isMe ? `${m.name} (you)` : m.name}
                {m.status === 'invited' && <Badge>Invited</Badge>}
                {m.status === 'left' && <Badge>Left</Badge>}
              </li>
            ))}
          </ul>
          <form action={inviteAction} className="mt-4 space-y-3">
            {hidden}
            <Field label="Their name">
              <Input name="name" required maxLength={80} />
            </Field>
            <Field label="Their mobile number">
              <Input name="phone" required inputMode="tel" autoComplete="off" placeholder="98765 43210" />
            </Field>
            <SubmitButton variant="secondary">Invite</SubmitButton>
          </form>
        </Card>
        <Card>
          <h2 className="text-lg font-semibold">Your UPI ID</h2>
          <p className="mt-1 text-sm text-ink-soft">Shared only with this household, so they can pay you in one tap.</p>
          <form action={setUpiAction} className="mt-3 space-y-3">
            {hidden}
            <Field label="UPI ID" optional>
              <Input name="upiId" defaultValue={me.upiId ?? ''} maxLength={300} placeholder="name@bank" autoComplete="off" />
            </Field>
            <SubmitButton variant="secondary">Save</SubmitButton>
          </form>
          <form action={leaveAction} className="mt-6 border-t border-line pt-4">
            {hidden}
            <p className="text-sm text-ink-soft">You can leave once you owe and are owed nothing here.</p>
            <SubmitButton size="sm" variant="ghost" className="mt-2" confirm={`Leave ${h.name}?`}>Leave {h.name}</SubmitButton>
          </form>
        </Card>
      </section>
    </div>
  );
}
