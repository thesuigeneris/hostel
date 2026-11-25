import type { HostelTeamRole } from './hostel-team';

/** PRP-24: a private link an owner sends so a person can claim a stay or a team place without SMS. */

export const INVITE_LINK_DAYS = 7;
export const INVITE_KINDS = ['stay', 'team'] as const;
export type InviteKind = (typeof INVITE_KINDS)[number];

/** What the owner shares: the link, and when it stops working. */
export type InviteLink = { url: string; token: string; expiresAt: string };

/** What the claim page shows before the person claims: never more than the last four digits of the phone. */
export type InviteInfo = { kind: InviteKind; hostelName: string; phoneEnding: string; role: HostelTeamRole | null; expiresAt: string };

/** Where the person goes once claimed. */
export type InviteClaim = { kind: InviteKind; hostelId: string };

/** The token from a pasted link or a bare code; null when it is neither. */
export function inviteToken(text: string): string | null {
  const t = text.trim();
  const m = /\/join\/([A-Za-z0-9_-]{16,64})\/?(?:[?#].*)?$/.exec(t) ?? /^([A-Za-z0-9_-]{16,64})$/.exec(t);
  return m ? m[1]! : null;
}

/** The message an owner sends with the link. */
export function inviteMessage(info: { kind: InviteKind; hostelName: string; url: string }): string {
  const what = info.kind === 'stay' ? `your stay at ${info.hostelName}` : `the ${info.hostelName} team`;
  return `You're invited to ${what} on Hostels. Open this link and sign in with your number to join: ${info.url} (works for ${INVITE_LINK_DAYS} days)`;
}
