import type { Metadata } from 'next';
import { Card, Empty, Flash, PageHeader } from '@/components/ui';
import { requireUser } from '@/lib/api';
import { FlatForm } from '../FlatForm';

export const metadata: Metadata = { title: 'List a flat or room', robots: { index: false } };

type Props = { searchParams: Promise<{ error?: string }> };

/** Anyone with a proven phone lists a flat or a room; our team reviews it before it goes live. */
export default async function NewFlatPage({ searchParams }: Props) {
  const q = await searchParams;
  const user = await requireUser('/flats/new');
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <PageHeader title="List a flat or room" subtitle="Free. Our team checks it, then it shows in search for 30 days." />
      <Flash error={q.error} />
      {user.phoneVerified ? (
        <Card>
          <FlatForm flat={null} />
        </Card>
      ) : (
        <Empty title="Prove your phone first">Log in once with a texted code. Then you can list a place.</Empty>
      )}
    </div>
  );
}
