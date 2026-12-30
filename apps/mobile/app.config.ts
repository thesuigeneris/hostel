import type { ConfigContext, ExpoConfig } from 'expo/config';

// Per-build settings layered on app.json. Maps are Leaflet in a WebView with free tiles: no Google Maps key needed.
// Per-build settings layered on app.json. The EAS profiles in eas.json set these env vars;
// locally they come from your shell. EXPO_PUBLIC_* are also inlined into the JS bundle (lib/config.ts).
const variant = process.env.APP_VARIANT ?? 'development';
const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';
const webUrl = process.env.EXPO_PUBLIC_WEB_URL ?? 'http://localhost:3000';

// A production (store) build refuses example or placeholder addresses: eas.json ships with hostels.example.com, which
// must be replaced with the real site and API before the first release (docs/LAUNCH-SETTINGS.md).
if (variant === 'production') {
  // Reserved example domains (RFC 2606), a REPLACE_ME marker, or this computer: none can serve a phone in a store build.
  const placeholder = (u: string) => {
    const host = new URL(u).hostname.replace(/\.$/, '').toLowerCase();
    return /replace[_-]me/i.test(u) || /(^|\.)example(\.(com|org|net))?$/.test(host) || ['localhost', '127.0.0.1', '[::1]'].includes(host);
  };
  const bad = [apiUrl, webUrl].filter(placeholder);
  if (bad.length) throw new Error(`The production app will not build with example addresses (${bad.join(', ')}). Put the real ones in eas.json, or in EXPO_PUBLIC_API_URL and EXPO_PUBLIC_WEB_URL for a local release build.`);
}

// Plain http (an API on your laptop's LAN address) is only allowed in non-production builds.
const cleartext = variant !== 'production' && (apiUrl.startsWith('http://') || webUrl.startsWith('http://'));

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: variant === 'production' ? 'Hostels' : `Hostels (${variant})`,
  slug: config.slug ?? 'hostels',
  extra: { ...config.extra, apiUrl, webUrl, variant },
  plugins: [
    ...(config.plugins ?? []),
    ['expo-build-properties', { android: { usesCleartextTraffic: cleartext } }],
  ],
});
