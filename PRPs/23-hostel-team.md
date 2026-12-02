name: "PRP-23: Hostel team: logins for an owner's manager and warden"
status: done (see LEDGER.md, PRP-23 section)
confidence: 7/10. Cross-cutting authorization change; bounded by a deny-by-default route list, as for platform staff
(PRP-13).

## Goal
A hostel is run day to day by a manager or a warden, not only by its owner. Today every owner tool needs the owner's
own login, so owners share their password or do the work themselves. This PRP lets an owner give named people their own
login for one hostel, with a role that decides what they can see and do, and take it away at any time.

## Rules
- **Adding:** the owner (Pro or Partner) adds a person to a hostel by phone, name and role. At most 10 people per
  hostel. One membership per phone per hostel. The person signs in with that phone; the membership links to the account
  once the phone is verified, as resident invites do (M3).
- **Roles:**
  | Area | Manager | Warden |
  |---|---|---|
  | Residents | see, add, end stays | see |
  | Rent tracker and reminders | yes | no |
  | Deposits | record and refund | no |
  | Issues | reply, change status | reply, change status |
  | Community board | announce, hide | announce, hide |
  | Enquiries | notes, call-backs, status, outcome | no |
  | Menu and kitchen (Partner) | edit the menu, see headcount and subscribers | see headcount |
  Owner only: the listing, rooms and photos, plan and billing, partner application, brand kit, dashboard and insights,
  payouts, expenses and profit, review replies, and the team itself.
- **Deny by default:** a team member reaches only the owner routes listed for their role (`TEAM_ROUTES`). An owner route
  added later is owner-only until it is listed. Everything else answers 403; another hostel answers 404.
- **Removing:** the owner removes a person, or changes their role, at any time; the next request sees it. A member can
  leave a hostel themselves.
- **Plan:** the team follows the hostel's plan. Adding people needs Pro or Partner; when the plan lapses, the Pro tools
  lock for the team as for the owner, and the team list stays.
- **Accountability:** every change a team member makes is recorded in the audit log with their name, role and hostel.
  Issue replies and announcements show the member's name.
- **Accounts:** a team member keeps their own account and role (usually tenant). An owner can also be on another
  owner's team. Platform staff and admins are never added to a hostel team.

## Data
`hostel_team`: id, hostel_id (cascade), phone, name, role (`manager` / `warden`), user_id (nullable until the phone
signs in), added_by, created_at, removed_at (nullable). Unique on (hostel_id, phone) while not removed.

## API
| Method | Path | Purpose |
|---|---|---|
| GET | `/owner/hostels/:id/team` | The hostel's team (owner only) |
| POST | `/owner/hostels/:id/team` | Add a person: phone, name, role |
| PATCH | `/owner/hostels/:id/team/:mid` | Change the role |
| DELETE | `/owner/hostels/:id/team/:mid` | Remove |
| GET | `/me/team` | Hostels I help run, with my role |
| POST | `/me/team/:mid/leave` | Leave a hostel's team |
| GET | `/owner/hostels/:id` | Gains `access`: `owner`, `admin`, `manager` or `warden` |

The `/owner/*` guard admits a signed-in team member only on a `TEAM_ROUTES` entry their role grants, for a hostel whose
team they are on. Cross-hostel lists (`/owner/visits`, `/owner/issues`) cover the hostels the person owns plus those
where their role grants that area. `requireMember` treats a manager or warden as speaking for the hostel.

## Screens
- **Owner, website and app:** a Team section per hostel: add (phone, name, role), change role, remove.
- **Team member, website:** the owner area opens for them, showing "Hostels you help run" and, per hostel, only the
  tabs their role allows; owner-only pages answer "not found".
- **Team member, app:** an entry on the profile and the owner home for the hostels they help run; the hostel menu
  shows only their sections.

## Not in this PRP
- Custom roles or per-permission ticks.
- Staff salaries or attendance (expenses already record staff costs).
- Team members across hostels of different owners in one combined view beyond the shared lists above.

## Success criteria
- [x] Owner adds, re-roles and removes members; limits and duplicates refused; Free 402 → API tests
- [x] The member's phone links on sign-in only when verified → API test
- [x] Manager and warden reach exactly their routes; owner-only routes 403; another hostel 404 → API tests
- [x] Every `TEAM_ROUTES` entry names a real route; a new owner route is denied by default → API test
- [x] Removal or a role change takes effect on the next request → API test
- [x] Cross-hostel enquiry and issue lists include managed hostels only for the granted role → API tests
- [x] Team writes are audited with the member's name and role → API test
- [x] Website: owner adds a manager; the manager signs in, sees only their tabs, records rent → e2e
- [x] App: a warden signs in and answers an issue at the hostel → app e2e

## Open questions
1. Should Free owners add a team? Default: no, Pro and Partner, as for the tools a team would use.
2. Should a manager reply to reviews? Default: no; a review reply speaks for the owner in public.
3. Should a warden see each resident's rent on the register? Default: no; rent belongs to the rent area, which the
   warden role does not have, so the register sent to a warden carries no rent amounts.
