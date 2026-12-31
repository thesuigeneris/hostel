import { Stack } from 'expo-router';
import { router } from '@/lib/router';
import { RoleGate } from '@/components/owner/Gate';
import { NavRow, Stat, StatGrid, whileLoading } from '@/components/owner/parts';
import { Button, Card, ErrorText, H2, Notice, P, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/ownerAction';
import { useLoad } from '@/lib/useLoad';

export default function AdminHomeScreen() {
  return (
    <RoleGate need="team">
      <Stack.Screen options={{ title: 'Admin' }} />
      <AdminHome />
    </RoleGate>
  );
}

function AdminHome() {
  const s = useLoad(() => api.admin.stats());
  const a = useAction();
  const gate = whileLoading(s);
  if (gate) return gate;
  const st = s.data!;
  // Staff (field reps) get the work-queue counts only: no money, bills or moderation.
  const isAdmin = 'revenue' in st;
  const go = (path: string) => () => router.push(path as never);

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <P muted>{isAdmin ? 'What needs attention today.' : 'Listings to review and hostels to visit.'}</P>
      <ErrorText>{a.error ?? s.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      <StatGrid>
        <Stat label="Listings to review" value={st.listingsPending} onPress={go('/admin/listings')} />
        <Stat label="Partner applications" value={st.partnersApplied} onPress={go('/admin/partners')} />
        {isAdmin && <Stat label="Flagged reviews" value={st.flaggedReviews} onPress={go('/admin/moderation')} />}
        {isAdmin && <Stat label="Reported posts" value={st.openReports} onPress={go('/admin/moderation')} />}
        <Stat label="Live hostels" value={st.liveHostels} />
        {isAdmin && <Stat label="Active subscriptions" value={st.activeSubscriptions} />}
        {isAdmin && <Stat label="Overdue bills" value={st.overdueBills} onPress={go('/admin/billing')} />}
        {isAdmin && <Stat label="Refunds due" value={st.refundsDue} onPress={go('/admin/billing?tab=refunds')} />}
        <Stat label="Listing changes, 7 days" value={st.listingChanges7d} onPress={go('/admin/changes')} />
        <Stat label="Partners to check again" value={st.partnerRechecks} onPress={go('/admin/partners')} />
      </StatGrid>

      <NavRow title="Listings" hint="Approve or send back new listings" onPress={go('/admin/listings')} />
      <NavRow title="Partners" hint={isAdmin ? 'Verify partner hostels, set fees' : 'Tick the brand standards on each visit'} onPress={go('/admin/partners')} />
      {isAdmin && <NavRow title="Subscriptions and bills" hint="Overdue bills, moves, owner plan bills" onPress={go('/admin/billing')} />}
      {isAdmin && <NavRow title="Payouts" hint="Generate and mark payouts paid" onPress={go('/admin/payouts')} />}
      {isAdmin && <NavRow title="Moderation" hint="Flagged reviews and reported posts" onPress={go('/admin/moderation')} />}
      <NavRow title="Flats and rooms" hint={isAdmin ? 'Review flat and room listings, and reports' : 'Review flat and room listings, mark visits'} onPress={go('/admin/flats')} />
      <NavRow title="Recently changed listings" hint="Name, address, pin and phone edits of live listings" onPress={go('/admin/changes')} />
      {isAdmin && <NavRow title="Food partners" hint="Cloud kitchens for partner menus" onPress={go('/admin/food')} />}
      {isAdmin && <NavRow title="Audit log" hint="Who approved, verified, paid, moderated or acted for a hostel" onPress={go('/admin/audit')} />}

      {isAdmin && <JobsCard a={a} reload={s.reload} />}
    </Screen>
  );
}

/** Runs the scheduled jobs now. Admins only. */
function JobsCard({ a, reload }: { a: ReturnType<typeof useAction>; reload: () => void }) {
  return (
    <Card>
      <H2>Scheduled jobs</H2>
      <P muted>Bills, plan changes, expiring holds, moves and issue auto-close run every 15 minutes. Run them now to see changes right away. Running twice is safe.</P>
      <Button
        title="Run jobs now"
        variant="secondary"
        busy={a.busy === 'jobs'}
        onPress={async () => {
          const res = await a.run('jobs', () => api.admin.runJobs());
          if (res) {
            a.setOk(`Jobs ran. ${Object.entries(res).map(([k, v]) => `${k}: ${v}`).join(', ')}`);
            reload();
          }
        }}
      />
    </Card>
  );
}
