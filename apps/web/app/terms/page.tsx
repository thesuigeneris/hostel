import type { Metadata } from 'next';
import { LegalPending } from '@/components/LegalPending';

export const metadata: Metadata = { title: 'Terms of use', robots: { index: false } };

export default function TermsPage() {
  return <LegalPending title="Terms of use" />;
}
