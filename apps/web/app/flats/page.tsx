import { ApiError, AREAS, FLAT_KIND_LABEL, FLAT_KINDS, type FlatCard, type FlatKind, flatSummary } from '@hostels/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Photo } from '@/components/Photo';
import { Badge, Button, Card, Empty, Field, Flash, Input, LinkButton, PageHeader, PrevNext, pageParam, Select } from '@/components/ui';
import { visitorApi } from '@/lib/api';
import { dateLabel, rupees } from '@/lib/format';

export const metadata: Metadata = {
  title: 'Flats and rooms to rent in Hyderabad',
  description: 'Apartments and rooms in shared flats, checked by our team before they go live. See the rent, deposit and maintenance up front.',
  alternates: { canonical: '/flats' },
};

type Q = { area?: string; kind?: string; maxRent?: string; availableBy?: string; page?: string };
const LIMIT = 20;

/** Flats and rooms (PRP-17): live listings only, newest first. The exact address never shows here. */
export default async function FlatsPage({ searchParams }: { searchParams: Promise<Q> }) {
  const q = await searchParams;
  const page = pageParam(q.page);
  const kind = FLAT_KINDS.includes(q.kind as FlatKind) ? (q.kind as FlatKind) : undefined;
  const maxRent = Number(q.maxRent) > 0 ? Math.floor(Number(q.maxRent)) : undefined;
  const availableBy = /^\d{4}-\d{2}-\d{2}$/.test(q.availableBy ?? '') ? q.availableBy : undefined;
  let error: string | undefined;
  const rows = await (await visitorApi(30)).flats
    .search({ area: q.area?.trim() || undefined, kind, maxRent, availableBy, limit: LIMIT + 1, offset: (page - 1) * LIMIT })
    .catch((e) => {
      error = e instanceof ApiError && e.status === 429 ? e.message : 'We could not run this search. Check the filters, or clear them and try again.';
      return [] as FlatCard[];
    });
  const items = rows.slice(0, LIMIT);
  const href = (p: number) => {
    const params = new URLSearchParams(Object.entries({ ...q, page: String(p) }).filter(([, v]) => v) as [string, string][]);
    return `/flats?${params}`;
  };
  return (
    <div className="mx-auto max-w-content px-4 py-8">
      <PageHeader
        title="Flats and rooms to rent"
        subtitle="Apartments and rooms in shared flats. Every listing is checked by our team before it goes live."
        actions={
          <>
            <LinkButton href="/flats/new">List a flat or room</LinkButton>
            <LinkButton href="/flats/mine" variant="secondary">My listings</LinkButton>
          </>
        }
      />
      <form method="get" action="/flats" className="mb-6 grid gap-3 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-5 sm:items-end">
        <Field label="Area">
          <Input name="area" defaultValue={q.area} list="flat-search-areas" maxLength={60} />
          <datalist id="flat-search-areas">{AREAS.map((a) => <option key={a} value={a} />)}</datalist>
        </Field>
        <Field label="Kind">
          <Select name="kind" defaultValue={kind ?? ''}>
            <option value="">Any</option>
            {FLAT_KINDS.map((k) => <option key={k} value={k}>{FLAT_KIND_LABEL[k]}</option>)}
          </Select>
        </Field>
        <Field label="Rent up to (₹)">
          <Input name="maxRent" type="number" inputMode="numeric" min={0} defaultValue={maxRent} />
        </Field>
        <Field label="Move in by">
          <Input name="availableBy" type="date" defaultValue={availableBy} />
        </Field>
        <Button type="submit">Search</Button>
      </form>
      <Flash error={error} />
      {items.length === 0 && !error ? (
        <Empty title="No flats or rooms match yet">New listings appear here once our team approves them. Try fewer filters, or check back soon.</Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((f) => (
            <li key={f.id}>
              <FlatTile f={f} />
            </li>
          ))}
        </ul>
      )}
      <PrevNext page={page} hasMore={rows.length > LIMIT} href={href} label="Result pages" />
    </div>
  );
}

function FlatTile({ f }: { f: FlatCard }) {
  return (
    <Card className="h-full overflow-hidden p-0">
      <Photo src={f.photos[0] ?? null} alt="" className="h-44 w-full object-cover" />
      <div className="p-4">
        <h2 className="font-semibold">
          <Link href={`/flats/${f.id}`} className="no-underline hover:text-brand">{f.title}</Link>
        </h2>
        <p className="mt-1 text-sm text-ink-soft">{flatSummary(f)}</p>
        <p className="text-sm text-ink-soft">{f.area} · from {dateLabel(f.availableFrom)}</p>
        <p className="mt-2 font-semibold tabular-nums">
          {rupees(f.rent)} <span className="text-sm font-normal text-ink-soft">a month</span>
        </p>
        <p className="text-xs text-ink-muted">
          Deposit {rupees(f.deposit)}
          {f.maintenance > 0 ? ` · Maintenance ${rupees(f.maintenance)} a month` : ''}
        </p>
        {f.visited && <Badge tone="green" className="mt-2">Visited by Hostels</Badge>}
      </div>
    </Card>
  );
}
