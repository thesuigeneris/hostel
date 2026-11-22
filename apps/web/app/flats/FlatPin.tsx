'use client';

import { useState } from 'react';
import { ClientPinPicker } from '@/components/MapLoader';
import { Button } from '@/components/ui';

const HYDERABAD = { lat: 17.4435, lng: 78.3772 };

/** An optional map pin. Search shows it rounded to about a kilometre, never the exact spot. */
export function FlatPin({ lat, lng }: { lat: number | null; lng: number | null }) {
  const [pos, setPos] = useState(lat !== null && lng !== null ? { lat, lng } : null);
  return (
    <div className="sm:col-span-2">
      <div className="mb-1 text-sm font-medium text-ink">
        Map pin <span className="font-normal text-ink-muted">(optional)</span>
      </div>
      <p className="mb-2 text-xs text-ink-muted">People searching see roughly where it is, within about a kilometre. The exact spot stays with our reviewers.</p>
      {pos ? (
        <>
          <ClientPinPicker lat={pos.lat} lng={pos.lng} onChange={(a, b) => setPos({ lat: a, lng: b })} />
          <input type="hidden" name="lat" value={pos.lat.toFixed(6)} />
          <input type="hidden" name="lng" value={pos.lng.toFixed(6)} />
          <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setPos(null)}>Remove the pin</Button>
        </>
      ) : (
        <Button type="button" variant="secondary" size="sm" onClick={() => setPos(HYDERABAD)}>Add a map pin</Button>
      )}
    </div>
  );
}
