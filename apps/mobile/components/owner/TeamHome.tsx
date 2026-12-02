import { accessAllows, HOSTEL_TEAM_ROLE_LABEL, HOSTEL_TEAM_ROLE_SUMMARY, type MyTeamHostel } from '@hostels/shared';
import { router } from '@/lib/router';
import { NavRow, whileLoading } from '@/components/owner/parts';
import { Button, Empty, ErrorText, H2, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';

/** Hostels the person helps run on an owner's team (PRP-23), each opening at its own menu of sections. */
export function TeamHostelRows({ team }: { team: MyTeamHostel[] }) {
  return (
    <>
      {team.map((t) => (
        <NavRow
          key={t.memberId}
          title={t.hostelName}
          hint={`${HOSTEL_TEAM_ROLE_LABEL[t.role]} · ${HOSTEL_TEAM_ROLE_SUMMARY[t.role]}`}
          accessibilityHint={`as ${t.role}`}
          onPress={() => router.push(`/owner/hostels/${t.hostelId}`)}
        />
      ))}
    </>
  );
}

/** The owner area for someone who owns no hostel but is on a hostel's team. */
export function TeamHome() {
  const s = useLoad(() => api.me.team());
  const gate = whileLoading(s);
  if (gate) return gate;
  const team = s.data!;
  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <H2>Hostels you help run</H2>
      <P muted>Your role decides what you can see and change at each hostel. The owner can change it at any time.</P>
      <ErrorText>{s.error}</ErrorText>
      {team.length === 0 ? <Empty title="You're not on a hostel team">An owner adds you by your phone number.</Empty> : <TeamHostelRows team={team} />}
      <Row>
        <Button small variant="secondary" title="Issues" onPress={() => router.push('/owner/issues')} />
        {team.some((t) => accessAllows(t.role, 'enquiries')) && <Button small variant="secondary" title="Enquiries" onPress={() => router.push('/owner/visits')} />}
      </Row>
    </Screen>
  );
}
