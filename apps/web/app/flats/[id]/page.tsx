import { addDays, ApiError, FLAT_AMENITY_LABEL, FLAT_SUITS_LABEL, type FlatDetail, flatSummary, istDate } from '@hostels/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache, type ReactNode } from 'react';
import { ClientHostelMap } from '@/components/MapLoader';
import { PhotoGallery } from '@/components/PhotoGallery';
import { SubmitButton } from '@/components/SubmitButton';
import { Badge, Card, Field, Flash, Input, LinkButton, PageHeader, Textarea } from '@/components/ui';
import { api, currentUser, publicApi } from '@/lib/api';
import { dateLabel, phoneLink, rupees, whatsappLink } from '@/lib/format';
import { askFlatAction, reportFlatAction } from '../actions';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string }> };

const load = cache(async (id: string): Promise<FlatDetail> => {
  try {
    return await publicApi(30).flats.get(id);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const f = await load((await params).id);
  return { title: `${f.title}, ${f.area}`, description: `${flatSummary(f)}. ${rupees(f.rent)} a month in ${f.area}, Hyderabad.` };
}

/** A live flat or room. The exact address stays hidden; the lister's number shows once they accept a request. */
export default async function FlatPage({ params, searchParams }: Props) {
  const { id } = await params;
  const q = await searchParams;
  const f = await load(id);
  const user = await currentUser();
  const mine = user ? await (await api()).flats.mine() : null;
  const own = mine?.listings.some((l) => l.id === id) ?? false;
  const asked = mine?.sent.find((r) => r.flat.id === id && r.status !== 'declined');
  const today = istDate();
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <PageHeader title={f.title} subtitle={`${flatSummary(f)} · ${f.area}`} />
      <Flash error={q.error} ok={q.ok} />
      {f.photos.length > 0 && <PhotoGallery photos={f.photos.map((url, i) => ({ id: String(i), url }))} name={f.title} />}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <Card>
            <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
              <Fact label="Rent">{rupees(f.rent)} a month</Fact>
              <Fact label="Maintenance">{f.maintenance > 0 ? `${rupees(f.maintenance)} a month` : 'None'}</Fact>
              <Fact label="Deposit">{rupees(f.deposit)}</Fact>
              <Fact label="Available from">{dateLabel(f.availableFrom)}</Fact>
              <Fact label="Best for">{FLAT_SUITS_LABEL[f.suits]}</Fact>
              <Fact label="Listed by">{f.lister}</Fact>
            </dl>
            {f.visited && <Badge tone="green" className="mt-4">Visited by Hostels: our team saw it and checked the photos</Badge>}
          </Card>
          {f.amenities.length > 0 && (
            <section aria-labelledby="has">
              <h2 id="has" className="mb-2 text-lg font-semibold">What it has</h2>
              <div className="flex flex-wrap gap-2">{f.amenities.map((a) => <Badge key={a}>{FLAT_AMENITY_LABEL[a]}</Badge>)}</div>
            </section>
          )}
          {f.description && (
            <section aria-labelledby="about">
              <h2 id="about" className="mb-2 text-lg font-semibold">About it</h2>
              <p className="whitespace-pre-line text-ink-soft">{f.description}</p>
            </section>
          )}
          {f.rules && (
            <section aria-labelledby="rules">
              <h2 id="rules" className="mb-2 text-lg font-semibold">House rules</h2>
              <p className="whitespace-pre-line text-ink-soft">{f.rules}</p>
            </section>
          )}
          {f.approxPin && (
            <section aria-labelledby="where">
              <h2 id="where" className="mb-2 text-lg font-semibold">Roughly where</h2>
              <p className="mb-2 text-sm text-ink-soft">Within about a kilometre. The lister shares the address when you go to see it.</p>
              <ClientHostelMap points={[{ id: f.id, lat: f.approxPin.lat, lng: f.approxPin.lng, label: f.area }]} height={260} zoom={14} />
            </section>
          )}
        </div>

        <aside className="space-y-4">
          <Card>
            <h2 className="text-lg font-semibold">See it in person</h2>
            {!user ? (
              <div className="mt-3">
                <LinkButton href={`/login?next=${encodeURIComponent(`/flats/${id}`)}`}>Log in to ask to see it</LinkButton>
              </div>
            ) : own ? (
              <p className="mt-2 text-sm text-ink-soft">This is your listing. Manage it in <a href="/flats/mine">My listings</a>.</p>
            ) : asked?.status === 'accepted' && asked.person.phone ? (
              <div className="mt-2 text-sm">
                <p>{asked.person.name} said yes. Call or message to fix a time.</p>
                <p className="mt-2 flex flex-wrap gap-x-4">
                  <a href={phoneLink(asked.person.phone)}>+91 {asked.person.phone}</a>
                  <a href={whatsappLink(asked.person.phone, `Hi, I asked on Hostels to see ${f.title}.`)} aria-label={`WhatsApp ${asked.person.name}`}>WhatsApp</a>
                </p>
              </div>
            ) : asked ? (
              <p className="mt-2 text-sm text-ink-soft">You asked to see it on {dateLabel(asked.preferredDate)}. Waiting for {asked.person.name} to answer.</p>
            ) : (
              <form action={askFlatAction} className="mt-3 grid gap-3">
                <input type="hidden" name="flatId" value={id} />
                <Field label="When would you like to see it?">
                  <Input name="preferredDate" type="date" required min={today} max={addDays(today, 90)} defaultValue={addDays(today, 1)} />
                </Field>
                <Field label="Message" optional>
                  <Textarea name="message" maxLength={500} placeholder="Say who you are and when you want to move" className="min-h-20" />
                </Field>
                <SubmitButton>Ask to see it</SubmitButton>
                <p className="text-xs text-ink-muted">They see your name and number. You see theirs once they accept.</p>
              </form>
            )}
          </Card>
          <p className="rounded-xl border border-line bg-surface p-4 text-sm text-ink-soft">
            Never pay a deposit or token amount before you’ve seen the place and met the person.
          </p>
          {user && !own && (
            <details className="text-sm">
              <summary className="cursor-pointer text-ink-soft">Report this listing</summary>
              <form action={reportFlatAction} className="mt-2 grid gap-2">
                <input type="hidden" name="flatId" value={id} />
                <Textarea name="reason" required minLength={3} maxLength={500} aria-label="What’s wrong with this listing" className="min-h-16" />
                <div><SubmitButton size="sm" variant="ghost">Send report</SubmitButton></div>
              </form>
            </details>
          )}
        </aside>
      </div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-ink-muted">{label}</dt>
      <dd className="mt-0.5 font-medium text-ink">{children}</dd>
    </div>
  );
}
