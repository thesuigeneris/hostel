import type { Metadata } from 'next';
import { SubmitButton } from '@/components/SubmitButton';
import { Card, Empty, Flash, PageHeader } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { dateLabel } from '@/lib/format';
import { claimOfferAction } from './actions';

export const metadata: Metadata = { title: 'Offers', robots: { index: false } };

type Props = { searchParams: Promise<{ error?: string; ok?: string }> };

/** Partner offers (PRP-18). Brands appear here only once a deal with them is signed. */
export default async function OffersPage({ searchParams }: Props) {
  const q = await searchParams;
  await requireUser('/offers');
  const offers = await (await api()).offers.mine();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <PageHeader title="Offers" subtitle="Deals from brands we partner with, for people on Hostels." />
      <Flash error={q.error} ok={q.ok} />
      {offers.length === 0 ? (
        <Empty title="No offers yet">We're signing up brands. Their offers will appear here.</Empty>
      ) : (
        <div className="space-y-3">
          {offers.map((o) => (
            <Card key={o.id}>
              <div className="flex items-start gap-3">
                {o.brand.logoUrl ? (
                  // Plain <img>: the logo is our own upload, its address only known at run time.
                  <img src={o.brand.logoUrl} alt="" width={48} height={48} className="h-12 w-12 rounded-lg object-contain" />
                ) : (
                  <span aria-hidden className="grid h-12 w-12 place-items-center rounded-lg bg-brand-soft font-semibold text-brand">
                    {o.brand.name.slice(0, 1)}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-ink-soft">{o.brand.name}</p>
                  <h2 className="font-semibold">{o.title}</h2>
                  {o.details && <p className="mt-1 text-sm">{o.details}</p>}
                  <p className="mt-1 text-xs text-ink-muted">Ends {dateLabel(o.endsOn)}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                {o.claimed ? (
                  o.code ? (
                    <p className="text-sm">
                      Your code: <code className="rounded bg-bg px-2 py-1 font-mono text-base font-semibold">{o.code}</code>
                    </p>
                  ) : (
                    <p className="text-sm">Claimed. Open {o.brand.name} to use it.</p>
                  )
                ) : (
                  <form action={claimOfferAction}>
                    <input type="hidden" name="offerId" value={o.id} />
                    <SubmitButton size="sm" aria-label={`Get the code for ${o.brand.name}: ${o.title}`}>
                      Get code
                    </SubmitButton>
                  </form>
                )}
                <a href={o.link ?? o.brand.link} target="_blank" rel="noopener noreferrer" className="text-sm">
                  Open {o.brand.name}
                </a>
              </div>
              {o.terms && (
                <details className="mt-2 text-xs text-ink-soft">
                  <summary>Terms</summary>
                  <p className="mt-1">{o.terms}</p>
                </details>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
