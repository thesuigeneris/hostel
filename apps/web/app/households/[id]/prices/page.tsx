import { DELIVERY_LABEL, DELIVERY_SPEEDS, EXPENSE_MERCHANTS, MERCHANT_LABEL, priceSearchSchema } from '@hostels/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { SubmitButton } from '@/components/SubmitButton';
import { Badge, Button, Card, cx, Empty, Field, Flash, Input, PageHeader, Select } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { dateLabel, rupees } from '@/lib/format';
import { notePriceAction, removePriceAction } from '../money-actions';
import { HouseholdTabs, MerchantMark, orNotFound, SpeedMark } from '../money-parts';

export const metadata: Metadata = { title: 'Prices', robots: { index: false } };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; error?: string; ok?: string }> };

/** The prices members noted for one item at each shop, cheapest first, with what waiting saves (PRP-25). */
export default async function PricesPage({ params, searchParams }: Props) {
  const [{ id }, q] = await Promise.all([params, searchParams]);
  await requireUser(`/households/${id}/prices`);
  const client = await api();
  const search = priceSearchSchema.safeParse({ q: q.q });
  const term = search.success && search.data.q ? search.data.q : undefined;
  const [h, board] = await orNotFound(Promise.all([client.households.get(id), client.households.prices(id, term)]));
  const names = new Map(h.members.map((m) => [m.id, m.name]));
  const basePath = `/households/${encodeURIComponent(h.id)}/prices`;
  const hidden = <input type="hidden" name="householdId" value={h.id} />;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <PageHeader title={h.name} subtitle="Prices this home noted, side by side." />
      <HouseholdTabs id={h.id} active="/prices" />
      <Flash error={q.error} ok={q.ok} />

      <Card className="mb-6">
        <h2 className="text-lg font-semibold">Note a price</h2>
        <p className="mt-1 text-sm text-ink-soft">Hostels does not read prices from any shop. These are the prices members saw in each app.</p>
        <form action={notePriceAction} className="mt-3 grid gap-3 sm:grid-cols-2">
          {hidden}
          <Field label="Item">
            <Input name="item" required maxLength={80} placeholder="Toned milk 1 litre" />
          </Field>
          <Field label="Shop">
            <Select name="merchant" defaultValue="zepto">
              {EXPENSE_MERCHANTS.map((m) => (
                <option key={m} value={m}>
                  {MERCHANT_LABEL[m]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Price (₹)">
            <Input name="price" type="number" required min={1} max={1_000_000} step={1} inputMode="numeric" />
          </Field>
          <Field label="Delivery">
            <Select name="delivery" defaultValue="instant">
              {DELIVERY_SPEEDS.map((d) => (
                <option key={d} value={d}>
                  {DELIVERY_LABEL[d]}
                </option>
              ))}
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <SubmitButton>Note price</SubmitButton>
          </div>
        </form>
      </Card>

      <search aria-label="Search prices" className="mb-4 block">
        <form className="flex flex-wrap items-center gap-2">
          <Input name="q" type="search" defaultValue={term ?? ''} maxLength={80} aria-label="Search items" placeholder="Toned milk" className="max-w-xs" />
          <Button type="submit" variant="secondary">
            Search
          </Button>
          {term && <Link href={basePath}>Show every item</Link>}
        </form>
      </search>

      {board.length === 0 ? (
        <Empty title={term ? `No item matches "${term}"` : 'No prices yet'}>Note what an item costs on two or more apps and they line up here.</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {board.map((b) => {
            const maxPrice = b.quotes[b.quotes.length - 1]!.price;
            return (
              <Card key={b.key}>
                <h3 className="font-semibold [overflow-wrap:anywhere]">{b.item}</h3>
                {b.cheapestNow && b.waitSaving > 0 && (
                  <p className="mt-2 rounded-xl bg-brand-soft px-3 py-2 text-sm text-brand">
                    Need it now: {MERCHANT_LABEL[b.cheapestNow.merchant]} at {rupees(b.cheapestNow.price)}. Can wait: {MERCHANT_LABEL[b.cheapest.merchant]}{' '}
                    {DELIVERY_LABEL[b.cheapest.delivery].toLowerCase()} saves {rupees(b.waitSaving)}.
                  </p>
                )}
                <ul className="mt-3 space-y-3">
                  {b.quotes.map((p) => (
                    <li key={p.id}>
                      <div className="flex items-center gap-3 text-sm">
                        <MerchantMark merchant={p.merchant} size="sm" />
                        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{MERCHANT_LABEL[p.merchant]}</span>
                          {p.id === b.cheapest.id && <Badge tone="green">Cheapest</Badge>}
                          {p.id === b.cheapestNow?.id && p.id !== b.cheapest.id && <Badge tone="info">Cheapest in minutes</Badge>}
                        </span>
                        <span className="font-semibold tabular-nums">{rupees(p.price)}</span>
                      </div>
                      <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg">
                        <div className={cx('h-full rounded-full', p.id === b.cheapest.id ? 'bg-brand' : 'bg-ink-muted/40')} style={{ width: `${(p.price / maxPrice) * 100}%` }} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                        <SpeedMark delivery={p.delivery} />
                        <span>
                          {names.get(p.notedBy) ?? 'Former member'} · {dateLabel(p.notedOn)}
                        </span>
                        {p.notedBy === h.me && (
                          <form action={removePriceAction}>
                            {hidden}
                            <input type="hidden" name="priceId" value={p.id} />
                            <SubmitButton size="xs" variant="ghost" aria-label={`Remove the ${MERCHANT_LABEL[p.merchant]} price for ${b.item}`}>
                              Remove
                            </SubmitButton>
                          </form>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
