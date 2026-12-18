import type { User } from '@hostels/shared';
import { router } from '@/lib/router';
import type { ReactNode } from 'react';
import { Button, Empty, Loading, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';

/**
 * Shows its children only to the right role. Admins pass every gate, as they do in the API.
 * `team` is the console screens staff (field reps) share with admins. `hostel` is a hostel's own screens, which its
 * manager or warden (PRP-23) also opens; the API decides what each role sees there.
 */
export function RoleGate({ need, children }: { need: 'owner' | 'admin' | 'team' | 'hostel'; children: ReactNode }) {
  const role = need === 'team' ? 'admin' : need === 'hostel' ? 'owner' : need;
  const { user, ready, refresh } = useAuth();
  if (!ready) return <Loading />;
  if (!user) {
    return (
      <Screen>
        <Empty title="Log in first">{role === 'admin' ? 'The admin console needs an admin account.' : 'Log in with the phone number you use for your hostel.'}</Empty>
        <Button title={role === 'owner' ? 'Log in as an owner' : 'Log in'} onPress={() => router.push(role === 'owner' ? '/owner/join' : '/login')} />
      </Screen>
    );
  }
  // A login reply carries no team count; until `/me` answers, a hostel's manager or warden is not turned away.
  if (!allowed(user, need) && need === 'hostel' && user.teamHostels === undefined) {
    return (
      <Screen>
        <Empty title="Checking your hostels">Your access to the hostels you help run is still loading.</Empty>
        <Button title="Try again" variant="secondary" onPress={refresh} />
      </Screen>
    );
  }
  if (!allowed(user, need)) {
    return (
      <Screen>
        <Empty title={role === 'admin' ? 'Admins only' : 'This is for hostel owners'}>
          {role === 'admin' ? 'Your account does not have admin access.' : 'List your hostel free to get the owner dashboard.'}
        </Empty>
        {role === 'owner' && <Button title="List your hostel" onPress={() => router.replace('/owner/join')} />}
      </Screen>
    );
  }
  return <>{children}</>;
}

const allowed = (u: User, need: 'owner' | 'admin' | 'team' | 'hostel') =>
  u.role === 'admin' || u.role === need || (need === 'team' && u.role === 'staff') || (need === 'hostel' && (u.role === 'owner' || !!u.teamHostels));
