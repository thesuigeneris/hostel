import { HOSTEL_STATUSES, type HostelStatus } from '@hostels/shared';
import Link from 'next/link';
import { SubmitButton } from '@/components/SubmitButton';
import { Back, Card, Empty, Flash, Input, PageHeader, pageParam, pillClass, PrevNext, StatusBadge } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { dateLabel, GENDER_LABEL } from '@/lib/format';
import { approveAction, rejectAction } from '../actions';

const STATUS_NAMES: Record<HostelStatus, string> = { draft: 'Draft', pending: 'In review', live: 'Live', rejected: 'Rejected' };

type Props = { searchParams: Promise<{ status?: string; q?: string; page?: string; error?: string; ok?: string }> };

const PAGE = 25;

export default async function AdminListings({ searchParams }: Props) {
  await requireUser('/admin/listings', 'admin', 'staff');
  const q = await searchParams;
  const status: HostelStatus = HOSTEL_STATUSES.includes(q.status as HostelStatus) ? (q.status as HostelStatus) : 'pending';
  const client = await api();
  const search = q.q?.trim() || undefined;
  const page = pageParam(q.page);
  // One call for the page: each listing with its photos and rooms. One more than a page shows if there is a next.
  const found = await client.admin.listingQueue({ status, q: search, limit: PAGE + 1, offset: (page - 1) * PAGE });
  const details = found.slice(0, PAGE);
  const base = `/admin/listings?status=${status}${search ? `&q=${encodeURIComponent(search)}` : ''}`;
  const path = page > 1 ? `${base}&page=${page}` : base;

  return (
    <>
      <PageHeader title="Listings" />
      <Flash error={q.error} ok={q.ok} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Listing status" className="flex flex-wrap gap-2 text-sm">
          {HOSTEL_STATUSES.map((s) => (
            <Link
              key={s}
              href={`/admin/listings?status=${s}${search ? `&q=${encodeURIComponent(search)}` : ''}`}
              aria-current={s === status ? 'page' : undefined}
              className={pillClass(s === status)}
            >
              {STATUS_NAMES[s]}
            </Link>
          ))}
        </nav>
        <form className="flex w-full gap-2 sm:w-auto">
          <input type="hidden" name="status" value={status} />
          <Input name="q" defaultValue={search} placeholder="Name, area, link or phone" className="min-w-0 flex-1 sm:w-60" aria-label="Search listings" />
          <SubmitButton variant="secondary">Search</SubmitButton>
        </form>
      </div>
      {details.length === 0 ? <Empty title={search ? `No ${status} listings match “${search}”` : `No ${status} listings`} /> : (
        <div className="space-y-4">
          {details.map((h) => (
            <Card key={h.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-lg font-semibold">{h.name}</div>
                  <div className="text-sm text-ink-soft">{h.area} · {GENDER_LABEL[h.genderType]} · +91 {h.contactPhone} · created {dateLabel(h.createdAt)}</div>
                  <div className="text-sm text-ink-soft">{h.address}</div>
                </div>
                <StatusBadge kind="hostel" status={h.status} />
              </div>
              <div className="mt-3 flex gap-2 overflow-x-auto">
                {h.photos.map((p) => <img key={p.id} src={p.url} alt={h.name} className="h-24 w-32 flex-none rounded-lg object-cover" />)}
              </div>
              <p className="mt-3 line-clamp-3 text-sm">{h.description || <span className="text-ink-muted">No description</span>}</p>
              <div className="mt-2 text-sm text-ink-soft">{h.roomTypes.map((r) => `${r.sharing} ₹${r.monthlyRent} (${r.bedsAvailable}/${r.totalBeds})`).join(' · ') || 'No rooms'}</div>
              {h.status === 'live' && <Link href={`/hostels/${h.slug}`} className="mt-2 inline-block text-sm">Public page</Link>}
              {h.status === 'pending' && (
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <form action={approveAction}><Back to={path} /><input type="hidden" name="hostelId" value={h.id} /><SubmitButton>Approve</SubmitButton></form>
                  <form action={rejectAction} className="flex flex-1 gap-2">
                    <Back to={path} /><input type="hidden" name="hostelId" value={h.id} />
                    <Input name="reason" required minLength={3} placeholder="Why it can't go live (the owner sees this)" />
                    <SubmitButton variant="danger">Reject</SubmitButton>
                  </form>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
      <PrevNext page={page} hasMore={found.length > PAGE} href={(p) => `${base}&page=${p}`} label="Listing pages" />
    </>
  );
}
