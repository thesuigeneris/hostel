import type { Metadata } from 'next';
import { SubmitButton } from '@/components/SubmitButton';
import { Card } from '@/components/ui';
import { continueSignIn } from './actions';

export const metadata: Metadata = { title: 'Continue to Hostels', robots: { index: false } };
export const dynamic = 'force-dynamic';

/**
 * The app opens `/auth/handoff?code=…&next=/pay/…`. Signing in happens on the button, never on
 * page load: a link from another site must not be able to put its own session in your browser.
 */
export default async function HandoffPage({ searchParams }: { searchParams: Promise<{ code?: string; next?: string }> }) {
  const q = await searchParams;
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-2xl font-semibold">Continue to Hostels</h1>
      <Card className="mt-6">
        <p className="text-sm text-ink-soft">You opened this from the Hostels app. Continue to finish signing in on the website.</p>
        <form action={continueSignIn} className="mt-5">
          <input type="hidden" name="code" value={q.code ?? ''} />
          <input type="hidden" name="next" value={q.next ?? ''} />
          <SubmitButton className="w-full" pendingText="Signing you in…">
            Continue
          </SubmitButton>
        </form>
        <p className="mt-4 text-xs text-ink-muted">If you did not open this from the app, close this page: it would sign you in as someone else.</p>
      </Card>
    </div>
  );
}
