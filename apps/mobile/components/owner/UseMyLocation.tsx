import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { Button, ErrorText } from '@/components/ui';
import { withLocateTimeout } from '@/lib/timeout';

/** Drops the pin where the phone is, for owners filling the form standing at their gate. */
export function UseMyLocation({ onLocate }: { onLocate: (lat: number, lng: number) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  async function locate() {
    setBusy(true);
    setErr(null);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) throw new Error('Allow location access to use where you are.');
      // Indoors, with GPS off or with location settings declined, the request gives up and points to the map instead.
      const pos = await withLocateTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        "Couldn't find where you are. Tap the map or drag the pin to your gate instead.",
      );
      if (mounted.current) onLocate(pos.coords.latitude, pos.coords.longitude);
    } catch (e) {
      if (mounted.current) setErr(e instanceof Error ? e.message : "Couldn't get your location");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <>
      <Button small variant="secondary" title="Use my current location" busy={busy} onPress={locate} />
      <ErrorText>{err}</ErrorText>
    </>
  );
}
