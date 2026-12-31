import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { requireUser } from '@/lib/api';

export const metadata: Metadata = { title: 'Owner dashboard', robots: { index: false } };

export default async function OwnerLayout({ children }: { children: ReactNode }) {
  const user = await requireUser('/owner');
  // Owners and admins; a hostel's manager or warden for the hostels they help run (PRP-23).
  if (user.role !== 'owner' && user.role !== 'admin' && !user.teamHostels) redirect('/login?next=%2Fowner&role=owner');
  return <div className="mx-auto max-w-6xl px-4 py-8">{children}</div>;
}
