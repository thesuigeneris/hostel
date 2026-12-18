import { accessAllows, HOSTEL_TEAM_ROLE_LABEL, HOSTEL_TEAM_ROLE_SUMMARY, type MyTeamHostel } from '@hostels/shared';
import Link from 'next/link';
import { leaveTeamAction } from '@/app/owner/actions';
import { SubmitButton } from './SubmitButton';
import { Badge, Card, LinkButton } from './ui';

/** Hostels the person helps run on an owner's team (PRP-23), each opening at its residents; a member can leave. */
export function TeamHostels({ team }: { team: MyTeamHostel[] }) {
  const enquiries = team.some((t) => accessAllows(t.role, 'enquiries'));
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        {team.map((t) => (
          <Card key={t.memberId} className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <Link href={`/owner/hostels/${t.hostelId}/residents`} aria-label={`${t.hostelName}, as ${t.role}`} className="text-lg font-semibold [overflow-wrap:anywhere]">
                {t.hostelName}
              </Link>
              <Badge tone="info">{HOSTEL_TEAM_ROLE_LABEL[t.role]}</Badge>
            </div>
            <p className="text-sm text-ink-soft">{t.area}</p>
            <p className="text-sm">{HOSTEL_TEAM_ROLE_SUMMARY[t.role]}</p>
            <form action={leaveTeamAction} className="mt-auto border-t border-line pt-2">
              <input type="hidden" name="memberId" value={t.memberId} />
              <input type="hidden" name="hostelName" value={t.hostelName} />
              <SubmitButton size="sm" variant="ghost" aria-label={`Leave this team at ${t.hostelName}`} confirm={`Leave the team at ${t.hostelName}? You lose access to this hostel at once, and only its owner can add you back.`}>
                Leave this team
              </SubmitButton>
            </form>
          </Card>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <LinkButton href="/owner/issues" variant="secondary" size="sm">Issues</LinkButton>
        {enquiries && <LinkButton href="/owner/visits" variant="secondary" size="sm">Enquiries</LinkButton>}
      </div>
    </div>
  );
}
