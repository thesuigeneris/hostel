import { dateLabel } from '@hostels/shared';
import { Stack } from 'expo-router';
import { router } from '@/lib/router';
import { Text } from 'react-native';
import { whileLoading } from '@/components/owner/parts';
import { Button, Card, Empty, ErrorText, H2, Loading, Notice, P, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { openLink } from '@/lib/links';
import { useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

/** Partner offers (PRP-18). Brands appear only once a deal with them is signed. */
export default function OffersScreen() {
  const { user, ready } = useAuth();
  return (
    <>
      <Stack.Screen options={{ title: 'Offers' }} />
      {!ready ? (
        <Loading />
      ) : user ? (
        <Offers />
      ) : (
        <Screen>
          <Empty title="Log in first">Log in to see offers from brands we partner with.</Empty>
          <Button title="Log in" onPress={() => router.push('/login')} />
        </Screen>
      )}
    </>
  );
}

function Offers() {
  const s = useLoad(() => api.offers.mine());
  const a = useAction();
  const gate = whileLoading(s);
  if (gate) return gate;
  const offers = s.data!;
  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      {offers.length === 0 ? (
        <Empty title="No offers yet">We're signing up brands. Their offers will appear here.</Empty>
      ) : (
        offers.map((o) => (
          <Card key={o.id}>
            <P muted>{o.brand.name}</P>
            <H2>{o.title}</H2>
            {o.details ? <P>{o.details}</P> : null}
            <P muted>Ends {dateLabel(o.endsOn)}</P>
            {o.claimed ? (
              o.code ? <Text selectable style={{ fontSize: 18, fontWeight: '700', color: theme.colors.text }}>Your code: {o.code}</Text> : <P>Claimed. Open {o.brand.name} to use it.</P>
            ) : (
              <Button
                small
                title="Get code"
                label={`Get the code for ${o.brand.name}: ${o.title}`}
                busy={a.busy === o.id}
                onPress={async () => {
                  const claim = await a.run(o.id, async () => { const res = await api.offers.claim(o.id); await s.reload(); return res; });
                  if (claim) a.setOk(claim.code ? 'Your code is ready' : `Claimed. Open ${o.brand.name} to use it.`);
                }}
              />
            )}
            <Button small variant="ghost" title={`Open ${o.brand.name}`} onPress={() => openLink(o.link ?? o.brand.link, a.setError, o.brand.name)} />
            {o.terms ? <P muted>Terms: {o.terms}</P> : null}
          </Card>
        ))
      )}
    </Screen>
  );
}
