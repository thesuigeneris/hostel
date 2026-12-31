name: "PRP-13: A staff role for field reps"
status: done (see LEDGER.md; mobile screens unverified on a device)
confidence: 8/10. The API rule is one allowlist checked in one place, and a test walks every admin route. The risk is the screens: each admin page on web and mobile must hide what staff can't open.

## Goal
A `staff` account for a field rep: someone who visits hostels, ticks the partner checklist, approves listings and records the re-check after a move. They must never see or set fees, revenue, payouts, refunds or bills.

Today admin is all or nothing (`ADMIN_PHONES` or `admin:grant`). The first rep we hire would see every hostel's commission and the revenue dashboard.

## Non-goals
- **Owner-side staff** (manager, cook, warden): `docs/product/future-enhancements.md`, Phase 2. A different feature.
- **Limiting a rep to an area:** a rep sees every hostel. Recorded as an open question.
- **Moderation by staff:** a rep paid on sign-ups could hide bad reviews of hostels they brought in. Admin only.
- **A general permissions system:** one role, one allowlist.

## Rules

| Route under `/admin` | Staff | Why |
|---|---|---|
| `GET /stats` | yes, counts only | Listings, partners, live hostels, changes, re-checks. No money, bills or moderation counts. |
| `GET /hostels`, `GET /hostels/:id`, `GET /listing-queue` | yes | `platformFeePct` is `null` for staff. The queue is the listing review page in one call. |
| `POST /hostels/:id/approve`, `/reject` | yes | Listing review is the rep's job. |
| `GET /partner-applications`, `PUT /hostels/:id/partner/checklist` | yes | The in-person checklist. |
| `GET /listing-changes`, `POST /hostels/:id/partner/recheck` | yes | The visit after a partner moves. It records a pass and never touches the fee. |
| Everything else | **no (403)** | Partner verify and decline (they set the fee and decide the partnership), fees, food partners, subscriptions, moves, bills, owner plans, refunds, revenue, payouts, moderation, escalated issues, jobs, the audit log. |

- **Deny by default.** The allowlist names method and route. A route added later is admin only until it is added to the list.
- **Granting:** `bun run staff:grant <phone>` and `bun run staff:revoke <phone>` on the server, like `admin:grant`. Granting is refused for an admin (already more) and for anyone who owns a hostel (a conflict, and staff don't pass owner checks).
- **Login keeps staff.** OTP and password login never change a staff role. `ADMIN_PHONES` still makes a verified phone admin.
- **Deletion:** staff accounts are removed by the platform team, like admins.
- **Demo:** the seed adds a demo field rep, `9000000006`, shown in the demo picker.

## Success criteria
- [x] Staff can call each allowed route; every other admin route answers 403. The test walks the router's own route list, so a new route is covered → `staff.test.ts › deny by default`
- [x] Staff never receive a fee: hostel list, detail, approve and re-check give `platformFeePct: null`; admins still get the number → `› no fees`
- [x] Staff stats have the five counts and nothing about money → `› stats`
- [x] Grant and revoke work; refused for an admin or a hostel owner; login keeps staff → `› granting`
- [x] Staff can't delete their own account → `› granting`
- [x] Web: staff see only their sections; an admin-only page sends them back to the overview → e2e `staff.spec.ts`
- [ ] Mobile: the console shows staff only their sections and hides verify, decline and fees → `unverified` on device (typecheck only)

## Open questions
1. Should a rep be limited to their own areas? Default: no, they see every hostel.
2. Should a rep decline a partner application after a failed visit? Default: no. They save the checklist and notes; an admin decides.

## Files
API: `packages/shared/src/{types,owner-admin,client}.ts`, `apps/api/src/services/staff.ts` (new), `apps/api/src/middleware/auth.ts`, `apps/api/src/routes/admin.ts`, `apps/api/src/services/{auth,privacy}.ts`, `apps/api/src/scripts/{grant,revoke}-staff.ts` (new), `apps/api/package.json`, the generated migration, `apps/api/src/db/{seed,seed-data}.ts`, `apps/api/test/staff.test.ts` (new).
Web: `apps/web/lib/api.ts`, `apps/web/app/admin/{layout,page}.tsx`, `apps/web/app/admin/partners/page.tsx`, `apps/web/components/{AdminNav,SiteHeader}.tsx`, admin-only pages, `apps/web/e2e/staff.spec.ts` (new).
Mobile: `apps/mobile/components/owner/Gate.tsx`, `apps/mobile/app/admin/{index,partners}.tsx`, `apps/mobile/app/(tabs)/profile.tsx`.
