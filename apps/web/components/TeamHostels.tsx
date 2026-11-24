import { accessAllows, HOSTEL_TEAM_ROLE_LABEL, HOSTEL_TEAM_ROLE_SUMMARY, type MyTeamHostel } from '@hostels/shared';
import Link from 'next/link';
import { Badge, Card, LinkButton } from './ui';

/** Hostels the person helps run on an owner's team (PRP-23), each opening at its residents. */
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
