import { HOSTEL_TEAM_MAX, HOSTEL_TEAM_ROLE_LABEL, HOSTEL_TEAM_ROLE_SUMMARY, HOSTEL_TEAM_ROLES, phoneLabel } from '@hostels/shared';
import { addTeamMemberAction, removeTeamMemberAction, setTeamRoleAction, shareTeamInviteAction } from '@/app/owner/actions';
import { InviteLinkPanel } from '@/components/InviteLinkPanel';
import { SubmitButton } from '@/components/SubmitButton';
import { Upsell } from '@/components/Upsell';
import { Badge, Card, Field, Flash, Input, Select, Table, Td } from '@/components/ui';
import { api } from '@/lib/api';
import { hasPlan, ownerOnlyHostel } from '@/lib/owner';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; ok?: string; for?: string; link?: string }> };

export default async function TeamPage({ params, searchParams }: Props) {
  const { id } = await params;
  const q = await searchParams;
  const h = await ownerOnlyHostel(id);
  if (!hasPlan(h.plan.effective, 'pro')) return <Upsell hostelId={id} plan="pro" feature="A team with its own logins" suspended={h.plan.suspended} />;
  const team = await (await api()).owner.team(id);
  const sharing = q.link ? team.find((m) => m.id === q.for) : undefined;

  return (
    <div className="space-y-6">
      <Flash error={q.error} ok={q.ok} />
      {sharing && q.link && <InviteLinkPanel kind="team" hostelName={h.name} name={sharing.name} phone={sharing.phone} url={q.link} />}
      <Card>
        <h2 className="font-semibold">Add someone to the team</h2>
        <p className="mt-1 text-sm text-ink-soft">
          They sign in with their own phone number and see only what their role covers. You can change their role or remove them at any time; it applies
          at once. Listing, rooms, plan, money and reviews stay with you.
        </p>
        <ul className="mt-3 space-y-1 text-sm">
          {HOSTEL_TEAM_ROLES.map((r) => (
            <li key={r}>
              <span className="font-medium">{HOSTEL_TEAM_ROLE_LABEL[r]}:</span> {HOSTEL_TEAM_ROLE_SUMMARY[r]}
            </li>
          ))}
        </ul>
        {team.length < HOSTEL_TEAM_MAX ? (
          <form action={addTeamMemberAction} className="mt-4 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_160px_auto]">
            <input type="hidden" name="hostelId" value={id} />
            <Field label="Phone"><Input name="phone" inputMode="tel" autoComplete="off" required placeholder="98765 43210" /></Field>
            <Field label="Name"><Input name="name" required minLength={2} maxLength={80} /></Field>
            <Field label="Role">
              <Select name="role" defaultValue="manager">
                {HOSTEL_TEAM_ROLES.map((r) => <option key={r} value={r}>{HOSTEL_TEAM_ROLE_LABEL[r]}</option>)}
              </Select>
            </Field>
            <SubmitButton pendingText="Adding…">Add to team</SubmitButton>
          </form>
        ) : (
          <p className="mt-4 text-sm text-ink-soft">The team is full ({HOSTEL_TEAM_MAX} people). Remove someone to add another.</p>
        )}
      </Card>

      <section aria-labelledby="team-heading">
        <h2 id="team-heading" className="mb-3 text-lg font-semibold">Team ({team.length} of {HOSTEL_TEAM_MAX})</h2>
        {team.length === 0 ? (
          <Card className="text-sm text-ink-soft">No one yet. A manager or warden added here gets their own login for this hostel.</Card>
        ) : (
          <Table head={['Person', 'Role', 'Login', '']}>
            {team.map((m) => (
              <tr key={m.id}>
                <Td><div className="font-medium">{m.name}</div><div className="text-xs text-ink-muted">{phoneLabel(m.phone)}</div></Td>
                <Td>
                  <form action={setTeamRoleAction} className="flex items-center gap-2">
                    <input type="hidden" name="hostelId" value={id} />
                    <input type="hidden" name="memberId" value={m.id} />
                    <Select name="role" defaultValue={m.role} className="h-8 w-32" aria-label={`Role of ${m.name}`}>
                      {HOSTEL_TEAM_ROLES.map((r) => <option key={r} value={r}>{HOSTEL_TEAM_ROLE_LABEL[r]}</option>)}
                    </Select>
                    <SubmitButton size="sm" variant="secondary" aria-label={`Save the role of ${m.name}`}>Save</SubmitButton>
                  </form>
                </Td>
                <Td>{m.signedIn ? <Badge tone="green">Signed in</Badge> : <Badge tone="gray">Not signed in yet</Badge>}</Td>
                <Td className="space-y-2">
                  {!m.signedIn && (
                    <form action={shareTeamInviteAction}>
                      <input type="hidden" name="hostelId" value={id} />
                      <input type="hidden" name="memberId" value={m.id} />
                      <SubmitButton size="sm" variant="secondary" aria-label={`Share an invite link with ${m.name}`}>Share invite link</SubmitButton>
                    </form>
                  )}
                  <form action={removeTeamMemberAction}>
                    <input type="hidden" name="hostelId" value={id} />
                    <input type="hidden" name="memberId" value={m.id} />
                    <SubmitButton
                      size="sm"
                      variant="ghost"
                      pendingText="Removing…"
                      confirm={`Remove ${m.name} from the team? They lose access to this hostel at once.`}
                      aria-label={`Remove ${m.name} from the team`}
                    >
                      Remove
                    </SubmitButton>
                  </form>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </section>
    </div>
  );
}
