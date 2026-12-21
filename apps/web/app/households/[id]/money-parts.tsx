import { ApiError, DELIVERY_LABEL, type DeliverySpeed, type ExpenseMerchant, merchantInitials } from '@hostels/shared';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cx, pillClass } from '@/components/ui';

// PRP-25: pieces shared by the household's ledger, spending, prices and group order pages.

const TABS = [
  { path: '', label: 'Who owes whom' },
  { path: '/insights', label: 'Spending' },
  { path: '/prices', label: 'Prices' },
  { path: '/orders', label: 'Group orders' },
] as const;
export type HouseholdTab = (typeof TABS)[number]['path'];

export function HouseholdTabs({ id, active }: { id: string; active: HouseholdTab }) {
  return (
    <nav aria-label="Shared home" className="mb-6 flex flex-wrap gap-2">
      {TABS.map((t) => (
        <Link key={t.path} href={`/households/${encodeURIComponent(id)}${t.path}`} className={pillClass(t.path === active)} aria-current={t.path === active ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** Two letters on the site's own colours; no shop logo or brand colour is shown. */
export function MerchantMark({ merchant, size = 'md' }: { merchant: ExpenseMerchant; size?: 'sm' | 'md' }) {
  return (
    <span aria-hidden className={cx('inline-flex shrink-0 items-center justify-center rounded-xl bg-brand-soft font-semibold text-brand', size === 'sm' ? 'h-7 w-7 text-xs' : 'h-9 w-9 text-sm')}>
      {merchantInitials(merchant)}
    </span>
  );
}

const SPEED_PATH: Record<DeliverySpeed, string> = {
  instant: 'M13 2 4 14h7l-1 8 9-12h-7l1-8z',
  same_day: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  next_day: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  later: 'M21 8 12 3 3 8v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8',
};

export function SpeedMark({ delivery }: { delivery: DeliverySpeed }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-ink-soft">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d={SPEED_PATH[delivery]} />
      </svg>
      {DELIVERY_LABEL[delivery]}
    </span>
  );
}

/** Runs the page's reads; a household the caller is not in shows the not found page. */
export async function orNotFound<T>(reads: Promise<T>): Promise<T> {
  return reads.catch((e) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
}
