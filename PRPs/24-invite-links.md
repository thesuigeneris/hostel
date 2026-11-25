name: "PRP-24: Invite links: claiming a stay or a team place without SMS"
status: done (see LEDGER.md, PRP-24 section)
confidence: 8/10. Completes the part of PRP-02 that PRP-01 deferred ("invite links that don't need phone ownership").

## Goal
An owner adds a resident (rent tracker) or a team member (PRP-23) by phone. The person's account links to it only once
the phone is verified by a one-time code (M3), and production has no free SMS. A resident who signs up with a password
never sees the stay the owner added, so rent reminders, deposits and the community never reach them. This PRP lets the
owner send a private link, over WhatsApp or by hand, that the person opens to claim it.

## Rules
- **Making a link:** the owner (or an admin for them) makes a link for one invited stay or one team place. Making a new
  link for the same stay or place replaces the old one. A link works for 7 days and once.
- **What the link proves:** that the owner sent it to this person. It does not verify the phone.
- **Claiming:** the person opens the link, signs in or signs up, and claims it. The account's phone must be the phone
  the owner entered; otherwise the claim is refused and the page says which number to sign in with (the last four
  digits only). A claimed stay is linked to the account and waits for "Accept", as with a verified phone; a claimed
  team place is linked at once.
- **Safety:** links are 128-bit random tokens; only their SHA-256 hash is stored. A used, replaced, expired or unknown
  link answers the same "This link no longer works", so links cannot be probed. Claims are rate limited.
- **Ended things:** a stay that is no longer invited, or a team place that was removed, cannot be claimed.

## Data
`invite_links`: id, kind (`stay` / `team`), target_id, token_hash (unique), created_by, created_at, expires_at,
used_at, used_by. One live link per target (making a new one marks the old one used).

## API
| Method | Path | Purpose |
|---|---|---|
| POST | `/owner/hostels/:id/residents/:rid/invite-link` | Link for an invited stay: `{ url, expiresAt }` |
| POST | `/owner/hostels/:id/team/:mid/invite-link` | Link for a team place |
| GET | `/invites/:token` | What the link is for (hostel name, kind, phone ending), for the claim page |
| POST | `/invites/:token/claim` | Claim it as the signed-in person |

## Screens
- **Owner:** "Share invite link" on an invited resident and on a team member not yet signed in: on the website the
  link is shown once with "Send on WhatsApp"; in the app it goes to the phone's share sheet.
- **Website:** `/join/[token]`: what it is, sign in to claim, claim, then go to the stay or the hostel workspace.
- **App:** the same screen at `join/[token]`, reached by pasting the link under "Have an invite link?" on the
  profile. Opening links straight into the installed app needs app links configured with the release build.

## Success criteria
- [x] A password account (phone not verified) claims a stay with the link and can then accept it → API test
- [x] A different phone, a used, replaced or expired link, and an unknown token are all refused → API tests
- [x] A team place claimed by link gives the role at once → API test
- [x] Only the hostel's owner, an admin, or a manager (stays only) makes links → API tests
- [x] Website: owner shares a link; a password-only resident claims and accepts → e2e
- [x] App: the claim screen claims a stay → app e2e

## Open questions
1. Should a claim also mark the phone verified? Default: no. The link proves one invite, not the phone.
