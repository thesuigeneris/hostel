import { FOOD_LABEL, monthLabel, OCCUPATION_LABEL, type RoommateCard, type RoommateRequestView, rupees, SLEEP_LABEL, SMOKING_LABEL } from '@hostels/shared';
import { Stack } from 'expo-router';
import { router } from '@/lib/router';
import { useState } from 'react';
import { whileLoading } from '@/components/owner/parts';
import { RoommateProfileForm } from '@/components/RoommateProfileForm';
import { Badge, Button, Card, Empty, ErrorText, Field, H2, Loading, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { openLink } from '@/lib/links';
import { phoneLink, whatsappLink } from '@/lib/owner';
import { confirm, useAction } from '@/lib/ownerAction';
import { useLoad } from '@/lib/useLoad';

/** Finding a roommate (PRP-16): opt-in profiles; numbers show only after both people say yes. */
export default function RoommatesScreen() {
  const { user, ready } = useAuth();
  return (
    <>
      <Stack.Screen options={{ title: 'Find a roommate' }} />
      {!ready ? (
        <Loading />
      ) : !user ? (
        <Screen>
          <Empty title="Log in first">Log in to find someone to share a flat or a room with.</Empty>
          <Button title="Log in" onPress={() => router.push('/login')} />
        </Screen>
      ) : !user.phoneVerified ? (
        <Screen>
          <Empty title="Prove your phone first">Log in once with a texted code. Then you can make a roommate profile.</Empty>
        </Screen>
      ) : (
        <Roommates />
      )}
    </>
  );
}

type Run = ReturnType<typeof useAction>;

function Roommates() {
  const s = useLoad(async () => {
    const [me, requests] = await Promise.all([api.roommates.me(), api.roommates.requests()]);
    return { me, requests, matches: me ? await api.roommates.browse() : [] };
  });
  const a = useAction();
  const [editing, setEditing] = useState(false);
  const gate = whileLoading(s);
  if (gate) return gate;
  const { me, requests, matches } = s.data!;
  const act = (key: string, fn: () => Promise<unknown>, done: string) => a.run(key, async () => { await fn(); await s.reload(); }, done);
  const showForm = !me || editing;
  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      <Card tone="food">
        <P>Hostels doesn’t check anyone’s identity. Meet in a public place first, and never pay anyone before you’ve seen the home.</P>
      </Card>

      {showForm && (
        <Card>
          <H2>{me ? 'Edit your profile' : 'Make your roommate profile'}</H2>
          <P muted>Only people with a profile see others. You show as your first name and initial.</P>
          <RoommateProfileForm
            key={me ? 'edit' : 'new'}
            profile={me}
            busy={a.busy === 'save'}
            onSave={(input) => act('save', async () => { await api.roommates.save(input); setEditing(false); }, 'Profile saved')}
          />
        </Card>
      )}

      {requests.length > 0 && <H2>Requests</H2>}
      {requests.map((r) => <Request key={r.id} r={r} a={a} act={act} />)}

      {me && (
        <>
          <H2>People who fit</H2>
          {me.paused && <P muted>Your profile is paused, so others don’t see you.</P>}
          {matches.length === 0 ? (
            <Empty title="No matches yet">We show people whose areas, budget and move-in month fit yours. Check back soon.</Empty>
          ) : (
            matches.map((c) => <Match key={c.id} c={c} a={a} act={act} />)
          )}
          <Card>
            <H2>Your profile</H2>
            <P muted>{me.areas.join(', ')} · {rupees(me.budget)} a month · moving in {monthLabel(me.moveIn)}</P>
            <Row>
              {!editing && <Button small variant="secondary" title="Edit profile" onPress={() => setEditing(true)} />}
              <Button small variant="ghost" title={me.paused ? 'Show my profile again' : 'Pause my profile'} busy={a.busy === 'pause'} onPress={() => act('pause', () => api.roommates.pause(!me.paused), me.paused ? 'Profile shown again' : 'Profile paused')} />
              <Button small variant="danger" title="Delete my roommate profile" busy={a.busy === 'remove'} onPress={async () => { if (await confirm('Delete your roommate profile? Your requests and matches are removed with it.', 'Delete')) await act('remove', async () => { await api.roommates.remove(); setEditing(false); }, 'Profile deleted'); }} />
            </Row>
          </Card>
        </>
      )}
    </Screen>
  );
}

