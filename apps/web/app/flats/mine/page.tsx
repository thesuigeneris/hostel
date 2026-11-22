import { FLAT_STATUS_LABEL, type FlatRequestView, flatSummary, type MyFlat } from '@hostels/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { SubmitButton } from '@/components/SubmitButton';
import { Badge, Card, Empty, Flash, LinkButton, PageHeader } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { dateLabel, phoneLink, rupees, whatsappLink } from '@/lib/format';
import { answerFlatRequestAction, renewFlatAction, withdrawFlatAction } from '../actions';

export const metadata: Metadata = { title: 'My flats and rooms', robots: { index: false } };

type Props = { searchParams: Promise<{ error?: string; ok?: string }> };

const STATUS_TONE = { pending: 'info', live: 'green', rejected: 'red', withdrawn: 'gray', expired: 'gray' } as const;

/** What I listed, who asked to see it, and the places I asked to see. */
export default async function MyFlatsPage({ searchParams }: Props) {
  const q = await searchParams;
  await requireUser('/flats/mine');
  const { listings, received, sent } = await (await api()).flats.mine();
  const waiting = received.filter((r) => r.status === 'pending');
  const answered = received.filter((r) => r.status !== 'pending');
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <PageHeader
        title="My flats and rooms"
        subtitle="Listings go live once our team approves them, and show for 30 days unless you renew."
        actions={<LinkButton href="/flats/new">List a flat or room</LinkButton>}
      />
      <Flash error={q.error} ok={q.ok} />

      {waiting.length > 0 && (
        <section aria-labelledby="asked" className="mb-8">
          <h2 id="asked" className="mb-3 text-lg font-semibold">People who want to see your places</h2>
          <div className="space-y-3">{waiting.map((r) => <Waiting key={r.id} r={r} />)}</div>
        </section>
      )}

      <section aria-labelledby="listings" className="mb-8">
        <h2 id="listings" className="mb-3 text-lg font-semibold">Your listings</h2>
        {listings.length === 0 ? (
          <Empty title="Nothing listed yet" action={<LinkButton href="/flats/new">List a flat or room</LinkButton>}>
            Have a flat to rent, or a room in your flat to fill? List it free.
          </Empty>
        ) : (
          <div className="space-y-3">{listings.map((f) => <Listing key={f.id} f={f} />)}</div>
        )}
      </section>

      {answered.length > 0 && (
        <section aria-labelledby="answered" className="mb-8">
          <h2 id="answered" className="mb-3 text-lg font-semibold">Requests you answered</h2>
          <ul className="space-y-2 text-sm">
            {answered.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                <span>{r.person.name} for {r.flat.title}</span>
                <Badge tone={r.status === 'accepted' ? 'green' : 'gray'}>{r.status === 'accepted' ? 'Accepted' : 'Declined'}</Badge>
                {r.status === 'accepted' && r.person.phone && <a href={phoneLink(r.person.phone)}>+91 {r.person.phone}</a>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {sent.length > 0 && (
        <section aria-labelledby="sent">
          <h2 id="sent" className="mb-3 text-lg font-semibold">Places you asked to see</h2>
          <div className="space-y-3">{sent.map((r) => <Sent key={r.id} r={r} />)}</div>
        </section>
      )}
    </div>
  );
}

function Listing({ f }: { f: MyFlat }) {
  const canRenew = f.status === 'live' || f.status === 'expired';
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold">{f.title}</h3>
          <p className="text-sm text-ink-soft">
            {flatSummary(f)} · {f.area} · {rupees(f.rent)} a month
          </p>
        </div>
        <Badge tone={STATUS_TONE[f.status]}>{FLAT_STATUS_LABEL[f.status]}</Badge>
      </div>
      {f.status === 'rejected' && f.rejectReason && <p className="mt-2 text-sm text-danger">Why: {f.rejectReason}. Edit it and send it again.</p>}
      {f.status === 'live' && f.liveUntil && <p className="mt-2 text-sm text-ink-soft">Shows in search until {dateLabel(f.liveUntil)}.</p>}
      {f.visited && <Badge tone="green" className="mt-2">Visited by Hostels</Badge>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {f.status === 'live' && <LinkButton href={`/flats/${f.id}`} size="sm" variant="ghost">View</LinkButton>}
        <LinkButton href={`/flats/${f.id}/edit`} size="sm" variant="secondary" aria-label={`Edit ${f.title}`}>Edit</LinkButton>
        {canRenew && (
          <form action={renewFlatAction}>
            <input type="hidden" name="flatId" value={f.id} />
            <SubmitButton size="sm" variant="secondary" aria-label={`Renew ${f.title}`}>Renew for 30 days</SubmitButton>
          </form>
        )}
        {f.status !== 'withdrawn' && (
          <form action={withdrawFlatAction}>
            <input type="hidden" name="flatId" value={f.id} />
            <SubmitButton size="sm" variant="ghost" aria-label={`Take down ${f.title}`}>Take it down</SubmitButton>
          </form>
        )}
      </div>
    </Card>
  );
}

function Waiting({ r }: { r: FlatRequestView }) {
  const phone = r.person.phone;
  return (
    <Card>
      <p className="font-medium">
        {r.person.name} wants to see <Link href={`/flats/${r.flat.id}`}>{r.flat.title}</Link> on {dateLabel(r.preferredDate)}
      </p>
      {r.message && <p className="mt-1 text-sm text-ink-soft">“{r.message}”</p>}
      {phone && (
        <p className="mt-2 flex flex-wrap gap-x-4 text-sm">
          <a href={phoneLink(phone)}>+91 {phone}</a>
          <a href={whatsappLink(phone, `Hi, about ${r.flat.title} on Hostels.`)} aria-label={`WhatsApp ${r.person.name}`}>WhatsApp</a>
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <form action={answerFlatRequestAction}>
          <input type="hidden" name="requestId" value={r.id} />
          <input type="hidden" name="answer" value="accept" />
          <SubmitButton size="sm" aria-label={`Accept ${r.person.name}`}>Accept</SubmitButton>
        </form>
        <form action={answerFlatRequestAction}>
          <input type="hidden" name="requestId" value={r.id} />
          <input type="hidden" name="answer" value="decline" />
          <SubmitButton size="sm" variant="ghost" aria-label={`Decline ${r.person.name}`}>Decline</SubmitButton>
        </form>
      </div>
      <p className="mt-2 text-xs text-ink-muted">Accepting shows them your number.</p>
    </Card>
  );
}

function Sent({ r }: { r: FlatRequestView }) {
  const phone = r.person.phone;
  return (
    <Card className="text-sm">
      <p className="font-medium">
        <Link href={`/flats/${r.flat.id}`}>{r.flat.title}</Link> · {r.flat.area}
      </p>
      {r.status === 'pending' && <p className="mt-1 text-ink-soft">Asked for {dateLabel(r.preferredDate)}. Waiting for {r.person.name} to answer.</p>}
      {r.status === 'declined' && <p className="mt-1 text-ink-soft">{r.person.name} couldn’t show it this time.</p>}
      {r.status === 'accepted' && phone && (
        <p className="mt-1 flex flex-wrap gap-x-4">
          <span>{r.person.name} said yes:</span>
          <a href={phoneLink(phone)}>+91 {phone}</a>
          <a href={whatsappLink(phone, `Hi, I asked on Hostels to see ${r.flat.title}.`)} aria-label={`WhatsApp ${r.person.name}`}>WhatsApp</a>
        </p>
      )}
    </Card>
  );
}
