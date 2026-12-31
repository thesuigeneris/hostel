import type { Metadata } from 'next';
import { LegalPending } from '@/components/LegalPending';

export const metadata: Metadata = { title: 'Refunds and cancellations', robots: { index: false } };

export default function RefundsPage() {
  return <LegalPending title="Refunds and cancellations" />;
}
