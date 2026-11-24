import { z } from 'zod';
import { phoneSchema } from './schemas';

/** PRP-23: people an owner adds to run one hostel, and what each role may do there. */

export const HOSTEL_TEAM_ROLES = ['manager', 'warden'] as const;
export type HostelTeamRole = (typeof HOSTEL_TEAM_ROLES)[number];
export const HOSTEL_TEAM_ROLE_LABEL: Record<HostelTeamRole, string> = { manager: 'Manager', warden: 'Warden' };
export const HOSTEL_TEAM_MAX = 10;

/** Parts of the owner workspace a role can be granted; `view` is the hostel's own workspace page. */
export const TEAM_AREAS = ['view', 'residents', 'residents.edit', 'rent', 'deposits', 'issues', 'community', 'enquiries', 'menu', 'kitchen', 'subscribers'] as const;
export type TeamArea = (typeof TEAM_AREAS)[number];

const GRANTS: Record<HostelTeamRole, ReadonlySet<TeamArea>> = {
  manager: new Set<TeamArea>(['view', 'residents', 'residents.edit', 'rent', 'deposits', 'issues', 'community', 'enquiries', 'menu', 'kitchen', 'subscribers']),
  warden: new Set<TeamArea>(['view', 'residents', 'issues', 'community', 'kitchen']),
};

export const teamAllows = (role: HostelTeamRole, area: TeamArea) => GRANTS[role].has(area);

/** Who is working in a hostel's workspace. Owners and admins reach every part of it. */
export type HostelAccess = 'owner' | 'admin' | HostelTeamRole;
export const accessAllows = (access: HostelAccess, area: TeamArea) => access === 'owner' || access === 'admin' || teamAllows(access, area);

/** What each role does, in the owner's words, shown where people are added. */
export const HOSTEL_TEAM_ROLE_SUMMARY: Record<HostelTeamRole, string> = {
  manager: 'Residents, rent and reminders, deposits, enquiries, issues, the community board, and the menu and kitchen.',
  warden: 'Issues, the community board, the residents list and the kitchen headcount.',
};

export const teamMemberInputSchema = z.object({
  phone: phoneSchema,
  name: z.string().trim().min(2, 'Add their name').max(80),
  role: z.enum(HOSTEL_TEAM_ROLES),
});
export type TeamMemberInput = z.input<typeof teamMemberInputSchema>;
export const teamRoleSchema = z.object({ role: z.enum(HOSTEL_TEAM_ROLES) });

/** `signedIn`: the person has proved this phone with a code, so the membership is in use. */
export type TeamMember = { id: string; hostelId: string; phone: string; name: string; role: HostelTeamRole; signedIn: boolean; createdAt: string };

/** A hostel the signed-in person helps run. */
export type MyTeamHostel = { memberId: string; hostelId: string; hostelName: string; slug: string; area: string; role: HostelTeamRole };
