import { hostelMapPage, type MapHostel } from '@/lib/leafletMap';
import { router } from '@/lib/router';
import { LeafletView } from './LeafletView';

/** Hostels on a free Leaflet map; tapping a hostel's name in its popup opens it when the pins are linked. */
export function HostelMap({ hostels, height = 420, center, links }: { hostels: MapHostel[]; height?: number; center?: { lat: number; lng: number }; links?: boolean }) {
  const many = hostels.length > 1;
  return (
    <LeafletView
      label={many ? `Map of ${hostels.length} hostels` : `Map showing ${hostels[0]?.name ?? 'the hostel'}`}
      style={{ height }}
      page={hostelMapPage(hostels, { center, links })}
      onOpen={(slug) => router.push(`/hostel/${slug}`)}
    />
  );
}
