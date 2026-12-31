import type { Metadata } from 'next';
import { LegalPending } from '@/components/LegalPending';

export const metadata: Metadata = { title: 'Privacy notice', robots: { index: false } };

export default function PrivacyPage() {
  return <LegalPending title="Privacy notice" />;
}
