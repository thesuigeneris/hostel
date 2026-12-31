import { HOSTEL_EXPENSE_CATEGORIES, HOSTEL_EXPENSE_CATEGORY_LABEL, istDate, monthOf, type ProfitLine } from '@hostels/shared';
import { addExpenseAction, deleteExpenseAction } from '@/app/owner/actions';
import { SubmitButton } from '@/components/SubmitButton';
import { Upsell } from '@/components/Upsell';
import { Card, cx, Field, Flash, Input, Select, Table, Td } from '@/components/ui';
import { api } from '@/lib/api';
import { dateLabel, monthLabel, rupees } from '@/lib/format';
import { hasPlan, ownerOnlyHostel } from '@/lib/owner';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string; error?: string; ok?: string }> };

/** Expenses and a month's profit (PRP-21): only numbers the owner entered or Hostels recorded, each line named. */
export default async function MoneyPage({ params, searchParams }: Props) {
  const { id } = await params;
  const q = await searchParams;
  const h = await ownerOnlyHostel(id);
  if (!hasPlan(h.plan.effective, 'pro')) return <Upsell hostelId={id} plan="pro" feature="Expenses and profit" suspended={h.plan.suspended} />;
  const today = istDate();
  const month = q.month && /^\d{4}-\d{2}$/.test(q.month) ? q.month : monthOf(today);
  const client = await api();
  const [profit, expenses] = await Promise.all([client.owner.profit(id, month), client.owner.expenses(id, month)]);
  const back = `/owner/hostels/${id}/money?month=${month}`;

  return (
    <div className="space-y-6">
      <Flash error={q.error} ok={q.ok} />
      <form className="flex items-end gap-2">
        <label className="text-sm">
          <span className="mb-1 block font-medium">Month</span>
          <Input type="month" name="month" defaultValue={month} max={monthOf(today)} className="w-44" />
        </label>
        <SubmitButton variant="secondary">Show</SubmitButton>
      </form>

      <Card>
        <h2 className="font-semibold">{monthLabel(month)}</h2>
        <div className="mt-3 grid gap-6 sm:grid-cols-2">
          <Lines title="Money in" lines={profit.income} total={profit.totalIncome} />
          <Lines title="Money out" lines={profit.costs} total={profit.totalCosts} empty="No expenses recorded yet" />
        </div>
        <p className={cx('mt-4 text-lg font-semibold tabular-nums', profit.profit < 0 ? 'text-danger' : 'text-brand')}>
          {profit.profit < 0 ? 'Loss' : 'Profit'}: {rupees(Math.abs(profit.profit))}
        </p>
        <p className="mt-1 text-xs text-ink-muted">A record of what you and Hostels entered, not accounts or tax advice.</p>
      </Card>

      <Card>
        <h2 className="font-semibold">Add an expense</h2>
        <form action={addExpenseAction} className="mt-3 grid items-end gap-3 sm:grid-cols-[160px_200px_140px_1fr_auto]">
          <input type="hidden" name="hostelId" value={id} />
          <input type="hidden" name="_back" value={back} />
          <Field label="Date">
            <Input type="date" name="spentOn" required max={today} defaultValue={today} />
          </Field>
          <Field label="What for">
            <Select name="category" defaultValue="electricity">
              {HOSTEL_EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{HOSTEL_EXPENSE_CATEGORY_LABEL[c]}</option>)}
            </Select>
          </Field>
          <Field label="Amount (₹)">
            <Input type="number" name="amount" min={1} required inputMode="numeric" />
          </Field>
          <Field label="Note" optional>
            <Input name="note" maxLength={300} />
          </Field>
          <SubmitButton>Add</SubmitButton>
        </form>
      </Card>

      <section aria-labelledby="expenses-heading">
        <h2 id="expenses-heading" className="mb-3 text-lg font-semibold">Expenses in {monthLabel(month)}</h2>
        <Table head={['Date', 'What for', 'Amount', 'Note', '']}>
          {expenses.map((x) => (
            <tr key={x.id}>
              <Td className="whitespace-nowrap">{dateLabel(x.spentOn)}</Td>
              <Td>{HOSTEL_EXPENSE_CATEGORY_LABEL[x.category]}</Td>
              <Td className="tabular-nums">{rupees(x.amount)}</Td>
              <Td className="[overflow-wrap:anywhere]">{x.note || '—'}</Td>
              <Td>
                <form action={deleteExpenseAction}>
                  <input type="hidden" name="hostelId" value={id} />
                  <input type="hidden" name="expenseId" value={x.id} />
                  <input type="hidden" name="_back" value={back} />
                  <SubmitButton size="sm" variant="ghost" confirm="Delete this expense? Add it again if it was right." aria-label={`Delete ${HOSTEL_EXPENSE_CATEGORY_LABEL[x.category]} ${rupees(x.amount)} on ${dateLabel(x.spentOn)}`}>
                    Delete
                  </SubmitButton>
                </form>
              </Td>
            </tr>
          ))}
          {expenses.length === 0 && (
            <tr>
              <Td colSpan={5} className="text-center text-ink-soft">No expenses in this month yet.</Td>
            </tr>
          )}
        </Table>
      </section>
    </div>
  );
}

function Lines({ title, lines, total, empty }: { title: string; lines: ProfitLine[]; total: number; empty?: string }) {
  return (
    <div>
      <h3 className="text-sm font-medium text-ink-soft">{title}</h3>
      {lines.length === 0 && empty ? (
        <p className="mt-1 text-sm text-ink-muted">{empty}</p>
      ) : (
        <ul className="mt-1 space-y-1 text-sm">
          {lines.map((l) => (
            <li key={l.label} className="flex justify-between gap-3">
              <span>{l.label}</span>
              <span className="tabular-nums">{rupees(l.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 flex justify-between gap-3 border-t border-line pt-2 text-sm font-semibold">
        <span>Total</span>
        <span className="tabular-nums">{rupees(total)}</span>
      </p>
    </div>
  );
}
