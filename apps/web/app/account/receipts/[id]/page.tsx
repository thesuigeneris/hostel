import { ApiError, PAYMENT_MODE_LABEL, phoneLabel } from '@hostels/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PrintButton } from '@/components/PrintButton';
import { Card, Table, Td } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { dateLabel, rupees } from '@/lib/format';

export const metadata: Metadata = { title: 'Receipt', robots: { index: false } };

type Props = { params: Promise<{ id: string }> };

/** A printable receipt for one of the person's paid bills (PRP-14). Not a tax invoice. */
export default async function ReceiptPage({ params }: Props) {
  const { id } = await params;
  await requireUser(`/account/receipts/${id}`);
  const r = await (await api()).me.receipt(id).catch((e) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  const period = `${dateLabel(r.period.start)} – ${dateLabel(r.period.end)}`;
  return (
    <div className="mx-auto max-w-2xl px-4 py-8 print:max-w-none print:p-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/account">Back to your account</Link>
        <PrintButton />
      </div>
      <Card className="print:border-0 print:shadow-none">
        <h1 className="text-xl font-semibold">Payment receipt</h1>
        <p className="mt-1 text-sm text-ink-soft">Paid through Hostels. Not a tax invoice.</p>
        {!r.real && (
          <p className="mt-3 rounded-lg bg-food-soft px-3 py-2 text-sm text-food-ink">
            Not a real payment: this bill was marked paid in {PAYMENT_MODE_LABEL[r.paymentMode].toLowerCase()} mode, so no money changed hands.
          </p>
        )}
        <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-ink-soft">For</dt>
          <dd>
            {r.hostel.name}, {r.hostel.address || r.hostel.area}, {r.hostel.city}
          </dd>
          <dt className="text-ink-soft">Period</dt>
          <dd>{period}</dd>
          <dt className="text-ink-soft">Paid by</dt>
          <dd>
            {r.payer.name || '—'} · {phoneLabel(r.payer.phone)}
          </dd>
          <dt className="text-ink-soft">Paid on</dt>
          <dd>{dateLabel(r.paidAt)}</dd>
          <dt className="text-ink-soft">Payment reference</dt>
          <dd className="[overflow-wrap:anywhere]">{r.paymentRef ?? '—'}</dd>
          <dt className="text-ink-soft">Bill</dt>
          <dd className="[overflow-wrap:anywhere]">{r.invoiceId}</dd>
        </dl>
        <div className="mt-5">
          <Table head={['Item', 'Amount']}>
            {r.lines.map((l) => (
              <tr key={l.label}>
                <Td>{l.label}</Td>
                <Td>{l.amount < 0 ? `−${rupees(-l.amount)}` : rupees(l.amount)}</Td>
              </tr>
            ))}
            <tr>
              <Td className="font-semibold">Total paid</Td>
              <Td className="font-semibold">{rupees(r.total)}</Td>
            </tr>
          </Table>
        </div>
      </Card>
    </div>
  );
}
