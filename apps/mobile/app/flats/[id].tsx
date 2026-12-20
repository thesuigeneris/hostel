import { addDays, dateLabel, FLAT_AMENITY_LABEL, FLAT_SUITS_LABEL, flatSummary, istDate, rupees } from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Image, ScrollView } from 'react-native';
import { DateChips } from '@/components/DateChips';
import { whileLoading } from '@/components/owner/parts';
import { Badge, Button, Card, ErrorText, Field, H2, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { openLink } from '@/lib/links';
import { phoneLink, whatsappLink } from '@/lib/owner';
import { useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

/** A live flat or room. The address stays hidden; the lister's number shows once they accept. */
export default function FlatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, ready } = useAuth();
  // The first load waits for the session check, so a signed-in person never sees the guest view first.
  const s = useLoad(async () => {
    const [flat, mine] = await Promise.all([api.flats.get(id), user ? api.flats.mine() : Promise.resolve(null)]);
    return { flat, mine };
  }, [id, user?.id], !ready);
  const a = useAction();
  const today = istDate();
  const [date, setDate] = useState(addDays(today, 1));
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState('');
  const gate = whileLoading(s);
  if (gate) return gate;
  const { flat: f, mine } = s.data!;
  const own = mine?.listings.some((l) => l.id === id) ?? false;
  const asked = mine?.sent.find((r) => r.flat.id === id && r.status !== 'declined');
  const act = (key: string, fn: () => Promise<unknown>, done: string) => a.run(key, async () => { await fn(); await s.reload(); }, done);
  return (
    <>
      <Stack.Screen options={{ title: f.title }} />
      <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
        {f.photos.length > 0 && (
          <ScrollView horizontal contentContainerStyle={{ gap: theme.spacing.sm }}>
            {f.photos.map((p, i) => <Image key={p} source={{ uri: p }} style={{ width: 260, height: 180, borderRadius: theme.radius.sm }} accessibilityLabel={`${f.title}, photo ${i + 1}`} />)}
          </ScrollView>
        )}
        <H2>{f.title}</H2>
        <P muted>{flatSummary(f)} · {f.area}</P>
        <Card>
          <P>{rupees(f.rent)} a month{f.maintenance > 0 ? ` + ${rupees(f.maintenance)} maintenance` : ''}</P>
          <P muted>Deposit {rupees(f.deposit)} · from {dateLabel(f.availableFrom)}</P>
          <P muted>Best for {FLAT_SUITS_LABEL[f.suits].toLowerCase()} · listed by {f.lister}</P>
          {f.visited ? <Badge label="Visited by Hostels" tone="green" /> : null}
        </Card>
        {f.amenities.length > 0 && <Row>{f.amenities.map((x) => <Badge key={x} label={FLAT_AMENITY_LABEL[x]} />)}</Row>}
        {f.description ? <P>{f.description}</P> : null}
        {f.rules ? <P muted>House rules: {f.rules}</P> : null}

        <ErrorText>{a.error ?? s.error}</ErrorText>
        <Notice>{a.ok}</Notice>
        <Card>
          <H2>See it in person</H2>
          {!user ? (
            <Button title="Log in to ask to see it" onPress={() => router.push('/login')} />
          ) : own ? (
            <P muted>This is your listing. Manage it in My listings.</P>
          ) : asked?.status === 'accepted' && asked.person.phone ? (
            <>
              <P>{asked.person.name} said yes. Call or message to fix a time.</P>
              <P>+91 {asked.person.phone}</P>
              <Row>
                <Button small title="Call" label={`Call ${asked.person.name}`} onPress={() => openLink(phoneLink(asked.person.phone!), a.setError, 'the phone app')} />
                <Button small variant="secondary" title="WhatsApp" label={`WhatsApp ${asked.person.name}`} onPress={() => openLink(whatsappLink(asked.person.phone!, `Hi, I asked on Hostels to see ${f.title}.`), a.setError, 'WhatsApp')} />
              </Row>
            </>
          ) : asked ? (
            <P muted>You asked to see it on {dateLabel(asked.preferredDate)}. Waiting for {asked.person.name} to answer.</P>
          ) : (
            <>
              <DateChips label="When would you like to see it?" from={today} value={date} onChange={setDate} />
              <Field label="Message" placeholder="Say who you are and when you want to move" multiline maxLength={500} value={message} onChangeText={setMessage} />
              <Button title="Ask to see it" busy={a.busy === 'ask'} onPress={() => act('ask', () => api.flats.ask(id, { preferredDate: date, message: message.trim() }), 'Request sent. Their number shows here once they accept.')} />
              <P muted>They see your name and number. You see theirs once they accept.</P>
            </>
          )}
        </Card>
        <Card tone="food">
          <P>Never pay a deposit or token amount before you’ve seen the place and met the person.</P>
        </Card>
        {user && !own && (
          <>
            <Field label="What’s wrong with this listing" hint="Only if something feels wrong. Our team reads every report." maxLength={500} value={reason} onChangeText={setReason} />
            <Button
              small
              variant="ghost"
              title="Report this listing"
              disabled={reason.trim().length < 3}
              busy={a.busy === 'report'}
              onPress={async () => {
                const sent = await a.run('report', async () => { await api.flats.report(id, reason.trim()); return true; }, 'Reported. Our team will look at it.');
                if (sent) setReason('');
              }}
            />
          </>
        )}
      </Screen>
    </>
  );
}
