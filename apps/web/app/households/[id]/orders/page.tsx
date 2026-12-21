import { EXPENSE_MERCHANTS, GROUP_ORDER_MAX_ITEMS, type GroupOrder, istDate, MERCHANT_LABEL } from '@hostels/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { SubmitButton } from '@/components/SubmitButton';
import { Badge, Card, Field, Flash, Input, PageHeader, Select, Table, Td } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { dateLabel, rupees } from '@/lib/format';
import { addOrderItemAction, cancelOrderAction, openOrderAction, placeOrderAction, removeOrderItemAction } from '../money-actions';
import { HouseholdTabs, MerchantMark, orNotFound } from '../money-parts';

export const metadata: Metadata = { title: 'Group orders', robots: { index: false } };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> };

/** Group orders: members add their items to one delivery, and placing it splits the bill in the ledger (PRP-25). */
export default async function GroupOrdersPage({ params, searchParams }: Props) {
  const [{ id }, q] = await Promise.all([params, searchParams]);
  await requireUser(`/households/${id}/orders`);
  const client = await api();
  const [h, orders] = await orNotFound(Promise.all([client.households.get(id), client.households.groupOrders(id)]));
  const names = new Map(h.members.map((m) => [m.id, m.name]));
  const nameOf = (memberId: string) => names.get(memberId) ?? 'Former member';
  const open = orders.filter((o) => o.status === 'open');
  const closed = orders.filter((o) => o.status !== 'open');
  const hidden = <input type="hidden" name="householdId" value={h.id} />;
  const orderFields = (o: GroupOrder) => (
    <>
      {hidden}
      <input type="hidden" name="orderId" value={o.id} />
    </>
  );
  const shareList = (o: GroupOrder) => o.split.map((s) => `${nameOf(s.memberId)} ${rupees(s.amount)}`).join(' · ');

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <PageHeader title={h.name} subtitle="One delivery for everyone's items, split fairly." />
      <HouseholdTabs id={h.id} active="/orders" />
      <Flash error={q.error} ok={q.ok} />

      <Card className="mb-6">
        <h2 className="text-lg font-semibold">Start a group order</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Hostels keeps the list and splits the bill. Whoever starts the order places it in the shop's own app and pays there; each person's share then shows in who
          owes whom.
        </p>
        <form action={openOrderAction} className="mt-3 grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
          {hidden}
          <Field label="What for">
            <Input name="title" required maxLength={80} placeholder="Weekend groceries" />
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
          <SubmitButton>Start order</SubmitButton>
        </form>
      </Card>

      <section aria-labelledby="open-orders" className="mb-8">
        <h2 id="open-orders" className="mb-3 text-lg font-semibold">
          Open orders
        </h2>
        {open.length === 0 ? (
          <p className="text-sm text-ink-soft">No open order. Start one and everyone can add what they need.</p>
        ) : (
          <div className="space-y-4">
            {open.map((o) => {
              const isCreator = o.createdBy === h.me;
              return (
                <Card key={o.id}>
                  <div className="flex flex-wrap items-center gap-3">
                    <MerchantMark merchant={o.merchant} />
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold [overflow-wrap:anywhere]">{o.title}</h3>
                      <p className="text-xs text-ink-muted">
                        {MERCHANT_LABEL[o.merchant]} · started by {nameOf(o.createdBy)}
                      </p>
                    </div>
                    <Badge tone="info">Open</Badge>
                  </div>

                  {o.items.length > 0 && (
                    <div className="mt-4">
                      <Table head={['Item', 'Added by', 'Amount', 'Action']}>
                        {o.items.map((i) => (
                          <tr key={i.id}>
                            <Td className="[overflow-wrap:anywhere]">{i.item}</Td>
                            <Td>{nameOf(i.memberId)}</Td>
                            <Td className="tabular-nums">{rupees(i.amount)}</Td>
                            <Td>
                              {(i.memberId === h.me || isCreator) && (
                                <form action={removeOrderItemAction}>
                                  {orderFields(o)}
                                  <input type="hidden" name="itemId" value={i.id} />
                                  <SubmitButton size="xs" variant="ghost" aria-label={`Remove ${i.item}`}>
                                    Remove
                                  </SubmitButton>
                                </form>
                              )}
                            </Td>
                          </tr>
                        ))}
                      </Table>
                      <p className="mt-2 text-sm">
                        <span className="font-semibold">So far {rupees(o.total)}</span>
                        <span className="text-ink-soft"> · {shareList(o)}</span>
                      </p>
                    </div>
                  )}

                  {o.items.length < GROUP_ORDER_MAX_ITEMS ? (
                    <form action={addOrderItemAction} className="mt-4 grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
                      {orderFields(o)}
                      <Field label="Your item">
                        <Input name="item" required maxLength={80} placeholder="Bread" />
                      </Field>
                      <Field label="Its price (₹)">
                        <Input name="amount" type="number" required min={1} max={50_000} step={1} inputMode="numeric" />
                      </Field>
                      <SubmitButton variant="secondary">Add item</SubmitButton>
                    </form>
                  ) : (
                    <p className="mt-4 text-sm text-ink-soft">This order holds the most items it can. Start another for the rest.</p>
                  )}

                  {isCreator ? (
                    <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
                      <form action={placeOrderAction} className="flex flex-wrap items-end gap-3">
                        {orderFields(o)}
                        <Field label="Delivery fee (₹)">
                          <Input name="deliveryFee" type="number" required min={0} max={10_000} step={1} defaultValue={0} inputMode="numeric" className="w-32" />
                        </Field>
                        <SubmitButton disabled={o.items.length === 0} confirm="Record this order and split it? Each person's share goes into who owes whom.">
                          Record and split
                        </SubmitButton>
                      </form>
                      <form action={cancelOrderAction}>
                        {orderFields(o)}
                        <SubmitButton variant="ghost" confirm="Cancel this order? Its items are dropped.">
                          Cancel order
                        </SubmitButton>
                      </form>
                    </div>
                  ) : (
                    <p className="mt-4 border-t border-line pt-4 text-sm text-ink-soft">{nameOf(o.createdBy)} places this order and records it once it is paid.</p>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {closed.length > 0 && (
        <section aria-labelledby="past-orders">
          <h2 id="past-orders" className="mb-3 text-lg font-semibold">
            Past orders
          </h2>
          <ul className="space-y-3">
            {closed.map((o) => (
              <li key={o.id}>
                <Card>
                  <div className="flex flex-wrap items-center gap-3">
                    <MerchantMark merchant={o.merchant} size="sm" />
                    <div className="min-w-0 flex-1">
                      <h3 className="font-medium [overflow-wrap:anywhere]">{o.title}</h3>
                      <p className="text-xs text-ink-muted">
                        {MERCHANT_LABEL[o.merchant]}
                        {o.placedAt && ` · ${dateLabel(istDate(new Date(o.placedAt)))}`}
                      </p>
                    </div>
                    {o.status === 'placed' ? <Badge tone="green">Recorded</Badge> : <Badge tone="gray">Cancelled</Badge>}
                    {o.status === 'placed' && <span className="font-semibold tabular-nums">{rupees(o.total)}</span>}
                  </div>
                  {o.status === 'placed' && (
                    <div className="mt-2 text-sm">
                      <p className="text-ink-soft">{shareList(o)}</p>
                      {o.deliverySaving > 0 && (
                        <p className="mt-1 text-ok">
                          One delivery instead of {o.split.length} saved {rupees(o.deliverySaving)} in fees.
                        </p>
                      )}
                      <Link href={`/households/${encodeURIComponent(h.id)}`} className="mt-1 inline-block">
                        See it in who owes whom
                      </Link>
                    </div>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
