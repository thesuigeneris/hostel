import { LinkButton } from '@/components/ui';

/** A legal page whose text is published before launch, so it states no policy until then. */
export function LegalPending({ title }: { title: string }) {
  return (
    <div className="mx-auto max-w-2xl px-4 py-16">
      <h1 className="text-3xl font-semibold">{title}</h1>
      <p className="mt-3 text-ink-soft">This page is published before launch, when accounts and payments open to the public.</p>
      <LinkButton href="/hostels" className="mt-6">Find a hostel</LinkButton>
    </div>
  );
}
