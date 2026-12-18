import { ApiError, HOSTEL_TEAM_ROLE_LABEL, INVITE_LINK_DAYS, type InviteInfo } from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { router } from '@/lib/router';
import { useState } from 'react';
import { Button, Card, Empty, ErrorState, ErrorText, H2, Loading, P, Screen } from '@/components/ui';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useLoad } from '@/lib/useLoad';

/** PRP-24: an owner's private link; the person signs in with the invited number and claims it. */
export default function JoinScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { user, ready, refresh } = useAuth();
  const s = useLoad<InviteInfo | null>(() => api.me.invite(token).catch((e) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e))), [token]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!ready || s.loading) return <Loading />;
  // A failed lookup offers a retry; only a link the server does not recognise is reported as expired.
  if (s.data === undefined) return <Screen><ErrorState message={s.error} onRetry={s.reload} /></Screen>;
  const info = s.data;

  async function join() {
    setBusy(true);
    setErr(null);
    try {
      const claimed = await api.me.claimInvite(token);
      await refresh();
      router.replace(claimed.kind === 'stay' ? `/home/${claimed.hostelId}` : '/owner');
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Join a hostel' }} />
      {!info ? (
        <Empty title="This link no longer works">
          Invite links work once, for {INVITE_LINK_DAYS} days, and a newer link replaces an older one. Ask the hostel to send a new one.
        </Empty>
      ) : (
        <Card tone="brand">
          <H2>{info.kind === 'stay' ? `${info.hostelName} added you as a resident` : `${info.hostelName} added you to its team`}</H2>
          <P>
            {info.kind === 'team' && info.role ? `As ${HOSTEL_TEAM_ROLE_LABEL[info.role].toLowerCase()}. ` : ''}
            This invite is for the number ending {info.phoneEnding}.
          </P>
          <ErrorText>{err ?? s.error}</ErrorText>
          {user ? (
            <Button title="Join" busy={busy} onPress={join} />
          ) : (
            <Button title="Log in to join" onPress={() => router.push(`/login?next=${encodeURIComponent(`/join/${token}`)}`)} />
          )}
        </Card>
      )}
    </Screen>
  );
}
