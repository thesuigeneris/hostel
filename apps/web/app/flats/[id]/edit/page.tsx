import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Card, Flash, PageHeader } from '@/components/ui';
import { api, requireUser } from '@/lib/api';
import { FlatForm } from '../../FlatForm';

export const metadata: Metadata = { title: 'Edit your listing', robots: { index: false } };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> };

/** Only the lister edits; saving sends it back for review. */
export default async function EditFlatPage({ params, searchParams }: Props) {
  const { id } = await params;
  const q = await searchParams;
  await requireUser(`/flats/${id}/edit`);
  const flat = (await (await api()).flats.mine()).listings.find((l) => l.id === id);
  if (!flat) notFound();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <PageHeader title="Edit your listing" subtitle="Saving sends it back to our team, so it leaves search until they approve it again." />
      <Flash error={q.error} />
      <Card>
        <FlatForm flat={flat} />
      </Card>
    </div>
  );
}