type Act = (key: string, fn: () => Promise<unknown>, done: string) => Promise<unknown>;

function Request({ r, a, act }: { r: RoommateRequestView; a: Run; act: Act }) {
  const name = r.person.name;
  if (r.status === 'accepted' && r.person.phone) {
    const phone = r.person.phone;
    return (
      <Card>
        <P>You and {name} are connected</P>
        <P>+91 {phone}</P>
        <Row>
          <Button small title="Call" label={`Call ${name}`} onPress={() => openLink(phoneLink(phone), a.setError, 'the phone app')} />
          <Button small variant="secondary" title="WhatsApp" label={`WhatsApp ${name}`} onPress={() => openLink(whatsappLink(phone, 'Hi, we connected on Hostels about sharing a place.'), a.setError, 'WhatsApp')} />
          <Button small variant="ghost" title="Start a shared home" onPress={() => router.push('/households')} />
        </Row>
      </Card>
    );
  }
  // The other person deleted their account after connecting, so their number is gone.
  if (r.status === 'accepted') {
    return (
      <Card>
        <P>You and {name} were connected</P>
        <P muted>Their number is no longer available.</P>
      </Card>
    );
  }
  if (r.direction === 'received' && r.status === 'pending') {
    return (
      <Card>
        <P>{name} wants to connect</P>
        {r.note ? <P muted>“{r.note}”</P> : null}
        <Row>
          <Button small title="Accept" label={`Accept ${name}`} busy={a.busy === `accept-${r.id}`} onPress={() => act(`accept-${r.id}`, () => api.roommates.accept(r.id), 'Connected. You can now call each other.')} />
          <Button small variant="ghost" title="Decline" label={`Decline ${name}`} busy={a.busy === `decline-${r.id}`} onPress={() => act(`decline-${r.id}`, () => api.roommates.decline(r.id), 'Declined')} />
        </Row>
      </Card>
    );
  }
  return (
    <Card>
      <P muted>{r.status === 'closed' ? `${name} didn’t answer. The request has closed.` : `Waiting for ${name} to answer.`}</P>
    </Card>
  );
}

function Match({ c, a, act }: { c: RoommateCard; a: Run; act: Act }) {
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  return (
    <Card>
      <Row>
        <H2>{c.name}</H2>
        <Badge label={`Fits ${c.score}/10`} tone="green" />
      </Row>
      <P muted>{c.areas.join(', ')} · {rupees(c.budget)} a month · moving in {monthLabel(c.moveIn)}</P>
      <Row>
        {[FOOD_LABEL[c.food], SMOKING_LABEL[c.smoking], SLEEP_LABEL[c.sleep], OCCUPATION_LABEL[c.occupation], ...c.languages].map((t) => <Badge key={t} label={t} />)}
      </Row>
      {c.note ? <P>{c.note}</P> : null}
      {c.requested ? (
        <P muted>You’ve already been in touch. See Requests.</P>
      ) : (
        <>
          <Field label={`A note for ${c.name}`} placeholder="Say hello, and when you want to move" multiline maxLength={280} value={note} onChangeText={setNote} />
          <Button small title={`Ask ${c.name} to connect`} busy={a.busy === `ask-${c.id}`} onPress={() => act(`ask-${c.id}`, () => api.roommates.ask(c.id, note), 'Request sent')} />
        </>
      )}
      <Field label={`Why you’re reporting ${c.name}`} hint="Only if something feels wrong. Our team reads every report." maxLength={500} value={reason} onChangeText={setReason} />
      <Row>
        <Button
          small
          variant="ghost"
          title="Report"
          label={`Report ${c.name}`}
          disabled={reason.trim().length < 3}
          busy={a.busy === `report-${c.id}`}
          onPress={async () => {
            const sent = await a.run(`report-${c.id}`, async () => { await api.roommates.report(c.id, reason); return true; }, 'Reported. Our team will look at it.');
            if (sent) setReason('');
          }}
        />
        <Button
          small
          variant="ghost"
          title="Block"
          label={`Block ${c.name}`}
          busy={a.busy === `block-${c.id}`}
          onPress={async () => {
            if (await confirm(`Block ${c.name}? You won’t see each other again.`, 'Block')) await act(`block-${c.id}`, () => api.roommates.block(c.id), 'Blocked. You won’t see each other again.');
          }}
        />
      </Row>
    </Card>
  );
}
