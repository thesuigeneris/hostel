'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cx } from './ui';

/** Each section, and whether staff (field reps) may open it. */
const NAV = [
  ['/admin', 'Overview', true],
  ['/admin/listings', 'Listings', true],
  ['/admin/changes', 'Recently changed', true],
  ['/admin/partners', 'Partners', true],
  ['/admin/flats', 'Flats and rooms', true],
  ['/admin/billing', 'Subscriptions & bills', false],
  ['/admin/payouts', 'Payouts', false],
  ['/admin/issues', 'Escalated issues', false],
  ['/admin/moderation', 'Moderation', false],
  ['/admin/food', 'Food partners', false],
  ['/admin/offers', 'Offers', false],
  ['/admin/roommates', 'Roommate reports', false],
  ['/admin/audit', 'Audit log', false],
] as const;

/** The console sections, with the current one marked for sighted and screen-reader users alike. */
export function AdminNav({ staff = false }: { staff?: boolean }) {
  const path = usePathname();
  return (
    <nav aria-label="Admin" className="flex gap-1 overflow-x-auto lg:flex-col">
      {NAV.filter(([, , forStaff]) => forStaff || !staff).map(([href, label]) => {
        const current = path === href || (href !== '/admin' && path.startsWith(`${href}/`));
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? 'page' : undefined}
            className={cx(
              'whitespace-nowrap rounded-lg px-3 py-2 text-sm no-underline',
              current ? 'bg-brand-soft font-medium text-brand' : 'text-ink-soft hover:bg-brand-soft hover:text-brand',
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
