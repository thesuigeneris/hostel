import { accessAllows, HOSTEL_TEAM_ROLE_LABEL, HOSTEL_TEAM_ROLE_SUMMARY, type MyTeamHostel } from '@hostels/shared';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { router } from '@/lib/router';
import { NavRow, whileLoading } from '@/components/owner/parts';
import { Button, Empty, ErrorText, H2, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirm, useAction } from '@/lib/ownerAction';
import { useLoad } from '@/lib/useLoad';

/** Hostels the person helps run on an owner's team (PRP-23), each opening at its own menu of sections; a member can leave. */
export function TeamHostelRows({ team, onLeft }: { team: MyTeamHostel[]; onLeft: () => Promise<void> | void }) {
  const a = useAction();
  const { refresh } = useAuth();
  const left = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshes the signed-in user once, on leaving the screen, so the result stays in view until then
  useEffect(() => () => {
    if (left.current) void refresh();
  }, []);

  async function leave(t: MyTeamHostel) {
    if (!(await confirm(`Leave the team at ${t.hostelName}? You lose access to this hostel at once, and only its owner can add you back.`, 'Leave'))) return;
    await a.run(`leave-${t.memberId}`, async () => {
      await api.me.leaveTeam(t.memberId);
      left.current = true;
      await onLeft();
    }, `You left the team at ${t.hostelName}.`);
  }

  return (
    <>
      <ErrorText>{a.error}</ErrorText>
      <Notice>{a.ok}</Notice>
      {team.map((t) => (
        <View key={t.memberId}>
          <NavRow
            title={t.hostelName}
            hint={`${HOSTEL_TEAM_ROLE_LABEL[t.role]} · ${HOSTEL_TEAM_ROLE_SUMMARY[t.role]}`}
            accessibilityHint={`as ${t.role}`}
            onPress={() => router.push(`/owner/hostels/${t.hostelId}`)}
          />
          <Button small variant="ghost" title="Leave this team" label={`Leave this team at ${t.hostelName}`} busy={a.busy === `leave-${t.memberId}`} onPress={() => leave(t)} />
        </View>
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
      <TeamHostelRows team={team} onLeft={s.reload} />
      {team.length === 0 && <Empty title="You're not on a hostel team">An owner adds you by your phone number.</Empty>}
      <Row>
        <Button small variant="secondary" title="Issues" onPress={() => router.push('/owner/issues')} />
        {team.some((t) => accessAllows(t.role, 'enquiries')) && <Button small variant="secondary" title="Enquiries" onPress={() => router.push('/owner/visits')} />}
      </Row>
    </Screen>
  );
}
