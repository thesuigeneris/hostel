import { AREAS, FLAT_KIND_LABEL, FLAT_KINDS, type FlatKind, flatSummary, rupees } from '@hostels/shared';
import { Stack } from 'expo-router';
import { router } from '@/lib/router';
import { useEffect, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { whileLoading } from '@/components/owner/parts';
import { Badge, Button, Card, Chip, Empty, ErrorText, Field, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

const RENT_TYPING_PAUSE_MS = 400;

/** Flats and rooms to rent (PRP-17): live listings, newest first. The exact address never shows here. */
export default function FlatsScreen() {
  const [area, setArea] = useState<string | null>(null);
  const [kind, setKind] = useState<FlatKind | null>(null);
  const [typedRent, setTypedRent] = useState('');
  const [maxRent, setMaxRent] = useState('');
  // The rent filter applies once typing pauses, so each keystroke does not start its own search.
  useEffect(() => {
    const t = setTimeout(() => setMaxRent(typedRent), RENT_TYPING_PAUSE_MS);
    return () => clearTimeout(t);
  }, [typedRent]);
  const budget = Number(maxRent) > 0 ? Math.floor(Number(maxRent)) : undefined;
  const s = useLoad(() => api.flats.search({ area: area ?? undefined, kind: kind ?? undefined, maxRent: budget }), [area, kind, budget]);
  const gate = whileLoading(s);
  return (
    <>
      <Stack.Screen options={{ title: 'Flats and rooms' }} />
      <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
        <P muted>Apartments and rooms in shared flats. Every listing is checked by our team before it goes live.</P>
        <Row>
          <Button small title="List a flat or room" onPress={() => router.push('/flats/new')} />
          <Button small variant="secondary" title="My listings" onPress={() => router.push('/flats/mine')} />
        </Row>
        <Row>
          <Chip label="Any area" active={area === null} onPress={() => setArea(null)} />
          {AREAS.map((a) => <Chip key={a} label={a} active={area === a} onPress={() => setArea(a)} />)}
        </Row>
        <Row>
          <Chip label="Any kind" active={kind === null} onPress={() => setKind(null)} />
          {FLAT_KINDS.map((k) => <Chip key={k} label={FLAT_KIND_LABEL[k]} active={kind === k} onPress={() => setKind(k)} />)}
        </Row>
        <Field label="Rent up to (₹)" keyboardType="number-pad" value={typedRent} onChangeText={setTypedRent} />
        {s.data !== undefined && <ErrorText>{s.error}</ErrorText>}
        {gate ??
          (s.data!.length === 0 ? (
            <Empty title="No flats or rooms match yet">New listings appear here once our team approves them. Try fewer filters, or check back soon.</Empty>
          ) : (
            s.data!.map((f) => (
              <Card key={f.id}>
                <Pressable accessibilityRole="link" accessibilityLabel={f.title} onPress={() => router.push(`/flats/${f.id}`)} style={{ gap: theme.spacing.xs }}>
                  {f.photos[0] ? <Image source={{ uri: f.photos[0] }} style={{ height: 150, borderRadius: theme.radius.sm, backgroundColor: theme.colors.brandSoft }} accessibilityIgnoresInvertColors /> : null}
                  <Text style={{ fontSize: 16, fontWeight: '600', color: theme.colors.text }}>{f.title}</Text>
                  <P muted>{flatSummary(f)} · {f.area}</P>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
                    <Text style={{ fontWeight: '700', color: theme.colors.text }}>{rupees(f.rent)} a month</Text>
                    {f.visited ? <Badge label="Visited by Hostels" tone="green" /> : null}
                  </View>
                </Pressable>
              </Card>
            ))
          ))}
      </Screen>
    </>
  );
}
