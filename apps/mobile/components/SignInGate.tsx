import { Fragment, type ReactNode } from 'react';
import { Button, Empty, Loading, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { router } from '@/lib/router';

/** Shows its children to a signed-in person, fresh for each account; anyone else is asked to log in and comes back here. */
export function SignInGate({ next, children }: { next: string; children: ReactNode }) {
  const { user, ready } = useAuth();
  if (!ready) return <Loading />;
  if (!user) {
    return (
      <Screen>
        <Empty title="Log in first">Log in with your phone number to see your stay, your hostel and your issues.</Empty>
        <Button title="Log in" onPress={() => router.push({ pathname: '/login', params: { next } })} />
      </Screen>
    );
  }
  return <Fragment key={user.id}>{children}</Fragment>;
}
