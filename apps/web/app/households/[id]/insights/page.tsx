import { addMonths, budgetStatus, EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, istDate, MERCHANT_LABEL, monthSchema, nudgeText } from '@hostels/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { SubmitButton } from '@/components/SubmitButton';
import { Card, cx, Field, Flash, Input, PageHeader, Select, Stat } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { monthLabel, rupees } from '@/lib/format';
import { setBudgetAction } from '../money-actions';
import { HouseholdTabs, MerchantMark, orNotFound } from '../money-parts';

export const metadata: Metadata = { title: 'Spending', robots: { index: false } };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string; error?: string; ok?: string }> };

const BAR_TONES = { over: 'bg-danger', near: 'bg-warn', within: 'bg-brand' } as const;

/** A month of the household's spending: what stands out, each kind against its budget, and where it went (PRP-25). */
export default async function InsightsPage({ params, searchParams }: Props) {
  const [{ id }, q] = await Promise.all([params, searchParams]);
  await requireUser(`/households/${id}/insights`);
  const client = await api();
  const month = monthSchema.safeParse(q.month).success ? q.month : undefined;
  const [h, s] = await orNotFound(Promise.all([client.households.get(id), client.households.insights(id, month)]));
  const prevMonth = addMonths(`${s.month}-01`, -1).slice(0, 7);
  const nextMonth = addMonths(`${s.month}-01`, 1).slice(0, 7);
  const isCurrentMonth = s.month >= istDate().slice(0, 7);
  const barMax = Math.max(1, ...s.categories.map((c) => Math.max(c.amount, c.budget ?? 0)));
  const budgeted = s.categories.filter((c) => c.budget !== null);
  const monthHref = (m: string) => `/households/${encodeURIComponent(h.id)}/insights?month=${m}`;
  const hidden = <input type="hidden" name="householdId" value={h.id} />;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <PageHeader title={h.name} subtitle="Spending, from this home's own records." />
      <HouseholdTabs id={h.id} active="/insights" />
      <Flash error={q.error} ok={q.ok} />

      <nav aria-label="Month" className="mb-4 flex items-center justify-between gap-3 text-sm">
        <Link href={monthHref(prevMonth)}>{monthLabel(prevMonth)}</Link>
        <h2 className="text-lg font-semibold">{monthLabel(s.month)}</h2>
        {isCurrentMonth ? <span aria-hidden className="w-16" /> : <Link href={monthHref(nextMonth)}>{monthLabel(nextMonth)}</Link>}
      </nav>

      <div className="mb-6 grid gap-3 sm:grid-cols-2">
        <Stat label="Spent this month" value={rupees(s.total)} />
        <Stat label="Last month" value={rupees(s.lastMonthTotal)} />
      </div>

      <Card className="mb-6">
        <h2 className="text-lg font-semibold">What stands out</h2>
        {s.nudges.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">Nothing stands out this month.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {s.nudges.map((n) => {
              const text = nudgeText(n);
              return (
                <li key={text} className={cx('rounded-xl px-3 py-2 text-sm', n.kind === 'over_budget' ? 'bg-danger-soft text-danger' : 'bg-warn-soft text-warn')}>
                  {text}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card className="mb-6">
        <h2 className="text-lg font-semibold">By kind</h2>
        {s.categories.length === 0 ? (
          <p className="mt-2 text-sm text-ink-soft">Nothing recorded for this month or the one before.</p>
        ) : (
          <ul className="mt-3 space-y-4">
            {s.categories.map((c) => (
              <li key={c.category}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium">{EXPENSE_CATEGORY_LABEL[c.category]}</span>
                  <span className="font-semibold tabular-nums">{rupees(c.amount)}</span>
                </div>
                <div aria-hidden className="relative mt-1 h-2 overflow-hidden rounded-full bg-bg">
                  <div
                    className={cx('h-full rounded-full', BAR_TONES[c.budget === null ? 'within' : budgetStatus(c.amount, c.budget)])}
                    style={{ width: `${Math.min(100, (c.amount / barMax) * 100)}%` }}
                  />
                  {c.budget !== null && <div className="absolute top-0 h-full w-0.5 bg-ink" style={{ left: `${Math.min(99.5, (c.budget / barMax) * 100)}%` }} />}
                </div>
                <p className="mt-1 text-xs text-ink-muted">
                  Last month {rupees(c.lastMonth)} · {c.budget === null ? 'No budget' : `Budget ${rupees(c.budget)}`}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mb-6 grid gap-3 sm:grid-cols-2">
        <Card>
          <h2 className="text-lg font-semibold">Where it went</h2>
          {s.merchants.length === 0 ? (
            <p className="mt-2 text-sm text-ink-soft">Say where each expense was bought, and the shops show here.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {s.merchants.map((m) => (
                <li key={m.merchant} className="flex items-center gap-3 text-sm">
                  <MerchantMark merchant={m.merchant} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block">{MERCHANT_LABEL[m.merchant]}</span>
                    <span className="block text-xs text-ink-muted">{m.orders === 1 ? '1 order' : `${m.orders} orders`}</span>
                  </span>
                  <span className="font-semibold tabular-nums">{rupees(m.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="text-lg font-semibold">Monthly budgets</h2>
          <form action={setBudgetAction} className="mt-3 space-y-3">
            {hidden}
            <Field label="Kind">
              <Select name="category" defaultValue="groceries">
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {EXPENSE_CATEGORY_LABEL[c]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Budget for a month (₹)">
              <Input name="amount" type="number" required min={1} max={10_000_000} step={1} inputMode="numeric" />
            </Field>
            <SubmitButton variant="secondary">Save budget</SubmitButton>
          </form>
          {budgeted.length > 0 && (
            <ul className="mt-4 space-y-2 border-t border-line pt-3 text-sm">
              {budgeted.map((c) => (
                <li key={c.category} className="flex items-center justify-between gap-3">
                  <span>
                    {EXPENSE_CATEGORY_LABEL[c.category]}: {rupees(c.budget)}
                  </span>
                  <form action={setBudgetAction}>
                    {hidden}
                    <input type="hidden" name="category" value={c.category} />
                    <input type="hidden" name="clear" value="1" />
                    <SubmitButton size="sm" variant="ghost" aria-label={`Clear the ${EXPENSE_CATEGORY_LABEL[c.category]} budget`}>
                      Clear
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {s.offers.length > 0 && (
        <section aria-labelledby="offers">
          <h2 id="offers" className="mb-3 text-lg font-semibold">
            Offers for what you spend on
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {s.offers.map((o) => (
              <Card key={o.id}>
                <p className="text-xs text-ink-muted">
                  {o.brand.name} · matches your {EXPENSE_CATEGORY_LABEL[o.category].toLowerCase()} spending
                </p>
                <h3 className="mt-1 font-medium">{o.title}</h3>
                {o.details && <p className="mt-1 text-sm text-ink-soft">{o.details}</p>}
                <Link href="/offers" className="mt-2 inline-block text-sm">
                  See the offer
                </Link>
              </Card>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
