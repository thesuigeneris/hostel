/** Public legal pages, linked from every website page and from the app's sign-in and profile screens. */
export const LEGAL_PAGES = [
  { path: '/privacy', title: 'Privacy notice' },
  { path: '/terms', title: 'Terms of use' },
  { path: '/refunds', title: 'Refunds and cancellations' },
] as const;

/** Third parties that personal data or a visitor's browser reaches; a unit test holds this list to the code. */
export const LEGAL_PROVIDERS = [
  {
    name: 'MSG91',
    purpose: 'Sends one-time sign-in codes by SMS',
    data: 'Mobile number and the code',
    hosts: ['control.msg91.com'],
  },
  {
    name: 'Razorpay',
    purpose: 'Takes payments for plans and bills',
    data: 'Amount, bill reference, and the payment details entered in Razorpay Checkout',
    hosts: ['api.razorpay.com', 'checkout.razorpay.com', 'lumberjack.razorpay.com', '*.razorpay.com'],
  },
  {
    name: 'OpenStreetMap',
    purpose: 'Map tiles on search and hostel pages',
    data: 'The visitor’s network address and the map area shown',
    hosts: ['*.tile.openstreetmap.org'],
  },
  {
    name: 'unpkg',
    purpose: 'Delivers the map library to the app’s map screens',
    data: 'The device’s network address',
    hosts: ['unpkg.com'],
  },
] as const;

/** Whether a host is covered by a provider's host, where `*.` matches any subdomain. */
export function hostCovered(host: string): boolean {
  return LEGAL_PROVIDERS.some((p) => p.hosts.some((h) => (h.startsWith('*.') ? host.endsWith(h.slice(1)) : host === h)));
}
