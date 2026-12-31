import { dateLabel, FLAT_STATUS_LABEL, type FlatRequestView, flatSummary, type MyFlat, rupees } from '@hostels/shared';
import { Stack } from 'expo-router';
import { router } from '@/lib/router';
import { whileLoading } from '@/components/owner/parts';
import { Badge, Button, Card, Empty, ErrorText, H2, Loading, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { openLink } from '@/lib/links';
import { phoneLink } from '@/lib/owner';
import { confirm, useAction } from '@/lib/ownerAction';
import { useLoad } from '@/lib/useLoad';

const TONE = { pending: 'food', live: 'green', rejected: 'red', withdrawn: 'gray', expired: 'gray' } as const;
type Act = (key: string, fn: () => Promise<unknown>, done: string) => void;

/** What I listed, who asked to see it, and the places I asked to see. */
export default function MyFlatsScreen() {
  const { user, ready } = useAuth();
  return (
    <>
      <Stack.Screen options={{ title: 'My flats and rooms' }} />
      {!ready ? (
        <Loading />
      ) : !user ? (
        <Screen>
          <Empty title="Log in first">Log in to list a place or see the places you asked about.</Empty>
          <Button title="Log in" onPress={() => router.push('/login')} />
        </Screen>
      ) : (
        <Mine />
      )}
    </>
  );
}

function Mine() {
  const s = useLoad(() => api.flats.mine());
  const a = useAction();
  const gate = whileLoading(s);
  if (gate) return gate;
  const { listings, received, sent } = s.data!;
  const act: Act = (key, fn, done) => a.run(key, async () => { await fn(); await s.reload(); }, done);
  const waiting = received.filter((r) => r.status === 'pending');
  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      <Button title="List a flat or room" onPress={() => router.push('/flats/new')} />
      {waiting.length > 0 && <H2>People who want to see your places</H2>}
      {waiting.map((r) => <Waiting key={r.id} r={r} busy={a.busy} act={act} />)}

      <H2>Your listings</H2>
      {listings.length === 0 ? (
        <Empty title="Nothing listed yet">Have a flat to rent, or a room in your flat to fill? List it free.</Empty>
      ) : (
        listings.map((f) => <Listing key={f.id} f={f} busy={a.busy} act={act} />)
      )}

      {sent.length > 0 && <H2>Places you asked to see</H2>}
      {sent.map((r) => (
        <Card key={r.id}>
          <P>{r.flat.title} · {r.flat.area}</P>
          {r.status === 'pending' && <P muted>Asked for {dateLabel(r.preferredDate)}. Waiting for {r.person.name} to answer.</P>}
          {r.status === 'declined' && <P muted>{r.person.name} couldn’t show it this time.</P>}
          {r.status === 'accepted' && r.person.phone ? (
            <>
              <P>{r.person.name} said yes: +91 {r.person.phone}</P>
              <Button small title="Call" label={`Call ${r.person.name}`} onPress={() => openLink(phoneLink(r.person.phone!), a.setError, 'the phone app')} />
            </>
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}

function Listing({ f, busy, act }: { f: MyFlat; busy: string | null; act: Act }) {
  // One change at a time per listing, so a renew and a take down never race.
  const rowBusy = busy === `renew-${f.id}` || busy === `down-${f.id}`;
  return (
    <Card>
      <Row>
        <H2>{f.title}</H2>
        <Badge label={FLAT_STATUS_LABEL[f.status]} tone={TONE[f.status]} />
      </Row>
      <P muted>{flatSummary(f)} · {f.area} · {rupees(f.rent)} a month</P>
      {f.status === 'rejected' && f.rejectReason ? <P>Why: {f.rejectReason}. Edit it and send it again.</P> : null}
      {f.status === 'live' && f.liveUntil ? <P muted>Shows in search until {dateLabel(f.liveUntil)}.</P> : null}
      <Row>
        <Button small variant="secondary" title="Edit" label={`Edit ${f.title}`} onPress={() => router.push(`/flats/new?edit=${f.id}`)} />
        {(f.status === 'live' || f.status === 'expired') && (
          <Button small variant="secondary" title="Renew for 30 days" label={`Renew ${f.title}`} busy={busy === `renew-${f.id}`} disabled={rowBusy} onPress={() => act(`renew-${f.id}`, () => api.flats.renew(f.id), 'Renewed: it shows for another 30 days.')} />
        )}
        {f.status !== 'withdrawn' && (
          <Button small variant="ghost" title="Take it down" label={`Take down ${f.title}`} busy={busy === `down-${f.id}`} disabled={rowBusy} onPress={async () => { if (await confirm(`Take down ${f.title}? It leaves search, and listing it again needs a fresh review.`, 'Take down')) act(`down-${f.id}`, () => api.flats.withdraw(f.id), 'Taken down.'); }} />
        )}
      </Row>
    </Card>
  );
}

function Waiting({ r, busy, act }: { r: FlatRequestView; busy: string | null; act: Act }) {
  const name = r.person.name;
  // One answer per request, so an accept and a decline never race.
  const rowBusy = busy === `accept-${r.id}` || busy === `decline-${r.id}`;
  return (
    <Card>
      <P>{name} wants to see {r.flat.title} on {dateLabel(r.preferredDate)}</P>
      {r.message ? <P muted>“{r.message}”</P> : null}
      {r.person.phone ? <P>+91 {r.person.phone}</P> : null}
      <Row>
        <Button small title="Accept" label={`Accept ${name}`} busy={busy === `accept-${r.id}`} disabled={rowBusy} onPress={() => act(`accept-${r.id}`, () => api.flats.accept(r.id), 'Accepted. They can now see your number.')} />
        <Button small variant="ghost" title="Decline" label={`Decline ${name}`} busy={busy === `decline-${r.id}`} disabled={rowBusy} onPress={() => act(`decline-${r.id}`, () => api.flats.decline(r.id), 'Declined')} />
      </Row>
      <P muted>Accepting shows them your number.</P>
    </Card>
  );
}
