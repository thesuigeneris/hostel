import { FOOD_LABEL, OCCUPATION_LABEL, type RoommateCard, type RoommateRequestView, SLEEP_LABEL, SMOKING_LABEL } from '@hostels/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { SubmitButton } from '@/components/SubmitButton';
import { Badge, Card, Empty, Flash, PageHeader, Textarea } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { monthLabel, phoneLink, rupees, whatsappLink } from '@/lib/format';
import { answerAction, askAction, blockAction, pauseAction, removeProfileAction, reportAction } from './actions';
import { ProfileForm } from './ProfileForm';

export const metadata: Metadata = { title: 'Find a roommate', robots: { index: false } };

type Props = { searchParams: Promise<{ error?: string; ok?: string }> };

/** Finding a roommate (PRP-16): opt-in profiles; numbers show only after both people say yes. */
export default async function RoommatesPage({ searchParams }: Props) {
  const q = await searchParams;
  const user = await requireUser('/roommates');
  const client = await api();
  const [me, requests] = await Promise.all([client.roommates.me(), client.roommates.requests()]);
  const matches = me && user.phoneVerified ? await client.roommates.browse() : [];
  const incoming = requests.filter((r) => r.direction === 'received' && r.status === 'pending');
  const connected = requests.filter((r) => r.status === 'accepted');
  const waiting = requests.filter((r) => r.direction === 'sent' && r.status !== 'accepted');
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <PageHeader title="Find a roommate" subtitle="Share a flat or a room with someone who fits. Their number shows only after you both say yes." />
      <Flash error={q.error} ok={q.ok} />
      <p className="mb-6 rounded-xl border border-line bg-surface p-4 text-sm text-ink-soft">
        Hostels doesn’t check anyone’s identity. Meet in a public place first, and never pay anyone before you’ve seen the home.
      </p>

      {!user.phoneVerified ? (
        <Empty title="Prove your phone first">Log in once with a texted code. Then you can make a roommate profile.</Empty>
      ) : (
        <>
          {!me && (
            <Card className="mb-8">
              <h2 className="text-lg font-semibold">Make your roommate profile</h2>
              <p className="mb-4 mt-1 text-sm text-ink-soft">Only people with a profile see others. You show as your first name and initial.</p>
              <ProfileForm profile={null} />
            </Card>
          )}
          {(incoming.length > 0 || connected.length > 0 || waiting.length > 0) && (
            <section aria-labelledby="requests" className="mb-8">
              <h2 id="requests" className="mb-3 text-lg font-semibold">Requests</h2>
              <div className="space-y-3">
                {incoming.map((r) => <Incoming key={r.id} r={r} />)}
                {connected.map((r) => <Connected key={r.id} r={r} />)}
                {waiting.map((r) => (
                  <Card key={r.id} className="text-sm text-ink-soft">
                    {r.status === 'closed' ? `${r.person.name} didn’t answer. The request has closed.` : `Waiting for ${r.person.name} to answer.`}
                  </Card>
                ))}
              </div>
            </section>
          )}
          {me && (
            <section aria-labelledby="matches" className="mb-8">
              <h2 id="matches" className="mb-3 text-lg font-semibold">People who fit</h2>
              {me.paused && <p className="mb-3 text-sm text-ink-soft">Your profile is paused, so others don’t see you.</p>}
              {matches.length === 0 ? (
                <Empty title="No matches yet">We show people whose areas, budget and move-in month fit yours. Check back soon.</Empty>
              ) : (
                <div className="space-y-3">{matches.map((c) => <Match key={c.id} c={c} />)}</div>
              )}
            </section>
          )}
          {me && (
            <Card>
              <h2 className="text-lg font-semibold">Your profile</h2>
              <p className="mt-1 text-sm text-ink-soft">
                {me.areas.join(', ')} · {rupees(me.budget)} a month · moving in {monthLabel(me.moveIn)}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <form action={pauseAction}>
                  <input type="hidden" name="paused" value={String(!me.paused)} />
                  <SubmitButton size="sm" variant="ghost">{me.paused ? 'Show my profile again' : 'Pause my profile'}</SubmitButton>
                </form>
              </div>
              <details className="mt-4">
                <summary className="cursor-pointer text-sm font-medium">Edit profile</summary>
                <div className="mt-3"><ProfileForm profile={me} /></div>
              </details>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-medium">Delete profile</summary>
                <form action={removeProfileAction} className="mt-3">
                  <p className="mb-2 text-sm text-ink-soft">Your profile and every request you’re part of go for good.</p>
                  <SubmitButton size="sm" variant="danger">Delete my roommate profile</SubmitButton>
                </form>
              </details>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function Incoming({ r }: { r: RoommateRequestView }) {
  return (
    <Card>
      <p className="font-medium">{r.person.name} wants to connect</p>
      {r.note && <p className="mt-1 text-sm text-ink-soft">“{r.note}”</p>}
      <div className="mt-3 flex gap-2">
        <form action={answerAction}>
          <input type="hidden" name="requestId" value={r.id} />
          <input type="hidden" name="answer" value="accept" />
          <SubmitButton size="sm" aria-label={`Accept ${r.person.name}`}>Accept</SubmitButton>
        </form>
        <form action={answerAction}>
          <input type="hidden" name="requestId" value={r.id} />
          <input type="hidden" name="answer" value="decline" />
          <SubmitButton size="sm" variant="ghost" aria-label={`Decline ${r.person.name}`}>Decline</SubmitButton>
        </form>
      </div>
    </Card>
  );
}

function Connected({ r }: { r: RoommateRequestView }) {
  const phone = r.person.phone;
  return (
    <Card>
      <p className="font-medium">You and {r.person.name} {phone ? 'are' : 'were'} connected</p>
      {phone ? (
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <a href={phoneLink(phone)}>+91 {phone}</a>
          <a href={whatsappLink(phone, 'Hi, we connected on Hostels about sharing a place.')} aria-label={`WhatsApp ${r.person.name}`}>WhatsApp</a>
          <Link href="/households">Start a shared home together</Link>
        </p>
      ) : (
        <p className="mt-2 text-sm text-ink-soft">Their number is no longer available.</p>
      )}
    </Card>
  );
}

function Match({ c }: { c: RoommateCard }) {
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{c.name}</h3>
        <Badge tone="green">Fits {c.score}/10</Badge>
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        {c.areas.join(', ')} · {rupees(c.budget)} a month · moving in {monthLabel(c.moveIn)}
      </p>
      <div className="mt-2 flex flex-wrap gap-1">
        {[FOOD_LABEL[c.food], SMOKING_LABEL[c.smoking], SLEEP_LABEL[c.sleep], OCCUPATION_LABEL[c.occupation], ...c.languages].map((t) => <Badge key={t}>{t}</Badge>)}
      </div>
      {c.note && <p className="mt-2 text-sm">{c.note}</p>}
      {c.requested ? (
        <p className="mt-3 text-sm text-ink-soft">You’ve already been in touch. See Requests.</p>
      ) : (
        <form action={askAction} className="mt-3 grid gap-2">
          <input type="hidden" name="profileId" value={c.id} />
          <Textarea name="note" maxLength={280} aria-label={`A note for ${c.name}`} placeholder="Say hello, and when you want to move" className="min-h-16" />
          <div><SubmitButton size="sm">{`Ask ${c.name} to connect`}</SubmitButton></div>
        </form>
      )}
      <details className="mt-3">
        <summary className="cursor-pointer text-sm text-ink-soft">Block or report</summary>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <form action={blockAction}>
            <input type="hidden" name="profileId" value={c.id} />
            <SubmitButton size="sm" variant="ghost" confirm={`Block ${c.name}? You won’t see each other again.`} aria-label={`Block ${c.name}`}>Block</SubmitButton>
          </form>
          <form action={reportAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="profileId" value={c.id} />
            <Textarea name="reason" required minLength={3} maxLength={500} aria-label={`Why you’re reporting ${c.name}`} className="min-h-11 w-64" />
            <SubmitButton size="sm" variant="ghost" aria-label={`Report ${c.name}`}>Report</SubmitButton>
          </form>
        </div>
      </details>
    </Card>
  );
}
