import { accessAllows, HOSTEL_TEAM_ROLE_LABEL, OWNER_PLANS, type TeamArea } from '@hostels/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ListingProgress } from '@/components/ListingProgress';
import { type OwnerTab, OwnerTabs } from '@/components/OwnerTabs';
import { Badge, StatusBadge } from '@/components/ui';
import { hasPlan, issueSummary, ownerHostel, waitingLabel } from '@/lib/owner';

export default async function OwnerHostelLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [h, summary] = await Promise.all([ownerHostel(id), issueSummary()]);
  const eff = h.plan.effective;
  // Menus and the kitchen serve existing subscribers, so a Partner hostel paused for an overdue bill keeps them.
  const tier = h.plan.plan;
  const waiting = summary.byHostel[id] ?? 0;
  // `area`: the part a hostel's manager or warden may open (PRP-23); tabs without one are the owner's.
  const all: (OwnerTab & { area?: TeamArea })[] = [
    { href: '/dashboard', label: 'Dashboard' },
    { href: '', label: 'Listing' },
    { href: '/rooms', label: 'Rooms' },
    { href: '/residents', label: 'Residents', locked: !hasPlan(eff, 'pro'), area: 'residents' },
    { href: '/rent', label: 'Rent', locked: !hasPlan(eff, 'pro'), area: 'rent' },
    { href: '/money', label: 'Expenses & profit', locked: !hasPlan(eff, 'pro') },
    { href: '/community', label: 'Issues & community', badge: { count: waiting, label: waitingLabel(waiting) }, area: 'issues' },
    { href: '/reviews', label: 'Reviews' },
    { href: '/menu', label: 'Menu', locked: !hasPlan(tier, 'partner'), area: 'menu' },
    { href: '/kitchen', label: 'Kitchen & subscribers', locked: !hasPlan(tier, 'partner'), area: 'kitchen' },
    { href: '/brand', label: 'Brand kit', locked: !hasPlan(eff, 'partner') || h.partnerStatus !== 'verified' },
    { href: '/team', label: 'Team', locked: !hasPlan(eff, 'pro') },
    { href: '/plan', label: 'Plan & billing' },
  ];
  const owner = h.access === 'owner' || h.access === 'admin';
  const tabs: OwnerTab[] = all.filter((t) => owner || (t.area && accessAllows(h.access, t.area))).map(({ area: _a, ...t }) => t);
  return (
    <>
      <div className="mb-4 text-sm"><Link href="/owner">← All hostels</Link></div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 font-display text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-3xl">{h.name}</h1>
        <StatusBadge kind="hostel" status={h.status} />
        <Badge tone={eff === 'free' ? 'gray' : 'green'}>{OWNER_PLANS[eff].label}</Badge>
        {!owner && <Badge tone="info">You are the {HOSTEL_TEAM_ROLE_LABEL[h.access as keyof typeof HOSTEL_TEAM_ROLE_LABEL].toLowerCase()}</Badge>}
        {owner && h.plan.suspended && (
          <Link href={`/owner/hostels/${id}/plan`} className="no-underline">
            <Badge tone="red">Paused: bill overdue · Pay now</Badge>
          </Link>
        )}
        {h.status === 'live' && <Link href={`/hostels/${h.slug}`} className="text-sm">View public page</Link>}
      </div>
      {owner && <ListingProgress hostel={h} />}
      <OwnerTabs base={`/owner/hostels/${id}`} tabs={tabs} />
      {children}
    </>
  );
}
