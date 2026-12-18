import { HOSTEL_TEAM_MAX, HOSTEL_TEAM_ROLE_LABEL, HOSTEL_TEAM_ROLE_SUMMARY, HOSTEL_TEAM_ROLES, type HostelTeamRole, phoneLabel, teamMemberInputSchema } from '@hostels/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { RoleGate } from '@/components/owner/Gate';
import { Choice, HostelHeader, Upsell, whileLoading } from '@/components/owner/parts';
import { Badge, Button, Card, Empty, ErrorText, Field, H2, Notice, P, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { shareInvite } from '@/lib/invites';
import { hasPlan } from '@/lib/owner';
import { confirm, useAction } from '@/lib/ownerAction';
import { theme } from '@/lib/theme';
import { useLoad } from '@/lib/useLoad';

const ROLE_OPTIONS = HOSTEL_TEAM_ROLES.map((r) => ({ value: r, label: HOSTEL_TEAM_ROLE_LABEL[r] }));

export default function TeamScreen() {
  return (
    <RoleGate need="owner">
      <Stack.Screen options={{ title: 'Team' }} />
      <Team />
    </RoleGate>
  );
}

/** PRP-23: a manager or warden with their own login for this hostel. */
function Team() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useLoad(async () => {
    const h = await api.owner.hostel(id);
    return { h, team: hasPlan(h.plan.effective, 'pro') ? await api.owner.team(id) : null };
  }, [id]);
  const a = useAction();
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<HostelTeamRole>('manager');
  const gate = whileLoading(s);
  if (gate) return gate;
  const { h, team } = s.data!;

  function add() {
    const c = teamMemberInputSchema.safeParse({ phone, name, role });
    if (!c.success) return a.setError(c.error.issues[0]?.message ?? 'Check the phone and name');
    a.run('add', async () => {
      await api.owner.addTeamMember(id, c.data);
      setPhone('');
      setName('');
      await s.reload();
    }, 'Added to the team. They sign in with this number.');
  }

  return (
    <Screen refreshing={s.refreshing} onRefresh={s.refresh}>
      <HostelHeader h={h} />
      <ErrorText>{a.error ?? s.error}</ErrorText>
      {!team ? <Upsell hostelId={id} plan="pro" feature="A team with its own logins" suspended={h.plan.suspended} /> : (
        <>
          <Notice>{a.ok}</Notice>
          <Card>
            <H2>Add someone to the team</H2>
            <P muted>They sign in with their own phone number and see only what their role covers. You can change or remove them at any time.</P>
            {HOSTEL_TEAM_ROLES.map((r) => <P key={r} muted>{HOSTEL_TEAM_ROLE_LABEL[r]}: {HOSTEL_TEAM_ROLE_SUMMARY[r]}</P>)}
            {team.length < HOSTEL_TEAM_MAX ? (
              <>
                <Field label="Phone" keyboardType="phone-pad" value={phone} onChangeText={setPhone} placeholder="98765 43210" maxLength={14} />
                <Field label="Name" value={name} onChangeText={setName} maxLength={80} />
                <Choice label="Role" value={role} options={ROLE_OPTIONS} onChange={setRole} />
                <Button title="Add to team" busy={a.busy === 'add'} disabled={phone.replace(/\D/g, '').length < 10} onPress={add} />
              </>
            ) : (
              <P muted>The team is full ({HOSTEL_TEAM_MAX} people). Remove someone to add another.</P>
            )}
          </Card>
          <H2>{`Team (${team.length} of ${HOSTEL_TEAM_MAX})`}</H2>
          {team.length === 0 ? <Empty title="No one yet">A manager or warden added here gets their own login for this hostel.</Empty> : team.map((m) => (
            <Card key={m.id}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={{ color: theme.colors.text, fontWeight: '600', flex: 1 }}>{m.name}</Text>
                <Badge label={m.signedIn ? 'Signed in' : 'Not signed in yet'} tone={m.signedIn ? 'green' : 'gray'} />
              </Row>
              <P muted>{phoneLabel(m.phone)}</P>
              <Choice
                label="Role"
                value={m.role}
                options={ROLE_OPTIONS}
                disabled={a.busy === `role-${m.id}`}
                onChange={(r) => a.run(`role-${m.id}`, async () => { await api.owner.setTeamRole(id, m.id, r); await s.reload(); }, 'Role changed')}
              />
              {!m.signedIn && (
                <Button
                  small
                  variant="secondary"
                  title="Share invite link"
                  label={`Share an invite link with ${m.name}`}
                  busy={a.busy === `link-${m.id}`}
                  onPress={() =>
                    a.run(`link-${m.id}`, async () => {
                      if (await shareInvite('team', h.name, m.phone, await api.owner.teamInviteLink(id, m.id))) a.setOk('Invite link made. It works once, for 7 days.');
                    })
                  }
                />
              )}
              <Button
                small
                variant="ghost"
                title="Remove"
                label={`Remove ${m.name} from the team`}
                busy={a.busy === `remove-${m.id}`}
                onPress={async () => {
                  if (!(await confirm(`Remove ${m.name} from the team? They lose access to this hostel at once.`, 'Remove'))) return;
                  a.run(`remove-${m.id}`, async () => { await api.owner.removeTeamMember(id, m.id); await s.reload(); }, 'Removed from the team');
                }}
              />
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}
