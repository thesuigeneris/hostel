import { ApiError, HOSTEL_TEAM_ROLE_LABEL, INVITE_LINK_DAYS } from '@hostels/shared';
import type { Metadata } from 'next';
import { SubmitButton } from '@/components/SubmitButton';
import { Card, Empty, Flash, LinkButton, PageHeader } from '@/components/ui';
import { api, currentUser } from '@/lib/api';
import { claimInviteAction } from '../actions';

export const metadata: Metadata = { title: 'Join a hostel', robots: { index: false } };

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> };

/** PRP-24: an owner's private link; the person signs in with the invited number and claims it. */
export default async function JoinPage({ params, searchParams }: Props) {
  const { token } = await params;
  const q = await searchParams;
  const info = await (await api()).me.invite(token).catch((e) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e)));
  const user = await currentUser();
  const here = `/join/${encodeURIComponent(token)}`;

  if (!info) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12">
        <Empty title="This link no longer works" action={<LinkButton href="/">Go to Hostels</LinkButton>}>
          Invite links work once, for {INVITE_LINK_DAYS} days, and a newer link replaces an older one. Ask the hostel to send a new one.
        </Empty>
      </div>
    );
  }
  const what = info.kind === 'stay' ? `${info.hostelName} added you as a resident` : `${info.hostelName} added you to its team`;
  return (
    <div className="mx-auto max-w-lg px-4 py-12">
      <PageHeader title={what} />
      <Flash error={q.error} />
      <Card className="space-y-4">
        <p className="text-sm">
          {info.kind === 'team' && info.role ? `As ${HOSTEL_TEAM_ROLE_LABEL[info.role].toLowerCase()}. ` : ''}
          This invite is for the number ending <span className="font-medium">{info.phoneEnding}</span>.
          {info.kind === 'stay' ? ' Once you join, you can report issues, see the community board, and get rent reminders from the hostel.' : ' Once you join, you see the parts of the hostel your role covers.'}
        </p>
        {user ? (
          <form action={claimInviteAction}>
            <input type="hidden" name="token" value={token} />
            <SubmitButton pendingText="Joining…">Join</SubmitButton>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            <LinkButton href={`/login?next=${encodeURIComponent(here)}`}>Sign in to join</LinkButton>
            <LinkButton href={`/login?view=signup&next=${encodeURIComponent(here)}`} variant="secondary">Create an account</LinkButton>
          </div>
        )}
        {user && <p className="text-xs text-ink-muted">Signed in as +91 {user.phone}. Use the number ending {info.phoneEnding} to join.</p>}
      </Card>
    </div>
  );
}
