# Requirement → implementation → test ledger

Status values:
- `verified`: the named test ran and passed at the named commit.
- `unverified`: the code exists, but the test can't reach it yet; the reason is given.
- `planned`: no implementation yet.
- `blocked`: needs credentials or approval.

A row is never `verified` just because the code exists.

## Baseline (inherited, verified this session at 09d279d)

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| BASE-OTP | OTP login with limits, hashed OTP and sessions | `services/auth.ts` | `test/auth.test.ts` (19) | verified @09d279d |
| BASE-LIST | Listing lifecycle and partner verification | `services/listings.ts` | `test/listings.test.ts`, e2e personas 1 | verified @09d279d |
| BASE-SUB | Subscribe with atomic bed reservation | `services/billing.ts` `reserveBed` | `test/subscriptions.test.ts` (concurrent subscribe) | verified @09d279d |
| BASE-PAY | Bills, signature checks, simulated payment | `services/payments.ts` | `test/billing.test.ts` | verified @09d279d (stub only) |
| BASE-FOOD | Menus, skips, headcount, moves, cancel | `services/food.ts`, `services/moves.ts` | `test/food-moves.test.ts`, e2e 6 | verified @09d279d |
| BASE-RES | Residencies, reviews, issues, board, plans, rent | `services/residents.ts`, `community.ts`, `plans.ts` | `test/personas.test.ts`, e2e 4–5 | verified @09d279d |
| BASE-BOB | Likes, views, insights, escalations, revenue | `services/insights.ts` | `test/best-of-both.test.ts` | verified @09d279d |
| BASE-MOB | Mobile app builds | `apps/mobile` | typecheck; `expo export --platform web` exit 0 | unverified: no native runtime check |

## PRP-01: auth modes, demo isolation, zero-cost login (done)

Gates run at `d774465`:
- `bun run typecheck` (4/4 exit 0) and `bunx biome lint .` (clean).
- Shared tests: 28 pass. API tests: 98 pass, run 3 times to check isolation. Mobile tests: 3 pass.
- `e2e:fresh`: 9/9 browser tests pass. `expo export --platform web`: exit 0.
- Mutation check: disabling the demo guard, the invite guard or the lock condition each made tests fail (4, 3 and 2 failures).

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| AUTH-PW | Phone + password sign-up and login, no SMS, in production | `services/auth.ts` `register`, `loginWithPassword`; routes `/auth/register`, `/auth/login` | `test/auth-modes.test.ts › password sign-up and login work in production without SMS`; production runtime check (API `NODE_ENV=production`, `/auth/methods` → otp off, password on) | verified @dd0faec |
| AUTH-GENERIC | Generic errors | `badCredentials()`, dummy-hash verify | `› login errors are generic` | verified @dd0faec |
| AUTH-THROTTLE | 5 tries per phone → 15-minute lock, unknown phones too, parallel-safe | `takeLoginAttempt` (atomic upsert with `setWhere`) | `› throttles per phone…`, `› throttle holds under parallel guesses` | verified @dd0faec |
| AUTH-POLICY | 15–128 characters, blocklist, sequences, phone | `packages/shared/src/passwords.ts`, `registerSchema` | `packages/shared/test/passwords.test.ts` (5), `› password policy` | verified @dd0faec |
| AUTH-DEMO | Demo login only for `is_demo`, never in production standard | `demoLogin`, `env.demoLoginEnabled` | `› demo login isolation`; runtime: production API `/auth/demo` → 403 | verified @dd0faec |
| AUTH-DEMO-MODE | Demo instance: no OTP, password or sign-up; simulated payments; webhooks ignored | `env.appMode`, `otpMode`, `isRazorpayConfigured`, `verifyWebhookSignature` | `› demo mode instance…`; runtime: `APP_MODE=demo` web `/login` shows only demo buttons | verified @dd0faec; webhook refusal verified by `auth-modes.test.ts` › a demo instance ignores correctly signed payment webhooks (mutation-checked; a standard instance accepts the same event) |
| AUTH-ISOLATION-ALL | One guard on every session path | `loginAllowed` in `createSession` + `getSessionUser` | `› isolation applies to every session path` | verified @dd0faec |
| AUTH-INVITE | Invites only for verified phones | `linkInvitedResidencies` guard | `› invites need a verified phone` | verified @dd0faec |
| AUTH-ADMIN | `ADMIN_PHONES` needs a verified phone; `admin:grant` script | `resolveRole`, `grantAdmin`, `src/scripts/grant-admin.ts` | `› admin needs a verified phone…`, `› ADMIN_PHONES applies after OTP…` | verified @dd0faec (script CLI wrapper itself not run; `grantAdmin` is) |
| AUTH-CHANGE | Set or change password; other sessions revoked | `changePassword`, `/me/password`; web `/account` card | `› password change…`; `e2e/auth.spec.ts` (change, then log in with the new password) | verified @d774465 |
| AUTH-SEED-GUARD | `db:reset` refuses in production standard | `assertResetAllowed` | `› seed reset guard`; runtime: `NODE_ENV=production bun run db:reset` refused, data intact | verified @dd0faec |
| AUTH-TRUNCATE | Test resets cover every table (found during execution) | `ALL_TABLES` derived from the schema | repeated API runs (3×) stable | verified @dd0faec |
| AUTH-WEB | Web password sign-up/log-in, demo buttons | `apps/web/app/login/*`, `apps/web/app/account/*` | `e2e/auth.spec.ts` (2 tests) | verified @d774465 |
| AUTH-MOBILE | Mobile password, sign-up and demo login | `apps/mobile/app/login.tsx` | `apps/mobile/scripts/web-login-smoke.mjs` against the Expo web export and a live dev API: OTP login, password sign-up then login, demo button, wrong password refused (4/4) | verified in the web build; **native unverified** (secure storage, keyboards: needs a device) |

## PRP-12 Frontend design system and visual upgrade

| ID | Requirement | Implementation | Test / evidence | Status |
|---|---|---|---|---|
| UI-TOKENS | One token system, AA contrast for text | `apps/web/lib/tokens.ts` → `tailwind.config.ts` | contrast measured (`docs/design/system.md`); axe clean on `/`, `/hostels`, `/login`, `/for-owners` | verified (batch 1) |
| UI-PRIMITIVES | Reusable primitives, no parallel system | `components/ui.tsx`, `Photo`, `NavLinks` | typecheck; all existing pages render (45-check sweep) | verified (batch 1) |
| UI-SHELL | Skip link, focus, current page, mobile menu | `app/layout.tsx`, `SiteHeader.tsx`, `NavLinks.tsx` | `design.spec.ts` › skip link, › mobile menu | verified (batch 1) |
| UI-HOME | Homepage sections from real data only | `app/page.tsx` | `design.spec.ts` › search works without 3D; code review: every number from the API or `@hostels/shared` constants | verified (batch 1) |
| UI-3D | Lazy 3D hero with fallbacks | `components/hero/*` | `design.spec.ts` › 3D renders / reduced motion one frame / no WebGL static / three only on `/` | verified (batch 1), including › lost context falls back to the illustration (`WEBGL_lose_context`) |
| UI-MOTION | Reduced-motion policy, no global animation cost | `components/motion.tsx`, `MotionProvider.tsx`, `globals.css` | reduced-motion test; bundle 106 → 108 kB on `/` | verified (batch 1) |
| UI-RESPONSIVE | No overflow at 360–1440 | layout fixes on `/account`, `/hostels/[slug]` | `design.spec.ts` overflow ×5 widths; `baseline.mjs` 45/45 | verified for the swept routes; remaining workspace routes in batch 4 |
| UI-SEARCH | Filter drawer, chips, pagination, no-results recovery | `SearchFilters`, `FilterDrawer` (native modal dialog), `SearchResults`, `SearchViewToggle`, `Pagination` | `e2e/search.spec.ts` › phone filter sheet, › desktop inline + clear all, › no results, › pagination, › map text list | verified (batch 2) |
| UI-PROPERTY | Gallery, price breakdown, availability freshness, axe fixes | `PhotoGallery`, `app/hostels/[slug]/page.tsx`; API `room_types.beds_updated_at` (migration 0005) | `listings.test.ts` › bed count freshness (mutation-checked); `search.spec.ts` › property page, › gallery, › sticky bar, › axe on property/area/map | verified (batch 2) |
| UI-STATUS | Plain-language status labels per record type | `StatusBadge kind` in all 20 call sites; visit next-step text on `/account` | typecheck; workspace sweep renders every status page; persona flows assert issue states | verified (batch 4) |
| UI-CACHE | Public pages reflect approvals and edits immediately (found during execution) | `publicApi` tag + `revalidateTag` in `run()` | `personas.spec.ts` › 2, `golden-path.spec.ts` (failed on stale cache before the fix) | verified (batch 2) |
| UI-OWNERS | `/for-owners` and onboarding stepper | `app/for-owners/page.tsx` (steps, owner FAQ from shared constants, unbacked "thousands of students" and "live bed counts" claims removed); `ListingProgress`; `OwnerTabs` (`aria-current`, labelled lock); owner rooms show bed freshness | `e2e/owners.spec.ts` (2 tests, incl. axe on `/for-owners`); full suite 32/32 | verified (batch 3) |
| UI-WORKSPACES | Owner, resident, admin workspaces | labels on unlabeled controls (community post, photo upload, weekly menu grid, admin fee and reason); white-on-amber Pay button fixed; display font for page headers | `e2e/workspaces.spec.ts`: 26 signed-in routes × axe (WCAG 2.2 AA serious/critical) × overflow at 360/390/768/1024/1440, plus role-aware nav and server-side role redirects; full suite 36/36 | verified (batch 4) for the demo-data states; states the seed doesn't produce (e.g. a rejected listing, an overdue resident) are not swept |
| UI-ROLES | Navigation matches the role; hidden links are not the guard | `SiteHeader` links per role; `requireUser` in owner and admin layouts | `workspaces.spec.ts` › navigation matches the role (tenant → /admin and /owner redirected to login; owner → /admin redirected) | verified (batch 4) |

## Review fixes ported from PRs #1–#5, and owner subscriptions

The phase 1–5 branches got review fixes (`ba33254`, `517f837`, `e0309ec`, `4a01924`, `4787a49`, and the security review in `de5719a`) after this branch copied them. None were already fixed here; all are ported below. `ba33254` had to be adapted: this branch also grants admin with `admin:grant`, so server-granted admins are recorded (`users.admin_granted_at`) and keep the role.

Gates run at `a1f9d34` on disposable databases (`hostels_test_a`, `hostels_e2e_a`; e2e on ports 4101/3101):
- `bun run typecheck` (4/4 exit 0) and `bunx biome lint .` (clean).
- Shared tests 28 pass; web unit tests 2 pass (`apps/web/test`); mobile tests 3 pass; API tests 110 pass.
- `e2e:fresh`: 41/41.
- Each fix was reverted on its own and its test failed, then restored.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| REV-ADMIN | Removing a phone from `ADMIN_PHONES` takes admin away from live and new sessions (drops to owner); server-granted and seeded admins keep it | `services/auth.ts` `resolveRole`, `withLiveRole`, `grantAdmin`; `users.admin_granted_at` (migration 0006); `db/seed.ts`; `PATCH /me` keeps the session role | `auth.test.ts` › removing a phone from ADMIN_PHONES…, › an admin granted on the server keeps admin…, › the seeded demo admin keeps admin… | verified @ef97189 |
| REV-CANCEL | Cancelling after paying the next bill early keeps the plan to the end of that period | `subscription-end.ts` `cancelSubscription` | `billing.test.ts` › cancelling after paying the next bill early… | verified @676a9ea |
| REV-PLAN | A plan change voids only bills for periods not yet started and doesn't lift a suspension | `plans.ts` `switchPlan` | `personas.test.ts` › a plan change never voids the bill for a month already used (incl. upgrade while overdue stays suspended) | verified @676a9ea |
| REV-ROOM | A room type in a move request can't be deleted (was a foreign-key 500) | `listings.ts` `deleteRoomType` | `food-moves.test.ts` › a room a tenant is moving into cannot be deleted | verified @676a9ea |
| REV-MANAGE | Any role can read and manage the plan it holds: plan, bills, food, moves | `routes/tenant.ts` (`signedIn`) | `billing.test.ts` › a subscriber who later signs in as an owner still manages their plan; `routes.test.ts` › tenant routes; `subscriptions.test.ts` › needs a signed-in user with a plan | verified @676a9ea |
| REV-REDIRECT | `next` and `_back` can't leave the site (`/\host`, tab tricks) | `apps/web/lib/paths.ts` `safePath` | `apps/web/test/paths.test.ts` (2); `e2e/handoff.spec.ts` › app hand-off…, › login form… | verified @1539dec |
| REV-WEB-PLAN | `/account` and `/account/move` show a plan whatever the role | `app/account/page.tsx`, `app/account/move/page.tsx` | `e2e/plans-any-role.spec.ts` › a subscriber who later signs in as an owner… | verified @f30d72b |
| REV-MOBILE-PLAN | My Stay shows a plan whatever the role | `apps/mobile/app/(tabs)/stay.tsx` | typecheck only | unverified: no mobile runtime test reaches My Stay |
| SUB-ANY-ROLE | Any signed-in user may start a plan (product decision) | `routes/tenant.ts` subscribe uses `signedIn` | `subscriptions.test.ts` › an owner can take a plan at someone else's hostel… (201, pays, active) | verified @a1f9d34 |
| SUB-NOT-OWN | Never at a hostel you own: 409 `cannot_subscribe_own_hostel`; moves follow the same rule | `subscriptions.ts` `subscribe`, `moves.ts` `scheduleMove`; code in `packages/shared/src/types.ts` | `subscriptions.test.ts` › …never at their own, › an owner with a plan elsewhere cannot move it into their own hostel; `billing.test.ts` › free listings, the hostel's own owner… | verified @a1f9d34 |
| SUB-ADMIN | Admins subscribe like anyone, except at a hostel they own | same | `subscriptions.test.ts` › admins may take a plan like anyone… | verified @a1f9d34 |
| SUB-WEB | Subscribe offered to owners on others' hostels; explained (with Manage link) on their own; My plan link for owners and admins | `app/hostels/[slug]/page.tsx`, `app/subscribe/[slug]/page.tsx`, `components/SiteHeader.tsx` | `e2e/plans-any-role.spec.ts` › an owner subscribes at someone else's hostel…, › an owner is not offered a plan at their own hostel | verified @a1f9d34 |
| SUB-MOBILE | Same in the app: notice instead of Subscribe on your own hostel; subscribe screen explains | `apps/mobile/app/hostel/[slug].tsx`, `apps/mobile/app/subscribe/[slug].tsx` | typecheck only | unverified: no mobile runtime test |

## Phase 6 ported from PR #8 (owner and admin gaps, seeker and resident gaps, Android app)

Source: `git diff origin/claude/project-thread-mkzfg6-phase5 origin/claude/project-thread-mkzfg6-phase6` (the review fixes it merged are the section above). Web pages were rebuilt on this branch's design system, not copied. Where this branch already had the feature (owner insights, admin revenue and escalations, cache refresh on public pages), the two were merged rather than duplicated. The phase 6 migration `0003_owner_admin.sql` was not copied: `schema.ts` was edited and `0007_owner_admin` generated, with the backfill added by hand.

Gates run at `ba33a75` (on top of the review-fix merge `d452d23`) on disposable databases `hostels_test_b` and `hostels_e2e_b` (e2e on ports 4102/3102):
- `bun run typecheck` (4/4 exit 0) and `bunx biome lint .` (clean).
- Shared tests 28 pass; web unit tests 2 pass; mobile tests 39 pass (3 before); API tests 119 pass (110 before).
- `e2e:fresh`: 48/48 (41 before).
- `npx expo export --platform android`: exit 0 (Hermes bundle). Mobile login smoke (`scripts/web-login-smoke.mjs` against the web export and a dev API): 4/4.
- Migration backfill: run twice inside a rolled-back transaction on `hostels_test_b` with a verified hostel with food, one without, an applied one and a non-partner: 10, 9 and 0 standards, no duplicate rows, nothing for the non-partner.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| P6-PARTNER | Partner applications with the in-person brand standards checklist; progress saved; verify only when every applicable standard is ticked (kitchen only with food); decision kept | `services/partners.ts`; `listings.ts` `applyForPartner`, `decidePartner`; tables `partner_applications`, migration 0007 + backfill; web `app/admin/partners`; mobile `app/admin/partners.tsx` | `owner-admin.test.ts` › the inspection checklist must be complete…, › hostels without food skip the kitchen check…; `e2e/personas.spec.ts` 1, `golden-path.spec.ts` (tick standards, verify) | verified @df59ab9 / @623fc0c; mobile checklist screen typecheck only (unverified: no mobile runtime test) |
| P6-BRAND | Brand kit for verified partners (signboard, poster, door sticker as SVG; download) and standards on the Plan page | `partners.ts` `brandKit`, `ownerPartnerInfo`; `lib/brand-kit.ts`; `app/owner/hostels/[id]/brand/*`, `plan/page.tsx` | `owner-admin.test.ts` › the brand kit is for verified partners only; `e2e/owner-admin.spec.ts` › owner sees the dashboard… (SVG content type, attachment, hostel name; 403 for a free listing) | verified @623fc0c |
| P6-INSIGHTS | One insights endpoint: this branch's summary (views, visit requests, occupancy, locked on Free) plus the phase 6 dashboard (issue ages, categories, response times, occupancy by room, the month's money on paid plans) | `services/insights.ts` `ownerInsights`; `OwnerInsights` in `types.ts`; `app/owner/hostels/[id]/dashboard` | `best-of-both.test.ts` › page views and owner insights; `owner-admin.test.ts` › Free hostels get issue health only…; `e2e/owner-admin.spec.ts` | verified @df59ab9 |
| P6-BILLING | Admin owner plans with dues and pauses; owner bill filters; waiving a bill lifts the pause; overview counts | `plans.ts` `adminOwnerPlans`, `adminOwnerInvoices`, `voidOwnerInvoice`; `app/admin/billing`, `app/admin/page.tsx` | `owner-admin.test.ts` › owner plans show dues and pauses; waiving…; `e2e/owner-admin.spec.ts` › admin filters owner bills, waives one… | verified @623fc0c |
| P6-AUDIT | Audit log of admin actions (approvals, partner decisions and checklist, fees, food partners, payouts, moderation, waived bills, jobs) | `services/audit.ts`; `routes/admin.ts`; `app/admin/audit` | `owner-admin.test.ts` (waive audited); `e2e/owner-admin.spec.ts` (filter by action, jobs row) | verified @623fc0c |
| P6-SEARCH | Admin listing and partner search; paused partners ranked like free listings | `routes/admin.ts` `q`; `search.ts` recommended order | `owner-admin.test.ts` › admin tables search…; `e2e/owner-admin.spec.ts` (listing search) | verified @df59ab9 (ranking: code review only, no test pauses a partner and searches) |
| P6-RENT | Rent page "still unpaid" in rupees (was a resident count shown as money); WhatsApp reminders | `app/owner/hostels/[id]/rent/page.tsx` | workspace sweep renders `/rent` | unverified: no test asserts the amount |
| P6-REVIEWS | Review cards: confirmation source, stay span, sub-ratings, written/edited dates, dated reply; report with a reason; review pages | `components/Reviews.tsx`; `app/hostels/[slug]/page.tsx` | `e2e/seeker-resident.spec.ts` › review cards show the stay…; `personas.spec.ts` 5 | verified @0f52e26 |
| P6-EDIT-REVIEW | Residents edit their own review in place; food rating only where food is served; why a stay can't be reviewed | `residents.ts` `myResidencies`; `app/stay/[hostelId]/page.tsx` | `seeker-resident.test.ts` › say why a stay cannot be reviewed yet…; `e2e/seeker-resident.spec.ts` › a resident edits their own review in place | verified @0f52e26 (no-food form: API only) |
| P6-VISIT | `DELETE /me/visits/:id` withdraws an unanswered request (conditional update); account Withdraw; hostel page shows the pending request | `visits.ts` `cancelVisit`; `app/account/page.tsx`; hostel page | `seeker-resident.test.ts` › a seeker can withdraw…, › withdrawing more than once at the same time closes the request once; `e2e/seeker-resident.spec.ts` › a seeker withdraws a visit request | verified @df59ab9 (the parallel test did not fail when the update was made unconditional, so it is a behaviour check, not a race proof) |
| P6-ISSUE | Issue status timeline with response and fix times; reopen offered only inside 7 days (API already enforces it) | `app/issues/[id]/page.tsx` | `e2e/seeker-resident.spec.ts` › issue pages show where the issue is… | verified @0f52e26 |
| P6-PUBLIC | "Too few issues" note; hostel page with no rooms; area pages say so when the API is down; filtered search and area pages noindex; bill paid dates | hostel, area and search pages; `app/account/page.tsx` | `e2e/seeker-resident.spec.ts` › only the plain search and area pages are indexable; › issue pages… (paid date) | verified @0f52e26 for noindex and paid dates; unverified: API-down area page and no-rooms page (no test stops the API or empties rooms) |
| P6-LOADING | Loading skeletons | `app/hostels/(list)/loading.tsx`, `app/hostels-in/[area]/loading.tsx` | e2e suite | partly ported: skeletons on routes that forms post back to (hostel, account, stay, issue) were dropped, because a loading boundary above the target made server-action redirects hang (reproduced in Chromium, Next 15.5) |
| P6-CACHE | Admin listing, partner and review decisions show on public pages at once | `app/admin/actions.ts` `publicChange` plus `run()`'s public data tag | `personas.spec.ts` 2 (verified badge right after verifying) | verified @623fc0c |
| P6-ANDROID | Android build: icon, adaptive icon, splash, versionCode, per-build URLs, cleartext only in dev/preview, EAS profiles, scripts, RUN.md section | `apps/mobile/app.config.ts`, `app.json`, `eas.json`, `assets/`, `package.json` | `npx expo export --platform android` exit 0 | unverified: no Gradle or EAS build run (needs the Android SDK or an Expo account) |
| P6-MOBILE | Seeker and resident parity screens; owner and admin screens | `apps/mobile/app/**`, `lib/owner.ts`, `lib/stay.ts` | `apps/mobile/test/owner.test.ts`, `stay.test.ts`, `search.test.ts` (39); login smoke 4/4 | screen logic verified @ba33a75; screens unverified on a device |

## Backend fixes: overbooking, the booking transaction, uploads (M5, M6, M8–M10)

Branch `backend-fixes`. Commits: `8289685` (M5), `5dab7b6` (M6), `f469d7d` (M8, M9), `8edb050` (M10), `09d7907` (photos must be the caller's own uploads; image CSP; seed photos), and merges `f09fcf2` and `916b681` of `claude/eager-hawking-4exijr`. No migration.

How private photos work: an upload's key prefix records its visibility (`pho_` public listing photo, `att_` private attachment) and the upload returns a receipt bound to the uploader. Rows store `/uploads/<key>`; links are built per response. Private links are signed, expire within 60–90 minutes, and are only built in responses that passed `requireMember`. Signed links were chosen over a session check on each image request because the website shows photos with plain `<img>` (its session cookie isn't sent to the API) and the app's `<Image>` would need the bearer token on every request; one signed link works in both.

Gates run at `916b681` on disposable databases (`hostels_test_c`, `hostels_e2e_c`; e2e on ports 4103/3103):
- `bun run typecheck` (4/4 exit 0) and `bunx biome lint .` (clean).
- Shared tests 28 pass; web unit tests 2 pass; mobile tests 39 pass; API tests 134 pass (119 before).
- `e2e:fresh`: 49/49 (48 before; new `photos.spec.ts`, and the golden path now attaches a private photo to an issue).
- Each fix was reverted on its own and its new tests failed, then restored: M5 (3 tests), M6 (2), M8 and M9 with the route and services reverted (6), M10 (4), receipt signature check removed (2), purpose check removed (2), the old `img-src` (`photos.spec.ts`).

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| BF-M5 | An owner's room edit never gives back a bed booked meanwhile; beds held by pending or active plans and scheduled move-ins can't be freed or removed; the refusal says how many are held | `listings.ts` `updateRoomType` (difference from `totalBedsWas`/`bedsAvailableWas`, row lock, one conditional UPDATE), `heldBeds`, `bedChangeRefused`; `roomTypeUpdateSchema`; web rooms form and mobile `RoomCard` send the counts they showed | `listings.test.ts` › saving a form opened before a booking never gives the booked bed back, › rent edits racing bookings keep every booked bed taken, › beds held by plans cannot be removed or marked free… | verified @916b681; the web and app forms: typecheck and the e2e owner flows only (no test saves the form while a booking lands) |
| BF-M6 | No payment-gateway call inside the booking transaction: the order is made at checkout; a failure is a 503 the tenant can retry; an unpaid plan still frees its bed after 30 minutes; Razorpay calls time out after 15 s | `subscriptions.ts` `subscribe`; `payments.ts` `orderFor`; `lib/razorpay.ts`; web `createOrderAction`, `RazorpayButton` show the error | `subscriptions.test.ts` › while the payment service is slow, the room stays open…, › if the payment service fails, the tenant can retry…; tests that need an order open checkout first (`fixtures.ts` `checkoutOrderId`) | verified @916b681; the pay page's error message: unverified (stub orders never fail in e2e) |
| BF-M8 | Issue and post photos are private: served only through signed, expiring links handed to residents, the owner and admins; 404 otherwise; `Cache-Control: private` | `lib/uploads.ts` `photoUrl`, `signedLinkSecondsLeft`; `routes/uploads.ts`; `community.ts` | `uploads.test.ts` › only residents, the owner and admins get a working link…, › community posts work the same way; `e2e/golden-path.spec.ts` (the resident's and the owner's pages load the photo; the bare file is a 404) | verified @916b681; app `<Image>` with signed links: typecheck only (unverified: no device run) |
| BF-M9 | Photos stored as `/uploads/<key>`, links built from the current `API_PUBLIC_URL` per response; older absolute links rewritten on read | `lib/uploads.ts` `uploadKeyOf`, `photoUrl`; `mappers.ts` `toPhoto`; `search.ts`; `storage.put` no longer builds links | `uploads.test.ts` › a listing photo is public, stored as a path, and follows the API address, › older rows that stored an absolute link get the current address | verified @916b681 |
| BF-M10 | Photo metadata removed: JPEG, PNG and WebP re-encoded with sharp (EXIF incl. GPS, XMP, ICC, text chunks, trailing bytes dropped), orientation applied first; over 60 MP or undecodable refused | `lib/images.ts` `stripMetadata`; `routes/uploads.ts`; `sharp` in `apps/api/package.json` | `uploads.test.ts` › jpeg / png / webp: EXIF and GPS are gone and the photo keeps its upright orientation, › png text chunks and bytes hidden after a jpeg go too… | verified @916b681 |
| BF-OWN | Photos are the caller's own uploads, for the right purpose: attached by receipt; outside links, bare paths, other people's uploads and the wrong purpose refused | `lib/uploads.ts` `uploadReceipt`, `claimUpload`; `photo` in `photoInputSchema`, `issueInputSchema`, `postInputSchema`; `listings.ts` `addPhoto`; `community.ts`; web `lib/upload.ts`; app `lib/upload.ts`, `lib/ownerUpload.ts` | `uploads.test.ts` › an owner can only add listing photos they uploaded, › a resident can only attach their own private uploads…; `packages/shared/test/schemas.test.ts` › photos are upload receipts, never links | verified @916b681; app upload screens: typecheck only (unverified: no device run) |
| BF-CSP | The website loads images only from itself, the API origin, OpenStreetMap tiles and Razorpay | `apps/web/next.config.ts` | `e2e/photos.spec.ts` (no `https:` in `img-src`; a seeded photo loads; an outside image raises an `img-src` violation) | verified @916b681; Razorpay Checkout's own images not exercised (stub mode) |
| BF-SEED | Demo listing photos are drawn and stored as uploads, not stock-photo links | `db/seed-photos.ts`; `seed.ts` | `e2e/photos.spec.ts` (seeded cover photo comes from the API and loads); `routes.test.ts`, `auth.test.ts` run the seed | verified @916b681 |

## PRP-04: payment modes (M7) and late payments (edge case M1)

Branch `payment-mode`, from `claude/eager-hawking-4exijr` at `12c866c`. `schema.ts` was edited and `0008_payment_mode` generated; the backfill was added by hand before the check constraints it has to satisfy.

Decisions:
- `payment_mode` enum on tenant and owner bills: `razorpay_live`, `razorpay_test`, `simulated`, `waived`. Null while due, and on bills the system voided (plan change, cancelled or expired plan). Check constraints: a paid bill always has a paid mode, only a paid bill has one, and `waived` only on a void owner bill.
- Real money is `razorpay_live` only (`REAL_MONEY_MODES`). Test-mode Razorpay moves no money, so it is never paid out either. The mode comes from the key id prefix; any key that isn't `rzp_live_` counts as test, so a misconfiguration can only under-count. An order the stub made (`order_stub_`) is simulated whatever keys are set later.
- Admin revenue is now money received in the IST month (fees on tenant bills and owner plan bills paid with real money), replacing the run-rate of plans and subscriptions in force: that run-rate counted plans paid by simulation and waived bills as revenue. The admin billing page's "Monthly plan revenue" (list prices of plans in force) became "Plan bills paid" for the same reason.
- Backfill: paid with no payment id, or stub/seed ids: simulated; any other Razorpay id: test mode (no live account was ever connected); void owner bills the audit log shows waived: waived; pending payouts dropped (none has real money behind it after the backfill; paid payouts stay).
- Late payments: revive only the first bill of an expired plan, inside its period, at a still-bookable hostel, for a payer with no other open plan, and only if a bed can be taken; otherwise a refund due. A second payment for a paid bill, and payments for void or waived owner bills, are refunds due. Refunds are made by hand in Razorpay and recorded by an admin.

Gates run on disposable databases `hostels_test_d` and `hostels_e2e_d` (e2e on ports 4104/3104):
- Before merging the backend fixes, at `3e553bf`: API tests 136 pass (119 before); `e2e:fresh` 50/50 (48 before).
- After merging them (`c17d630`, which also adapts the payment-mode tests to orders now being created at checkout): `bun run typecheck` (4/4 exit 0) and `bunx biome lint .` (clean); shared tests 30 pass (28 before); web unit tests 2 pass; mobile tests 39 pass; API tests 151 pass (134 on the merged base + 17 new); `e2e:fresh` 51/51 (49 on the merged base + 2 new).
- Mutation checks, each reverted on its own and restored (the first, the late-payment one and the order one repeated after the merge, with the same failures): counting every paid bill again (4 tests fail), dropping the `waived` mark (2), ignoring the stub-order rule (1), removing the simulate guard (1), keeping stale pending payouts (1), mis-classifying the backfill (1), the old log-and-throw late-payment path (7), the old order overwrite (1, once the race test was made deterministic with a latch in the mocked Razorpay order call), and removing the bill row lock (1).

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| PAY-MODE | Every bill records how it was paid, on every path: checkout callback and webhook (from the key prefix), simulate, stub-signed checkout, admin waiver | `schema.ts` `paymentModeEnum`, `invoices.paymentMode`, `ownerInvoices.paymentMode`, checks; migration 0008; `lib/razorpay.ts` `razorpayKeyMode`, `paymentModeFor`, `instancePaymentMode`; `services/payments.ts` `markOrderPaid`, `verifyCheckout`, `simulatePayment`; `routes/payments.ts` webhook; `plans.ts` `voidOwnerInvoice` | `payment-modes.test.ts` › every payment path records how the bill was paid, › owner bills: paid bills record the mode; a waived bill is void and marked waived…, › replayed webhooks never change how a paid bill was paid | verified @fd7f6e5 |
| PAY-LIVE | A live instance (production standard with keys) refuses the simulate endpoint and stub signatures | `simulatePayment` guard and `verifyPaymentSignature` (both already in place; test added) | `payment-modes.test.ts` › a live instance refuses simulated payments and stub signatures | verified @fd7f6e5 |
| PAY-PAYOUTS | Payouts pay out real money only; regenerating drops a pending payout no real money is behind | `services/money.ts` `realTenantMoney`; `payouts.ts` `generatePayouts` | `food-moves.test.ts` › payouts (a simulated subscriber is left out); `payment-modes.test.ts` › payouts pay out real money only… | verified @fd7f6e5 |
| PAY-REVENUE | Platform revenue is real money received in the month; what was left out is reported; waived bills are never revenue | `money.ts` `platformRevenue`, `adminRevenue`; `/admin/stats`, `GET /admin/revenue` | `best-of-both.test.ts` › admin revenue; `payment-modes.test.ts` › platform revenue… | verified @fd7f6e5 |
| PAY-OWNER | The owner's payouts this month and dashboard money count real money only, with the rest named | `payouts.ts` `ownerPayouts`; `insights.ts` `ownerInsights` | `payment-modes.test.ts` › the owner's payouts and insights…; `owner-admin.test.ts` › owner insights | verified @fd7f6e5 |
| PAY-BACKFILL | Migration 0008 backfills old bills, waived bills and pending payouts | `migrations/0008_payment_mode.sql` | `payment-modes.test.ts` › migration 0008 (runs the file's own backfill and check statements on legacy-shaped rows in a rolled-back transaction) | verified @fd7f6e5 |
| PAY-WEB | Admin home "Money received" with the not-counted line and refunds due; admin payouts and owner payouts notes; owner dashboard note; billing page "Plan bills paid", Waived vs Cancelled, mode under paid bills; dev banner names Razorpay test mode | `app/admin/page.tsx`, `app/admin/payouts`, `app/admin/billing`, `app/owner/payouts`, owner dashboard, `app/layout.tsx`, `components/ui.tsx` | `e2e/payments.spec.ts` › simulated payments are shown apart…; `e2e/owner-admin.spec.ts` › admin filters owner bills, waives one… (Waived filter and label); `workspaces.spec.ts` sweep (axe, overflow) | verified @3e553bf for the admin pages; owner payouts and dashboard notes render in the sweep but no test asserts their text (unverified text) |
| LATE-REVIVE | A payment landing after the bed hold expired revives the plan when a bed is free: bed, plan, bill (with its mode) and residency in one savepoint | `payments.ts` `settleLatePayment`, `reviveExpiredPlan`; `subscriptions.ts` `activateIfPending(…, 'expired')` | `late-payments.test.ts` › revives the plan when a bed is still free…, › deliveries of the same late payment arriving together… | verified @fd7f6e5 |
| LATE-REFUND | Otherwise a durable refund-due record (order, payment, amount, bill, reason); the payer is told on `/pay`; an admin marks it refunded (audited); owner bills waived or dropped before the payment arrived, and second payments, too | table `payment_exceptions`; `services/refunds.ts`; `routes/admin.ts` `/admin/payment-exceptions`; `app/pay/[invoiceId]`, `app/admin/billing` (Payments to refund) | `late-payments.test.ts` › when the bed went meanwhile…, › a payer who started another plan…, › a plan the payer cancelled…, › a second payment…, › owner bills…; `e2e/payments.spec.ts` › a payment that lands after its bill closed is refunded… | verified (API @fd7f6e5, web @3e553bf) |
| LATE-ONCE | Webhooks stay 200 and idempotent: one row per payment id, concurrent deliveries settle once, unknown orders acknowledged | unique `razorpay_payment_id`; bill row `FOR UPDATE` | `late-payments.test.ts` (repeated and concurrent deliveries), › an order nobody knows is acknowledged… | verified @fd7f6e5 |
| PAY-TWO-TABS | Two tabs opening checkout pay the one order the bill points at (it was overwritten, so one tab paid an order no bill pointed at) | `payments.ts` `orderFor` (conditional on no order yet) | `late-payments.test.ts` › two tabs opening checkout… | verified @fd7f6e5 |
| PAY-MOBILE | App: Refunds tab with mark refunded, Waived/Cancelled owner bills, not-counted notes on payouts, refunds due on the admin home | `apps/mobile/app/admin/billing.tsx`, `admin/payouts.tsx`, `owner/payouts.tsx`, `admin/index.tsx` | typecheck only | unverified: no mobile runtime test reaches these screens |
| PAY-REFUND-DAYS | The payer is promised a refund within 7 days | `REFUND_WITHIN_DAYS` in `packages/shared/src/pricing.ts`; `refundMessage` | `packages/shared/test/format.test.ts` | open question: not in the specs; confirm the number (`00-completion-map.md`) |

## Production settings check and separate upload signing secret

| ID | Requirement | Implementation | Test / evidence | Status |
|---|---|---|---|---|
| CFG-PROD | Production refuses to start on unsafe settings (missing, short or dev secrets; non-https public links; half-set key pairs; real Razorpay without a webhook secret; invalid admin phones), listing every problem | `productionConfigProblems`, `assertProductionConfig` in `apps/api/src/lib/config-check.ts`; called first in `src/index.ts` | `test/config-check.test.ts` (10); runtime: `NODE_ENV=production bun run src/index.ts` with no settings exits 1 listing 6 problems, with valid settings starts and `/` answers | verified (this session) |
| CFG-SIGN | Upload receipts and private photo links use `UPLOAD_SIGNING_SECRET`, independent of `OTP_PEPPER` | `env.uploadSigningSecret`; `receiptKey`, `linkKey` in `lib/uploads.ts` | `uploads.test.ts` › receipts are signed with their own secret (fails with the old shared secret, checked by reverting) | verified (this session) |
| CFG-HEALTH | Health reports OTP as `off` in production without SMS, so the website shows no "OTP is 123456" banner to real users | `routes/public.ts` uses `otpMode()`; `Health.msg91` gains `off` | `routes.test.ts` (dev still `stub`); full API suite 162/162 | verified (this session) |

## Deployment and backups (M12, M13)

| ID | Requirement | Implementation | Test / evidence | Status |
|---|---|---|---|---|
| DEP-IMAGES | API and website build as production images from a clean context | `deploy/api.Dockerfile` (Bun 1.4.4, isolated install, non-root, health check), `deploy/web.Dockerfile` (Next standalone on Node 22, CSP origin as a build argument), `.dockerignore`, `NEXT_OUTPUT=standalone` in `next.config.ts` | `docker build` of both; API image without settings exits listing 6 problems | verified 2026-11-02 |
| DEP-STACK | One command brings up database → migrations → API → website (→ Caddy HTTPS) in order, each health-checked | `deploy/compose.prod.yml`, `deploy/Caddyfile`, `deploy/.env.prod.example` | Local demo stack: migrate exit 0, all services healthy; browser smoke against the containers 10/10 (pages, 12 photos under the CSP, demo sign-in with httpOnly cookie, no console errors) | verified 2026-11-02; real TLS **unverified** (needs public DNS) |
| DEP-BACKUP | Nightly backup of database and photos, checked, pruned | `deploy/backup.sh` | Produced `db.dump` + `uploads.tgz` + `SHA256SUMS`; dump listed by `pg_restore` | verified 2026-11-02; off-site copy **unverified** (needs a destination) |
| DEP-RESTORE | Restore drill that changes nothing; real restore with confirmation | `deploy/restore.sh` (`--check`, checksum gate, confirmation) | Drill loaded into a scratch DB; corrupted backup, non-backup folder and unconfirmed restore refused with data untouched; after deleting all reviews and a photo, restore brought them back and the smoke test passed | verified 2026-11-02 |
| DEP-ADMIN | First admin on a server without SMS | `src/scripts/grant-admin.ts` via `docker compose exec api` | Ran in the container: granted; an invalid phone printed usage | verified 2026-11-02 |

## Seeker persona audit (branch `persona-seeker`)

Audit checklist with evidence per screen and action: [`docs/product/audit-seeker.md`](../docs/product/audit-seeker.md).
Edge cases closed: S1–S3, S5–S8 and T2 from `docs/product/edge-cases.md` (S4 belongs to the owner agent).
Migration: `0009_visit_one_open` (partial unique index; closes duplicate waiting requests first). Regenerated as 0009 after `0008_payment_mode` landed.

Gates run at `b3a55c0` (after merging the integration branch at `9e4a084`) on disposable databases `hostels_test_s` and
`hostels_e2e_s` (e2e on ports 4105/3105):
- `bun run typecheck` (4/4 exit 0) and `bunx biome lint .` (clean).
- Shared tests 38 pass; web unit tests 11 pass; mobile tests 45 pass; API tests 173 pass (162 on the integration branch).
- `e2e:fresh`: 60/60 (9 new in `seeker-journeys.spec.ts`).
- `npx expo export --platform android`: exit 0 (Hermes bundle).
- Mutation checks: each fix below was reverted on its own and its test failed, then restored (API: 8 reverts; web e2e:
  10 reverts in two builds; web unit: 4; shared: 1).

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| SEEK-SUGGEST | Suggestions while typing: areas (word start) then live hostel names; debounced, keyboard combobox; plain form without JS; also on Explore | `search.ts` `suggest`; `GET /suggest`; `suggestSchema`, `hostels.suggest`; web `SearchSuggest`, `app/api/suggest/route.ts`; app `lib/suggest.ts`, Explore | API `seeker.test.ts` › suggestions while typing (2); e2e `seeker-journeys.spec.ts` › S1; mobile `seeker.test.ts` › explore suggestions | verified @6d15344 (API), @084f0e0 (web); app screen unverified on a device |
| SEEK-NOJS | Search and area pages complete without JavaScript (route `loading.tsx` streamed results behind a JS-only Suspense swap) | removed `hostels/(list)/loading.tsx`, `hostels-in/[area]/loading.tsx`; `SearchButton` pending text | e2e › S1 (no-JS results; failed with the loading file restored) | verified @084f0e0 |
| SEEK-T2 | Rating sort and "recommended" use a shrunk average (prior weight 5); "4★ and up" needs 3 reviews; pages show the true average, "New" below 3 reviews | `search.ts`; `RATING_PRIOR_WEIGHT`, `RATING_MIN_REVIEWS`, `ratingView` in `packages/shared/src/seeker.ts`; web `Rating.tsx`, hostel page, JSON-LD; app `Rating.tsx` | API › a single 5★ review does not outrank many good ones (mutation-checked twice: raw order, filter); e2e › S3 (JSON-LD) | verified @6d15344, @084f0e0 |
| SEEK-S5 | Stable order (`id` last in every sort); real total past the last page, link to it | `search.ts`; `SearchResults.tsx` | API › equal rows keep one order…, › a page past the end…; e2e › S5 | verified @6d15344, @084f0e0 |
| SEEK-S6 | `%`, `_`, quotes, emoji matched literally; text over 80 characters cut on the web, refused plainly by the API | `escapeLike`; `searchSchema.q`; web `lib/search.ts` | API › wildcards, quotes and emoji…; e2e › S6; web unit › search params | verified @6d15344, @084f0e0 |
| SEEK-S1 | One waiting visit request per person per hostel, even when sent twice at once | `visit_requests_one_open` (migration 0009); `visits.ts` maps the violation | API › a form sent twice at once (6 parallel; 6 rows without the index) | verified @6d15344 |
| SEEK-S2 | Owners can't request a visit at their own hostel; the page shows their inbox link | `visits.ts`; hostel page | API › an owner cannot…; e2e › S4 | verified @6d15344, @084f0e0 |
| SEEK-S3 | Visit dates today to 90 days ahead, in the schema and the service | `VISIT_MAX_DAYS_AHEAD`, `visitDateProblem`, `visitRequestSchemaOn(clock)` | API › dates run from today to 90 days ahead; shared › visit dates | verified @6d15344 |
| SEEK-TRUST | "Verified partner" lists what the in-person check covered (from the inspection record, never the notes); the hidden issue record says why | `listings.ts` `partnerCheckFor` (`HostelDetail.partnerCheck`); `HostelTrust.tsx`; `TRANSPARENCY_HIDDEN_NOTE`; app hostel screen | API › verified partner explainer; e2e › S3 | verified @084f0e0; app screen unverified on a device |
| SEEK-NORESULTS | No results offers each relaxed filter with its count (and every area on area pages); app too | `SearchResults.tsx` `NoResults`; app `relaxations` | e2e › S2; mobile unit › no results | verified @084f0e0 |
| SEEK-S4-HOLD | A held bed or running plan shows pay / release / move instead of "already subscribed"; first bill summary; visible focus on choice cards | `subscribe/[slug]/page.tsx`, `FirstBill.tsx`, `releaseHoldAction`; app subscribe | e2e › S4 + S8 | verified @084f0e0; app unverified on a device |
| SEEK-S8 | A paid bill never offers a second payment (back, reload, reopen); a cancelled bill says so honestly | `pay/[invoiceId]/page.tsx` | e2e › S4 + S8, › S8 (edge) | verified @084f0e0 |
| SEEK-S7 | An ended session reaches login with a notice and returns to the same step | `requireUser` `expired=1`; login notice | e2e › S7 | verified @084f0e0 |
| SEEK-ERRORS | Form errors as "Field: problem"; unreachable API as a connection message (login no longer crashes) | `lib/errors.ts`, `run()`, login actions | web unit › form errors (2) | verified @084f0e0 |
| SEEK-VISITS | Visit next step (including a passed date); withdraw on the app | `visitNextStep`; `/account`; app Profile | shared › visit dates; e2e › S4 | verified @084f0e0; app unverified on a device |
| SEEK-PATHS | Shared client encodes slugs and ids as one path segment | `client.ts` `seg` | shared › client paths | verified @6d15344 |
| SEEK-MOBILE-A11Y | Field labels for screen readers; 46 px chip touch area; muted and amber text at AA | `components/ui.tsx`, `lib/theme.ts` | typecheck; `expo export --platform android` | unverified: no device screen reader run |

## Resident persona (R1–R5): audit, fixes and journeys

Branch `persona-resident`. Commits: `7c3a1b5` (API and shared), `80260c1` (website and app), `dbccfaf` (docs), merges
of `claude/eager-hawking-4exijr` at `f8bdfa8` (`531c7cf`), `9e4a084` (`515d156`) and `f03cb85` (`010bd11`; the seeker's
`0009_visit_one_open` landed first, so the resident migration is `0010_resident_fixes`), and the commit that records
these results. Screen-by-screen checklist with evidence: `docs/product/audit-resident.md`.

Decisions made here (reversible, no money or commercial terms):
- **T1.** The 14-day review clock of an owner-added stay starts on the later of the start date the owner typed and the
  IST day the owner added the person. The review still shows the stay as claimed; the refusal names the day.
- **I3.** A change the platform makes has no author (`issue_updates.author_id` null), shown as "Automatic"; no stand-in user.
- **I5.** The reporter keeps read-only access to their own issue after moving out (`GET /me/issues`, past-stay Issues
  tab). Everyone else outside the hostel gets 404 for issue and post ids (was 403, which confirmed they exist).
- **I6.** No me-too on a closed issue (plain message: report it again).
- **I9.** When the plan lapses the board is hidden from residents with the reason: paused with nothing deleted, or never
  turned on. Never the owner's billing. Data comes back with the plan.
- **I10.** Resident text is counted in code points (an emoji is one character on every engine); invisible-only text is refused.
- **M4.** A skip no bill will carry (cancelled plan, after the last bill's credit window) stores credit 0; the menu
  returns `noCreditFrom` and the screens say "No credit — your plan ends before the next bill". Skips stored before a
  cancel keep their amount (no bill reads them) and are shown as 0.
- **M13.** On the move date, a move into a hostel that is delisted, no longer verified or paused is cancelled with a
  reason the tenant can read (never the owner's unpaid bill): the bed held there is released, unpaid bills go back
  to the current room, and My plan shows "cancelled — <reason>" for 30 days.
- **Names.** Names shown to other people never show a phone number typed as a name; initials keep whole characters;
  the neighbour list shows first name and last initial (the screen already said "first name").
- **Browser-test time.** `e2e:fresh` starts `apps/api/src/e2e-server.ts`: the same app plus `PUT /__e2e/clock` to run the
  clock ahead (used for "review 14 days later"). The production entry `src/index.ts` has no such route, and the e2e
  entry refuses to start with `NODE_ENV=production`.

Gates run at `010bd11` on disposable databases `hostels_test_r` and `hostels_e2e_r` (recreated after the migration
renumbering; e2e on ports 4106/3106), after merging `claude/eager-hawking-4exijr` at `f03cb85`:
- `bun run typecheck` (4/4 exit 0) and `bunx biome lint .` (clean).
- Shared tests 46 pass (38 on the merged base + 8 new); web unit tests 11 pass (none new); mobile tests 50 pass
  (45 on the merged base + 5 new); API tests 206 pass (173 on the merged base + 33 new).
- `e2e:fresh`: 69/69 (60 on the merged base + 9 new: `resident-journey.spec.ts` 5, `resident-daily.spec.ts` 4).
- `npx expo export --platform android`: exit 0 (Hermes bundle, 3.2 MB).
- The same gates also passed at the earlier merges: `531c7cf` (API 195/195, `e2e:fresh` 60/60, Android export exit 0)
  and `515d156` (API 195/195, `e2e:fresh` 60/60, Android export exit 0).
- Mutation checks, each reverted on its own, its test run, then restored (re-run after the `f8bdfa8` merge, same
  results): T1 review clock (2 tests fail), T9 invite answer unconditional (1), T9 move-out unconditional (1), review dates from the
  database clock (1), I2 status change unconditional (1), I2 `from` ignored (1), I3 no timeline row (1), I5 reporter
  loses access (2), 403 instead of 404 for outsiders (1), I6 me-too on closed (1), I9 owner-billing message (2), I10
  UTF-16 length (1), I10 invisible-only text (1), M4 full credit (2), M13 move completes anyway (3), T11 phone shown as
  a name (1), `dateLabel` UTC date (1), T3 not detected (1), app reopen after 7 days (1), app review form from
  defaults (1), app community tabs for past stays (1).

| ID | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| RES-T1 | Owner-added stays count toward a review from the day the hostel added the person | `residents.ts` `reviewClockStart`, `reviewEligibility`; `addResident` dates the invite from `clock` | `resident-trust.test.ts` › T1 (3); `e2e/resident-journey.spec.ts` 1, 4 | verified @010bd11 |
| RES-T9 | Answering an invite or moving out twice at once: one wins, the rest get 409 | `residents.ts` `respondToInvite`, `moveOut` (conditional `UPDATE … WHERE status`) | `resident-trust.test.ts` › T9 (3); `resident-journey.spec.ts` 1 (re-accepting a declined invite is 409) | verified @010bd11 |
| RES-I2 | One transition per status change; no duplicate timeline rows; buttons disabled while pending | `issues.ts` `updateIssue` (`from`, repeat refused, conditional update in the timeline transaction); `issueUpdateSchema.from`; web `updateIssueAction`; app `issue/[id].tsx` (ref guard) | `resident-issues.test.ts` › I2 (3); `resident-journey.spec.ts` 3 (double click → one "Closed") | verified @010bd11; app guard: typecheck only (no device) |
| RES-I3 | The timeline says when an issue closed on its own | `issues.ts` `autoCloseResolvedIssues`; migration `0010_resident_fixes` | `resident-issues.test.ts` › the timeline says the issue closed automatically, once | verified @010bd11 |
| RES-I5 | A reporter who moved out still reads their issue, read-only; others get 404 | `issues.ts` `loadIssue`, `myIssues`; `GET /me/issues`; web past-stay Issues tab and banner; app past-stay tabs | `resident-issues.test.ts` › I5 (2); `resident-journey.spec.ts` 5 | verified @010bd11 |
| RES-I6 | No me-too on a closed issue; own refused; twice counts once | `issues.ts` `toggleUpvote` | `resident-issues.test.ts` › I6 | verified @010bd11 |
| RES-I7 | Other residents never learn who reported | `issues.ts` `toIssue`, `issueDetail` | `resident-issues.test.ts` › I7 | verified @010bd11 |
| RES-I9 | Lapsed board: hidden with the residents' reason, data kept | `community.ts` `requireBoard`, `requirePostBoard`; web and app show the API's reason | `resident-life.test.ts` › I9 (2) | verified @010bd11 (the screens' rendering of it: code review only; the seed has no lapsed board with residents) |
| RES-I10 | Text limits in characters as people count them; blank and invisible-only refused | `resident.ts` `textLength`, `hasVisibleText`; `schemas.ts` `residentText` | `resident-life.test.ts` › I10; shared `resident.test.ts` › text lengths; app `stay.test.ts` › text limits | verified @010bd11 |
| RES-M4 | Skips no bill will carry earn 0 and the screens say why | `food.ts` `noCreditFrom`, `skipCredit`; `MyMenu.noCreditFrom`; web `/account`, app My Stay | `resident-life.test.ts` › M4 (2); `resident-daily.spec.ts` 3; app `stay.test.ts` › meal skips | verified @010bd11 |
| RES-M13 | A due move into a hostel that stopped taking residents is cancelled with a reason; bed and bills go back | `moves.ts` `completeDueMoves`, `closedReason`; `subscriptions.ts` `mySubscription` (`scheduledMove`, `cancelledMove`); `jobs.ts` `cancelledMoves`; migration `0010_resident_fixes` | `resident-life.test.ts` › M13 (3 + control) | verified @010bd11 (web and app notice: code review only, no browser action can un-verify a partner) |
| RES-NAMES | Names never show a phone; whole-character initials; directory first name + initial | `resident.ts` `firstNameAndInitial`, `publicFirstName`; `residents.ts`, `community.ts`, `issues.ts` | `resident-trust.test.ts` › T11; shared `resident.test.ts` › names; `resident-journey.spec.ts` 2 | verified @010bd11 |
| RES-VERIFY | T3, T4, T7, I4, M5, M6, M7 behave as the catalogue says | as listed in `edge-cases.md` | `resident-trust.test.ts` › T3, T4, T7; `resident-issues.test.ts` › I4; `resident-life.test.ts` › M5, M6, M7; shared `resident.test.ts`; `resident-journey.spec.ts` 4 (T3 label) | verified @010bd11 |
| RES-IST | Instants show their IST date; skip cut-offs show in IST; review, invite and move dates come from `clock` | `format.ts` `dateLabel`; `resident.ts` `istTime`, `skipCutoffText`; `upsertReview`, `addResident`, `scheduleMove` | shared `resident.test.ts` › IST; `resident-trust.test.ts` › T3 (created date); `resident-daily.spec.ts` 1 | verified @010bd11 |
| RES-S7-S8 | Resident side: session ends mid-flow → login → same page; paid bill shows paid, no second pay button | no change needed (`requireUser` after a 401) | `resident-daily.spec.ts` 3, 4 | verified @010bd11 |
| RES-WEB | Resident screens: every state, axe WCAG 2.2 AA (no serious/critical), 360–1440 without overflow, labelled controls | `app/stay/*`, `app/issues/[id]`, `app/account/*` (resident parts), `components/Community.tsx`, `components/Reviews.tsx` | `resident-journey.spec.ts` (5), `resident-daily.spec.ts` (4), `workspaces.spec.ts` › resident workspace | verified @010bd11 |
| RES-MOBILE | App parity for the resident screens | `app/(tabs)/stay.tsx`, `app/home/[hostelId].tsx`, `app/issue/[id].tsx`, `app/move.tsx`, `components/Community.tsx`, `lib/stay.ts` | `apps/mobile/test/stay.test.ts` (screen logic); typecheck; `expo export --platform android` | unverified: no device or emulator (screen logic verified) |
| RES-E2E-CLOCK | Browser tests can run the API clock ahead; production can't | `apps/api/src/e2e-server.ts`, `lib/clock.ts` `setClockOffset`; `playwright.config.ts` | `e2e-server.test.ts`; `resident-journey.spec.ts` 4 | verified @010bd11 |

## Owner persona audit (branch `persona-owner`)

Branch `persona-owner` from `claude/eager-hawking-4exijr`; audit and screen checklist in `docs/product/audit-owner.md`.
Commits: `27f7729` (API, shared, migration), `c33b431` (web), `ca3da9d` + `d188e00` (app, shared tests), `dc158e9`,
`f1ce8f7`, `80585aa` (e2e), `7d1e2c7` (docs), `49effd3` (phone-width overflow), merges `efb8ca3`, `7c05ed9`, `988d9e4`,
`592bdf2` (resident work: issues now live in `services/issues.ts`, where the needs-response rule is applied). One migration: **`0011_owner_fixes`** (after the
seeker's `0009_visit_one_open` and the resident's `0010_resident_fixes`; regenerated after merging).

Decisions (reversible; each is in the audit):
- A move-out date ahead keeps the stay active, with access, until that day; a job ends it then (T10).
- Owners may edit their review reply; the card shows "edited" with the date (O2). Replying needs Pro, as the spec's
  plan table says; existing replies stay public on any plan. Answering issues stays open on every plan.
- Upgrade credit = the paid old bill's amount × unused days ÷ period days, rounded, capped at the new bill; only paid
  bills count (waived and unpaid earn nothing); an unpaid month is voided and re-billed for the days used with its
  original due date, so an overdue pause stands; the first bill of the new plan is created at once (M8).
- One free month per hostel: inside it, a paid plan bills from its end, whatever is switched (M9).
- A paused Partner keeps the menu, kitchen headcount and subscriber list, since its subscriptions continue (M10).
- The T8 unique index covers owner-added stays only: a subscription stay is created while a payment is applied, which
  must never fail on it; adding a phone that has any open stay is still refused.

Gates: see the table's last row.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| OWN-I1 | "Needs response" from one rule: an owner comment or status move answers; a reopen asks again from the reopen; Issues tab badge | `@hostels/shared` `issueNeedsResponse`, `awaitingReplySince`; `services/issue-response.ts` `responseStates`, `ownerIssueSummary`; `issues.ts` `toIssue`, `decorate`; `insights.ts`; `GET /owner/issues/summary`; web `OwnerTabs`, owner home; app hostel screen, home | API `owner-replies.test.ts` › needs response (3); shared `owner.test.ts` (3); e2e `owner-journeys.spec.ts` › I1 | verified @988d9e4; revert-checked (list and insights separately); app badge unverified on a device |
| OWN-O1 | Reply returns the replied review; owner list paged, unreplied first | `residents.ts` `replyToReview`, `reviewView`, `ownerReviews`; `GET …/reviews?page` | API › older than the newest 20 | verified @988d9e4; revert-checked |
| OWN-O2 | One reply per double tap; editable reply shown as edited | `replyToReview` (conditional), `editReviewReply`, `PUT /owner/reviews/:id/reply`, `reviews.owner_reply_edited_at`; web reviews page, `Reviews.tsx`; app reviews | API › double tap, edit, Pro gate; e2e › reply edit; `personas.spec.ts` 5 | verified @988d9e4; revert-checked (race, Pro gate) |
| OWN-O4 | A live or in-review listing keeps a photo | `listings.ts` `deletePhoto` (row lock); web listing page; app `canRemovePhoto` | API › listing photos (2) | verified @988d9e4; revert-checked |
| OWN-O5 | Headcount filtered in SQL by hostel, moves included | `food.ts` `headcount` | API › kitchen headcount | verified @988d9e4; revert-checked |
| OWN-O6 | A next step for every owner state | `@hostels/shared` `ownerNextStep`; web `app/owner/page.tsx`; app `owner/index.tsx` | shared › next step (4); e2e › O2 and O6 | verified @988d9e4 (web); paused state: rule and API only |
| OWN-O8 | Pay and waive at the same moment: one outcome | `payments.ts`, `plans.ts` `voidOwnerInvoice` (unchanged) | API › paying at the moment an admin waives | verified @988d9e4 |
| OWN-S4 | Visit inbox one way, conditional | `visits.ts` `setVisitStatus`, `VISIT_NEXT`; web visits page; app visits | API › visit inbox (3); e2e › S4 | verified @988d9e4; revert-checked (2) |
| OWN-T8 | One invite per phone under concurrency | index `residencies_one_open_owner_stay` (0011), `addResident` | API › two "add resident" taps | verified @988d9e4; revert-checked (index dropped) |
| OWN-T10 | Move-out dates ahead keep access; job ends them | `endResident` (conditional), `endDueResidencies` in `runJobs`; `residencyLabel`; roster returns past stays | API › move-out ahead / today; e2e › O4 and T10 | verified @988d9e4; revert-checked |
| OWN-M8 | Upgrade credits, used-days bill, early-paid month | `plans.ts` `switchPlan`; `owner_invoices.credit_amount`, `note`, index `owner_invoices_plan_tier_period` (0011); shared `splitPeriod`, `prorate`; plan pages | API › upgrading never charges twice (7); shared (2); e2e › M8 | verified @988d9e4; revert-checked |
| OWN-M9 | One free month per hostel | `switchPlan` start date; `getPlan`/`adminOwnerPlans` `inTrial` | API › one free month per hostel (2) | verified @988d9e4; revert-checked (both) |
| OWN-DOWN | A downgrade after paying next month early waits for it; an unpaid next-month bill is dropped (back if called off) | `plans.ts` `changePlan` | API › downgrades (2) | verified @988d9e4; revert-checked |
| OWN-M10 | Pause at day 16, restore on payment; paused Partner keeps subscriber tools | `refreshSuspensions` (unchanged), `access.ts` `requirePlanTier`, `food.ts` `saveMenu`; web and app menu, kitchen; insights `planBill` | API › the 15-day pause (2) | verified @988d9e4; revert-checked (menu) |
| OWN-MONEY | What the owner owes us on every plan, with the pause date; money net of fee, real money only | `insights.ts` `planBill`; web dashboard `PlanBill`; app `dashboard.tsx` (new) | API › 15-day pause (planBill); e2e sweep of the dashboard | verified @988d9e4 (web); app unverified on a device |
| OWN-O1-PAGE | `/for-owners` and the plan page: features and prices from shared, billing rules, Verified-partner checklist | `@hostels/shared` `OWNER_PLAN_FEATURES`, `planPriceLine`, `OWNER_BILLING_RULES`, `PARTNER_REQUIREMENTS`; `app/for-owners/page.tsx`, plan pages | shared › owner copy; e2e › O1, `owners.spec.ts` | verified @988d9e4 |
| OWN-O7 | Brand kit names: wrap at spaces, Devanagari fonts and lang, held to the print, UTF-8 download names | `apps/web/lib/brand-kit.ts` `layoutName`, `emWidth`, `brandFileName` | web unit `brand-kit.test.ts` (7); e2e › O7 | verified @988d9e4; revert-checked (6 of 7 fail on the old file); print rendering unverified |
| OWN-RENT | The rent tracker's "still unpaid" is rupees (closes P6-RENT's gap) | `app/owner/hostels/[id]/rent/page.tsx` (unchanged) | e2e › O4 and T10 (amount asserted) | verified @988d9e4 |
| OWN-UI | Owner screens: states, labels, targets, contrast, overflow | web owner pages; app owner screens | e2e `workspaces.spec.ts` (owner sweep), `owner-journeys.spec.ts` (axe on 8 pages) | verified @49effd3 (web); app: typecheck and Android export only |
| OWN-OVERFLOW | Screen-reader text inside a horizontal scroller no longer widens the page (plan page with a due bill: 286 px at 360; a Free hostel's tab bar: 698 px) | `components/ui.tsx` `Table`, `OwnerTabs` (`relative` scrollers); plan page Pay link `aria-label` | `workspaces.spec.ts` owner sweep (failed before); `owner-journeys.spec.ts` › O2 and O6, › M8 (360/390 px) | verified @49effd3; revert-checked (tab bar) |
| OWN-ISSUE-FROM | The app's owner issue buttons send the status they showed (`from`), like the web form | `apps/mobile/app/owner/issue/[id].tsx` | typecheck | unverified: no device run |
| OWN-GATES | Final gates on the merged branch (base `2f2a17f`) | — | typecheck 4/4; lint clean (319 files); shared 59 (46 + 13); web unit 18 (11 + 7); mobile 51 (50 + 1); API 237 (206 + 31) at `592bdf2`; `e2e:fresh` 78/78 (69 + 9) at `49effd3`; `npx expo export --platform android` exit 0 | verified; databases `hostels_test_o`, `hostels_e2e_o` (recreated after the migration renumbering) |

## Admin/ops work landed, and the cancelled-move paid-bill fix

Branch `persona-admin` (admin/ops work, migration `0012_admin_oversight`) merged with `dev` (clean merge), then:
- **E2E-RATE**: `e2e/rate-limits.spec.ts` matched two `role=alert` elements (Next.js's empty route announcer); now
  picks the message by its text. Test-only change.
- **M14 (CSP nonces)**: the WIP commit's middleware verified: `e2e/csp.spec.ts` 4/4, and the full e2e suite passes
  with the stricter policy (Razorpay Checkout's script allowed).
- **MOVE-PAID**: a move cancelled (by the job, because the destination closed, or by the resident) after a bill for a
  period from the move date on was already paid at the destination's rent. The bill is moved back to the origin hostel
  with its rent cut to the origin room's rent (so payouts count only what the origin earned), and the rent paid above
  it is a `refund_due` row with reason `move_cancelled` (partial amount: `recordPaymentException(…, amount)`). A cheaper
  destination is never charged extra: the bill keeps what was paid. Waived bills are moved back with no refund.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| MOVE-PAID | Paid bills of a cancelled move: back to the origin, extra rent owed back once, never charged extra | `moves.ts` `settlePaidBillsOfCancelledMove` (in `cancelMove` and `completeDueMoves`); `refunds.ts` `recordPaymentException` partial `amount`; shared `move_cancelled` reason, `REFUND_REASON_*`, `refundMessage`; migration `0013_move_cancelled_refund` | API `cancelled-moves.test.ts` (overpaid + job rerun + payout attribution; underpaid; resident cancel) | verified; revert-checked (3/3 fail without the call) |
| E2E-RATE | Rate-limit e2e picks the sign-up message, not the route announcer | `e2e/rate-limits.spec.ts` | the spec itself | verified |
| ADMIN-GATES | Gates on `persona-admin` + `dev` merged | — | typecheck 4/4; lint clean (343 files); shared 62; web unit 20; mobile 51; API 269 (266 + 3); `e2e:fresh` 83/83 (82 in the full run + the fixed rate-limit spec re-run with csp); `npx expo export --platform android` exit 0 | verified 2026-11-13 |

Not done here: `docs/product/audit-admin.md` (the admin agent's checklist was never written); the "Recently changed"
screens are covered by typecheck and API tests only, the app screen is unverified on a device.

## Product gap 1a: change food plan or diet from the next bill

Spec: `docs/superpowers/specs/2026-11-13-food-plan-change.md` (approved by the owner 2026-11-13). Migration
`0014_food_plan_changes`.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| FOOD-CHANGE | Change food plan/diet from the first unpaid period; unpaid bills from then re-made; paid ones kept; job applies it on its day | `services/food-plan.ts` `scheduleFoodChange`, `cancelFoodChange`, `applyDueFoodChanges`; `food-plan-state.ts` `planOn`; `billing.ts` `createInvoiceForPeriod`; `subscriptions.ts` `mySubscription`; `subscription-end.ts` `cancelSubscription`; `routes/tenant.ts` | API `food-plan-change.test.ts` (7) | verified; revert-checked (billing: 3 fail; headcount: 1 fails) |
| FOOD-CHANGE-DATES | Menu, skips and kitchen headcount use the plan in force on each date; dropped meals' skips removed | `food.ts` `myMenu`, `checkSkippable`, `headcount` | API › skips and the kitchen follow the plan in force | verified; revert-checked (headcount) |
| FOOD-CHANGE-RULES | Same plan refused (diet ignored without food); food only where served (incl. a move's hostel); a move to a no-food hostel refused while a food change waits; plan ending drops it | `food-plan.ts`, `moves.ts` `scheduleMove` | API › cancelled or replaced; › no food; › a plan that ends | verified |
| FOOD-CHANGE-WEB | `/account/food`; notice with "Keep my current plan" on `/account`; errors in plain words | `app/account/food/page.tsx`, `app/account/actions.ts`, `app/account/page.tsx` | e2e `resident-daily.spec.ts` › 2b (axe on both pages; plan picked by keyboard) | verified |
| FOOD-CHANGE-GATES | Gates | — | typecheck 4/4; lint clean (350 files); shared 62; web unit 20; mobile 53 (51 + 2); API 279 (272 + 7); `e2e:fresh` 84/84 (83 + 1); `expo export --platform android` exit 0 | verified 2026-11-13 |
| FOOD-CHANGE-APP | Same in the app: screen, notice and cancel on My Stay | `apps/mobile/app/food-plan.tsx`, `lib/foodPlan.ts`, `(tabs)/stay.tsx` | `apps/mobile/test/stay.test.ts` › food plan change (2); typecheck | screen logic verified; screen unverified on a device |

## Product gap 1b: in-app signals for residents

Spec: `docs/superpowers/specs/2026-11-13-resident-signals.md` (approved by the owner 2026-11-13). Migration `0015_issue_reads`.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| SIGNALS-API | Updates by others on issues I reported are unread until I open (or write on) the issue; only the reporter; automatic closes count | `services/issue-reads.ts` `unreadCounts`, `markSeen`, `mySignals`; `issues.ts` `decorate`, `issueDetail` (`isNew`); `GET /me/signals` | API `resident-signals.test.ts` (4) | verified; revert-checked (without marking read: fails) |
| SIGNALS-WEB | Menu badge on "My hostel" (words for screen readers), per-hostel link to my issues, "N new updates" in lists, "New" in the timeline | `components/NavLinks.tsx`, `SiteHeader.tsx`, `app/layout.tsx`, `app/stay/page.tsx`, `components/Community.tsx`, `app/issues/[id]/page.tsx` | e2e `resident-journey.spec.ts` › 3 (badge, link, list, New, cleared after; axe) | verified; menu clears on the next page (spec, known limit) |
| SIGNALS-GATES | Gates | — | typecheck 4/4; lint clean (353 files); shared 62; web unit 20; mobile 55 (53 + 2); API 283 (279 + 4); `e2e:fresh` 84/84; `expo export --platform android` exit 0 | verified 2026-11-13 |
| SIGNALS-APP | My Stay tab badge (refreshed on start, return to app, each minute), per-stay buttons, list and timeline badges | `apps/mobile/app/(tabs)/_layout.tsx`, `(tabs)/stay.tsx`, `components/Community.tsx`, `app/issue/[id].tsx`, `lib/signals.ts` | `apps/mobile/test/stay.test.ts` › in-app signals (2); typecheck | logic verified; screens unverified on a device |

## Product gap 1c: account deletion and data export (DPDP Act 2023)

Spec: `docs/superpowers/specs/2026-11-13-account-deletion-and-export.md` (approved by the owner 2026-11-13; three open
questions recorded there with safe defaults). Migration `0016_account_deletion`.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| DATA-EXPORT | A copy of everything we hold about me, without secrets or payment references | `services/privacy.ts` `exportMyData`; `GET /me/export` | API `account-deletion.test.ts` › a copy of my data | verified |
| DATA-DELETE-GUARD | Not while a plan runs, a bill is due, a refund is owed, or for owners/admins/demo; told why | `privacy.ts` `blocker`, `deletionStatus`; `GET /me/deletion` | API › not while a plan runs; › owners, admins | verified |
| DATA-DELETE | Name/phone/email/password erased; signed out everywhere; board content and visits deleted; photos deleted; stays ended and nameless; reviews and issues kept without a name; bills kept; same number can sign up again | `privacy.ts` `deleteMyAccount`; `lib/storage.ts` `remove`; `users.deleted_at` | API › afterwards my name and board posts are gone…; › password; › open hostel stay ends | verified; revert-checked (stays and posts: 2 fail; ending stays: 1 fails) |
| DATA-WEB | "Your data" on `/account`; JSON download; delete page with what happens, reason when blocked, DELETE + password; signed-out confirmation page | `app/account/page.tsx`, `export/route.ts`, `delete/page.tsx`, `deleted/page.tsx`, `actions.ts` `deleteAccountAction` | e2e `account-data.spec.ts` (download, delete, signed out; axe on both pages) | verified |
| DATA-TEAM | Deleting an account also ends hostel team places and erases the name and phone on them and on shared home invites the number got; the export has team places and, for owners, their hostels and money records (2026-12-26) | `privacy.ts` `deleteMyAccount`, `exportMyData` | API `account-deletion.test.ts` › team places and shared home invites; › the export of a manager and of an owner | verified; revert-checked |
| DATA-GATES | Gates | — | typecheck 4/4; lint clean (361 files); shared 62; web unit 20; mobile 56 (55 + 1); API 288 (283 + 5); `e2e:fresh` 85/85 (84 + 1); `expo export --platform android` exit 0 | verified 2026-11-13 |
| DATA-APP | Profile → share the export; delete screen | `apps/mobile/app/(tabs)/profile.tsx`, `app/delete-account.tsx`, `lib/privacy.ts` | `apps/mobile/test/stay.test.ts` › data rights; typecheck | logic verified; screens unverified on a device |

## Admin per-screen review, admin:revoke, paging; paid-early move guard

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| MOVE-PAID-AHEAD | A move date on or before a month already paid at the current room is refused, saying when it can be (owner default (b), 2026-11-13) | `moves.ts` `scheduleMove` | API `cancelled-moves.test.ts` › a move after the next month was paid early | verified; revert-checked |
| MOVE-RENT | A move starts on the first day of a billing month, so every bill is for the room lived in that month; a move to a cheaper room can't be cancelled by the resident once its bill is paid (2026-12-26) | shared `moveDates`; `moves.ts` `scheduleMove`, `cancelMove`; `account/move/page.tsx`, `app/move.tsx` | API `move-rent.test.ts` › a move starts on the first day of a billing month (4); shared `pricing.test.ts` › moveDates | verified; revert-checked; screens by type check and build only |
| MOVE-RACE | Paying the next bill, making it, and scheduling or cancelling a move at the same moment: one consistent outcome | `plan-locks.ts` `lockPlan`; `billing-jobs.ts` `generateUpcomingInvoices` (locks the plan) | API `move-rent.test.ts` › at the same moment (3) | verified; revert-checked |
| FOOD-PAID | Food can't be had without paying (2026-12-26): a change whose first month is paid can't be cancelled or replaced; on its first day it counts before the job has run; skips of meals that aren't coming earn nothing; no food plan at a hostel that serves none, also around a move | `food-plan.ts` `refuseOncePaid`, `applyChange`, `dropSkipsOutside`; `moves.ts` `cancelMove`, `completeDueMoves` | API `food-plan-change.test.ts` (5 new) | verified |
| CANCEL-PAY-RACE | Cancelling and paying a pending plan at the same moment: one outcome, no deadlock | `subscription-end.ts` `cancelSubscription` (locks the plan's unpaid bills first, as payments do) | API `cancel-payment-race.test.ts` (cancel first; payment first) | verified; revert-checked (deadlock, 500) |
| RENT-NOTICE | A rent rise reaches a resident with a plan on the first bill at least 30 days later, and their account says so from the day it is set, for the room of a planned move and for this one if they stay; a cut is on the next bill (2026-12-26; 30 days as in California Civil Code section 827, no Indian rule for hostels found) | `plan-rent.ts` `rentOn`, `rentOutlook`; shared `rentAfterNotice`; `rent_changes` (0036); account and rooms pages, web and app | API `rent-rise-notice.test.ts` (9), shared `pricing.test.ts` › rentAfterNotice (7) | verified; screens by type check and build only |
| UNPAID-PLAN | Not paying has a consequence: no new plan, move or bigger food plan while a bill is overdue; the hostel sees what is overdue; its owner may end a plan with two bills overdue, and paying them before the last day keeps it (2026-12-26; the two months follow the Model Tenancy Act 2021, section 21(2)(b)) | `unpaid-plans.ts` `refuseWhileOverdue`, `endUnpaidPlan`, `keepPlanWhenPaidUp`, `overdueByPlan`; `food.ts` `subscribers`, `endSubscriberForUnpaid`; `subscriptions.end_reason` (0037); kitchen and account pages, web and app | API `unpaid-plans.test.ts` (11) | verified; screens by type check and build only |
| PACKAGES | Known weaknesses in packages from 42 to 6 (2026-12-26): the critical one (cross-spawn on Windows) and every one the API or website ships are gone. Zod 3 to 4, Drizzle 0.36 to 0.45. The 6 left sit in build tools (Expo's glob, minimatch and Zod 3, drizzle-kit's old esbuild) and wait for their makers | shared `zod-messages.ts` (same words in forms), update schemas without defaults; API `db-errors.ts` `loggable` (Drizzle now puts every value of a failed query in its error; the log gets none) | shared `updates.test.ts` (8), API `request-log.test.ts` › a failed query (3); 252,000 random inputs through the old and the new schemas: same answers | verified; phone build not run |
| HOLD-AFTER-30 | A first bill paid after the 30-minute hold but before the job confirms the plan (bed still held); after the job it is void | `billing-jobs.ts` `expirePendingSubscriptions`, `payments.ts` (unchanged); web pay page hold text | API › paying a first bill after the hold; shared › bed hold | verified |
| ADMIN-REVOKE | `admin:revoke` takes admin away (live sessions too); owner if they own a hostel, else tenant; warns when the phone is still in ADMIN_PHONES | `auth.ts` `revokeAdmin`; `src/scripts/revoke-admin.ts`; docs RUN, DEPLOY, security review | API `auth.test.ts` › admin:revoke | verified |
| ADMIN-PAGING | Admin listings, verified partners, subscriptions and moves page through every row, stable order, limits enforced | `routes/admin.ts` `pageQuery`; `subscriptions.ts` `adminSubscriptions`; `moves.ts` `adminMoves`; web `PrevNext`, `pageParam`; listings, partners, billing pages | API `admin-paging.test.ts`; e2e `owner-admin.spec.ts` › admin tables page | verified (web); app shows the first page |
| ADMIN-NAV | Admin menu named, current page marked, "Recently changed" listed; empty Food partners state | `components/AdminNav.tsx`; `app/admin/food/page.tsx` | e2e `workspaces.spec.ts` admin sweep (now with `/admin/changes`) | see gates |
| ADMIN-MODERATION-FORM | Keep keeps, hide hides, show again shows (web form): the choice is a hidden field or the button's own action, never the button's value; unknown refused | `app/admin/actions.ts` `moderateReviewAction`, `keepReviewAction`, `moderateContentAction`, `keepContentAction`; `app/admin/moderation/page.tsx` | e2e `owner-admin.spec.ts` › moderation (keep, hide, show again; public page checked) | verified; it failed before the fix (keep → hidden) |
| ADMIN-KEYBOARD | Partner checklist and moderation completed with the keyboard only | — (native controls) | e2e `personas.spec.ts` › 1; `owner-admin.spec.ts` › moderation keyboard | see gates |
| ADMIN-BATCH-GATES | Gates for this batch | — | typecheck 4/4; lint clean (365 files); shared 63 (+1); web unit 20; mobile 56; API 294 (288 + 6); `e2e:fresh` 87/87 (85 + 2); `expo export --platform android` exit 0 (before the moderation fix; app unchanged since) | verified 2026-11-13 |
| PHONE-LABEL | Deleted accounts read "Deleted account" in staff tables, not a placeholder phone | `@hostels/shared` `phoneLabel`; admin billing, owner roster and rent (web and app) | typecheck | verified by type and read-through |

## Free maps (owner, 2026-11-13: "use Leaflet / free maps, scalable")

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| MAPS-FREE | Website and app use Leaflet with free OpenStreetMap tiles; no Google Maps SDK or key | web `components/Map.tsx`; app `components/LeafletView.tsx`, `HostelMap.tsx`, `owner/PinPicker.tsx`, `lib/leafletMap.ts`; `react-native-maps` removed, `react-native-webview` 14.0.1 (Expo SDK 58's version); `app.config.ts` without the maps plugin | mobile `stay.test.ts` › free maps (2: pinned Leaflet hashes, script-safe names, checked messages); the generated page loaded in Chromium with Leaflet served from the npm copy (hashes match; markers, popup "open", picker tap and `setPin` messages, no errors); `expo export --platform android` exit 0 | verified in Chromium; not run on a device |
| MAPS-GATES | Gates | — | typecheck 4/4; lint clean (369 files); shared 65 (+2); web unit 21 (+1); mobile 58 (+2); API 294; `e2e:fresh` 87/87; `expo export --platform android` exit 0 | verified 2026-11-13 |
| MAPS-SCALE | Tile provider is a setting: URL + credit line (web build, app build, Docker build args); CSP allows the configured host; bad values fall back to OpenStreetMap | `@hostels/shared` `mapTiles`, `tileImageSource`, `DEFAULT_MAP_TILES`, `LEAFLET_CDN`; web `middleware.ts`, `lib/csp.ts`; `deploy/web.Dockerfile`, `compose.prod.yml`, `.env.prod.example`; docs `RUN.md` "Maps" | shared `maps.test.ts` (2); web `csp.test.ts` › map tiles; Docker web image built with a provider URL: its CSP `img-src` named that host | verified |


## Later PRPs (rows filled when each PRP is generated)

| PRP | Area | Status |
|---|---|---|
| 02 | Authorization and invite links | done: see PRP-13, PRP-23 and PRP-24 sections; `trust-boundaries.test.ts` |
| 03 | Bed allocation and dates (lost update M5, transaction call M6) | M5 and M6 verified (Backend fixes above); dates verified in `time.test.ts` and `resident.test.ts` |
| 04 | Payment mode separation (M7), late payments (edge case M1) | done: see the PRP-04 section above (mobile screens unverified) |
| 05 | Workflow completeness against the spec | done: persona audits above, and PRP-14 to PRP-24 |
| 06 | Uploads: private attachments, relative URLs, metadata stripping, photo loading (M8–M10) | M8–M10 verified (Backend fixes above); object storage still open |
| 07 | Responsive and accessible web (M11) | done: axe in 17 browser specs, overflow at five widths |
| 08 | Mobile runtime verification | planned |
| 09 | Zero-cost deployment configuration (M12) | done (see Deployment and backups) |
| 10 | Backup and recovery (M13) | done (see Deployment and backups) |
| 11 | General rate limiting, CSP nonces, review weighting (M4, M14) | done: `rate-limits.test.ts`, `csp.spec.ts`, TRUST-RENT |
| EXT-SMS | Live MSG91 | blocked: paid, needs approval |
| EXT-RZP | Razorpay test and live | blocked: account needs approval |
| EXT-DEPLOY | Public deployment | blocked: needs approval |
| EXT-DEVICE | Native device run | blocked: needs your device or an emulator runner |

## Local verification session (2026-11-17)

Gates run on `dev` at `4586e35` plus the changes in this commit:

- `bun run typecheck` 4/4 exit 0; `bun run lint` 370 files clean.
- Shared 65, web unit 21, mobile 58, API 295, browser e2e 87/87.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| PAY-STUB-SECRET | An empty `RAZORPAY_KEY_SECRET` (what `.env.example` ships) must still sign and verify with the published stub secret | `lib/razorpay.ts` `keySecret`, `getKeyId` | `apps/web/e2e/payments.spec.ts` (payment after the bill closed), `test/payment-modes.test.ts` | verified |
| TRUST-RENT | An owner-added resident's review counts toward the rating only once a rent record backs the stay; it still shows, labelled | `services/review-rating.ts` `countsTowardRating`, applied in `services/listings.ts` `ratingsFor` and the `services/search.ts` `rv`/`prior` CTEs | `test/resident-trust.test.ts` (fails without the fix: rating 4, count 1) | verified |

## Security and money review (2026-11-19)

Two reviews of the money paths and of authentication, authorization and data exposure.
Four launch blockers found and fixed. **Three of the four were asserted as correct by
existing tests**, which is why 295 passing tests did not catch them; each fix began with a
test that failed first, and each failing output is recorded below.

Commands run this session, all on `dev`:

- `bun run typecheck` 4/4 exit 0; `bunx biome lint .` 371 files clean.
- `(cd packages/shared && bun test)` 65/65.
- `(cd apps/api && TEST_DATABASE_URL=… bun test)` **298/300**. The two failures,
  `resident-life.test.ts` M5 and M6, pass 12/12 in isolation. Across three full runs a
  different pair failed each time and every one passed alone, one after a 563,900 ms lock
  wait: contention from the dev servers sharing this machine, not a defect.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| SEC-PREHIJACK | A password set before the phone was proven must not survive the real holder verifying by OTP, and must never yield an admin session | `services/auth.ts` `findOrCreateUser` clears `passwordHash` and deletes the account's sessions in one transaction | `test/auth-modes.test.ts` — red: squatter login on an `ADMIN_PHONES` number returned **200**, `hasPassword` stayed true. Green: 401, 16/16 | verified · `de32107` |
| SEC-PUBLIC-FIELDS | The public hostel page must not carry our negotiated commission or the admin's private decline note | `services/listings.ts` `publicHostelBySlug`; `PublicHostelDetail` in `packages/shared/src/types.ts` makes the compiler enforce it | `test/routes.test.ts` — red/green verified by reverting the fix: **`Received value: 10`**, then 8/8 | verified · `d9efc9a` |
| MONEY-FEE-FROZEN | Renegotiating a hostel's commission must not restate a month already earned, in payouts or in the books | `invoices.platform_fee_pct` (migration `0017`), written by `services/payments.ts` `markOrderPaid`; read by `payouts.ts` `generatePayouts`/`ownerPayouts`, `money.ts` `platformRevenue`, `insights.ts` | `test/payment-modes.test.ts` — red: a month earned at 10% regenerated as `platformFee 1500, netAmount 8500`. Green: holds at 1000/9000, 9/9 | verified · `2af904e` |
| MONEY-SKIP-CREDIT | Credit earned on one food plan must survive the resident changing or dropping that plan | `services/billing.ts` `createInvoiceForPeriod` caps credits at the food charged in the period they were earned; optional `creditCap` on `pricing.ts` `computeBill` leaves every other caller unchanged | `test/food-plan-change.test.ts` — red: `totalAmount 10000`, ₹240 destroyed and invisible. Green: `creditAmount 240, totalAmount 9760`, 8/8 | verified · `7b127da` |

### Fixed after the first four (2026-11-19)

Each began with a failing test. Full API suite after all of them: **306/306**; browser e2e **88/88**
(`E2E_DATABASE_URL=…:5442/hostels_e2e bun run e2e:fresh`); typecheck 4/4; lint 373 files.

| Req | Finding | Fix | Red → green | Commit |
|---|---|---|---|---|
| SEC-MAPPER-LEAK | `toInvoice` spread the row, so the frozen commission reached every resident's bill | `toInvoice` and `toHostel` list their fields; new columns are private by default | `billing.test.ts` key set: `+ "platformFeePct"` → exact match | `edf8828` |
| MONEY-FEE-REVIVE | A revived expired plan's bill was paid without a frozen fee | `reviveExpiredPlan` freezes it too | covered by `payment-modes`, `late-payments` | `b14001f` |
| PERF-PAYOUT-N1 | `generatePayouts` ran 2N+3 queries | `ownerId` from the grouped query: N+3 | `payment-modes`, `food-moves` | `b14001f` |
| SEC-WEBHOOK-NOKEYS | Webhook secret with no keys booked live money as simulated | Production start refused | `config-check.test.ts`: `Received: []` → problem reported | `e129d3f` |
| SEC-HANDOFF-CSRF | `GET /auth/handoff` signed a visitor in on page load | Confirmation page; only its POST redeems; visitor-scoped rate limit | `e2e/handoff.spec.ts`: no cookie on load, cookie after the button | `21feabe` |
| MONEY-PAYOUT-TWICE | `markPayoutPaid` returned 200 on a repeat | 409, as `markRefunded` | `food-moves.test.ts`: `Expected 409, Received 200` | `f33b396` |
| SEC-ADMIN-PHONES | `ADMIN_PHONES=+91…` never matched | `env.adminPhones` normalised with `phoneSchema` | `auth-modes.test.ts`: `role: "tenant"` → `"admin"` | `77e30b5` |
| SEC-PRUNE | Expired sessions and spent codes never deleted | `runJobs` prunes on wall-clock time | `housekeeping.test.ts`: expired session survived → gone | `8f22908` |
| TEST-BUDGET | M5 and the login throttle test sat on bun's 5 s default | 20 s each | full suite 303 → 304 | `6e7d6b0` |
| MONEY-OWNER-ONE-ROW | `ownerPayouts` showed a hostel twice in a month its fee changed | `totalsByHostel` and `frozenFeePct` in `money.ts`, shared with `generatePayouts` | `payment-modes.test.ts`: two rows → one, fee 2500 | `2938bb5` |
| PERF-PHOTO-READS | `GET /uploads/:key` unmetered; each read copied the file twice | `photo` rule, 600/min per address; zero-copy view in `storage.get` | `rate-limits.test.ts`: `Expected 429, Received 404` → 429 | `eb07b90` |
| SEC-FRESH-CODE | An account with no password could be deleted, or given a first password, on a session alone | `services/auth.ts` `requireFreshCode` (shares `consumeOtp` with OTP login), used by `changePassword` and `privacy.ts` `deleteMyAccount`; "Send code" step on the website and in the app | `account-deletion.test.ts`, `auth-modes.test.ts`: `Expected 401, Received 200` ×2 → API **308/308**; shared 65/65; web unit 21/21; mobile 58/58 | `832ce58` |

B2 browser run (`e2e:fresh`, 35.4 min against the usual 11–17): 78 passed, 3 failed, 7 not run. Two
failures were 2-minute timeouts; the third was a React hydration error (#418) on `/admin/billing`,
which B2 does not touch. The two affected spec files, run alone: **13/13**, no hydration error.

### Still open

| Sev | Finding | Where | What it needs |
|---|---|---|---|
| LOW | A React hydration error (#418) appears intermittently in full browser runs: on `/admin/billing` (2026-11-19) and on `/owner/hostels/:id/menu` (2026-11-20, run 92/93). Each time the same spec passed alone, and full runs in between were clean | `apps/web/app/admin/billing/page.tsx` (server-rendered; its only client part is `SubmitButton`) | Watch the next full runs. If it returns, capture the unminified message with `next dev` and the same data. Note: starting Playwright from a Git Bash `/e/…` path builds Next twice under `E:\` and `e:\`, which breaks hydration on its own; always use `bun run e2e:fresh` |
| MED | A cancelled move can rewrite a paid invoice after that month's payout was marked paid, so the destination hostel keeps money that belongs to the origin | `services/moves.ts` `settlePaidBillsOfCancelledMove` | **Owner decision (money):** (a) refuse the rewrite and record it for an admin to settle by hand, or (b) carry the difference into the next payout of each hostel. Safest default if no answer: (a) |
| MED | `register` answers 201 or 409, telling a caller whether a phone has an account | `services/auth.ts` `register` | **Owner decision (product):** sign-up must sign the new person in, so the status cannot be hidden without moving sign-up behind an OTP. With OTP off in production there is no other channel. Today's mitigation is the sign-up limit, 10 an hour per address |
| LOW | The owner home loads each hostel's detail and insights separately: 2 requests per hostel | `apps/web/app/owner/page.tsx`, `apps/mobile/app/owner/index.tsx` | Owners have 1–3 hostels, so it stays small; batching means rewriting the revenue-bearing `insights.ts`. Do it if multi-hostel owners grow |
| LOW | No way to reverse a refund issued in the Razorpay dashboard, so the owner is paid out on money we gave back | `services/payouts.ts`, `realTenantMoney` | **Owner decision:** a new admin action and invoice state that takes the bill out of payouts and revenue |

## PRP-13: a staff role for field reps (2026-11-19)

Spec: `PRPs/13-staff-role.md`. Every row began with a failing test. Commit `1d1161f`.

Commands run: `bun run typecheck` 4/4; `bunx biome lint .` 380 files clean; shared 65/65; web unit 21/21;
mobile 58/58; API **313/313** (`TEST_DATABASE_URL=…:5442/hostels_test bun test`). Browser: full
`e2e:fresh` 89/90 (the failure was an ambiguous text match in the new staff test, fixed); then the six
admin specs re-run on the final code, **19/19**, both staff tests included.

| Req | Requirement | Implementation | Test (red → green) | Status |
|---|---|---|---|---|
| STAFF-DENY | Staff reach only their allowlisted `/admin` routes; every other admin route answers 403, including routes added later | `services/staff.ts` `STAFF_ROUTES`; `middleware/auth.ts` `staffAllowlist` on `/admin/*` | `staff.test.ts › deny by default` walks `adminRoutes.routes`. Red: staff refused on their own routes | verified |
| STAFF-NO-FEE | Staff never receive a hostel's fee | `staff.ts` `withFeeFor` on list, detail, approve, reject, re-check and the listing queue | `staff.test.ts › no fees`, `listing-queue.test.ts`. Red: 403 body instead of a list | verified |
| STAFF-STATS | Staff overview has the five work-queue counts and nothing about money, bills or moderation | `staff.ts` `staffStats` (one pass over hostels); admin stats reuse it and run side by side | `staff.test.ts › stats`. Red: `{error, message}` | verified |
| STAFF-GRANT | Granted and revoked only on the server; refused for admins and hostel owners; login keeps staff; no self-deletion | `staff.ts` `grantStaff` (one conditional UPDATE), `revokeStaff`; `auth.ts` `resolveRole`; `privacy.ts` `blocker`; `staff:grant`/`staff:revoke` scripts; migration `0018` | `staff.test.ts › granting`. Red: **login demoted staff to tenant** | verified |
| STAFF-WEB | Staff see four console sections; no fees, revenue, Verify or Decline; admin-only pages send them to the overview | `admin/layout.tsx`, `AdminNav`, `admin/page.tsx` `StaffHome`, `partners/page.tsx`, `lib/api.ts` `requireAdmin` on six pages | `e2e/staff.spec.ts` 2/2, with axe on the four staff pages | verified |
| STAFF-MOBILE | The app console shows staff only their screens and hides verify, decline and fees | `components/owner/Gate.tsx` `team`; `app/admin/{index,partners,listings,changes}.tsx`; profile button | `apps/mobile/e2e/team.spec.ts` on the web build | verified on the app's web build; native device unverified |
| PERF-LISTING-QUEUE | The listings review page loads in one request, not one per hostel | `services/listing-review.ts` `listingQueue` (3 queries per page), `GET /admin/listing-queue`; web and app listings screens | `listing-queue.test.ts`: same photos and rooms as each detail, paging, staff fee. Red: **404** | verified |

## Code structure checks (2026-11-20)

| Req | Requirement | Implementation | Test (red → green) | Status |
|---|---|---|---|---|
| ARCH-IMPORTS | The API's folders import only the layers below them (`lib` < `db` < `services` < `middleware` < `routes`); no new import loops; no new route querying the database directly | `apps/api/test/architecture.test.ts`: import graph (type-only imports skipped), Tarjan's loops, layer rules; known exceptions listed with reasons (`listings ↔ plans`; `admin`, `auth`, `owner`, `public` routes) | Self-test on a made-up tree; red: removing the `listings ↔ plans` exception fails on the real source. Green 3/3 | verified |
| ARCH-THIN-ROUTES | No import loops and no route queries the database: the `listings ↔ plans` loop is gone (`switchPlan` moved, unchanged, to `services/plan-switch.ts`), and admin stats, the admin hostel detail, food partners, `/me`, the owner hostel list, public lookups and health go through services | `services/{plan-switch,admin-stats,health}.ts`; `listings.ts` `liveHostelRow`, `ownerHostels`; `listing-review.ts` `adminHostelDetail`; `food.ts` `addFoodPartner`, `updateFoodPartner`; `auth.ts` `updateMe` | `architecture.test.ts` failed while the exceptions were still listed, then passed with none (3/3). API **316/316**; owner, admin, staff, plans and auth browser specs **26/26** | verified |
| HYDRATE-AREA | Area pages hydrate without errors at every width, with the filter sheet opened and closed. A `style` mismatch was seen once in `next dev` while `FilterDrawer` was being edited (hot reload); it never reproduced in a build, and the component reads the browser only in effects | `components/FilterDrawer.tsx` (unchanged) | `e2e/search.spec.ts › area pages hydrate…`: listens for page errors, where the #418 surfaced before. 10/10 on `e2e:fresh` | verified (guard; no red, since the bug never reproduced) |

## The app, run (2026-11-20)

Until now the app was checked by typecheck and unit tests only. `apps/mobile/e2e` now runs its web export
(`expo export --platform web`) in Chromium at phone size against the API on a fresh seeded database:
`(cd apps/mobile && E2E_DATABASE_URL=…:5442/hostels_e2e bun run e2e)`, **6/6** in 25 s. Every test also fails on
any uncaught page error. A native Android or iOS device is still unverified (no device here).

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| APP-SEEKER | Browse hostels, open a partner hostel, Subscribe asks a signed-out person to log in | `app/(tabs)/index.tsx`, `app/hostel/[slug].tsx` | `e2e/seeker.spec.ts` | verified on the web build |
| APP-RESIDENT | Log in with a texted code; My Stay shows the plan's actions; a demo account has no data section | `app/login.tsx`, `app/(tabs)/{stay,profile}.tsx` | `e2e/resident.spec.ts` › 1 | verified on the web build |
| APP-DELETE-CODE | B2 in the app: no deletion without a fresh code; with it, the account is deleted and signed out | `app/delete-account.tsx`, `lib/privacy.ts` | `e2e/resident.spec.ts` › 2 | verified on the web build |
| APP-OWNER | Owner home lists the hostels; Manage opens one | `app/owner/index.tsx`, `app/owner/hostels/[id]/index.tsx` | `e2e/owner.spec.ts` | verified on the web build |
| APP-ADMIN | Admin console shows every section and the fee field on partners | `app/admin/{index,partners}.tsx` | `e2e/team.spec.ts` › 1 | verified on the web build |
| APP-HEADINGS | Screen readers announce `H1`/`H2` as headings (they were plain text) | `components/ui.tsx` `accessibilityRole="header"` | every spec finds headings by role | verified on the web build; TalkBack/VoiceOver unverified |
| APP-UNIT-SCOPE | The app's unit run doesn't pick up the Playwright specs | `apps/mobile/bunfig.toml`, `test` script `bun test ./test` | `bun test` 58/58, 0 fail | verified |

## PRP-14: payment receipts (2026-11-20)

Spec: `PRPs/14-payment-receipts.md`. API **319/319**; shared 72/72; web `receipts`, `account-data`, `workspaces`, `csp`
**10/10** (`e2e:fresh`, no casing warnings); app suite **6/6**.

| Req | Requirement | Implementation | Test (red → green) | Status |
|---|---|---|---|---|
| RCPT-API | The payer gets a receipt for a paid bill: lines (rent, food, meal credit as a minus) add up to the total; anyone else, an unpaid bill or an unknown id gets 404 | `services/receipts.ts` `myReceipt`; `GET /me/invoices/:id/receipt` | `receipts.test.ts` 3/3. Red: `Expected 200, Received 404` | verified |
| RCPT-REAL | Live Razorpay is `real: true`; simulated and test payments say no money changed hands | `myReceipt` `real`; notices on both screens | `receipts.test.ts` › 2; web and app specs check the notice | verified |
| RCPT-WEB | `/account/receipts/[id]`: printable (header, footer and dev banner hidden in print), "not a tax invoice", linked from each paid bill; another person's address is a 404 | `app/account/receipts/[id]/page.tsx`, `components/PrintButton.tsx`, `app/account/page.tsx` | `e2e/receipts.spec.ts` with axe | verified |
| RCPT-APP | The app's receipt screen, linked from each paid bill on My Stay | `apps/mobile/app/receipt/[id].tsx`, `app/(tabs)/stay.tsx` | `apps/mobile/e2e/resident.spec.ts` › 1 | verified on the web build |
| RCPT-NO-PROMISE | The profile no longer promises email receipts that are never sent | web `account/page.tsx`, app `profile.tsx` | read-through | verified |

## PRP-15: household ledger (2026-11-20)

Spec: `PRPs/15-household-ledger.md`. A record of who paid and who owes whom; money never moves through Hostels.
Gates: typecheck 4/4; lint 411 files; shared **72/72**; web unit 21/21; app unit 58/58; API **325/325**; full web
`e2e:fresh` **92/93** (the one failure is the intermittent #418 above, on a page this work doesn't touch; that spec then
passed alone, 5/5 with `households.spec.ts`); app suite **7/7**.

| Req | Requirement | Implementation | Test (red → green) | Status |
|---|---|---|---|---|
| HH-MATH | Equal splits add up to the rupee; exact shares must add up; balances per bucket sum to zero; settle-up clears every balance in at most people − 1 payments | `packages/shared/src/household.ts` `equalShares`, `exactSharesProblem`, `balances`, `settleUp` (O(n log n)) | `household.test.ts` 7/7, incl. 500 random households. Red: module missing | verified |
| HH-MEMBERS | Create; invite by phone; accept or decline only from a proven phone; one open invite per phone; leaving needs a zero balance; outsiders get 404 | `services/households.ts`, `household-access.ts`; migration `0019` | `households.test.ts` › members (2). Red: 6/6 failed with 404 before the routes | verified |
| HH-LEDGER | Expenses (equal or exact), removal by whoever added it, payments recorded only by their two people, rent kept apart from the rest, a month by category and person | `services/household-ledger.ts` (balances from 3 grouped queries) | `households.test.ts` › expenses and balances (3) | verified |
| HH-PRIVACY | Export includes my households; deleting my account keeps the others' balances and erases my name, phone and UPI ID | `services/privacy.ts` | `households.test.ts` › privacy | verified |
| HH-WEB | Create, invite, join, add, see who owes whom, pay in UPI (link with payee, amount, note), record, settled; header link | `app/households/*`, `components/SiteHeader.tsx` | `e2e/households.spec.ts` with axe | verified |
| HH-APP | The same in the app, from Profile | `apps/mobile/app/households/*`, `(tabs)/profile.tsx` | `apps/mobile/e2e/households.spec.ts` | verified on the web build |

## PRP-18: partner offers (2026-11-20)

Spec: `PRPs/18-partner-offers.md`. The whole system with no partner seeded; an admin fills in each brand once its deal is signed.
Gates: typecheck 4/4; lint 424 files; shared 76/76 (4 are the uncommitted PRP-16 rules); web unit 21/21; app unit 58/58;
API **329/329**, then `offers.test.ts` 5/5 after the privacy test was added; full web `e2e:fresh` **94/94**; app suite **8/8**.

| Req | Requirement | Implementation | Test (red → green) | Status |
|---|---|---|---|---|
| OFR-ADMIN | Admins add brands (logo is their own upload) and offers (code or link, end on or after start); field staff and residents get 403 | `services/offers.ts` `createBrand`, `createOffer`, `setBrandActive`, `setOfferActive`; `routes/admin.ts` `/admin/brands`, `/admin/offers`; audit `brand.*`, `offer.*`; migration `0020` | `offers.test.ts` › only admins manage… (not run red: the existing admin guard already refuses staff and residents) | verified |
| OFR-SEE | People see only active, in-date offers of active brands, meant for them (everyone, residents with a running plan, owners), not used up | `visibleOffers`, `audiencesFor`, `myOffers` | `offers.test.ts` › only active, in-date offers…. Red: failed with the offer routes unmounted | verified |
| OFR-CLAIM | The code shows only after a claim; a second claim returns the same code; a total limit holds when two people claim the last coupon at once (409 "This offer has run out"); the winner keeps their code | `claimOffer` (claim insert `onConflictDoNothing`, then one conditional counter update in the same transaction) | `offers.test.ts` › nothing until…, › a total limit holds…. Red: routes unmounted; and 404 instead of 409 before the counter decided | verified |
| OFR-PRIVACY | Export includes my claims; deleting my account removes them, and each offer keeps its claim count for the brand's report | `services/privacy.ts` | `offers.test.ts` › my export has my claims…. Red: failed with the claim delete removed | verified |
| OFR-WEB | `/offers`: "No offers yet" until an admin adds one; "Get code" reveals it. `/admin/offers`: brand and offer forms, claims per offer; admin only (staff sent back) | `app/offers/*`, `app/admin/offers/*`, `SiteHeader`, `AdminNav` | `e2e/offers.spec.ts` with axe; `staff.spec.ts`, `workspaces.spec.ts` include `/admin/offers` | verified |
| OFR-APP | The app's offers screen, from Profile | `apps/mobile/app/offers.tsx`, `(tabs)/profile.tsx` | `apps/mobile/e2e/offers.spec.ts` | verified on the web build |

## PRP-16: finding a roommate (2026-11-20)

Spec: `PRPs/16-roommate-finding.md`. Open questions taken at their defaults: students and working people see each other
(occupation only scores); an unanswered request closes quietly after 14 days.
Gates: typecheck 4/4; lint 436 files; shared **76/76**; web unit 21/21; app unit 58/58; API **337/337** on a re-run (the
first run had one 5-second timeout in `admin-decisions.test.ts`, untouched by this work, which also passed 3/3 alone);
full web `e2e:fresh` **96/96**; app suite **9/9**.

| Req | Requirement | Implementation | Test (red → green) | Status |
|---|---|---|---|---|
| RM-RULES | Same-gender-only needs both genders stated and equal ("prefer not to say" never matches it); an area in common; budgets within 25%; move-in within two months; score food 3, smoking 3, sleep 2, occupation 1, language 1 | `packages/shared/src/roommates.ts` `canMatch`, `matchScore` | `packages/shared/test/roommates.test.ts` 4/4. Red: 2 failed with the gender rule and food score broken | verified |
| RM-BROWSE | Only people with a profile and a proven phone browse; cards show first name and initial, never a phone or surname; hard filters hold both ways; best fit first; paused and hidden profiles disappear | `services/roommates.ts` `saveRoommateProfile`, `browseRoommates`, `candidates` (GIN index on areas); migration `0021` | `roommates.test.ts` › profiles and browsing (2). Red: 7/7 failed before the routes were mounted | verified |
| RM-CONNECT | Phones show only after the other person accepts; asking twice, or asking back someone who asked you, is refused; a decline looks like no answer; at most 10 new requests a day; an unanswered request closes after 14 days | `requestRoommate`, `myRoommateRequests`, `answerRoommateRequest`; unique index on the pair | `roommates.test.ts` › connecting (3). Red: as above, and the ask-back check failed before it was added | verified |
| RM-SAFETY | Block hides both people from each other and drops their requests; a report reaches admins, who can hide the profile (audited) or dismiss the report; admin only | `blockRoommate`, `reportRoommate`, `roommateReports`, `resolveRoommateReport`; `routes/admin.ts` `/admin/roommate-reports` | `roommates.test.ts` › a block hides…; `e2e/roommates.spec.ts` › a report reaches the admin; `staff.spec.ts` | verified |
| RM-PRIVACY | Export includes my profile, requests and blocks; deleting my account removes them | `services/privacy.ts` | `roommates.test.ts` › my export has my profile… | verified |
| RM-WEB | `/roommates` (linked from Shared home): make a profile, see who fits, ask, accept, then the number, WhatsApp and "start a shared home"; block and report; `/admin/roommates` | `app/roommates/*`, `app/admin/roommates/*`, `AdminNav` | `e2e/roommates.spec.ts` (2) with axe; `/roommates` in the resident sweep at every width | verified |
| RM-APP | The same in the app, from Profile | `apps/mobile/app/roommates.tsx`, `components/RoommateProfileForm.tsx` | `apps/mobile/e2e/roommates.spec.ts` | verified on the web build |
| RM-HEADER | Not in the website's header: one more link there made every page overflow at 768 px | `components/SiteHeader.tsx` unchanged | `workspaces.spec.ts` failed with the link, passed without it | verified |

## PRP-17: flats and rooms (2026-11-22)

Spec: `PRPs/17-flats-and-rooms.md`. Open questions taken at their defaults: a tenant may list a room in a flat they rent,
and the form says to do so only with the landlord's permission; rent and maintenance show separately, both visible.
Gates: typecheck 4/4; lint 460 files; shared **80/80**; web unit 21/21; app unit 58/58; API **344/344**; app suite
**11/11**; full web `e2e:fresh` **97/98** in each of three runs. Every flats test passed every time; the one failure
was a different page each run, all outside flats: a workspace sweep running out of time (now `test.slow()`, and all
three sweeps passed in the last run), then React hydration error #418 on `/stay/[id]` and on `/hostels-in/ameerpet`.
#418 was seen before this PRP and never reproduces on demand; it is the next fix, tracked below.

| Req | Requirement | Implementation | Test (red → green) | Status |
|---|---|---|---|---|
| FLT-LIST | Only a proven phone lists; a whole flat needs its layout, a room its type and who it's for; photos are the lister's own uploads; rent at least ₹500 in whole rupees | `packages/shared/src/flats.ts` `flatInputSchema`; `services/flats.ts` `createFlat` (`claimUpload`); migration `0022` | `flats.test.ts` › only a proven phone lists…; `packages/shared/test/flats.test.ts` (4). Red: 7/7 API tests failed before the routes existed | verified |
| FLT-REVIEW | Live only after an admin or field rep approves; a rejection says why; any edit goes back to review; only the lister edits, renews or withdraws (404 for others); live 30 days from approval, then expired until renewed for 30 days from today | `services/flat-review.ts` `approveFlat`, `rejectFlat`; `services/flats.ts` `updateFlat`, `renewFlat`, `withdrawFlat`, `isPublic`; `STAFF_ROUTES`; audit `flat.*` | `flats.test.ts` › a listing goes live only after review…, › a rejected listing says why… | verified |
| FLT-SEARCH | Search by area (any letter case), kind, rent and move-in date, newest first; the address never shows in search or on the public page; the pin is rounded to about a kilometre | `searchFlats`, `toCard`, `publicFlat` | `flats.test.ts` › filters by area…. Red: failed with the address added to search results (mutation, then restored and compared) | verified |
| FLT-ASK | A request has a date from today to 90 days ahead; one open request per seeker and place; asking about your own listing is refused; the lister sees the seeker's name and phone; the seeker sees the lister's phone only once accepted | `requestFlatVisit`, `answerFlatRequest`, `myFlats`; partial unique index `flat_requests_one_open` | `flats.test.ts` › the lister sees the seeker's phone… | verified |
| FLT-TRUST | A field rep marks a visit ("Visited by Hostels"); reports reach admins only; a take-down shows the report as the reason, closes its reports and declines requests still waiting | `markFlatVisited`, `flatReportQueue`, `takeDownFlat`, `dismissFlatReport`; `routes/admin.ts` `/admin/flats`, `/admin/flat-reports` | `flats.test.ts` › a report reaches admins…; `e2e/flats.spec.ts` › a visit earns the badge…; `staff.spec.ts` (reps see the queue, not reports) | verified |
| FLT-PRIVACY | Export has my listings (with the address), the requests I sent and the reports I made; deleting my account removes my requests, takes my listings down and erases their address, pin, photos and text | `services/privacy.ts` | `flats.test.ts` › my export has my listings… | verified |
| FLT-WEB | `/flats` (footer link and sitemap), `/flats/[id]` with ask and report, `/flats/mine`, `/flats/new`, `/flats/[id]/edit` with photos and an optional map pin; `/admin/flats` for admins and reps | `app/flats/*`, `app/admin/flats/*`, `lib/upload.ts` `uploadPhotos`, `AdminNav`, `SiteFooter` | `e2e/flats.spec.ts` (2) with axe; flats pages in the resident and admin sweeps at every width | verified (map pin picker not exercised by a test: unverified) |
| FLT-APP | The same in the app from Profile: search, detail with ask and report, my listings, list and edit with photos; the admin console's review screen | `apps/mobile/app/flats/*`, `components/FlatForm.tsx`, `app/admin/flats.tsx` | `apps/mobile/e2e/flats.spec.ts` (2) | verified on the web build (photo picking and native devices unverified) |
| FLT-FIND | Easy to find: a header link for signed-out visitors (signed in, the bar is full at 768 px), links under the home and hostel searches, the footer, the app's search tab; a whole flat is labelled "Apartment (whole flat)" (owner, 2026-11-22) | `SiteHeader` `navFor`, `app/page.tsx`, `app/hostels/(list)/page.tsx`, `(tabs)/index.tsx`, `FLAT_KIND_LABEL`, `flatSummary` | `design.spec.ts` (no overflow at 360–1440 px), `e2e/flats.spec.ts` (footer link, apartment label), app suite 11/11 | verified |

## PRP-19: enquiry follow-ups for owners (2026-11-22)

Spec: `PRPs/19-enquiry-follow-ups.md`. Open question taken at its default: call-backs and outcomes need Pro or Partner;
notes and plain closing stay on every plan.
Gates: typecheck 4/4; lint clean; API **350/350**; app `enquiries.spec.ts`, `owner.spec.ts`, `team.spec.ts` 4/4;
web owner specs **29/29** (`enquiries`, `owner-journeys`, `owners`, `owner-admin`, `personas`, `plans-any-role`,
`workspaces`).

| Req | Requirement | Implementation | Test (red → green) | Status |
|---|---|---|---|---|
| ENQ-NOTE | One private note per enquiry (up to 1,000 characters); the seeker never sees it in the app, but it is in their data export | `visit_requests.owner_note` (migration `0023`); `services/visits.ts` `setVisitFollowUp`; `toVisit` lists seeker fields one by one | `enquiries.test.ts` › the seeker never sees the note…. Red: failed with `toVisit` spreading the whole row (mutation, restored and compared) | verified |
| ENQ-FOLLOW | A call-back date from today to 90 days ahead, on open enquiries only; "Call back today" lists those due, oldest first; closing or withdrawing clears it | `follow_up_on`, partial index `visit_requests_due_idx`; `ownerVisits({ due })`, `isDue`; `cancelVisit` | `enquiries.test.ts` › the owner keeps a note and a call-back date…, › dates run from today… | verified |
| ENQ-OUTCOME | Closing records joined, not interested, no reply or other; a closed enquiry can still get its result; 90-day enquiries and joins, and call-backs due, in one query | `outcome` enum; `setVisitStatus(…, outcome)`; `visitSummary` | `enquiries.test.ts` › closing records the outcome… | verified |
| ENQ-ACCESS | Call-backs and outcomes need Pro or Partner (402 on Free); another owner gets 404, a resident 403; `followUps` tells the screens which to show | `requirePlan`, `ownedHostel`, `planFor`; rate limit on `PUT /owner/visits/:id/follow-up` | `enquiries.test.ts` › access (2). Red: failed with the plan gate removed (mutation, restored) | verified |
| ENQ-WEB | `/owner/visits`: notes, call-back dates, "Call back today (n)", close with a result, the 90-day line; the owner dashboard shows call-backs due; Free hostels get a link to Pro instead | `app/owner/visits/page.tsx`, `visitFollowUpAction`, `setVisitAction`, `app/owner/page.tsx` | `e2e/enquiries.spec.ts` with axe; `owner-journeys.spec.ts` S4 (closed requests still can't move); owner sweep | verified |
| ENQ-APP | The same on the app's owner visits screen, with tap-to-pick dates | `apps/mobile/app/owner/visits.tsx` | `apps/mobile/e2e/enquiries.spec.ts` | verified on the web build |

## PRP-20: deposits for owner-added residents (2026-11-23)

Spec: `PRPs/20-deposits.md`. Open question taken at its default: Pro and Partner, as for the rent tracker.
Gates: typecheck 4/4; lint clean; API **355/355**; full app suite **13/13**; web **36/36** (`deposits`, `owner-journeys`,
`resident-journey`, `resident-daily`, `seeker-resident`, `personas`, `workspaces`, `account-data`).

| Req | Requirement | Implementation | Test (red → green) | Status |
|---|---|---|---|---|
| DEP-RECORD | One deposit per stay the owner added: whole rupees, date and method; correctable until refunded; the total held now | `deposits` table (migration `0024`, unique per stay, amount check); `services/deposits.ts` `recordDeposit` (insert, or update only while unrefunded), `ownerDeposits` | `deposits.test.ts` › the owner records and corrects…. Red: 5/5 failed before the routes existed | verified |
| DEP-REFUND | Refund = deposit less itemised deductions, never below zero (also a database check), dated today or earlier and not before receipt; final; two refunds at once leave one | `refundDeposit` (one conditional update on unrefunded and unchanged amount); `depositRefundSchemaOn` | `deposits.test.ts` › a refund itemises…, › two refunds at once…. Red: failed with the "refunded is final" condition removed (mutation, restored) | verified |
| DEP-ACCESS | Pro or Partner (402 on Free); another owner 404; a resident 403; partner subscribers (no advance) have no deposit here | `ownedStay` (`ownedHostel`, `requirePlan`, `source = 'owner'`); rate limits on both writes | `deposits.test.ts` › access. Red: failed with the owner-added filter removed (mutation, restored) | verified |
| DEP-RESIDENT | The resident sees the same record, every deduction and its reason, on their stay; it is in their export; deleting their account keeps it on the hostel side without their name | `myResidencies` `deposit` (`depositsFor`, one query); `depositSummary`; `services/privacy.ts` | `deposits.test.ts` › privacy; `e2e/deposits.spec.ts` | verified |
| DEP-WEB | Register page: record, correct, refund with up to three deductions (confirmed, final), held total; the stay page shows "Your deposit" | `app/owner/hostels/[id]/residents/Deposits.tsx`, `recordDepositAction`, `refundDepositAction`, `app/stay/[hostelId]/page.tsx` | `e2e/deposits.spec.ts`; resident and owner sweeps | verified |
| DEP-APP | The register screen records, corrects and refunds (one deduction); the resident's stay screen shows the deposit | `components/owner/DepositPanel.tsx`, `owner/hostels/[id]/residents.tsx`, `home/[hostelId].tsx` | `apps/mobile/e2e/deposits.spec.ts` | verified on the web build |

## PRP-21: expenses and monthly profit for owners (2026-11-23)

Spec: `PRPs/21-expenses-and-profit.md`. Open question taken at its default: Pro and Partner, as for the rent tracker.
Names carry a `hostel_` prefix: the household ledger (PRP-15) already owns `EXPENSE_CATEGORIES` and `expense_category`.
Gates: typecheck 4/4; lint 475 files; API **359/359**; full app suite **14/14**; web **16/16** (`money`, `owner-journeys`, `owners`, `workspaces`).

| Req | Requirement | Implementation | Test (red → green) | Status |
|---|---|---|---|---|
| EXP-LOG | Expenses by date (today or earlier), category and whole rupees, listed newest first for a month; fixed by deleting, never edited | `hostel_expenses` table (migration `0025`, amount check); `services/hostel-expenses.ts` `addExpense`, `listExpenses`, `deleteExpense` | `hostel-expenses.test.ts` › expenses. Red: 4/4 failed before the routes existed | verified |
| EXP-PROFIT | A month's profit: rent recorded in the rent tracker plus the payout net of the fee, less expenses by category and plan bills paid with real money (test and simulated payments never count, as for platform revenue); every line named | `monthProfit` (four reads in parallel, `REAL_MONEY_MODES`) | `hostel-expenses.test.ts` › monthly profit (2). Red: failed with the real-money filter removed (mutation, restored) | verified |
| EXP-ACCESS | Pro or Partner (402 on Free); another owner 404; a resident 403 | `paidHostel` (`ownedHostel`, `requirePlan`); rate limit on `POST /owner/hostels/:id/expenses` | `hostel-expenses.test.ts` › access | verified |
| EXP-WEB | "Expenses & profit" tab: month picker, money in and out line by line, profit or loss, add and delete (confirmed) | `app/owner/hostels/[id]/money/page.tsx`, `addExpenseAction`, `deleteExpenseAction`, owner tab | `e2e/money.spec.ts` with axe; `/money` in the owner sweep | verified |
| EXP-APP | The same from the hostel's owner menu in the app | `app/owner/hostels/[id]/money.tsx`, `HOSTEL_SECTIONS` | `apps/mobile/e2e/money.spec.ts` | verified on the web build |

## PRP-22: rent reminders inside the app (2026-11-24)

Spec: `PRPs/22-rent-reminders.md`. Open question taken at its default: the owner sends reminders; there is no
automatic due-day reminder, since the specs define no due day. No push, SMS or e-mail: reminders are in-app signals.
Gates: typecheck 4/4; lint 483 files; shared **85/85**; app unit **59/59**; API **367/369** (the two failures are
`billing.test.ts` setup hooks over bun's 5 s default under CPU throttling; that file alone **17/17**); web **94/102**
in one run (an owner-home step got a dropped API fetch and the seven tests after it in that serial file did not run;
`owner-journeys.spec.ts` alone **9/9**); app **15/15** (`rent-reminders` alone after a locator fix).

| Req | Requirement | Implementation | Test (red → green) | Status |
|---|---|---|---|---|
| RR-ONE | Remind one accepted resident about a current or past month inside the stay, only while money is due, at most once a day per month; an optional note of up to 200 characters; two at once leave one | `rent_reminders` table (migration `0026`, unique on stay, month and IST day); `services/rent-reminders.ts` `remindRent`; `rentReminderSchema` | `rent-reminders.test.ts` › reminding one resident (6). Red: failed with the paid-in-full check removed, with the unseen filter removed, and with the once-a-day conflict handling removed (mutations, restored) | verified |
| RR-ALL | "Remind all unpaid" reaches every unpaid resident on Hostels not yet reminded today, and reports how many it reached and how many it could not | `remindAllRent`; `remindAllText` | `rent-reminders.test.ts` › reminding everyone unpaid; `packages/shared/test/rent-reminders.test.ts` | verified |
| RR-RESIDENT | The resident sees each reminded month still unpaid, with the amounts the owner recorded and the latest note; "Got it" marks it seen for the owner; paying in full removes it on the next read; the badge counts unseen months | `rentDueFor` (`MyResidency.rentDue`), `markRentRemindersSeen`, `unseenRentReminders` in `mySignals`; `reminderStatuses` on the rent sheet | `rent-reminders.test.ts` › "Got it" shows the owner…, › only months that are due…, › a stay that ended… | verified |
| RR-ACCESS | Pro or Partner (402 on Free); another owner 404; a resident 403 on owner routes; someone else's stay 404 on "Got it"; partner subscribers are not on the tracker | `ownerPro` (`ownedHostel`, `requirePlan`); rate limits on the three writes; admin-console wording in `middleware/admin-audit.ts` | `rent-reminders.test.ts` › access (2) | verified |
| RR-PRIVACY | The account export carries the rent records and reminders on the person's stays, without the owner's account id | `services/privacy.ts` | `rent-reminders.test.ts` › privacy | verified |
| RR-WEB | Rent tracker: "Remind in app" per row next to the WhatsApp link, "Remind all unpaid in the app" with a note, reminded and seen per row; resident: "Rent due" card with "Got it", "Rent reminder" link on `/stay`, the "My hostel" badge counts it | `app/owner/hostels/[id]/rent/page.tsx`, `remindRentAction`, `remindAllRentAction`, `app/stay/[hostelId]/page.tsx`, `seenRentAction`, `app/stay/page.tsx`, `components/SiteHeader.tsx` | `e2e/rent-reminders.spec.ts` with axe | verified |
| RR-APP | The same in the app: rent tracker actions and WhatsApp button, the resident card with "Got it", a "Rent reminder" button on My Stay, the tab badge counts it; "Still unpaid" shows rupees outstanding (it showed the count of unpaid residents as rupees) | `app/owner/hostels/[id]/rent.tsx`, `app/home/[hostelId].tsx`, `app/(tabs)/stay.tsx`, `lib/signals.ts` | `apps/mobile/e2e/rent-reminders.spec.ts` (asserts the outstanding figure); `test/stay.test.ts` › in-app signals | verified on the web build |
| FIX-SECTIONS | The app's section-lock test still listed the sections before PRP-21 added "Expenses and profit" | `apps/mobile/test/owner.test.ts` (amended into the PRP-21 commit) | `bun test` in `apps/mobile` 59/59 | verified |

## PRP-23: hostel team, logins for an owner's manager and warden (2026-11-24)

Spec: `PRPs/23-hostel-team.md`. Open questions taken at their defaults: Pro and Partner only; a manager does not
reply to reviews. Deny by default: a team member reaches only the owner routes in `TEAM_ROUTES` their role grants.
Gates: typecheck 4/4; lint 492 files; shared **88/88**; app unit **60/60**; API **380/380**; web **102/103** in one run
(the failure is HYD-418 on `/admin/billing`; `workspaces.spec.ts` alone **4/4**); app **16/16**.

| Req | Requirement | Implementation | Test (red → green) | Status |
|---|---|---|---|---|
| TEAM-LIST | The owner adds (phone, name, role), re-roles and removes people; one place per phone; at most 10, held under two adds at once; never the owner's own number or a platform account; Free 402, another owner 404, a tenant 403 | `hostel_team` table (migration `0027`, partial unique index while not removed); `services/hostel-team.ts` `addTeamMember` (hostel row lock), `setTeamRole`, `removeTeamMember`, `hostelTeam` | `hostel-team.test.ts` › the team list (3) | verified |
| TEAM-LINK | A membership links to an account only once its phone is proved with a code (M3) | `access.ts` `myTeamRows` | `hostel-team.test.ts` › a phone joins the team only once…. Red: failed with the verified-phone condition removed (mutation, restored) | verified |
| TEAM-ROUTES | A manager reaches residents, rent and reminders, deposits, enquiries, issues, the board, menu and kitchen; a warden issues, the board, the residents list and the headcount; every other owner route answers 403, another hostel 404; every `TEAM_ROUTES` entry is a real route | `middleware/owner-area.ts` `ownerArea` (deny by default), `TEAM_ROUTES`, `ownedHostel` admitting a role that grants the route's area, `teamAllows` | `hostel-team.test.ts` › what each role reaches (4), › deny by default (every owner route, both roles). Red: 6 tests failed with the guard's refusals removed (mutation, restored) | verified |
| TEAM-VOICE | A team member's replies, posts and comments count as the hostel's, signed "Hostel · Name", only while they were on the team; their reply answers an issue after a reopen | `teamHistory`, `teamSpanAt`, `hostelVoice`; `issues.ts`, `issue-response.ts` (`byHostelTeam`), `community.ts`, `moderation.ts`; `requireMember` | `hostel-team.test.ts` › a warden answers issues…. Red: failed with the team clause removed from the response query (mutation, restored) | verified |
| TEAM-LISTS | Enquiries, issues and reports across hostels cover only the hostels a role grants | `hostelIdsFor` in `visits.ts`, `issues.ts`, `issue-response.ts`, `GET /owner/reports` | `hostel-team.test.ts` › lists across hostels | verified |
| TEAM-NOW | A role change or removal applies on the next request; a member can leave | membership read on every request (`myTeamRows`) | `hostel-team.test.ts` › changes take effect at once | verified |
| TEAM-AUDIT | Every change a team member makes is in the audit log with their name, role and hostel | `middleware/admin-audit.ts` (`team.action`), `noteTeamActing` | `hostel-team.test.ts` › accountability | verified |
| TEAM-WEB | Owner: "Team" tab to add, re-role and remove. Member: "Hostel team" in the menu, "Hostels you help run", only their tabs, owner-only pages answer 404, a warden sees no add form, deposits or subscriber list | `app/owner/hostels/[id]/team/page.tsx`, team actions, `lib/owner.ts` `ownerOnlyHostel`/`hostelFor`/`requireOwnerRole`, `app/owner/layout.tsx`, `app/owner/page.tsx`, `components/TeamHostels.tsx`, hostel `layout.tsx`, `SiteHeader.tsx` | `e2e/hostel-team.spec.ts` with axe | verified |
| TEAM-APP | Owner: Team screen. Member: the owner area opens to the hostels they help run, the hostel menu shows only their sections, a warden answers an issue as the hostel | `components/owner/Gate.tsx` (`hostel`), `components/owner/TeamHome.tsx`, `app/owner/hostels/[id]/team.tsx`, `lib/owner.ts` `sectionsFor`, `lib/auth.tsx` | `apps/mobile/e2e/hostel-team.spec.ts`; `test/owner.test.ts` › sections per role; `packages/shared/test/hostel-team.test.ts` | verified on the web build |
| FIX-MENU-WEEK | A malformed week in a menu path answered 500 | `routes/owner.ts` `weekParam` (400) | `hostel-team.test.ts` › deny by default (calls each route with a malformed week; no server error is logged) | verified |

## PRP-24: invite links, claiming a stay or a team place without SMS (2026-11-24)

Spec: `PRPs/24-invite-links.md`. Open question taken at its default: a claim does not mark the phone verified; the link
proves one invite only. Production has no free SMS, so without this a resident who signs up with a password never sees
the stay an owner added (M3 keeps phone linking to verified phones).
Gates: typecheck 4/4; lint 505 files; shared **90/90**; app unit **60/60**; API **384/384**; web **103/104** in one run
(the failure is HYD-418 in the owner workspace sweep; `workspaces.spec.ts` alone **4/4**); app **17/17**.

| Req | Requirement | Implementation | Test (red → green) | Status |
|---|---|---|---|---|
| INV-MAKE | The owner (or a manager, for stays) makes a link for an open invite or a team place not yet signed in; a new link replaces the old; it works for 7 days; only the token's hash is stored | `invite_links` table (migration `0028`, unique hash); `services/invite-links.ts` `stayInviteLink`, `teamInviteLink`, `issue`; `TEAM_ROUTES` entry for the stay link | `invite-links.test.ts` › who makes links | verified |
| INV-CLAIM | A signed-in person whose account phone is the invited one claims the stay (then accepts) or the team place (role at once); the link is dead the moment it is used | `claimInvite` (one transaction, row lock, conditional link of `user_id`) | `invite-links.test.ts` › claiming a stay, › claiming a team place. Red: failed with the "used once" write removed (mutation, restored) | verified |
| INV-SAFE | Another phone is told only the last four digits to use; replaced, expired and unknown links give one identical 404, so links can't be probed; platform accounts can't claim | `liveTarget`, `dead()` | `invite-links.test.ts` › another phone…. Red: failed with the phone check removed and with the expiry removed (mutations, restored) | verified |
| INV-WEB | Owner: "Share invite link" on open invites and on team members not signed in, shown once with "Send on WhatsApp"; `/join/[token]`: what it is for, sign in or create an account, join; dead links say so | `components/InviteLinkPanel.tsx`, `shareStayInviteAction`, `shareTeamInviteAction`, residents and Team pages, `app/join/[token]/page.tsx`, `app/join/actions.ts` | `e2e/invite-links.spec.ts` with axe (password-only resident claims and accepts) | verified |
| INV-APP | The same share buttons through the phone's share sheet (WhatsApp where sharing is missing); "Have an invite link?" on the profile; the join screen | `lib/invites.ts`, `components/InviteCodeCard.tsx`, `app/join/[token].tsx`, residents and team screens | `apps/mobile/e2e/invite-links.spec.ts`; `packages/shared/test/invite-links.test.ts` | verified on the web build |

| Open | Next | Status |
|---|---|---|
| HYD-418 | React hydration error #418, intermittent, late in full runs, on different pages (`/stay/[id]`, `/hostels-in/[area]`, `/admin/billing` again on 2026-11-24); the minified arguments name an HTML (element) mismatch, not text | closed, not reproduced: "Browser watch items" (2026-12-23) |

The first full app run failed 2 tests (seeker, team) only because the laptop slept mid-run (one "took" 4.9 hours); the
keep-awake script was broken (PowerShell 5.1 read `0x80000001` as a negative number). Fixed, and the re-run passed 11/11.

## Native Android: the release build and the fixes it led to (2026-12-02)

The release APK (`preview` variant, Hermes, arm64-v8a and x86_64, signed with the debug key) is built with Gradle and run
on an Android 17 (API 37) emulator against the API on a disposable database (`hostels_device`) through `adb reverse`.
Every role was driven through its main flows on the device, with the API request log and logcat saved for the run.
Gates: typecheck 4/4; lint 513 files; shared **91/91**; app unit **67/67**; API **385/385**; app **18/18**; web **103/104**
(the failure is RENT-REMIND-FLAKE below; `rent-reminders.spec.ts` alone **1/1** twice, and it passed in the full run before).

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| OPS-READY | `/ready` answers 503 while the database is unreachable; `/` reports `ok: false` with 200; the API container's health check uses `/ready` | `services/health.ts` `readiness`, `routes/public.ts`, `deploy/api.Dockerfile` | `routes.test.ts` (database mocked down); an API started against an unreachable database answered `/ready` 503 | verified |
| APP-FAIL-TITLE | The app's login failure heading tells a server fault ("Hostels is having trouble") from no connection ("Can't reach Hostels") | `packages/shared/src/client.ts` `failureTitle`, `app/login.tsx` | `packages/shared/test/format.test.ts` › failure titles | verified by unit test; unverified on the device, where the database stayed up |
| WEB-DB-BANNER | The website shows a banner when the API reports its database down | `apps/web/app/layout.tsx` | none | unverified: no browser test stops the database |
| RENT-DRAFT | An unpaid rent row starts empty on the website and in the app; saving only a note records ₹0, never the full rent as paid today | `lib/owner.ts` `rentDraft`, `rentInput`; `apps/web/app/owner/hostels/[id]/rent/page.tsx` | `apps/mobile/test/owner.test.ts` › an unpaid rent row starts empty; device: a note-only save stored `amount_paid` 0 with no `paid_on` | verified |
| REVIEW-UNSCORED | A new review starts unscored on the website and in the app; each required score must be chosen | `lib/stay.ts` `DEFAULT_SCORES`, `buildReview`; `apps/web/app/stay/[hostelId]/page.tsx` `RatingSelect` | `stay.test.ts` › a new review starts unscored; `apps/mobile/e2e/resident.spec.ts`; `apps/web/e2e/golden-path.spec.ts` | verified |
| RENT-FIELD | The add-resident Rent field keeps an emptied value instead of restoring the room's rent | `app/owner/hostels/[id]/residents.tsx` | device: clearing the field and typing 6500 gave `6500` | verified on the device |
| TAB-LABEL | The My Stay tab names unseen rent reminders and issue updates separately for screen readers | `lib/signals.ts` `tabBadgeLabel` | `stay.test.ts` › the tab label names a rent reminder; device: "My Stay, 1 new rent reminder" | verified |
| ACTION-RESULT | A result shows where the action was taken: rent rows inline, the review beside its button, and any other message on a long screen scrolled into view | `lib/ownerAction.ts` `last`; `rent.tsx`; `app/home/[hostelId].tsx`; `components/ui.tsx` `Screen`, `useRevealed` | `apps/mobile/e2e/flats.spec.ts` (date error in view); `resident.spec.ts` (review messages in view); device: inline rent confirmation | verified |
| TEAM-RENT-HIDDEN | A team role without the rent area receives the residents register without rent amounts (PRP-23, open question 3) | `services/residents.ts` `roster` | `hostel-team.test.ts` › a manager…, › a warden…; device API: owner ₹7,000, warden `null`, warden rent tracker 403 | verified |
| APP-AUDIT | The admin console in the app lists the audit log, filtered by action and searched; staff are refused | `app/admin/audit.tsx`, `app/admin/index.tsx` | `apps/mobile/e2e/team.spec.ts`; device: a warden's status change listed under Team Action | verified |
| APP-PERMISSIONS | The release app requests no microphone, overlay or biometric permission | `app.json` `blockedPermissions`, image picker `microphonePermission: false` | `aapt2 dump badging app-release.apk`: location, camera, storage up to API 32, internet and vibrate only | verified |
| APP-ROUTER | Navigation keeps working after Android recreates the activity (font size, display size or language); the release app crashed on the next navigating tap | `lib/router.tsx` `RouterBridge`, `router`; `lib/liveBinding.ts`; 38 call sites import `router` from `@/lib/router` | `apps/mobile/test/liveBinding.test.ts`; device: two font size changes, each followed by a navigating tap, without a crash | verified |
| APP-RECREATE-STATE | After Android recreates the activity, the app returns to the screen the person was on, with the new font size applied; the activity is left to recreate on `fontScale`, because handling it in place keeps text at the old size until a restart | `lib/lastLocation.ts` `locationMemory`; `lib/router.tsx` `RouterBridge` | `apps/mobile/test/lastLocation.test.ts`; device: Listings at font scale 1.3 stayed on Listings in the same process, text 51 px to 67 px, and Back returned to Explore | verified |
| APP-WINDOWS-BUILD | The release APK builds on Windows | `plugins/withCmakeObjectPathMax.js`; `docs/RUN.md` | `gradlew assembleRelease`: BUILD SUCCESSFUL; prebuild writes the CMake argument once | verified |
| APP-LABELS | "1 room type"; an owner's issue update reads "Hostel" once; the warden's Residents row reads "Who lives here, and since when"; the map WebView receives no unsupported style | `app/owner/index.tsx`, `apps/web/app/owner/page.tsx`, the issue screens, `lib/owner.ts` `sectionsFor`, `components/LeafletView.tsx` | `owner.test.ts` › sections by role; device screens | verified |

| Role | Flows on the release APK | Result |
|---|---|---|
| Seeker | Explore list, area search, filter chip, hostel page, Subscribe signed out leads to login, flats list and a flat's public page with the address hidden | pass |
| Resident | Code login, meal skip and undo, rent reminder acknowledged, new review, a flat listed for review | pass |
| Owner | Rent tracker (note-only save, reminder in the app), add-resident form, team member added with the share sheet, issue comment | pass |
| Warden | Sign-in by phone match, hostel menu limited to residents, issues and kitchen, register without rent, issue moved to in progress | pass |
| Admin | Scheduled jobs run, audit log by action, flat approved | pass |
| Staff | Console limited to work queues; `/admin/audit` and `/admin/payouts` answer 403 | pass |

Logcat for the release run holds no JavaScript error once `APP-ROUTER` is in place. The API log's non-2xx responses are
the intended refusals: 403 by role, 429 on the code request limit, and 400 on a flat without an availability date.

| Open | Next | Status |
|---|---|---|
| RENT-REMIND-FLAKE | Late in one full web run, "Remind all unpaid in the app" submitted just after `page.reload()` produced no result and the page kept the earlier flash; the step passed in the other full run and alone twice | open: keep the trace of the next failure to see whether the form posted |

## Native Android, second pass: the flows covered only on the web export (2026-12-06)

The release APK, rebuilt with the fixes below, was driven on the API 37 emulator through the flows that the first pass
covered only on the app's web export. Each step was checked on the screen and against the API log or the device database
(`hostels_device`). To produce a payout, one November bill on `hostels_device` was set to `razorpay_live`; every other bill
there is simulated. Gates: typecheck 4/4; lint 514 files; shared **93/93**; app unit **67/67**; API **385/385**;
app **19/19**; web **104/104**.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| RECEIPT-ADDRESS | A receipt names the hostel's city once, also when the owner typed the city into the address | `packages/shared/src/format.ts` `addressLabel`; `apps/mobile/app/receipt/[id].tsx`; `apps/web/app/account/receipts/[id]/page.tsx` | `format.test.ts` › address line; `apps/mobile/e2e/resident.spec.ts`; `apps/web/e2e/receipts.spec.ts`; device: the receipt ends "Gachibowli, Hyderabad" | verified |
| STALE-RESULT | An action's result leaves with its screen: after the person opens another screen and comes back, the earlier result is gone | `apps/mobile/lib/useClearOnLeave.ts` `useClearOnLeave`; `lib/ownerAction.ts` `useAction`; the My Stay, Profile, hostel, issue, subscribe and hostel life screens | `resident.spec.ts` › a result on My Stay is gone once the resident has been to another screen, which fails with the hook removed; device: no food plan notice after a move was scheduled | verified |
| DEPOSIT-RESULT | A deposit or invite-link result shows in that resident's row on the register; a form check shows at the top of the screen and replaces any earlier result | `app/owner/hostels/[id]/residents.tsx` `rowAction`, `RowResult`; `lib/ownerAction.ts` `useAction` `setError` | `apps/mobile/e2e/deposits.spec.ts`, which fails with the row results disabled; device: "Deposit saved" directly under "Deposit: ₹12,000 received on 6 Dec 2026 by UPI" in the row | verified |
| PAYOUT-RESULT | Generating payouts states how many were made, or that nothing is paid out because no bill was paid through live Razorpay that month, on the website and in the app | `packages/shared/src/format.ts` `payoutsGeneratedText`; `apps/mobile/app/admin/payouts.tsx`; `apps/web/app/admin/actions.ts` `generatePayoutsAction` | `format.test.ts` › payouts generated; `apps/mobile/e2e/team.spec.ts`; `apps/web/e2e/payments.spec.ts`; device: "1 payout for Nov 2026" (collected ₹17,000, fee ₹1,700, net ₹15,300), marked paid, then "Nothing to pay out for Oct 2026" | verified |

| Role | Flows on the release APK | Result |
|---|---|---|
| Seeker | Visit request at a hostel that is not a partner, listed on Profile and withdrawn; Subscribe, the website hand-off page, simulated payment and the plan active on My Stay; the database holds the paid ₹15,000 bill and the active plan | 10/10 |
| Resident | Receipt; food plan change and cancel; move scheduled and cancelled; shared home with an invited housemate, a ₹900 expense split ₹450 each and settled; roommate match without the number, request, number after accept; data export to the share sheet; account deletion with a fresh code, after which no `users` row holds the number | 24/24; the offer code by screenshot and its `offer_claims` row |
| Owner | Enquiry note, call-back and close as Joined; deposit recorded, shown in the row and seen by the resident; expense counted in the month's profit; invite link joined by a resident who signs in with a password; payouts and history; hostel dashboard | 15/15 |
| Admin | Payouts generated for the one live bill and marked paid; a month without real money; food partner added and deactivated | 7/7 |

On the host GPU (gfxstream on Intel Iris Xe), System UI and the app showed "isn't responding" dialogs. The ANR records
show the app's main thread in `DrawFrameTask::drawFrame`, its render thread waiting in `libEGL_emulation.so` for a display
buffer, and the emulator's composer HAL at 96% CPU in the kernel; the emulator later exited with GPU errors. The same flows
on a cold boot with `-gpu swiftshader_indirect` ran without an app ANR, and logcat held no JavaScript error. The website
hand-off code lasts 120 seconds (`HANDOFF_TTL_SECONDS`); Chrome's first-run screens on the cold emulator outlasted it once,
the page said "This link has expired. Open it again from the app.", and Pay on My Stay then opened a working checkout.

| Open | Next | Status |
|---|---|---|
| DEVICE-PHYSICAL | The ANR diagnosis rests on two emulator GPU modes; a physical Android phone settles it | open: run the release APK on a phone |

## Hardening pass: audit fixes, session clock, load and concurrency (2026-12-11)

The release APK was driven through every role by an automated tap sweep on the API 37 emulator (`-gpu swiftshader_indirect`),
with the API request log recorded per tap, and every screen was traced from control to state change. The fixes below follow
from both. Load, scalability and same-key concurrency were measured against `hostels_stress`, a disposable copy of
`hostels_device` grown to 4,812 live hostels, 8,421 room types and 14,436 photos. Gates: typecheck 4/4; lint 514 files;
shared **93/93**; app unit **67/67**; API **385/386** (API-COLD-HOOK below; `account-deletion.test.ts` alone **6/6** twice,
the auth files **48/48**); app **24/24**; web **105/105**.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| SESSION-CLOCK | A session lasts 30 days of wall-clock time whichever way it was issued (code, password, demo login, website hand-off); a pinned app clock never ends it, as with the session lookup and credential pruning | `apps/api/src/services/auth.ts` `createSession` | `apps/api/test/auth.test.ts` › a pinned app clock never ends a session, whichever way it was signed in; the 7 password tests in `auth-modes.test.ts` and `account-deletion.test.ts`, which failed once the real date passed the pinned test clock by 30 days | verified |
| PERIOD-GUARD | Rent, money, the hostel dashboard, admin payouts and the weekly menu show and act on a month or week only once its own data has loaded | `app/owner/hostels/[id]/rent.tsx`, `money.tsx`, `dashboard.tsx`, `menu.tsx`; `app/admin/payouts.tsx` | `apps/mobile/e2e/latest-choice.spec.ts` › while another month loads, the rent rows of the month that was on screen cannot be acted on | verified for rent; unverified for money, dashboard and payouts, which share the guard without a delayed-response test |
| LOAD-LATEST | A screen keeps only its latest load; a response that arrives after a newer load started is discarded | `apps/mobile/lib/useLoad.ts` `useLoad` | none | unverified: no screen on the web export starts a second load while the first is held back |
| MENU-DRAFT | Changing week with unsaved menu edits asks first: Cancel keeps the edits and sends nothing, Discard loads the other week once; a refetch of the same week keeps unsaved edits | `menu.tsx` `toWeek`, `dirty`, `seeded` | `latest-choice.spec.ts` › changing week with unsaved menu edits asks first | verified for the week change; unverified for the same-week refetch, which only pull to refresh on a device triggers |
| MOVE-PICK | The move screen fills the room list, and the room sent, only from the latest hostel picked | `app/move.tsx` `pick` | `latest-choice.spec.ts` › the move screen fills the room list only from the latest hostel picked | verified |
| LOGIN-RETURN | Logging in from a link returns to that screen without stacking it twice, so Back leaves it | `app/login.tsx` `finish` | `apps/mobile/e2e/invite-links.spec.ts` › logging in from an invite link returns to that link once, so Back leaves it | verified |
| JOIN-RETRY | A failed invite lookup offers Try again; only a link the server does not recognise reads as expired | `app/join/[token].tsx` | `invite-links.spec.ts` › a failed invite lookup offers a retry instead of calling the link expired | verified |
| CONFIRM-DESTRUCTIVE | Leaving a shared home, deleting the roommate profile and taking down a flat ask first; Cancel sends no request and the confirmation sends exactly one | `app/households/[id].tsx`, `app/roommates.tsx`, `app/flats/mine.tsx`; `e2e/helpers.ts` `answerConfirm`, `requestsTo` | `households.spec.ts`, `roommates.spec.ts`, `flats.spec.ts` | verified |
| TEAM-LEAVE | A manager or warden leaves a hostel team themselves, on the website and in the app, after confirming | `apps/web/app/owner/actions.ts` `leaveTeamAction`; `apps/web/components/TeamHostels.tsx`; `apps/mobile/components/owner/TeamHome.tsx` `TeamHostelRows` | `apps/web/e2e/hostel-team.spec.ts` › a warden leaves a hostel team themselves; `apps/mobile/e2e/hostel-team.spec.ts`; device: Cancel sent no request, Leave sent one `POST /me/team/{id}/leave` (200) and set `removed_at` | verified |
| PAGE-VIEW | Opening a hostel page records one view, and going Back records none | `app/hostel/[slug].tsx` | `apps/mobile/e2e/seeker.spec.ts`; device: one `POST /hostels/{slug}/view`, `hostel_views` from 0 to 1 | verified |

| Check | Setup | Result |
|---|---|---|
| Read load, 12 hostels | `hostels_device`; 10, 50, 100 and 200 concurrent clients for 15 s each; search, filters, nearby, detail, reviews, menu and areas | ceiling about 530 requests a second; median 28 ms at 10 clients and 318 ms at 200; no errors |
| Read load, 4,812 hostels | `hostels_stress`, the same mix | with the photo index in SEARCH-SCALE: ceiling 94 requests a second, median 209 ms at 10 clients and 2,357 ms at 200, no errors; without it, about 75 a second in a run where one request in ten carried an unsupported sort and was refused with 400 |
| API memory | the process serving `hostels_stress` | 68 MB resident before, 136 MB at peak, 83 MB after two runs |
| One viewer, 50 views at once | `POST /hostels/{slug}/view` | 50 answered 200; `hostel_views` rose by 1 |
| One leave, 50 at once | `POST /me/team/{id}/leave` | `removed_at` written once and unchanged; a later repeat answered 404 |
| One rent payment, 30 at once | `PUT /owner/hostels/{id}/rent/{residencyId}` | 30 answered 200; one row holding ₹4,321 |
| Rate limits at their real values | 150 searches and 12 code requests from one address | 120 answered 200, then 429 with `Retry-After: 60`; 10 answered 200, then 429 with `Retry-After: 3600` |

| Role | Controls tapped | Screens | API calls |
|---|---|---|---|
| Visitor | 76 | 12 | 85 |
| Seeker | 127 | 19 | 165 |
| Resident | 212 | 25 | 517 |
| Owner | 260 | 34 | 490 |
| Warden | 144 | 23 | 213 |
| Admin | 255 | 33 | 571 |
| Staff | 144 | 20 | 184 |

No role makes a call in 20 idle seconds. Every confirm dialog sends nothing before it opens or after Cancel. The only non-2xx
responses are 400s for forms sent empty (a flat listing, a roommate profile), each shown beside its field. The one call over
500 ms was a hostel page at 515 ms on the emulator.

| Open | Next | Status |
|---|---|---|
| SEARCH-SCALE | Each search aggregates rooms, reviews and cover photos across every live hostel, and a first page with more than one page of results repeats it for the total. At 4,812 hostels the cover photo step takes 59 ms; an index on `hostel_photos (hostel_id, sort_order) include (url)` brings it to 11 ms | open: add the index, then limit the aggregates to the hostels on the page |
| OWNER-HOME-FANOUT | The owner home loads each hostel's detail and insights on every return: two calls per hostel plus five | open: one summary request for the home |
| API-COLD-HOOK | In a full API run the first test's `beforeEach` (reset and live hostel fixture) can pass 5 s, and the test body then runs against a half-reset database | open: a longer timeout for that hook, or a warm-up before the first file |
| WEB-EXPORT-CHECKED | The app's web export renders radio options without `aria-checked`; Android receives `accessibilityState` | open: matters only if the web export is ever shipped |
| AUDIT-REMAINING | Medium and low audit findings not yet reproduced: double submit guards, the households pay busy key, Explore "Show more" after a filter change, the review reply and issue status races, the listing photo delete race, editing an unknown flat id, shared busy keys on My Stay, an issue draft cleared on error, the admin refunds stat link, and `Notice` without a live region | open |

## Audit follow-up: screen races, partial failures, view counting and team leave edges (2026-12-13)

The findings left open on 2026-12-11 (AUDIT-REMAINING and the rows beside it) are answered below, each by the test that
exercises it. Load and same-key concurrency were measured again against `hostels_stress` (4,812 live
hostels). Gates: typecheck 4/4; lint 674 files; shared **93/93**; app unit **72/72**; API **389/390**
(API-COLD-HOOK below; `billing.test.ts` alone **17/17**); app **64/64**; web **108/108**.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| BUTTON-GUARD | A button ignores taps while the action it started is still running, so a double tap sends one request | `apps/mobile/components/ui.tsx` `Button` | `sign-in.spec.ts` › switching sign-in views clears the last error and the old code; a double tap sends one code; `resident-life.spec.ts` › Me too keeps an unsent comment, a double tap reports one issue, and a failed reload says so; `admin-ops.spec.ts` › two quick partner toggles both stay, and a double tap on Add creates one partner | verified |
| NOTICE-LIVE | A result message is a polite live region, and on iOS it is read aloud when it appears, since VoiceOver ignores live regions | `apps/mobile/components/ui.tsx` `Notice`, `useRevealed` | none | unverified: no screen reader run on a device |
| OPEN-LINK | A phone, WhatsApp, UPI or web link the phone cannot open says so instead of doing nothing | `apps/mobile/lib/links.ts` `openLink`, used by eight screens | none | unverified: the web export never refuses a URL, so the refusal needs a device without a handler for the link |
| SIGN-IN-GATE | A screen opened from a link asks a signed-out person to log in and returns there after; it is fresh for each account | `apps/mobile/components/SignInGate.tsx` `SignInGate`; `app/food-plan.tsx`, `app/home/[hostelId].tsx`, `app/issue/[id].tsx`, `app/move.tsx` | `resident-life.spec.ts` › screens opened from a link ask a signed-out person to log in, and come back there after | verified |
| STAY-STATES | My Stay shows loading, never an error, while a person who just logged in loads, and runs one change at a time; Not me leaves for My Stay without an empty hostel screen; a tab gone once the stay ended falls back to one the stay has; a review that fails its check after a post shows only the new error | `app/(tabs)/stay.tsx`, `app/home/[hostelId].tsx` | `resident-life.spec.ts` › My Stay shows loading…; › Not me leaves for My Stay…; › a tab that is gone once the stay has ended…; › a review that fails its check after a post shows only the new error | verified |
| ISSUE-DRAFT | Me too keeps an unsent comment, and a failed reload of the issue says so | `app/issue/[id].tsx` | `resident-life.spec.ts` › Me too keeps an unsent comment, a double tap reports one issue, and a failed reload says so | verified |
| SUBSCRIBE-HOLDER | Logging in on the subscribe screen never shows the purchase form to a person who already holds a bed; Pay sends one code; releasing a bed asks first | `app/subscribe/[slug].tsx` | `subscribe.spec.ts` › logging in on the subscribe screen never shows the purchase form to a person holding a bed; Pay sends one code; release asks first | verified |
| EXPLORE-PAGING | Show more waits while changed filters load and adds pages of the search on screen only, on the list and the map; a link that opens Explore with a filter applies it each time it is followed; a suggestion applies its area or opens its hostel | `app/(tabs)/index.tsx`, `apps/mobile/lib/suggest.ts` | `explore.spec.ts` › Show more waits while changed filters load…; › a link that opens Explore with a filter applies it each time it is followed; › tapping a suggestion applies its area, and tapping a hostel suggestion opens it | verified |
| HOSTEL-PAGE | More reviews pages until a short page, through repeated reviews, and starts again after the page reloads; a failed reload of the hostel page says so and keeps the page; the photo counter stays within the photos there are | `app/hostel/[slug].tsx`, `apps/mobile/components/Gallery.tsx` | `explore.spec.ts` › More reviews pages until a short page…; › a failed reload of the hostel page says so and keeps the page… | verified |
| LOCATE-TIMEOUT | Finding the phone's location gives up after 15 seconds and points to the area list on Explore, or to the map on the listing form | `apps/mobile/lib/timeout.ts` `withTimeout`, `LOCATE_TIMEOUT_MS`; `app/(tabs)/index.tsx` `nearMe`; `components/owner/UseMyLocation.tsx` | `apps/mobile/test/timeout.test.ts` (4 tests) | verified for the timer; unverified on a device without a GPS fix |
| MAP-PINS | A hostel map keeps the person in view beside the pins, and linked pins open their hostel even when there is only one | `apps/mobile/lib/leafletMap.ts` `hostelMapPage`, `leafletHtml`; `components/HostelMap.tsx`, `components/LeafletView.tsx` | `apps/mobile/test/stay.test.ts` › a hostel map keeps the person in view beside the pins, and linked pins open their hostel even when there is one | verified |
| FLATS-EDGES | The rent filter searches once typing pauses; an edit link to a missing listing never opens a create form | `app/flats/index.tsx`, `app/flats/new.tsx`, `components/FlatForm.tsx` | `flats.spec.ts` › the rent filter searches once typing pauses, and an edit link to a missing listing never opens a create form | verified |
| OFFER-LINK | An offer with only a link reads as claimed once taken, and a double tap claims it once, in the app and on the website | `app/offers.tsx`; `apps/web/app/offers/page.tsx`, `apps/web/app/offers/actions.ts` | `apps/mobile/e2e/offers.spec.ts` › an offer with only a link reads as claimed, and a double tap claims it once; `apps/web/e2e/offers.spec.ts` › an offer with only a link reads as claimed once taken | verified |
| HOUSEHOLD-PAY | Recording a payment in a shared home asks first, since it cannot be undone; Cancel sends nothing and the confirmation sends one | `app/households/[id].tsx` | `apps/mobile/e2e/households.spec.ts` › a resident starts a shared home; a housemate joins and adds groceries; the resident records paying them | verified |
| ADMIN-FILTER-LATEST | The admin audit, flats, listings and changes screens show only the results of the filter on screen, with loading while another filter loads; older audit entries fetched before a new search never join it | `app/admin/audit.tsx` `loadOlder`; `app/admin/flats.tsx`, `app/admin/listings.tsx`, `app/admin/changes.tsx` | `admin-ops.spec.ts` › older audit entries asked for before a new search never join the new list; › a listing status picked while another loads shows loading, never the previous status cards | verified |
| ADMIN-PAYOUT-MONTH | Payouts generated for one month never show under the month the admin stepped to meanwhile | `app/admin/payouts.tsx` | `admin-ops.spec.ts` › payouts generated for one month never show under the month the admin stepped to meanwhile | verified |
| ADMIN-REFUNDS | The Refunds due count opens the refunds tab, and marking one refunded shows the result on its card | `app/admin/index.tsx`; `app/admin/billing.tsx` `TABS`, `RefundCard` | `admin-ops.spec.ts` › the Refunds due count opens the refunds tab, and marking one refunded says so | verified |
| ADMIN-FLAT-CONFIRM | Taking down a flat, dismissing a report on it and rejecting a live flat ask first; Cancel sends nothing | `app/admin/flats.tsx` | `admin-ops.spec.ts` › taking down, dismissing and rejecting a live flat ask first; cancelling sends nothing | verified |
| ADMIN-FOOD | Two quick partner toggles both stay, each toggle names its partner, and a double tap on Add creates one partner | `app/admin/food.tsx` | `admin-ops.spec.ts` › two quick partner toggles both stay, and a double tap on Add creates one partner | verified |
| REVIEW-REPLY | A reply saved while older reviews load keeps both the reply and the older page | `app/owner/hostels/[id]/reviews.tsx` | `owner-ops.spec.ts` › a reply saved while older reviews load keeps both the reply and the older page | verified |
| ISSUE-CONFLICT | An owner moving an issue someone else just moved is told why and sees where it stands now | `app/owner/issue/[id].tsx` | `owner-ops.spec.ts` › an owner moving an issue someone else just moved sees why, and where it stands now | verified |
| INVITE-SHARE | A closed share sheet shows nothing and a sent invite says so, for team and resident invites; role chips wait while a role change runs | `app/owner/hostels/[id]/team.tsx`, `app/owner/hostels/[id]/residents.tsx`, `apps/mobile/lib/invites.ts` `shareInvite`, `components/owner/parts.tsx` `Choice`, `components/ui.tsx` `Chip` | `owner-ops.spec.ts` › team invite shares…; › resident invite shares… | verified |
| COMMUNITY-DRAFT | A reply sent on one community post keeps the draft typed on another meanwhile | `components/owner/OwnerFeed.tsx` | `owner-ops.spec.ts` › a reply sent on one community post keeps the draft typed on another meanwhile | verified |
| KITCHEN-DAY | The kitchen shows loading for another day, never the previous day's figures under the new date | `app/owner/hostels/[id]/kitchen.tsx` | `owner-ops.spec.ts` › the kitchen shows loading for another day, never the previous day under the new date | verified |
| OWNER-JOIN | Turning on owner tools while signed in offers no other number; signed out it does | `app/owner/join.tsx` | `owner-ops.spec.ts` › turning on owner tools while signed in offers no other number; signed out it does | verified |
| UPSELL-ERROR | A failed reload on a free plan's team, kitchen or menu screen shows the error beside the upgrade card | `app/owner/hostels/[id]/team.tsx`, `kitchen.tsx`, `menu.tsx` | `owner-ops.spec.ts` › a failed reload on a free plan screen shows the error next to the upgrade card | verified |
| LISTING-PIN | A new listing needs a placed pin, by map, drag or current location, before it is created | `components/owner/HostelForm.tsx` `pinned`; `components/owner/PinPicker.web.tsx` | `owner-listing.spec.ts` › needs a placed pin, shows its creation notice once, and keeps room edits through reloads | verified |
| ROOMS-DRAFT | The creation notice shows once; a room added while the reload after it fails says both; an unsaved room edit survives reloads and its card moving, and saving it keeps beds booked meanwhile | `app/owner/hostels/[id]/rooms.tsx` `RoomCard` | `owner-listing.spec.ts` › needs a placed pin, shows its creation notice once, and keeps room edits through reloads | verified |
| LISTING-PHOTOS | Photo actions wait for each other; a save keeps photos removed meanwhile; each result shows once, beside the control used | `app/owner/hostels/[id]/listing.tsx` `photoBusy`, `atSave` | `owner-listing.spec.ts` › photo changes wait for each other, a save keeps photos removed meanwhile, and each result shows once | verified |
| PLAN-RESULT | A plan change that went through shows even when the hostel reload after it fails | `app/owner/hostels/[id]/plan.tsx` | `owner-listing.spec.ts` › a plan change that went through shows even when the hostel reload after it fails | verified |
| RETURN-RELOAD | The plan screen, My Stay and subscribe reload when the app returns from the browser, where payment happens | `apps/mobile/lib/useLoad.ts` `useReloadOnReturn`; `plan.tsx`, `app/(tabs)/stay.tsx`, `app/subscribe/[slug].tsx` | `owner-listing.spec.ts` › the plan screen, My Stay and subscribe reload when the app comes back from the browser | verified |
| OWNER-HOME-PARTIAL | A hostel whose detail or insights fail to load is marked on its own card, with Try again; the rest of the owner home still shows | `app/owner/index.tsx` | `owner-listing.spec.ts` › one hostel that fails to load is marked on its own card; the rest of the home screen still shows | verified |
| TEAM-LOGIN | A manager or warden who logs in reaches their hostels without being turned away while `/me` loads | `apps/mobile/lib/auth.tsx` `signIn`; `components/owner/Gate.tsx` `RoleGate` | `owner-listing.spec.ts` › a hostel manager who logs in reaches their hostels without being turned away first | verified |
| TEAM-LEAVE-API | A member leaves only their own place, once, and only signed in; the owner can add them back | `apps/api/src/services/hostel-team.ts` `leaveTeam` | `apps/api/test/hostel-team.test.ts` › a member leaves only their own place, once, signed in; the owner can add them back | verified |
| TEAM-LEAVE-APP | In the app a cancelled leave sends nothing, a failed leave keeps the hostel and shows why, and after leaving Profile no longer offers team access | `components/owner/TeamHome.tsx` `TeamHostelRows`; `app/(tabs)/profile.tsx` | `apps/mobile/e2e/hostel-team.spec.ts` › a cancelled leave sends nothing, a failed one keeps the hostel and says why, and afterwards the app stops offering it | verified |
| TEAM-LEAVE-WEB | On the website a dismissed leave keeps the hostel and sends nothing; a leave already made in another tab is refused on the account page | `apps/web/components/TeamHostels.tsx`; `apps/web/app/owner/actions.ts` `leaveTeamAction` | `apps/web/e2e/hostel-team.spec.ts` › a dismissed leave keeps the hostel, and a leave already made in another tab is refused on the account page | verified |
| VIEW-RULES | A draft or pending hostel counts no views and starts once approved; a visitor, signed in or not, counts again only after the half hour | `apps/api/src/services/insights.ts` `recordView` | `apps/api/test/rate-limits.test.ts` › a draft or pending hostel counts no views; it starts counting once approved; › a visitor, signed in or not, counts again only once the half hour has passed | verified |
| VIEW-APP | Each hostel opened in the app records its own view; a refused view leaves the page as it was | `app/hostel/[slug].tsx` | `apps/mobile/e2e/seeker.spec.ts` › each hostel opened counts its own view, and a refused view leaves the page as it was | verified |
| VIEW-WEB | The website's property page records one view per open, a reload included, and opening another hostel records that one | `apps/web/components/RecordView.tsx` `RecordView` | `apps/web/e2e/search.spec.ts` › the property page records one view per open, and opening another hostel records that one | verified |
| SEARCH-SCALE | Search reads the cover photo only for the hostels it returns, after the page limit; the cover is the first photo in order, the lower id on a tie | `apps/api/src/services/search.ts` `coverPhoto`, `searchHostels` | `apps/api/test/seeker.test.ts` › each hostel shows one cover, the first photo, whatever its photo count, on every page | verified |

| Check | Setup | Result |
|---|---|---|
| Read load, 4,812 hostels | `hostels_stress` with SEARCH-SCALE in place; the mix of 2026-12-11; 10, 50, 100 and 200 concurrent clients for 15 s each | ceiling 114 requests a second, from 94; median 127 ms at 10 clients and 1,878 ms at 200, from 209 ms and 2,357 ms; p99 2,208 ms at 200; 6,072 requests, no errors |
| API memory | the process serving `hostels_stress` | 82 MB working set after the run |
| One refund, 20 at once | `POST /admin/payment-exceptions/{id}/refunded` | one 200 and nineteen 409; one audit entry |
| One review reply, 20 at once | `POST /owner/reviews/{id}/reply` | one 200 and nineteen 409 |
| One issue move, 20 at once | `POST /issues/{id}/updates` from `open` to `acknowledged` | one 200 and nineteen 409; the issue moved once |
| One comment, 20 at once | `POST /posts/{id}/comments` with the same body | twenty 201; one comment stored |
| One offer claim, 20 at once | `POST /offers/{id}/claim` | twenty 200; one claim row; the claim count rose by 1 |
| One month's payouts, 10 at once | `POST /admin/payouts/generate` | ten 200; no payout repeated |
| One food partner, 20 at once | `POST /admin/food-partners` with the same name | twenty 201; twenty partners stored (FOOD-PARTNER-DUP) |
| One room save, 10 at once | `PATCH /owner/rooms/{id}` from 4 beds free to 5 | ten 200; 14 beds free (ROOM-SAVE-REPEAT) |

| Open | Next | Status |
|---|---|---|
| API-COLD-HOOK | Forty consecutive resets with the live hostel fixture take 0.9 to 1.1 s each. A `beforeEach` passes 5 s only while the Postgres container's checkpoint syncs the files that each `TRUNCATE` creates: 9,572 and 17,875 files, taking 58 s and 31 s, in the container log during the stalled runs. The stalled files pass when run again (`hostel-team.test.ts` 12/12; with `account-deletion.test.ts` 18/18; `billing.test.ts` 17/17) | open: reset with `DELETE` in dependency order in `truncateAll` (`apps/api/src/db/seed.ts`), or run the disposable test container with `fsync=off` |
| FOOD-PARTNER-DUP | `addFoodPartner` (`apps/api/src/services/food.ts`) inserts without a uniqueness rule, so twenty identical requests at once store twenty partners. The button guard stops a double tap in the app, not a retried request or a second admin | open: a unique index on the trimmed, lowercased name, answered with 409 through `isUniqueViolation`; a schema change |
| ROOM-SAVE-REPEAT | `updateRoomType` (`apps/api/src/services/listings.ts`) applies beds free as a difference from `bedsAvailableWas`, so each repeat of one request applies it again: ten identical saves from 4 to 5 left 14 | open: an idempotency key per save, or a version check on `bedsUpdatedAt` |
| SEARCH-AGGREGATES | The room and review aggregates still span every live hostel on each search | open: limit them to the hostels on the page |
| OWNER-HOME-FANOUT | The owner home loads each hostel's detail and insights on every return: two calls per hostel plus five | open: one summary request for the home |
| WEB-EXPORT-SELECTED | The app's web export renders a selected chip without `aria-selected`; Android receives `accessibilityState` | open: matters only if the web export is ever shipped |
| PHOTO-BUSY-KEY | The listing screen keeps one busy key, so a photo action that finishes during a Save re-enables the photo buttons before the Save ends | open: a busy state per area |
| TEAM-STALE-WORDING | A leave already made elsewhere is refused with "Team membership not found" | open: plainer wording in `leaveTeam` |

## Open findings: repeated requests, team leave edges, the listing busy state and Android refusals (2026-12-18)

The rows left open on 2026-12-13 are answered below, each by the test that exercises it. Gates: typecheck 4/4; lint
676 files; shared **98/98**; app unit **75/75**; API **398/398** in 336 s, after one earlier run stalled in `receipts.test.ts` (API-COLD-HOOK below);
app **65/65**; web **108/108** in one run. The native pass ran the release APK built from this branch on
`emulator-5554` (API 37) against `hostels_device`.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| FOOD-PARTNER-DUP | One food partner per name, whatever its case or surrounding spaces; a duplicate add or rename is refused with 409 and stores nothing | `apps/api/src/db/schema.ts` `food_partners_name_unique` on `lower(btrim(name))`, `migrations/0029_gifted_wendigo.sql`; `apps/api/src/services/food.ts` `addFoodPartner`, `updateFoodPartner` | `apps/api/test/food-partners.test.ts` (3 tests), twenty identical adds at once included | verified |
| ROOM-SAVE-REPEAT | A room save carries one id per opened form; a repeat of an applied save returns the room as it stands and changes no bed, a refused save leaves its id unused | `room_types.last_save_id`, `migrations/0030_many_wendigo.sql`; `packages/shared/src/schemas.ts` `roomTypeUpdateSchema.saveId`; `apps/api/src/services/listings.ts` `updateRoomType`; `packages/shared/src/ids.ts` `newSaveId`; `apps/mobile/app/owner/hostels/[id]/rooms.tsx` `RoomCard`; `apps/web/app/owner/hostels/[id]/rooms/page.tsx`, `apps/web/app/owner/actions.ts` `updateRoomAction` | `apps/api/test/listings.test.ts` › ten identical saves sent at once change the beds once; › a repeated save after a booking leaves the booking in place, and a new save still applies; › a refused save keeps its id unused, so the corrected retry applies; › a save id must be 8 to 64 characters and is never returned; `packages/shared/test/schemas.test.ts` › room save ids (2 tests) | verified |
| ROOM-TYPE-FIELDS | A room type in any reply, the tenant's own subscription included, lists its public fields only | `apps/api/src/services/mappers.ts` `toRoomType`; `apps/api/src/services/subscriptions.ts` `mySubscription` | `listings.test.ts` › a save id must be 8 to 64 characters and is never returned | verified |
| TEAM-STALE-WORDING | A leave already made elsewhere, or by another request at the same moment, is refused with "You are not a member of this team."; of five leaves at once one succeeds | `apps/api/src/services/hostel-team.ts` `leaveTeam` | `apps/api/test/hostel-team.test.ts` › a member leaves only their own place, once, signed in; the owner can add them back; › five leaves sent at once succeed once; `apps/web/e2e/hostel-team.spec.ts` › a dismissed leave keeps the hostel, and a leave already made in another tab is refused on the account page | verified |
| TEAM-LEAVE-NAME | The website names the hostel left from the API reply, not from a form field | `leaveTeam` returns `hostelName`; `packages/shared/src/client.ts` `me.leaveTeam`; `apps/web/app/owner/actions.ts` `leaveTeamAction`; `apps/web/components/TeamHostels.tsx` | `hostel-team.test.ts` › a member leaves only their own place, once, signed in; the owner can add them back; `apps/web/e2e/hostel-team.spec.ts` | verified |
| PHOTO-BUSY-KEY | Photo actions and the details Save each keep their own busy state, so a Save that ends while a photo change runs leaves the photo buttons locked until it ends | `apps/mobile/app/owner/hostels/[id]/listing.tsx` `photo`, `runPhoto` | `apps/mobile/e2e/owner-listing.spec.ts` › a save that ends while a photo change is running keeps the photo buttons locked until it ends | verified |
| NETWORK-WORDING | A request that gets no answer reads as a network failure on every platform; Android's native fetch rejects with a plain `Error`, which the app showed as `fetch failed: java.net.ConnectException` | `packages/shared/src/client.ts` `request` | `packages/shared/test/client.test.ts` (3 tests); device: a leave that cannot reach the server says why and keeps the hostel | verified |
| LOCATE-DECLINED | A location request the phone declines, as when the owner answers No thanks to the location accuracy prompt, shows the screen's guidance instead of the platform message | `apps/mobile/lib/timeout.ts` `withLocateTimeout`; `components/owner/UseMyLocation.tsx`; `app/(tabs)/index.tsx` `nearMe` | `apps/mobile/test/timeout.test.ts` › withLocateTimeout (3 tests) | verified for the mapping; unverified on a device after the fix, since the emulator answered from its cached fix in the final run |
| SEARCH-AGGREGATES | The room and review aggregates are computed once for all live hostels | `apps/api/src/services/search.ts` `ctes` | measured below | kept: a lateral aggregate per hostel is 3.3 times slower on a citywide search |

| Device check, `emulator-5554` | Result |
|---|---|
| Cold start to first frame, three runs | 3,716, 3,344 and 2,431 ms |
| A UPI payment on a phone with no UPI app (OPEN-LINK) | says so and stays in the app |
| Leave a hostel team (TEAM-LEAVE-APP) | Cancel sends nothing; offline, the reason shows and the hostel stays; the retry sends one call and Profile stops offering the team |
| My Stay and the plan screen return from the browser (RETURN-RELOAD) | nothing is sent while away; both reload on return |
| Use my current location with a fix (LISTING-PIN) | the pin moves to 17.44010, 78.34890 |
| Refunds due count (ADMIN-REFUNDS) | opens the refunds tab; Mark refunded asks first, sends one call and records the refund |
| Memory and stability | 164 MB PSS after the run; no crash or ANR |

| Check | Setup | Result |
|---|---|---|
| One room save, 10 at once, one save id | `PATCH /owner/rooms/{id}` from 5 beds free to 4 | ten 200; 4 beds free. The same burst without an id ends at 0 free, with five 400 |
| One food partner, 20 at once | `POST /admin/food-partners` with the same name | one 201 and nineteen 409; one partner stored |
| Search aggregates, 4,812 live hostels | `hostels_stress`; rent order, page of 20 | one area: 9.9 ms as computed, 8.5 ms per hostel; citywide: 9.8 ms as computed, 32.0 ms per hostel |

| Open | Next | Status |
|---|---|---|
| API-COLD-HOOK | `setDefaultTimeout` in the test preload, and `timeout` under `[test]` in `bunfig.toml`, reach only the first test file of a run; only the command line `--timeout` reaches every file. The stall reproduced in one of the two full runs, in `receipts.test.ts` | open: `bun test --timeout 60000` as the documented API gate, or a reset in `truncateAll` that creates no new files |
| OWNER-HOME-FANOUT | The owner home loads each hostel's detail and insights on every return; the website shows every insight field, so one summary request needs a new endpoint for both clients | open |
| WEB-EXPORT-SELECTED | A selected chip has `role=button`, where `aria-selected` is not valid; `aria-pressed` is the fitting attribute and React Native does not type it | open: matters only if the web export is ever shipped |

## Test database reset (2026-12-18)

The API tests reset the database with deletes inside one transaction that pauses foreign key checks, in place of a
truncate of every table. Gates: typecheck 4/4; lint 677 files; shared **98/98**; API **401/401** in two consecutive runs
of 98.2 s and 96.1 s, against 336.5 s with the truncate. The browser suites rebuild their database through `db:reset`,
which keeps the truncate, so they were not rerun.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| API-COLD-HOOK | A test reset completes well inside the hook limit, empties every table and leaves foreign keys enforced | `apps/api/test/helpers.ts` `resetDb`; `apps/api/src/db/index.ts` `DB_POOL_SIZE` | `apps/api/test/reset.test.ts` › empties every table after a full seed, including rows that reference each other; › foreign keys are enforced again once the reset has committed; › ten resets of an empty database stay within the budget | verified |

| Check | Setup | Result |
|---|---|---|
| Reset cost, 57 tables, empty | 30 runs each on `hostels_test` | truncate: median 606.6 ms, max 674.7 ms; deletes: median 1.3 ms, max 18.9 ms |
| Budget test on the truncate reset | the committed `resetDb` restored for one run | fails at the 5 s test limit |
| Foreign key test on a session-wide setting | `set local` changed to `set` for one run | fails: an insert on one pooled connection skips the key check |

## Load test, dependency upgrades and shared state across API instances (2026-12-18)

`bun run load` in `apps/api` drives the public read paths against a running API, with its targets read from the API
(areas, slugs, coordinates) and its limits from `LOAD_*` settings, and exits 1 when a level breaks a limit. Request
limits, the page view count and the scheduled jobs are shared through Postgres, and photos can live in an S3 compatible
bucket, so several API instances behave as one. Gates: typecheck 4/4; lint 683 files; shared **98/98**; API **425/425**
with the S3 contract against MinIO; website browser **108/108**; app browser **65/65**.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| LOAD-TEST | A repeatable load test of the public read paths that fails when p95 latency or the error rate passes its limit | `apps/api/src/scripts/load-test.ts`; `apps/api/src/scripts/load-stats.ts` `percentile`, `weightedPick`, `summarise`, `breaches` | `apps/api/test/load-stats.test.ts` (4 tests); the runs below | verified |
| SEARCH-SHARING-COST | Search computes each hostel's sharing types only for the hostels a page returns, from the rooms that match the room filters | `apps/api/src/services/search.ts` `sharingTypes` | `listings.test.ts` › summaries carry the cheapest matching room, beds free and the cover photo (sharing and rent filters added) | verified |
| DEP-ADVISORIES | Runtime dependencies carry no known critical or high advisory reachable from a request | `apps/web/package.json` `next` 15.5.31; `apps/api/package.json` `hono` ^4.13.27, `sharp` ^0.35.6 | the full API suite (uploads decode through sharp) and both browser suites on the upgraded tree | verified |
| SHARED-LIMITS | Sign-up, login, OTP, write and upload limits hold across every API instance and survive a restart | `apps/api/src/services/request-limits.ts` `take`, `takeShared`; `rate_limit_windows` (migration `0031`); `apps/api/src/lib/rate-limit.ts` `store` per rule, `limitKey` | `shared-state.test.ts` › a concurrent burst against one subject admits exactly the limit; › every shared rule stores its window; › a window restarts at one once it expires; `rate-limits.test.ts` | verified |
| SHARED-VIEWS | A visitor's page view counts once per half hour across every API instance | `apps/api/src/services/request-limits.ts` `seenWithin`; `apps/api/src/services/insights.ts` `recordView` | `shared-state.test.ts` › concurrent views from one visitor record exactly once until the window passes | verified |
| JOBS-LOCK | Only one API instance at a time runs the scheduled jobs | `apps/api/src/services/jobs.ts` `runScheduledJobs`, `JOBS_LOCK_KEY` | `shared-state.test.ts` › another holder of the jobs lock makes this instance skip the run; › concurrent runs leave the lock free | verified |
| LIMIT-PRUNE | Expired limit and view windows are deleted by the jobs | `apps/api/src/services/request-limits.ts` `pruneRateLimits`; `runJobs` `prunedRateLimits` | `shared-state.test.ts` › pruning removes only expired windows | verified |
| S3-PHOTOS | Photos can be kept in an S3 compatible bucket chosen by `STORAGE=s3`, and production refuses an incomplete S3 configuration | `apps/api/src/lib/storage.ts` `S3Storage`, `storageFromEnv`, `S3_SETTINGS`; `apps/api/src/lib/config-check.ts` | `storage.test.ts`: the same contract on local disk and on MinIO (13 tests with `S3_TEST_ENDPOINT`, 8 without); config check cases | verified |
| SEARCH-READ-MODEL | A per-hostel ranking kept current on each room and review change, so a search reads one page from an index instead of ranking every live hostel | none | none | open: ratings are stored per hostel (RATING-TOTALS); a whole-city search still adds up the rooms of every live hostel and sorts them all |
| DEP-DRIZZLE-ZOD | `drizzle-orm` 0.36.4 and `zod` 3.25.76 advisories | none | none | open: not reachable (identifiers come only from the schema; bodies are capped at 1 MB); upgrade as its own change |
| MIGRATION-0029-DUPLICATES | Migration `0029` refuses a database that already holds food partners whose names differ only in case or spaces | none | the `hostels_stress` run below | open: a real instance merges such partners before upgrading |
| LOAD-SOAK | Thirty minutes of steady load with memory, connections and latency sampled through the run | `bun run load` with thirty one-minute levels of 50 clients | the soak run below | verified: no latency drift, memory flat, connections constant |
| LEGAL-PAGES | Privacy, terms and refund pages reachable from every website page and from the app's sign-in and profile screens, holding no policy text until the owner approves it | `packages/shared/src/legal.ts` `LEGAL_PAGES`; web `app/privacy`, `app/terms`, `app/refunds`, `components/LegalPending.tsx`, `SiteFooter` legal column; app `components/LegalLinks.tsx` on `login.tsx` and `(tabs)/profile.tsx` | web `e2e/legal.spec.ts` (3 tests: footer link to each page, noindex, no accessibility problems, no cookie or browser storage when signed out); app `e2e/legal.spec.ts` (2 tests) | verified: placeholder pages |
| LEGAL-PROVIDERS | Every third party the API calls or a website page may reach is named in the provider list the privacy notice will publish | `packages/shared/src/legal.ts` `LEGAL_PROVIDERS`, `hostCovered` | web `test/legal.test.ts` (6 tests: API `fetch` hosts, CSP origins, map tiles and the app's map library, wildcard matching, page placeholders); fails when the unpkg entry is removed | verified |
| LEGAL-TEXT | The approved privacy notice, terms and refund policy | none | none | open: needs the operator's identity, address, grievance officer, retention period and refund rules from the owner, then approval |
| LEGAL-CONSENT | A new account accepts the terms and privacy notice at sign-up, and the acceptance is recorded with its version | none | none | open: built once the text in LEGAL-TEXT is approved |

| Check | Setup | Result |
|---|---|---|
| Default search, one client | `EXPLAIN ANALYZE` on `hostels_stress`, 4,812 live hostels, 8,421 room types | 29.4 ms with sharing types aggregated over every room; 14.0 ms computed per returned row; same rows and values |
| Where the time goes under load | 50 clients; `docker stats` and `pg_stat_activity` sampled | Postgres 690 to 703% of 8 CPUs, the API about 38%; the search statement was active in 64 of 72 samples |
| Prepared statements | the same search 200 times each way | 12.88 ms unprepared, 12.09 ms prepared; not adopted |
| Load, one instance, before | `bun run load`, levels 10, 50, 100, 200, 15 s each | 145, 134, 139, 133 requests a second; p95 138, 519, 862, 2,004 ms; no errors |
| Load, one instance, after | the same run | 153, 151, 186, 200 requests a second; p95 129, 449, 668, 1,249 ms; no errors |
| Load, three instances | the same run through a round robin proxy over three API processes on one machine | 228, 188, 195, 196 requests a second; p95 87, 582, 902, 2,084 ms; no errors; the 200 client level exceeds 1,000 ms |
| Limits across instances | 30 sign-ups from one address spread 10, 10, 10 over three instances | 10 admitted, 20 refused; after restarting all three, 0 of 30 admitted while the window lasts |
| Photos across instances | one object written to the MinIO bucket, read from each instance | 200, 200, 200 |
| Views across instances | one visitor, one view request to each of three instances at once | the stored count rose by exactly 1 |
| Mutations | view guard removed; jobs lock ignored; S3 missing key not mapped to null | each fails its test |
| Upgrade with duplicate partner names | migration `0029` on `hostels_stress` | refused: 20 rows named "race kitchen mxlmevkn" made by a concurrency probe; applied after 19 unreferenced copies were removed |
| Dependency audit | `bun audit` before the upgrades | 88 advisories, 5 critical, 33 high; the reachable ones were `next`, `sharp` and `hono` |
| Breaking point, one instance | levels 200, 400, 800, 1,600 for 15 s each, 10 s client timeout | 188, 181, 211, 266 requests a second; p95 1,501, 3,176, 5,204, 10,028 ms; no errors up to 800 clients; at 1,600, 1,903 of 3,987 requests timed out |
| Database restart under load | 20 clients for 120 s; `docker restart` of Postgres at 35 s | 23 errors in the 10 s around the restart (21 answered 500 with the generic body, 2 timed out); none before or after; `/ready` answered 200 without restarting the API |
| Website pages under load | production build; home, search, area and hostel pages at 10, 25, 50, 100 clients | 45, 57, 53, 54 pages a second; p95 356, 659, 1,434, 2,851 ms; no errors |
| Soak, one instance | 50 clients for 30 minutes as thirty 60 s levels; API memory and Postgres connections sampled every 30 s | 182,888 requests, no errors; p95 811 ms averaged over the first five minutes and 773 ms over the last five (range 494 to 1,388 ms, the slowest minutes overlapping other work on the same machine); API memory 97 to 122 MB after warm-up and 97 MB at the end; 10 database connections throughout; `/ready` 200 afterwards |

## Search at realistic data sizes (2026-12-19)

`bun run bench:search` in `apps/api` fills a disposable `*_scale` database with synthetic live hostels spread over 60
Hyderabad areas, unevenly as real areas are, each with one to four room types, three photos and up to fifteen reviews
from real stays, and prints the median time of each search shape. A search adds up rooms and reviews only for the
hostels its filters match, counts its total in the same statement, and reuses the mean rating that anchors the ranking
for a minute; API sessions run with just-in-time compilation off. Gates: typecheck 4/4; lint 693 files; shared 98/98; website unit 27/27; app unit 75/75; API 422/422; website browser 111/111; app browser 67/67.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| SEARCH-CANDIDATES | A search aggregates rooms and reviews only for the hostels its hostel filters match, and returns its total from the same statement | `apps/api/src/services/search.ts` `ctes` (`cand`), `searchHostels` (`count(*) over ()`) | `seeker.test.ts` › room and rating filters give the same total on every page, past the end and when nothing matches; › a page past the end still reports the real total; fails when the total is taken from the page's rows | verified |
| SEARCH-RANK-ANCHOR | The mean rating that anchors the ranking score is recomputed at most once a minute per API process, while each hostel's own rating and review count stay live | `search.ts` `ratingPrior`, `RATING_PRIOR_TTL_MS`, `clearRatingPrior`; `test/helpers.ts` `resetDb` | `seeker.test.ts` › the ranking anchor is reused for a minute while each hostel shows its new rating at once; fails when the cache is disabled | verified |
| DB-JIT-OFF | API database sessions do not use just-in-time compilation | `apps/api/src/db/index.ts` `createDb` (`connection: { jit: 'off' }`) | the full API suite; the scale runs below | verified |
| AREA-INDEX | An area search finds its hostels through an index | `schema.ts` `hostels_live_area_idx` on `lower(area)` for live hostels; migration `0032` | the scale run below: a small area at 50,000 hostels, 40 ms without the index, 24 ms with it | verified |
| FK-HOT-INDEXES | The per-user and per-hostel lists on everyday screens read through an index | `schema.ts` `issues_reporter_idx`, `visit_requests_user_idx`, `owner_invoices_hostel_idx`, `residencies_subscription_idx`; migration `0032` | the full API suite on the migrated schema | verified |
| SCALE-BENCH | A repeatable benchmark of every search shape at growing data sizes, refusing any database not named `*_scale` | `apps/api/src/scripts/search-bench.ts`, `apps/api/src/scripts/scale-data.sql` | the runs below; refused a database named `not_disposable` with exit 1 | verified |
| FK-UNINDEXED-REST | Foreign key columns without an index, read only by the account export and deletion or by deletes of a parent row | none | the catalogue query below | open: 44 columns; deleting 375,000 residencies took over two minutes because `reviews.residency_id` has no index |
| FLAKE-SEEKER-RATING | `seeker.test.ts` › a single 5★ review does not outrank many good ones | none | 1 failure in 8 runs: the test ran 5.5 s, past the 5 s default, and the next reset removed its data | open: normally 1.3 s; recurs, then the fixture is shortened or the test sets its own limit |

| Check | Setup | Result |
|---|---|---|
| Search, 5,000 hostels (12,500 rooms, 37,476 reviews) | median of 25 runs per shape, one at a time | before: whole city 123 ms, big area 353, small area 219, text 183, near me 146, sharing and food 162, rated 4 and up 75; after: 78, 31, 9, 38, 39, 65, 50 |
| Search, 20,000 hostels (150,000 reviews) | median of 11 runs | before: whole city 533 ms, big area 508, small area 498, text 530; after: 319, 110, 23, 149 |
| Search, 50,000 hostels (375,000 reviews, 359 MB) | median of 11 runs | before: whole city 2,223 ms, big area 1,651, small area 1,529, text 1,718; after: 961, 288, 40 (24 with the area index), 437 |
| Where a whole-city search spends its time | `EXPLAIN ANALYZE`, 50,000 hostels | review totals 860 ms, room totals 260 ms, of 1,324 ms |
| Just-in-time compilation | one whole-city search, 5,000 hostels, per-candidate form | 600 to 680 ms with it, 200 to 250 ms without |
| HTTP load, 5,000 hostels | `bun run load`, 10, 50, 100, 200, 400 clients, 15 s each, one API instance | before: 20, 20, 21, 27, 53 requests a second; p95 1,095, 3,521, 6,727, 10,114, 10,124 ms; 316 of 407 and 794 of 801 requests failed at 200 and 400 clients. after: 47, 51, 62, 65, 88 requests a second; p95 591, 1,473, 2,760, 5,853, 8,592 ms; no errors |
| What bounds the load | 10 clients for 20 s, `docker stats` and `pg_stat_activity` every 2 s | Postgres 760 to 790% of 8 CPUs; almost every active statement was a whole-city search |
| Foreign keys without an index | catalogue query over `pg_constraint` and `pg_index` | 48 columns; the 4 that everyday screens filter on are indexed by migration `0032` |

## Stored rating totals (2026-12-19)

`hostel_ratings` holds the count and the sum of each hostel's counted reviews. Every write that changes which reviews
count (a review posted or edited, a review hidden or shown, a rent record that corroborates an owner-added stay)
recounts that hostel in the same transaction, under a per-hostel advisory lock, so the last writer sees every commit.
Search reads the totals by hostel key; the rating rule lives in `apps/api/src/db/hostel-ratings.ts` beside the
recount. Gates: typecheck 4/4; lint 694 files; shared 98/98; website unit 27/27; app unit 75/75; API 426/426; website browser 111/111; app browser 67/67.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| RATING-TOTALS | Each hostel's counted review count and rating sum are stored and kept current by every write that changes them | `schema.ts` `hostelRatings`; `db/hostel-ratings.ts` `refreshHostelRating`, `refreshAllHostelRatings`; `services/residents.ts` `recordRent`, `upsertReview`, `moderateReview`; `db/seed.ts` `seed` | `hostel-ratings.test.ts` › after a full seed every hostel holds the totals a recount gives; › reviews posted and then edited at the same moment leave the totals equal to a recount (fails 3 of 3 runs without the lock); `resident-trust.test.ts` › search shows the same stars as the page: counted once rent backs the stay, dropped while hidden, back when shown; removing any one recount fails a test | verified |
| RATING-BACKFILL | Existing hostels receive their totals when the table is created | migration `0033` backfill statement | `hostel-ratings.test.ts` › the backfill in the migration gives the same totals as a recount | verified |
| SEARCH-RATINGS-READ | Search and the ranking anchor read the stored totals instead of every review | `search.ts` `ctes` (`rv`), `ratingPrior` | the search suites; the runs below | verified |

| Check | Setup | Result |
|---|---|---|
| Search, 5,000 hostels | `bun run bench:search`, median of 11 runs | whole city 38 ms, page 5 50, big area 18, small area 8, text 21, near me 18, sharing and food 34, rated 4 and up 7 |
| Search, 20,000 hostels | median of 11 runs | whole city 156 ms (319 before), big area 50 (110), small area 13 (23), text 75 (149), rated 4 and up 17 |
| Search, 50,000 hostels (284 MB) | median of 11 runs | whole city 383 ms (961 before), big area 105 (288), small area 15 (24), text 189 (437), near me 185, sharing and food 322, rated 4 and up 34 |
| A misestimated candidate set | `EXPLAIN ANALYZE`, big area at 50,000 hostels, totals joined through the candidate set | the planner expected 250 candidates, found 6,455 and rescanned them per row: 7,691 ms; joined by hostel key: 171 ms |
| HTTP load, 5,000 hostels | `bun run load`, 10, 50, 100, 200, 400 clients, 15 s each, one API instance | 107, 119, 125, 127, 137 requests a second (47, 51, 62, 65, 88 before); p95 215, 631, 1,286, 2,864, 4,920 ms; no errors |

## Signed-in load, the request log, the resident menu and input handling on every route (2026-12-20)

`bun run load:journeys` in `apps/api` signs seekers, residents and owners in through the stubbed OTP and makes the
requests their screens make, writes included, timing each step. It refuses an API whose OTP is not stubbed, and given
the API's log file it also fails on any 5xx answer, unexpected log line or leaked session token. Request log lines mask
invite tokens and upload signatures. A resident's menu reads in four rounds of queries for any length from 1 to 14 days.
`api-surface.test.ts` sends every route an empty body, malformed bodies, hostile ids and null characters as an
anonymous caller and as each role, and holds the shared client and the router to each other. Gates: typecheck 4/4; lint 700 files; shared 98/98; website unit 27/27; app unit 75/75; API 445/445; website browser 110/111, the one failure a page load cut off by system sleep (`net::ERR_NETWORK_IO_SUSPENDED`), and 23/23 when the design and search specs reran; app browser 67/67.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| LOG-REDACT | Request log lines never carry an invite token or the signature of a signed upload link | `apps/api/src/lib/log-redact.ts` `redactRequestLine`; `apps/api/src/app.ts` request logger | `request-log.test.ts` (4 tests: invite view and claim, signed link with its expiry kept, look-alike parameters unchanged, the app's own log); fails without the masking | verified |
| LOAD-JOURNEYS | A repeatable signed-in load test of the seeker, resident and owner journeys, writes included, that fails when p95 latency or the error rate passes its limit | `apps/api/src/scripts/load-journeys.ts`; `apps/api/package.json` `load:journeys` | the run below | verified |
| LOAD-LOG-SCAN | A load run reads the API's log and fails on any 5xx answer, stack trace, unexpected line or session token | `apps/api/src/scripts/load-log.ts` `scanApiLog`, `logProblems` | `load-log.test.ts` (4 tests); the run below | verified |
| MENU-ROUND-TRIPS | A resident's menu reads in four rounds of queries, one read of the scheduled move serving every day | `apps/api/src/services/food.ts` `myMenu`, `hostelOn` | `food-moves.test.ts` › the menu follows a scheduled move from its date, across a week boundary; fails when the move is applied to every day | verified |
| API-SURFACE-SWEEP | Every route answers an anonymous caller and each role, with empty and malformed bodies, hostile ids and null characters, without a server error, and every refusal carries a listed error code | `apps/api/test/api-surface.test.ts` | `api-surface.test.ts` › every route (8 tests) | verified |
| API-NULL-CHARACTER | A null character in the address, the query or any JSON field is refused with 400 `validation` before any lookup | `apps/api/src/app.ts` address guard; `apps/api/src/lib/validate.ts` `nullCharacterPaths`, `parseBody` | `api-surface.test.ts` › a null character in an address, a query or a JSON field is refused as invalid input; answered 500 before | verified |
| API-EMPTY-PATCH | An empty edit of a hostel or a food partner answers with the record unchanged | `apps/api/src/services/listings.ts` `updateHostel`; `apps/api/src/services/food.ts` `updateFoodPartner` | `api-surface.test.ts` › an empty update changes nothing and answers with the record as it is; answered 500 before | verified |
| API-CONTENT-TYPE | Moderating an unknown kind of content is refused with 400 `validation` | `apps/api/src/routes/admin.ts` `POST /admin/content/:type/:id/:action` (`parse`) | `api-surface.test.ts` › moderating an unknown kind of content is refused as invalid input; answered 500 before | verified |
| CLIENT-ROUTE-PARITY | Every shared client method reaches a route, and every route has a client method apart from four server-only ones | `packages/shared/src/client.ts` `createApiClient` | `api-surface.test.ts` › the shared client (2 tests); both fail when one client path is misspelt | verified |
| E2E-CONTEXT-CLOSE | The design spec closes every browser context it opens, so no homepage keeps drawing the 3D scene into later tests | `apps/web/e2e/design.spec.ts` `newPage`, `afterEach` | the website browser run below | verified |
| APP-DEVICE-REQUESTS | The app's requests on an Android device, checked for repeated or unneeded calls | none | none | open: needs a development build with Metro and the API reachable from the emulator |
| LOAD-CAPACITY-HOST | Capacity figures from a host of the size production will run on | none | none | open: every figure here comes from one laptop running the API, Postgres in Docker and the Android emulator together |

| Check | Setup | Result |
|---|---|---|
| Journey load, one instance | `bun run load:journeys` on a seeded disposable database: 12 hostels, 7 residents, 3 owners; 25 steps; levels 10, 50, 100, 200, 400 for 20 s each | 276, 289, 227, 252, 260 requests a second; p95 88, 432, 1,085, 1,879, 3,448 ms; no errors; the default 1,500 ms limit is passed at 200 clients |
| Slowest steps | the same run, by p95 | at 50 clients the community feed 744 ms, reporting an issue 706, a community post 586; at 400 clients 5,812, 5,374 and 5,146 ms |
| API log during that run | `LOAD_API_LOG` scan | 26,143 requests: 26,138 answered 2xx and 5 answered 4xx (setup probes); no 5xx, no unexpected line, no session token, 544 development code lines |
| Where the load goes | two `docker stats` samples during the run | Postgres 123 and 211% of 8 CPUs |
| Resident menu before and after | the "my menu" step, same levels | p95 176, 745, 1,692, 3,319, 5,652 ms before; 67, 378, 810, 1,218, 2,408 ms after; a week without a move made 15 queries one after another and now makes 9 in four rounds |
| Database pool of 30 | `DB_POOL_SIZE` 30 instead of 10, the same run | 303, 328, 305, 320, 299 requests a second; p95 72, 325, 707, 1,365, 2,519 ms; gains of at most 16% over the run before it, within the 20% spread between two runs with 10 connections; not adopted |
| Route sweep | every route as anonymous, seeker, resident, owner and admin, in process, about 7,000 requests | before: 178 server errors, 157 of them from a null character (147 in an id, 9 in a body, 1 in a query) and the rest from the two empty edits and the unknown content kind; after: none |
| Anonymous access | each route without a session | 23 public routes answer; the other 202 answer 401 |
| Client and router | each of the 218 client methods called with recorded requests | every request reaches a route; 4 routes have no client method (`GET /ready`, `POST /webhooks/razorpay`, `GET /uploads/:key`, `POST /uploads`) |
| The 3D homepage in a headless browser | one and two homepages left open, Chromium, 8 logical CPUs | 3.25 and 4.52 CPUs drawing; 0.00 once the page moves away or with reduced motion |
| Website tests after the design spec | tests 10 to 24 of the website browser run, against the run before the change | tests 11 to 24 took 75 s instead of 164 s, and tests 10 to 24 105 s instead of 168 s; the flats journey passed in 13 s where it had failed after 46 s; test 10 itself took 30.5 s instead of 4.6 s, and 10.1 s on the rerun, 4 s of it in the hook that closes its contexts |

## Owner home in one request, screens that wait for the session and refused session cookies (2026-12-21)

The owner home on the app and the website reads every hostel with its detail and insights through `GET /owner/home`,
one request in place of one for the list and two for each hostel. A detail or insights read that fails arrives as
null, and that hostel is marked on its own card while the rest of the screen still shows. A signed-in person opening a
flat or the subscribe screen reads it once, after the session check. The website deletes a session cookie the API
refuses after one page view, so later pages stop sending it. Gates: typecheck 4/4; lint 707 files; shared 98/98;
website unit 27/27; app unit 75/75; API 448/448; website browser 112/112; app browser 67/67.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| OWNER-HOME-ONE-READ | The owner home on the app and the website reads every hostel with its detail and insights in one request | `apps/api/src/services/owner-home.ts` `ownerHome`; `apps/api/src/routes/owner.ts` `GET /owner/home`; `packages/shared/src/client.ts` `owner.home`; `apps/mobile/app/owner/index.tsx` `OwnerHome`; `apps/web/app/owner/page.tsx` | `owner-home.test.ts` › lists every hostel the owner runs, oldest first and drafts included, with the detail and insights of their own endpoints; › an owner or an admin with no hostels gets an empty list; a resident, a hostel manager and a signed-out caller are refused; app `owner-listing.spec.ts` › one hostel that fails to load is marked on its own card; the rest of the home screen still shows (one home read, no per-hostel reads); website `owner-journeys.spec.ts` › O2 and O6: every listing state on the owner home has a next step, from no hostels to a rejection | verified |
| OWNER-HOME-PARTIAL | A hostel whose detail or insights fail to load comes back without that part and is marked on its own card in the app, and the other hostels still show | `apps/api/src/services/owner-home.ts` `ownerHome` (`Promise.allSettled`, logs `[owner-home] <id> failed to load`); `apps/mobile/app/owner/index.tsx` `OwnerHome` | `owner-home.test.ts` › a hostel whose detail or insights fail comes back without that part, and the other hostels still load; the app spec above | verified |
| OWNER-HOME-PARTIAL-WEB | The website's owner home marks a hostel whose part failed on its own card and shows a notice with Try again | `apps/web/app/owner/page.tsx` | none | unverified: the page renders on the server, so a browser test cannot fail one hostel's part; `owner-home.test.ts` proves such a part arrives as null |
| APP-SESSION-WAIT | A signed-in person opening a flat or the subscribe screen reads it once, after the session check | `apps/mobile/lib/useLoad.ts` `useLoad` (`wait`); `apps/mobile/app/flats/[id].tsx`; `apps/mobile/app/subscribe/[slug].tsx` | app `flats.spec.ts` › a seeker finds an approved room, asks to see it, and gets the number once the lister accepts; app `subscribe.spec.ts` › logging in on the subscribe screen never shows the purchase form to a person holding a bed; Pay sends one code; release asks first; both failed with two reads before the change | verified |
| APP-E2E-HELPERS | App specs close every browser context they open for a second person, and request counts include only requests to the API | `apps/mobile/e2e/helpers.ts` `newPage`, `closeContexts`, `requestsTo` | app `deposits.spec.ts` and `rent-reminders.spec.ts`; the app browser run | verified |
| WEB-REFUSED-SESSION | A session cookie the API refuses is deleted after one page view, and a live session is kept | `apps/web/lib/api.ts` `sessionCheck`; `apps/web/app/layout.tsx`; `apps/web/components/ForgetSession.tsx`; `apps/web/app/login/actions.ts` `forgetRefusedSessionAction` | `auth.spec.ts` › a session cookie the API refuses is deleted after one page, while a live session is kept (an ended session and an unknown token) | verified |

| Check | Setup | Result |
|---|---|---|
| Owner home requests | the app's owner home with two hostels, `owner-listing.spec.ts` | one `GET /owner/home` and no per-hostel reads on load, and one more home read after Try again; the screen made one request for the list and two for each hostel before |
| Signed-in reads | the app's flat and subscribe screens, reloaded while signed in | two reads of the flat and of the hostel before the change, one after |
| Refused session cookie | two website page views carrying an unknown session token, before the change | two `/me` calls answered 401 and no cookie was set; after the change one page view deletes the cookie |

## One open report per person, decisions applied once, page guards and endpoint coverage (2026-12-21)

A person who reports a flat listing or a roommate profile again while the first report is open gets that report back,
and an admin decision on a report closes it in one conditional update, so of two decisions sent together one applies
and the other answers 404. Migration `0034` closes the newer of any open duplicates before it adds the rule. Admin and
owner pages on the website check the session before their first API request. Every endpoint now has a passing test as
a caller allowed to use it. Gates: typecheck 4/4; lint 708 files; shared 98/98; website unit 29/29; app unit
75/75; API 473/473; website browser 112/112; app browser 67/67.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| REPORT-ONE-OPEN | One open report per person per flat listing and per roommate profile; a repeat while it is open changes nothing and answers with that report, and a new report opens once it is resolved | `apps/api/src/db/schema.ts` `flat_reports_one_open`, `roommate_reports_one_open`; `apps/api/src/services/flats.ts` `reportFlat`; `apps/api/src/services/roommates.ts` `reportRoommate` | `flats.test.ts` › one open report per person: a repeat answers with the same report, and a fresh one opens once it is resolved; `roommates.test.ts` › one open report per person per profile, and each report is decided once; both failed before the change | verified |
| REPORT-DECIDE-ONCE | A report is decided once: a second decision, or one sent at the same moment, answers 404 and changes nothing | `apps/api/src/services/flat-review.ts` `closeOpenReport`, `takeDownFlat`, `dismissFlatReport`; `apps/api/src/services/roommates.ts` `resolveRoommateReport` | `flats.test.ts` › two decisions on one report at once: one is applied and the other answers 404; the roommates test above (hide and dismiss together give 200 and 404) | verified |
| REPORT-MIGRATION | An existing database keeps the first open report of each person on each listing or profile, closes the newer ones, then gains both indexes | `apps/api/migrations/0034_report_one_open.sql` | `flats.test.ts` › migration 0034 › keeps the first open report per person and closes the newer duplicates before building the one-open indexes | verified |
| WEB-PAGE-GUARD | Admin pages and owner pages redirect a signed-out or wrong-role visitor before any API request | `apps/web/app/admin/page.tsx`, `admin/changes/page.tsx`, `admin/listings/page.tsx`, `owner/page.tsx`, `owner/issues/page.tsx`, `owner/visits/page.tsx` (`requireUser`); `apps/web/lib/owner.ts` `ownerHostel` | `apps/web/test/page-guards.test.ts` (2 tests); both fail on the pages before the change, naming three admin and three owner pages | verified |
| API-ENDPOINT-COVERAGE | Every endpoint is called by a passing test as a caller allowed to use it, and the refusals each endpoint can give are tested where it takes input | tests only | `auth`, `best-of-both`, `flats`, `food-moves`, `food-partners`, `households`, `listings`, `offers`, `owner-replies`, `resident-issues`, `resident-trust`, `roommates` test files; the recorded run below | verified |
| WEB-GUARD-LIVE | Signed-out visits to owner and admin pages leave no API error in the website log | the pages above | the signed-out visits below; the website browser run | verified |

| Check | Setup | Result |
|---|---|---|
| Reports before the change | the new `flats.test.ts` and `roommates.test.ts` cases against the old services | 18 pass, 3 fail: a repeat opened a second report, and hide and dismiss sent together both answered 200 |
| Indexes on the test database | `pg_indexes` after the migrations | `flat_reports_one_open` and `roommate_reports_one_open` with `WHERE (NOT resolved)`; 35 migrations applied |
| Endpoint coverage | full API run with a request recorder loaded: 16,669 requests matched to 226 router endpoints | 226 of 226 endpoints with a passing call (209 before), 203 with a refusal test written for them (179 before), every endpoint with at least one refusal; the only 5xx answers are the two injected outages (`/ready` with the database down, a payment order with the provider down) |
| Signed-out page visits before the change | eight owner and admin pages requested without a session on the running website | each answered 307 to the login page, and the website log gained nine `ApiError` stacks, most 401 "Sign in to continue" |
| Signed-out page visits after the change | the same eight pages on the rebuilt website | each answered 307 to the login page, and the website log has no `ApiError` line |
| Website browser run | the server output of the 112 tests | no `ApiError` line; the run before the change logged two 403 stacks from the admin home |

## PRP-25: household money, where it was bought, budgets, a price board and group orders (2026-12-21)

Spec: `PRPs/25-household-money.md`. Records only: no money moves through Hostels and no price is read from a shop. An
expense may name the shop it was bought from, and any member sets a monthly budget for a kind of spending. The spending
page compares each kind with last month and its budget, lists the shops with their order counts, and shows the nudges
and the partner offers that match the month's spending. Members note the prices they see, and the board shows for each
item the cheapest in minutes, the cheapest overall and what waiting saves. A group order collects each member's items,
and the member who opened it records it with the delivery fee as one household expense with exact shares.
Gates: typecheck 4/4; lint 727 files; shared 113/113; website unit 29/29; app unit 80/80; API 491/491; website browser
114/114; app browser 69/69; `drizzle-kit check` reports no conflict and `drizzle-kit generate` finds no schema change
outside migration `0035`.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| HH-MERCHANT | An expense may name where it was bought from a list of ten, or none; an unknown shop is refused | `packages/shared/src/household.ts` `EXPENSE_MERCHANTS`, `MERCHANT_LABEL`; `household_expenses.merchant` (migration `0035`); `apps/api/src/services/household-ledger.ts` `addExpense`; "Where" on `apps/web/app/households/[id]/page.tsx` and `apps/mobile/app/households/[id].tsx` | `household-money.test.ts` › an expense keeps its shop, or none; an unknown shop is refused; the detail lists it; website and app `household-money.spec.ts` (an expense at Zepto) | verified |
| HH-BUDGET | Any active member sets, replaces or clears a monthly budget per kind; one budget per kind per home | `household_budgets` (primary key on home and kind); `apps/api/src/services/household-insights.ts` `setBudget`, `removeBudget`; `PUT` and `DELETE /households/:id/budgets/:category` | `household-money.test.ts` › any member sets, replaces and clears a budget; bad amounts and kinds are refused; two sets at once leave one row; app `households.test.ts` › a budget is 1 to 10,000,000 rupees | verified |
| HH-INSIGHTS | A month's spending by kind against last month and the budget, and by shop with order counts, from the home's own records; a removed expense leaves them | `householdInsights`; `GET /households/:id/insights` | `household-money.test.ts` › categories against last month and the budget, shops with order counts, nudges, and offers that match the spending; › an empty household has nothing to say | verified |
| HH-NUDGES | Over budget, near budget, a rise, one shop and the month pace come from one shared rule, in a fixed order, each as one sentence; the bars use the same thresholds | `packages/shared/src/household-money.ts` `householdNudges`, `budgetStatus`, `nudgeText`, `NUDGE_RULES` | shared `household-money.test.ts` › spending nudges (6 tests, each threshold with one rupee either side); website spec (₹900 of ₹1,000, then over at ₹1,060); app spec (₹300 of ₹350) | verified |
| OFR-SPEND | An admin may match an offer to a kind of spending; a home that spent on that kind in the month shows up to three such offers the person can already see, largest spend first; a switched off offer leaves | `offers.spend_category`; `apps/api/src/services/offers.ts` `offersForSpending`; "Matches spending on" in `apps/web/app/admin/offers/page.tsx` and `addOfferAction` | the insights test above; `household-money.test.ts` › at most three matching offers, the soonest ending first; a switched off or ended offer is left out; website `household-money.spec.ts` › an offer matched to groceries shows beside a home that spends on groceries, until it is switched off; app `household-money.spec.ts` › an offer matched to groceries shows on the spending screen of a home that buys groceries, until it is switched off | verified |
| HH-MONTH | The spending page steps back a month at a time and never past the current month | `apps/web/app/households/[id]/insights/page.tsx`; `apps/mobile/app/households/insights/[id].tsx` | the two offer journeys above (one link back in the current month; Next on the app sends no request) | verified |
| HH-PRICES | Members note an item's price at a shop with its delivery speed; the board keeps the latest quote per shop and speed and shows, per item, the cheapest in minutes, the cheapest overall and what waiting saves, newest items first, at most 50 | `comparePrices`, `itemKey`; `apps/api/src/services/household-prices.ts` `notePrice`, `priceBoard` | `household-money.test.ts` › members note prices; the latest per shop and speed counts; the board compares them per item, newest first; › the board shows the 50 most recently noted items; › a price is whole rupees from 1 to 10 lakh for a known shop and speed; text must have something in it; shared › comparing prices (4) | verified |
| HH-PRICE-SEARCH | Search ignores case and spacing, treats `%` and `_` as text, and refuses a null character or a term over its limit | `priceSearchSchema`; `priceBoard` | `household-money.test.ts` › search ignores case and spacing, treats % and _ as text, and refuses a null character or a long term; website spec (`MILK`, then `%`) | verified |
| HH-PRICE-REMOVE | Only the member who noted a price removes it; a price of another home is not found through this one | `removePrice` | `household-money.test.ts` › only the member who noted a price removes it; a price of another household is not found through this one; website spec (no Remove button for the housemate) | verified |
| HH-ORDER-SPLIT | The creator records an open order with its delivery fee as one expense paid by the creator, at the order's shop, with each person's items plus an equal share of the fee and the odd rupee to the first adders; the order shows what one delivery saved | `groupOrderSplit`, `deliverySaving`, `groupOrderCategory`; `apps/api/src/services/household-group-orders.ts` `placeGroupOrder` | `household-money.test.ts` › placing makes one expense: each person pays their items plus part of the fee, and who owes whom moves; shared › each person pays their items plus an equal share of the fee, first adders taking the odd rupee; › property: for any items and fee, the shares add up to the items plus the fee, one share per person; website and app specs (₹55 and ₹105 from items of ₹40 and ₹90 with a fee of ₹30) | verified |
| HH-ORDER-RULES | Only the creator records or cancels; an item goes by its member or the creator; a closed order takes no change (409); item amounts, text, fees and a 101st item are refused; the list holds the newest 20 orders | `openGroupOrder`, `addOrderItem`, `removeOrderItem`, `cancelGroupOrder`, `groupOrders`; `GROUP_ORDER_MAX_ITEMS` | `household-money.test.ts` › only the creator places or cancels; an item goes by its member or the creator; a closed order takes no changes; › boundaries: item amounts, text, fees, and the 101st item; › the list shows the 20 most recently opened orders; website and app specs (no Record button for the housemate) | verified |
| HH-ORDER-RACE | Two records sent together make one expense; an item added while recording either lands in the expense or is refused | `placeGroupOrder` (member rows `FOR SHARE`, then the order `FOR UPDATE`) | `household-money.test.ts` › two places at once make one expense; an item added while placing either lands in the expense or is refused | verified |
| HH-ORDER-LEAVE | Leaving the home or deleting the account removes the person's items from open orders and cancels the open orders they started; recording refuses an item of someone who left and records nothing | `releaseOpenOrders`, called by `leaveHousehold` and `deleteMyAccount`; `placeGroupOrder` | `household-money.test.ts` › leaving takes my items out of open orders and cancels the ones I opened; placing refuses an item of someone who left; › my export has the prices I noted and my order items; deleting my account releases my open orders | verified |
| HH-MONEY-ACCESS | Every new route answers 404 to an outsider and to a member who left, 401 when signed out, and finds no order of another home | `activeMember` in `apps/api/src/services/household-access.ts`, called by each service | `household-money.test.ts` › every route refuses outsiders, a member who left and the signed out, and finds no order of another household | verified |
| HH-MONEY-PRIVACY | The export carries the prices a person noted and the order items they added | `apps/api/src/services/privacy.ts` `exportMyData` | `household-money.test.ts` › my export has the prices I noted and my order items; deleting my account releases my open orders | verified |
| HH-MONEY-WEB | Spending, Prices and Group orders pages, linked from the home, with no serious or critical axe finding | `apps/web/app/households/[id]/insights/page.tsx`, `prices/page.tsx`, `orders/page.tsx`, `money-parts.tsx`, `money-actions.ts` | website `household-money.spec.ts` (2 tests, axe on each page) | verified |
| HH-MONEY-APP | The same three screens in the app, linked from the home screen, with each form checked before any request | `apps/mobile/app/households/insights/[id].tsx`, `prices/[id].tsx`, `orders/[id].tsx`; `apps/mobile/components/households/parts.tsx`; `apps/mobile/lib/households.ts` | app `household-money.spec.ts` (2 tests; a budget of "abc" sends no request; a cancelled confirm sends none); app `households.test.ts` (5) | verified on the web build |

| Check | Setup | Result |
|---|---|---|
| Migrations against the schema | `bunx drizzle-kit check`; `bunx drizzle-kit generate` in `apps/api` | "Everything's fine"; "No schema changes, nothing to migrate" |
| List limits against a changed service | `RECENT_ORDERS` set to 30; `offersForSpending` allowed four offers | › the list shows the 20 most recently opened orders failed (21 orders); › at most three matching offers failed; both pass on the unchanged service |
| Leaving against a changed service | `releaseOpenOrders` returning before it acts | › leaving takes my items out of open orders… and › my export has the prices I noted… failed; both pass on the unchanged service |
| Offers spec after the money spec | `e2e:fresh household-money households offers` | 5 passed: the offer the money spec adds is switched off before the offers spec looks for "No offers yet", and its brand sorts after the brand the offers spec relies on |

## Household records held while a member leaves, and the money API's HTTP semantics (2026-12-22)

An expense or a payment now reads the members it names inside its own transaction with `FOR SHARE`, so a leave in
flight finishes first and the write then sees the member as gone. A budget is its own resource per kind, an empty
order is a state conflict, the money creates count against the per-person write limit, and releasing a leaver's open
orders reads through the household index.
Gates: typecheck 4/4; lint 727 files; shared 113/113; website unit 29/29; app unit 80/80; API 495/495; website browser
114/114; app browser 69/69; with the removal rule, the website and app household specs 3/3 each.

| Req | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| HH-LEDGER-LOCK | An expense or a payment naming a member part way through leaving waits for the leave and is then refused, so nobody leaves with a new share or payment | `apps/api/src/services/household-ledger.ts` `lockedActiveIds` (the named member rows `FOR SHARE`), called inside the transaction of `addExpense` and `recordPayment` | `households.test.ts` › an expense or a payment naming someone part way through leaving waits for the leave, then is refused | verified |
| HH-BUDGET-RESOURCE | A kind's budget is set or replaced with `PUT /households/:id/budgets/:category` and cleared with `DELETE` on the same path; clearing an unset budget changes nothing; an unknown kind answers 400 | `apps/api/src/routes/households.ts` `categoryParam`; `household-insights.ts` `setBudget`, `removeBudget`; client `setBudget`, `removeBudget`; `setBudgetAction`; the app's Clear button | `household-money.test.ts` › any member sets, replaces and clears a budget; bad amounts and kinds are refused; two sets at once leave one row; app `household-money.spec.ts` (the save sends one `PUT` to `/budgets/groceries`) | verified |
| HH-ORDER-EMPTY | Placing an order with no items answers 409 `invalid_state` | `placeGroupOrder` | `household-money.test.ts` › only the creator places or cancels… (the body of the empty place) | verified |
| HH-MONEY-LIMIT | Noting a price, opening a group order and adding an item count against the per-person write limit | `apps/api/src/middleware/rate-limit.ts` `LIMITED` | `rate-limits.test.ts` › a shared home's price notes, group orders and order items count as writes | verified |
| HH-ORDER-RELEASE-SCOPE | Releasing a leaver's open orders and the export's price and order item reads are limited to the person's households | `releaseOpenOrders` (members with their household); `leaveHousehold`; `privacy.ts` `deleteMyAccount`, `exportMyData` | `household-money.test.ts` › leaving takes my items out of open orders…; › my export has the prices I noted and my order items… | verified |
| HH-LEDGER-REMOVE | An expense that names a member who has left, or one part way through leaving, cannot be removed (409), so a balance settled at leaving stays settled | `household-ledger.ts` `removeExpense` (the named member rows `FOR SHARE` before the conditional update) | `households.test.ts` › an expense naming someone who has left, or is part way through leaving, stays as recorded | verified |
| HH-EXPORT-LEDGER-SCOPE | The export reads the expenses a person paid and the payments they are part of only within their households, through the household indexes | `privacy.ts` `exportMyData` (`household_id IN` the person's homes on both reads) | `households.test.ts` › my export has the expenses I paid, my shares and the payments I am part of, from each of my homes and no one else's | verified |

| Check | Setup | Result |
|---|---|---|
| The ledger race before the change | the new `households.test.ts` case against the unchanged ledger | both the expense and the payment answered 201, leaving a share and a payment for the member who had left |
| Write limit without the new rows | the three `LIMITED` rows removed | › a shared home's price notes… failed: 404 where 429 was expected |
| Release query plans | 5,000 households, 100,000 orders and 500,000 items in one rolled back transaction on `hostels_test`; `EXPLAIN` | items: sequential scan, cost 11,193, became the household index then the order index, cost 197; orders: sequential scan, cost 2,529, became the household index, cost 76 |
| Removal before the change | the new removal test against the unchanged ledger | the expense naming the member who had left was removed (`{ ok: true }`), leaving that member owed 45 rupees |
| Export ledger query plans | 5,000 households, 10,000 members, 500,000 expenses and 200,000 payments in one rolled back transaction on `hostels_test`; `EXPLAIN` | expenses: parallel sequential scan, cost 19,078, became the household index, cost 383; payments: parallel sequential scan, cost 4,835, became the household index, cost 149; the new export test passed before and after the change |
| Android release map on the emulator | the same APK after a cold boot; Explore switched to Map | OpenStreetMap tiles with the attribution line and 12 hostel pins; a pin opened its popup ("From ₹12,000/month") and the popup's link opened the hostel page; 17 API responses, none 4xx or 5xx; no JavaScript error in logcat |
| Android release on the emulator | release APK for `x86_64` built from `E:\hb`; emulator `Medium_Phone_API_37.0`; API on `hostels_device` through `adb reverse`; a new test number signed in with the stub code | Spending: a groceries budget saved (`PUT …/budgets/groceries` 200) and cleared (`DELETE` 200); Prices: two prices noted (201 each), the lower one marked Cheapest; Group orders: started (201), an item added (201), recorded with a delivery fee (`place` 200, 65 rupees in Spending and the expense list), an empty order's Record button disabled, a cancel (200); 52 API responses, none 4xx or 5xx; no JavaScript error in logcat |

## Browser watch items: the hydration error and the accessibility finding after a Like (2026-12-23)

Both intermittent browser findings are closed as not reproduced. React's hydration error `#418` (an element mismatch,
HYD-418) was last recorded on 2026-11-25, and the serious accessibility finding on `/stay` after a Like on 2026-11-13.
No client component reads the clock, random values, storage, media queries or `window` while it renders; no markup in
the website is one the HTML parser restructures; and an axe scan changes no element or attribute of the page in
Chromium. The one known cause is environmental: Next started from a lower case or Git Bash path bundles its router
twice, which breaks hydration on its own; `docs/LOCAL-TESTING.md` section 8 gives the symptom and the remedy. Every
full browser run keeps the guards: the area page test (`e2e/search.spec.ts`) and the workspace sweeps
(`e2e/workspaces.spec.ts`) fail on any page error, and `pageProblems` (`e2e/a11y.ts`) fails the resident journey on
any serious or critical accessibility finding.
Gates: website browser 114/114 (`e2e:fresh` from `E:\hostels\apps\web`, no casing warning, no page error);
documentation only otherwise.

| Check | Setup | Result |
|---|---|---|
| Markup the parser restructures | every `.tsx` file under `apps/web/app`, `components` and `lib` (112 files, 171 components) parsed with the TypeScript compiler: a link inside a link, a block element inside `<p>`, a form inside a form, a button inside a button, nested list items and headings, and anything the parser moves out of a table, followed through component boundaries; the same check on a fixture of 11 known cases | none in the website; 11 of 11 in the fixture |
| Browser state read while rendering | every client component: the clock, random values, `window`, `document`, `navigator`, storage, `matchMedia` and locale formatting outside effects and event handlers | none; `usePrefersReducedMotion` renders with a server snapshot of `false` |
| Page writes by axe-core | `axe-core` 4.13.0: every write to the document | scroll positions only; its `<style>` and `<iframe>` writes are fallbacks for browsers without `elementsFromPoint` or `Object.create`, and it parses stylesheets in a detached document |
| Development hunt | `apps/web/scripts/hunt-hydration.mjs` as the demo tenant against `next dev` on `hostels_e2e`: 40 laps freshly seeded, 20 after a full browser run | no hydration message |
| Click navigation | the least visited link on each page, at 390 and 1440 px, with a step back after some clicks. `next dev` freshly seeded: the visitor 196 clicks over 26 distinct links, the tenant 157 over 41, the owner 155 over 50, the admin 155 over 44. `next dev` after a full browser run: the tenant 97 over 30, the owner 98 over 50, the admin 97 over 44. The production build after a full browser run, waiting for each navigation's requests to finish: 200 clicks each, the tenant over 138 distinct links, the owner over 143, the admin over 88 | no hydration message; no page or console error in the production build; in development only, two errors on `/` while `next dev` compiled pages on demand, one server error (`__webpack_modules__[moduleId] is not a function`, a 500 once, then 200) and one script parse error (`Invalid or unexpected token`), neither in 10 direct loads of `/` at 390 px; the other entries are clicks that could not complete (a link inside the closed phone menu, or a page still navigating), none with a page or console error |
| Every page, each role | every public page as a visitor (home, search, sign in, the owners' page, each area page and each hostel page) and every workspace page as the tenant, owner and admin, at 1280 px: `next dev` freshly seeded (127 pages); the production build and `next dev` after a full browser run (131 pages each) | no hydration message, nesting warning or page error; the only console warnings are the GPU driver's `GPU stall due to ReadPixels` notices on `/`, where the hero draws with WebGL; the website calls no `readPixels` |
| Hover states and the Like | the production build after a full browser run, the resident community tab: axe colour contrast with each of its 28 interactive elements hovered; 20 Like and Unlike toggles, each followed by a scan for serious and critical findings | no serious finding; all 20 labels flipped; no page error |

## Independent review of fix/all-together and its fixes (2026-12-27)

Three reviewers read `fix/all-together` against `dev` separately (money and billing; security and privacy;
architecture, migrations and merge integration) and proved each defect with a test before it was fixed on
`fix/council-findings`. The record, with what was checked and found correct and where reviewers disagreed, is
`docs/reviews/2026-12-27-all-together.md`.
Gates on `fix/council-findings`: typecheck 4/4, lint 584 files, shared 131, web unit 29, mobile 80, API 551/551,
`next build` passes. Not run: the website and app browser suites (no browser could be installed in that environment).

| Id | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| UNPAID-LEAVE | A resident whose plan the hostel ended for unpaid bills can choose to leave anyway; paying what is owed then settles it and no longer brings the plan back | `subscription-end.ts` `cancelSubscription` (clears `end_reason`, keeps the last day, ends later food changes); "Leave anyway" on the account page (web) and the stay tab (app) | `review-findings.test.ts` › the resident can choose to leave anyway…. Red: failed on `fix/all-together` (a February bill was made) | verified; screens by type check and build only |
| UNPAID-LATE | Paying after the last day, before the job closes the plan, settles the bills and keeps no plan; paying on the last day still keeps it | `unpaid-plans.ts` `keepPlanWhenPaidUp` (`cancel_at >= today`) | `review-findings.test.ts` › paying after the last day…; › paying on the last day still keeps the plan. Red: the first failed on `fix/all-together` | verified |
| EXPORT-REISSUED-PHONE | A data export found by a proved phone carries only open team places that nobody claimed, never ones removed before the number changed hands | `privacy.ts` `exportMyData` (`removed_at IS NULL` on the phone branch) | `review-findings.test.ts` › by a proved phone leaves out team places that were removed…. Red: failed on `fix/all-together` | verified |

## A hostel stops serving food only when nobody there eats on their plan (2026-12-27)

Found in the review of `fix/all-together` (reviewer A, note 6) and proved before the fix: an owner could turn food off
with a resident on the full plan, and the next bill still charged ₹6,000 for food. Turning food off is now refused,
with the count of plans that still eat, until every such plan is without food. That is the safe default: no bill
changes on its own. Whether an owner may close the kitchen and move residents to the plan without food is an open
product question (see `TODO.md`).
Gates: typecheck 4/4, lint 587 files, shared 131, web unit 29, mobile 80, API 564/564. Browser suites not run.
An independent review of the fix found one gap, closed in the same branch: a late payment could bring back an expired
plan with food after food was turned off (FOOD-OFF-REVIVE). It found no lock-order cycle from the new shared reads.

| Id | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| FOOD-OFF | Food can be turned off only when no open plan at the hostel has food or a scheduled change to food, and no plan is moving in with food; turning it on is never refused | `listings.ts` `updateHostel`; `food-plan-state.ts` `plansEatingAt` | `food-off.test.ts` (5). Red: three failed on `dev` (the save returned 200) | verified |
| FOOD-OFF-RACE | A new plan, food change or move with food and food being turned off can't both win | the hostel row read `FOR SHARE` in `subscriptions.ts` `subscribe`, `food-plan.ts` `scheduleFoodChange`, `moves.ts` `scheduleMove`; `FOR UPDATE` in `updateHostel` | `food-off.test.ts` › a new plan with food and food turned off at the same moment (2). Red: the "food off first" case failed with the subscribe read unlocked | verified; `food-off-races.test.ts` races the move and the food change in both orders, and a stress run of food changes, moves and food-off saves at once ends with no error |
| FOOD-OFF-REVIVE | A payment after a plan's bed hold expired brings back no plan with food at a hostel that no longer serves it; the payment becomes a refund due | `payments.ts` `reviveExpiredPlan` (hostel read `FOR SHARE`, refuses a food plan where food is off) | `food-off-revive.test.ts`. Red: failed before the fix (the plan came back with ₹6,000 of food on its bills) | verified |

## Owner export scope and the listing form's refused saves (2026-12-27, `fix/owner-export-and-edit-form`)

From the 2026-12-27 review (`docs/reviews/2026-12-27-all-together.md`, note 8) and a report on the website's listing
form. No code changes a hostel's owner today; the export test simulates a handover by moving `hostels.owner_id`.
The mobile listing screen already kept its draft on a refused save (`components/owner/HostelForm.tsx` holds the draft
in state; `useAction.run` catches the error), so it is unchanged.
Gates at `d55b55e`: typecheck 4/4, lint 588 files, shared 131, web unit 32, mobile 80, API 565/565
(`TEST_DATABASE_URL=…/hostels_test_owner`). Browser suites not run.

| Id | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| OWNER-EXPORT-SCOPE | An owner's export carries the payouts and owner bills that name them (`owner_id`), so a new owner never sees a previous owner's. Expenses and listing edits: those they entered as owner (kept after a handover), plus an admin's on a hostel they own now, from their time as owner as far as the data shows (not before their sign-up, not before the previous owner's last entry; the rest is open in `TODO.md`). An admin's export carries no other owner's expenses or edits (their acts are on the audit trail). The hostel's plan and partner record go to its current owner (open in `TODO.md`) | `services/privacy.ts` `exportMyData`, `ownerRecords`; `services/auth.ts` `findOrCreateUser` stamps `created_at` from `clock` | `account-deletion.test.ts` › after a hostel changes hands (red before d83d478: the new owner's export listed the old owner's payout); `owner-export-scope.test.ts` (3: admin's entries go to the owner not the admin; handover cuts; admin owning a hostel). Red: all 3 failed with d83d478's `privacy.ts` (review F1, F2) | verified @d0af958 |
| WEB-LISTING-KEEP | A save of the website's listing form that the API refuses (409 food still eaten, field problems) shows the reason and keeps every submitted value, on create and edit | `lib/actions.ts` `runKeeping`; `app/owner/actions.ts` `createHostelAction`, `updateHostelAction`; `components/HostelForm.tsx` (`useActionState`) | `apps/web/test/hostel-form.test.ts` (3). Red: with the old actions two failed (redirect to `?error=`, nothing kept) | verified @d55b55e for the actions; the form showing the kept values in a browser is unverified (no browser run on this branch) |

## Email and text notifications (2026-12-27, branch `feat/notifications`)

Residents were told of bills, rent rises, plan endings, cancelled moves and refunds in the app only. Each event is now
written to a durable outbox (`notifications`, migration `0038`) in the transaction of its change, unique on event and
channel, and sent by the in-process jobs through a driver chosen by setting: `log` (development and tests; records,
sends nothing), `off` (production default), `smtp` (nodemailer) or `msg91` (flow API, one DLT template per kind).
₹0 by default; no provider account was used. Code: commits `7584cf5`, `f44ffbf`, `59661e4`, `a8a29dd`.
Gates (commit `a8a29dd` plus docs): typecheck 4/4, lint 594 files, shared 131, web unit 29, mobile 80, API 588/588 on
`hostels_test_notify` (`cd apps/api && TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/hostels_test_notify bun test`).
Not run: browser suites, `next build`, a real SMTP relay or MSG91 account.
Review fixes (reviewer E, `/tmp/council/reviewer-e.md`; code commit `50da402`). Red: the review's tests at `14dd4b6`
gave 9 pass, 6 fail (E1, E2, E3, E4, E14, E15) on `hostels_test_notify`. Green: the same assertions, kept as
`notifications-review.test.ts` (E6, E7, E11 flipped from documenting the gap to requiring the fix), 18/18; API suite
606/606 (74 files); typecheck 4/4; lint 597 files clean; shared 131, web unit 29, mobile 80. Left open: TODO.md
"Notifications, left open after review".

| Id | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| NOTIFY-OUTBOX | One row per event and channel; the same event never notifies twice | `schema.ts` `notifications` (unique `dedupe_key`, `channel`); `notifications.ts` `enqueue` (`ON CONFLICT DO NOTHING`) | `notifications.test.ts` › each event is written once and sent (6 tests: the job or request repeated adds no row) | verified |
| NOTIFY-ROLLBACK | A change that rolls back tells nobody | `enqueue` takes the change's transaction | `notifications.test.ts` › a change that rolls back tells nobody | verified |
| NOTIFY-BILL | New monthly bill, with amount and due date | `billing-jobs.ts` `generateUpcomingInvoices` → `notification-events.ts` `notifyBillIssued` (key: the bill, re-checked at send; not the first bill, paid at checkout, nor ₹0 bills) | › a new bill: email and text… | verified |
| NOTIFY-OVERDUE | A bill turning overdue, once; no backlog of old bills; a told bill found late (jobs down > 1 week) still told | `enqueueOverdueNotices` (overdue, not yet told; within a week of turning overdue, or any time when its `bill_issued` row exists), run by `jobs.ts` `runJobs` | › an overdue bill…; › a bill paid in time is never told as overdue, and an old overdue bill is no backlog; `notifications-review.test.ts` › a told bill that turned overdue while the jobs were down more than a week (review E7: was 0, now 2) | verified |
| NOTIFY-RENT | Rent rise: old and new rent and the first bill it reaches, per resident with a plan in the room or booked to move into it; a rise that applies only if a move falls through worded so (email only); held 45 min and dropped if put right; a cut tells nobody unless a smaller rise remains | `listings.ts` `recordRentChange` → `notification-events.ts` `notifyRentRise`, `riseFor` (reads `plan-rent.ts` `rentOutlook`), `RENT_RISE_HOLD_MS`, `staleRise`; `notification-messages.ts` `rentRise` | › a rent rise: each resident there is told…; `notifications-review.test.ts` › rent rises around a booked move (2: review E1 red 0 rows → green 2, E2 red plain wording → green conditional), › a rent put right before the notice goes (2: review E14 red 2 sent → green skipped 'superseded by a later rent change'; part-way back tells the smaller rise) | verified |
| NOTIFY-UNPAID | Plan ended for unpaid bills: last day and the overdue amount that keeps it | `unpaid-plans.ts` `endUnpaidPlan` → `notifyPlanEndedUnpaid` | › a plan ended for unpaid bills… | verified |
| NOTIFY-MOVE | A move we cancelled, with the reason (not one the resident cancelled) | `moves.ts` `completeDueMoves`, `subscription-end.ts` `cancelScheduledMoves` → `notifyMoveCancelled` | › a move we cancelled, and the money paid for it owed back… | verified |
| NOTIFY-REFUND | Money owed back, to the payer, once per payment; not for simulated payments | `refunds.ts` `recordPaymentException` (`RETURNING`) → `notifyRefundDue` | same test | verified |
| NOTIFY-DISPATCH | Bounded retries with backoff; outcome recorded with conditional updates; safe with any number of dispatchers; batch cap real; a batch outlasting its claim is not sent twice; tries counted across crashes; sends never hold the jobs lock | `notification-dispatch.ts` `dispatchNotifications` (`claim`: MATERIALIZED CTE `LIMIT 50 FOR UPDATE SKIP LOCKED`; loop within `DISPATCH_BUDGET_MS` 2 min, `release`; `startSending` re-asserts the hold and counts the try, `SENDING_MS` 15 min, `SEND_TIMEOUT_MS` 2 min; `giveUpAbandoned`; `settle` on `claim_id`; 5 tries after 1 min, 5 min, 30 min, 2 h); `jobs.ts` `runScheduledJobs` sends after unlocking | › the dispatcher (3 tests); `notifications-review.test.ts` › the dispatcher (5: review E3 red 60 claimed → green ≤ 50 held and 60 sent in one run; E3b 4×5 racing 120 unique; E4 red 12 sends → green 6 unique; crash recovery; E6 red 8th try sent → green failed) ; `shared-state.test.ts` › scheduled jobs (2) | verified |
| NOTIFY-WHO | Text only to a proved phone; email only to an address its holder proved (NOTIFY-EMAIL-PROOF); nothing to demo people, deleted accounts, or from a demo instance; no row written for a deleted account | `notifications.ts` `skipReason` (read at send time), `enqueue` (deleted check) | › who gets what (4 tests); `notifications-review.test.ts` › no message is written for a deleted account | verified |
| NOTIFY-OPTOUT | Bill reminders (new, overdue; owners' plan bills too) can be turned off per channel; rent rise, plan ending, move and refund notices still go | `users.email_reminders`, `sms_reminders`; `PATCH /me`; `OPTIONAL_NOTIFICATION_KINDS`; website account page checkboxes | › bill reminders can be turned off per channel…; website by type check only | verified (API); website `unverified`: no browser run; app switches (NOTIFY-OPTOUT-APP) |
| NOTIFY-PRIVACY | Logs never show full addresses or text; stored errors masked; messages in the data export, deleted with the account, pruned after 180 days | `log-redact.ts` `maskPhone`, `maskEmail`, `redactProviderError`; `notify-drivers.ts` log driver; `privacy.ts` `exportMyData`, `deleteMyAccount`; `pruneNotifications` | `notification-drivers.test.ts` › addresses, numbers and long errors are masked…; `notifications.test.ts` › their messages are in their data export… | verified; pruning by code reading only |
| NOTIFY-DRIVERS | SMTP and MSG91 drivers build the right request; MSG91's 200-with-error is a failure | `notify-drivers.ts` `smtpDriver`, `msg91Driver` | `notification-drivers.test.ts` › drivers (nodemailer stream transport; fake fetch) | verified offline; `unverified` against a real provider |
| NOTIFY-CONFIG | Production refuses an unknown or `log` driver, a chosen driver missing settings, a half-set SMTP login, provider settings without their driver, and SMTP TLS/port pairs that can never connect (`SMTP_SECURE=1` on 587, 465 without it); a login without TLS only to a relay on this machine; demo is not checked | `config-check.ts` `notificationProblems`; `notify-drivers.ts` `smtpDriver` (`requireTLS` off only for local hosts) | `notification-drivers.test.ts` › production refuses half-set notification settings (5 tests); `notifications-review.test.ts` › TLS settings that can never connect are refused (review E11: was accepted), › a relay on this machine may take a login without TLS | verified |
| NOTIFY-STALE | A message no longer true when it would go is skipped with the reason: bill paid or replaced, plan no longer ending for unpaid, move no longer cancelled, refund made, rent rise superseded or changed; owner bill paid or dropped; email code replaced, used, expired or its address changed | `notification-checks.ts` `staleReason` (reads the record the event key names), called by `notification-dispatch.ts` `handle` | `notifications-review.test.ts` › a message that stopped being true is not sent (2: review E15 red 2 sent for a paid bill → green skipped 'the bill was paid'; plan kept by paying → skipped); `notifications.test.ts` › their messages are in their data export (a refund key with no payment owed is skipped) | verified |

### Proved email addresses and owner bill notices (2026-12-28, branch `hardening/notify-more`)

Mail went to any address a person typed, so a mistyped one received someone's bills; owners heard nothing of their own
platform bills. Code commit `3190f80` (migration `0039`: `users.email_verified_at`, `email_codes`, three new
`notification_kind` values). Red before the code (tests written first, run on `hostels_test_h_notify_more` against
`17b64e2`): `email-proof.test.ts` 7/7 fail (bill email sent to an unproved address; `/me/email/*` 404),
`owner-notices.test.ts` 5/5 fail (its setup could not mark the owner's address proved: no such column; no owner kinds or templates); shared `notifications.test.ts` fails (no
`emailProofStatus`). Green at `3190f80`: those 7 + 5 + 2 pass; API 622/622 (77 files;
`cd apps/api && TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/hostels_test_h_notify_more bun test`),
typecheck 4/4, lint 604 files clean, shared 133, web unit 32, mobile 80. Existing notification tests now prove the
address through the fixture `setEmail` and keep the owner's own bill notices out of their counts. Not run: browser
suites, `next build`, a device, a real SMTP relay or MSG91 account.

| Id | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| NOTIFY-EMAIL-PROOF | Notification mail only to a proved address; the code mailed through the outbox (`email_verify`, email only, not opt-out-able), sent at once; hashed, 15 min, 5 tries, 5 sends/hour, request limits per person; copy kept in the outbox masked once sent; changing the address clears the proof and the code; a queued code for an old address or replaced by a newer one is skipped; refused with no address, already proved, demo, or mail off; account deletion forgets both | `notifications.ts` `skipReason` ('email not proved'); `email-proof.ts` `sendEmailCode`, `verifyEmailCode`; `notification-dispatch.ts` `sendSoon`, `settle` (`forgetCode`); `notification-checks.ts` `staleReason` `email_verify`; `auth.ts` `updateMe` (conditional `CASE` in the UPDATE); `privacy.ts` `deleteMyAccount`; `rate-limit.ts` `LIMITED`; `POST /me/email/code`, `POST /me/email/verify` | `email-proof.test.ts` (7: red 7 fail → green 7) | verified (API) |
| NOTIFY-EMAIL-UI | Website account page shows confirmed / not confirmed and sends and takes the code; the app's profile shows the status and does the same | `packages/shared` `emailProofStatus`; `apps/web/app/account/page.tsx` `EmailProof`, `actions.ts` `sendEmailCodeAction`, `verifyEmailAction`; `apps/mobile/components/EmailProof.tsx` | shared `notifications.test.ts` (wording and when a code can be sent); screens by type check only | website and app `unverified`: no browser or device run |
| NOTIFY-OWNER-BILL | An owner's monthly Pro/Partner bill tells the owner it bills (amount, period, due date, plan page), once; not a bill made on screen by a plan change; written with the bill in one transaction | `plans.ts` `generateOwnerInvoices` → `notification-events.ts` `notifyOwnerBillIssued`; `notification-messages.ts` `ownerBillIssued` | `owner-notices.test.ts` › a new plan bill… | verified |
| NOTIFY-OWNER-OVERDUE | An unpaid owner bill told overdue once, the day it is 8 days past due (same look-back as residents'), with the 15-day pause; paid in time never told; paid or dropped before the send skipped; opt-out per channel | `notification-events.ts` `enqueueOwnerOverdueNotices` (inside `enqueueOverdueNotices`); `notification-checks.ts` owner cases; `OPTIONAL_NOTIFICATION_KINDS` | `owner-notices.test.ts` › overdue…, › paid in time / dropped…, › turned off per channel | verified |
| NOTIFY-TEMPLATES | One MSG91 template per kind that may go by text (two new owner ones); the email code needs none | `packages/shared` `SMS_NOTIFICATION_KINDS`; `notify-drivers.ts` `MSG91_TEMPLATE_SETTINGS` | `owner-notices.test.ts` › each owner bill notice needs its own text template; shared `notifications.test.ts` | verified |

## Launch polish (2026-12-28, branch `hardening/polish`)

Code commits `691db0f` (app switches), `2bcc832` (health report), `21c3540` (MSG91 config). Red first: each new test
was run before its fix and failed (health: 1 of 4 failed, production reported `payments: simulated`, `devMode: true`;
MSG91: 3 of 23 failed in `config-check.test.ts` + `notification-drivers.test.ts`; app: the module did not exist).
Gates on `21c3540`: typecheck 4/4; `bunx biome lint .` 603 files clean; shared 131/131; web unit 32/32; mobile 84/84;
API 617/617 (76 files, `cd apps/api && TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/hostels_test_h_polish bun test`).
Not run: browser suites, the app on a device or its web export.

| Id | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| NOTIFY-OPTOUT-APP | Residents turn bill reminders by email and by text on or off in the app; each switch saves only its field, is busy while saving, puts itself back with the error on failure, and says when it can't reach the person (no email, phone not verified) | `apps/mobile/lib/reminders.ts` `saveReminder`, `reminderHint`, `REMINDER_CHANNELS`; `components/BillReminders.tsx`; `app/(tabs)/profile.tsx` | `apps/mobile/test/reminders.test.ts` (4) | verified (logic); screen `unverified`: not run on a device or in the web export |
| HEALTH-TRUTH | `GET /` and the startup line say what the instance does: a production standard instance without Razorpay keys reports `razorpay: off`, `payments: off`, `devMode: false` (it refuses simulated payments); development and demo still report `stub`/`simulated`; keys report their mode | `lib/razorpay.ts` `simulationAllowed` (also used by `verifyPaymentSignature` and `payments.ts` `simulatePayment`), `paymentsStatus`; `services/health.ts` `health`; `index.ts` startup line; shared `Health` type | `test/health-report.test.ts` (4); `payment-modes.test.ts` › a live instance refuses simulated payments and stub signatures (unchanged, passes) | verified |
| MSG91-DECOUPLE | MSG91 notices (`NOTIFY_SMS_DRIVER=msg91`) need `MSG91_AUTH_KEY` and their own templates, not `MSG91_TEMPLATE_ID`, so code login stays off; production refuses `MSG91_TEMPLATE_ID` without the key, a malformed template id, and a key nothing uses | `lib/config-check.ts` `msg91Problems` (replaces the pair check); `lib/msg91.ts` `isMsg91Configured` unchanged | `config-check.test.ts` › code login by MSG91 needs the key and a real template id, › an MSG91 key that nothing uses is refused; `notification-drivers.test.ts` › MSG91: the auth key and one DLT template id per message, › MSG91 for notices alone leaves code login off | verified offline; `unverified` against a real MSG91 account |
| SECREV-DOCS | `docs/security-review.md` open items brought up to date: owner-added residents moved to closed (TRUST-RENT), the refund promise marked as the owner's 2026-11-13 decision, a wrong section pointer fixed, the two fixes above recorded, the pay page without keys listed as open | `docs/security-review.md` | documentation only | done (no code) |


## Launch security fixes (2026-12-28, branch `fix/launch-sec`)

From reviewers G (security) and H (H1, H5) of `hardening/launch-candidate`. Code commits `3b89e0c` (client address, job
trigger), `765cbdd` (email codes, takeover), `4aef3f0` (start:demo), `9b8aa77` (dev codes, backups). Red first, on
`7b99fcb`: the new API tests failed 13 of 15 (`client-address-spoofing.test.ts`, `email-code-limits.test.ts`; the two
that passed guard behaviour that was already right), `scripts/backup-remote.test.ts` failed 2 of 2 (password on
`pg_dump`'s argv; `.dockerignore`), and `demo-safety.test.ts` and `apps/web/test/dev-code.test.ts` failed to load (the
functions did not exist). Gates on `9b8aa77`: typecheck 4/4; `bunx biome lint .` 636 files clean; `bun run test:scripts`
35/35; shared 133/133; web unit 37/37; mobile 84/84; API 658/658 (81 files,
`cd apps/api && TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/hostels_test_l_sec bun test`).
Not run: browser suites (`e2e:fresh`, mobile `e2e`), anything on Render or Netlify.

| Id | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| SEC-CLIENT-ADDR | The client address is never a forwarded entry the client could write: `TRUST_PROXY=<n>` takes the n-th from the right (fewer entries: the connection), `CLIENT_IP_HEADER` a header the platform overwrites, `first` ignored; production refuses `first`, a bad count and a list header | `lib/client-ip.ts` `clientAddress`; `lib/env.ts` `trustedProxyHops`, `clientIpHeader`; `lib/config-check.ts` `clientAddressProblems` | `client-address-spoofing.test.ts` › which forwarded entry is believed, production settings; `free-host.test.ts`; `rate-limits.test.ts` | done (`3b89e0c`) |
| SEC-CLIENT-CHECK | `GET /client-address` answers only an admin session or the job trigger secret, with the resolved address, the names of forwarding headers that arrived and the entry count; DEPLOY-FREE step 7 has a spoof probe and says not to launch if it fails; `render.yaml` starts at `TRUST_PROXY=1` | `routes/internal.ts`; `clientAddressReport`; `render.yaml`; `docs/DEPLOY-FREE.md` §7 | `client-address-spoofing.test.ts` › GET /client-address; `api-surface.test.ts` | done (`3b89e0c`); the probe on Render itself unverified (no account) |
| SEC-JOBS-TRIGGER | The trigger checks the secret first and counts only wrong ones per address, so the scheduler is never locked out; the same 401 with or without a secret set | `routes/internal.ts` `/internal/jobs/run`; `lib/jobs-trigger.ts` `jobsTriggerSecretMatches`, `triggerRefused` | `client-address-spoofing.test.ts` › the job trigger; `free-host.test.ts` › the outside job trigger | done (`3b89e0c`) |
| SEC-EMAIL-SENDS | An address change voids the code but keeps the hourly count; at most 5 code mails an hour per inbox across accounts (HMAC of the normalised address in `rate_limit_windows`); the outbox fingerprint is an HMAC with `OTP_PEPPER` | `services/email-proof.ts` `sendEmailCode`, `countSendToInbox`; `services/auth.ts` `updateMe`; `lib/crypto.ts` `emailFingerprint` | `email-code-limits.test.ts` › email code send limits; `email-proof.test.ts` | done (`765cbdd`) |
| SEC-TAKEOVER-EMAIL | Proving a phone by OTP that an unproved-password account registered clears its email, proof and email codes | `services/auth.ts` `findOrCreateUser` | `email-code-limits.test.ts` › taking an account back | done (`765cbdd`) |
| SEC-DEMO-LOCAL | start:demo uses only a database on this computer or the Compose `postgres`, and stops under `NODE_ENV=production` | `scripts/quickstart/database-url.ts` `demoDatabaseRefusal`, `demoNodeEnvRefusal`; `scripts/start-demo.ts` `main` | `scripts/quickstart/demo-safety.test.ts` | done (`4aef3f0`) |
| SEC-DEV-CODES | Pages show a `dev`/`emailDev` code only outside production and only six digits | `apps/web/lib/dev-code.ts` `shownDevCode`; account, delete-account and login pages | `apps/web/test/dev-code.test.ts` | done (`9b8aa77`); pages not rendered in a browser here (unverified) |
| SEC-BACKUP-ARGV | The backup script passes the password through `PGPASSWORD`, never argv; the backup folder is in `.dockerignore` | `deploy/free-tier/backup-remote.sh` `without_password`; `.dockerignore` | `scripts/backup-remote.test.ts` (Linux); one real backup and `--check` against a local database | done (`9b8aa77`) |

## Billing split (2026-12-28, branch `hardening/billing-split`)

Code commit `6999b0d`, merged in `d419c98`. No behaviour change, so no new test: the existing suite is the proof.
Gates as the commit records them: API 610 pass before and after the split; typecheck and `bunx biome lint .` clean.
Independent review of the launch candidate (`7b99fcb`): all 31 top-level declarations of the old `billing.ts` compared
by TypeScript AST with their new homes, byte-identical apart from `export`; no import cycles in `apps/api/src`;
API 643/643 on that candidate. Ledger pointers to the moved functions brought up to date on `fix/launch-docs`.

| Id | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| BILLING-SPLIT | `billing.ts` (over 600 lines) split by responsibility with every exported name and signature kept and the code moved verbatim; the two plan lock helpers live together | `billing.ts` (row mappers, beds, the open plan, bill computation); `subscriptions.ts` (`subscribe`, `activateIfPending`, `mySubscription`, `myInvoices`, `adminSubscriptions`, `overdueInvoices`); `subscription-end.ts` (`cancelSubscription`, `endWithPeriod`, `cancelScheduledMoves`); `unpaid-plans.ts` (`refuseWhileOverdue`, `overdueByPlan`, `endUnpaidPlan`, `keepPlanWhenPaidUp`); `billing-jobs.ts` (`expirePendingSubscriptions`, `generateUpcomingInvoices`, `endCancelledSubscriptions`); `plan-locks.ts` (`lockPlan`, moved from `moves.ts`, and `lockUnpaidBills`) | the whole API suite, unchanged apart from four import paths | verified @6999b0d (610 before and after); AST comparison in review |

## Launch docs and config fixes (2026-12-28, branch `fix/launch-docs`)

Review findings H2–H4 (reviewer H) and reviewer I's medium and low documentation items on the launch candidate
(`7b99fcb`). Red first: `apps/api/test/operator-docs.test.ts` failed 4 of 4 before the docs were fixed (the owner MSG91
templates missing from both env examples and the README; "six" in README and GO-LIVE); the new web legal test could
not import `FREE_TIER_HOSTS`. Gates after the fixes: typecheck 4/4; `bunx biome lint .` 631 files clean; API 647/647
(80 files, `cd apps/api && TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/hostels_test_l_docs bun test`);
web unit 36/36; shared 133/133. `backup-remote.sh` run against a local database: backup, `--check` with a URL carrying a
query and with a keyword string, and with `sha256sum` removed from `PATH` (so through `shasum`), including a corrupted
dump refused. Not run: macOS itself, browser suites, anything on the free-tier hosts.

| Id | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| OPERATOR-DOCS-MSG91 | Every MSG91 notice template the production check requires is in both env examples and the README, and README and GO-LIVE give the true count (eight: six resident, two owner) | `apps/api/.env.example`, `deploy/.env.prod.example`, `README.md`, `docs/GO-LIVE.md` | `operator-docs.test.ts` (4) against `MSG91_TEMPLATE_SETTINGS` | verified |
| FREE-TIER-HOSTS | The free-tier hosts are listed for the legal pages apart from the providers the code calls, with purpose, data and location | `packages/shared/src/legal.ts` `FREE_TIER_HOSTS`; `docs/legal/drafts/privacy-notice.md` section 3 (as an operator option); `docs/legal/README.md` | web `legal.test.ts` › the free-tier hosts are the services docs/DEPLOY-FREE.md sets up… | verified |
| BACKUP-PORTABLE | `backup-remote.sh` needs no python3 and falls back to `shasum`, so it runs on stock macOS; the doc asks for client tools of at least the server's version | `deploy/free-tier/backup-remote.sh` `sha256`, `with_database`; `docs/DEPLOY-FREE.md` step 10 | run by hand (above) | verified on Linux; macOS `unverified` |
| LAUNCH-DOCS | DEPLOY-FREE health output as the code reports it; Netlify's function request limit (6 MB buffered, about 4.5 MB of file) stated with its source and its effect on photo uploads; backup cron time zone; legal drafts and security review brought up to proved email and owner bill notices | `docs/DEPLOY-FREE.md`, `TODO.md` (direct-upload fix described, not built), `docs/legal/`, `docs/security-review.md`, `README.md` and `apps/web/.env.example` (website free-tier settings) | documentation only | done (no code) |

## The last sign-in gap and small security points from the re-check (2026-12-28, `fix/launch-sec-2`)

Reviewer J re-checked `fix/launch-sec` and found one gap still open, closed here with tests that failed before.

| Id | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| SEC-HANDOFF-TAKEBACK | Proving a phone by OTP takes the account back from whoever set a password on it first, including any hand-off code they minted | `auth.ts` `findOrCreateUser` (deletes `login_handoffs` with the sessions and email codes) | `launch-security.test.ts` › a hand-off code the squatter minted before the takeover… Red: the code still opened the account | verified |
| SEC-HEADER-WEBSITE | `CLIENT_IP_HEADER` can't name the website's own headers, which count only with `WEB_FORWARD_SECRET` | `env.ts` `clientIpHeaderAllowed` | `launch-security.test.ts` › CLIENT_IP_HEADER can never name the website's own headers…. Red: accepted | verified |
| SEC-VISITOR-LAST | The website believes only the last entry should a host's own visitor header hold a list | `apps/web/lib/visitor.ts` `pickVisitorAddress` | `visitor.test.ts` | verified |
| SEC-BACKUP-URL | The backup script splits the password at the authority's last `@`, so an `@` in the path or query leaves the host and password right | `deploy/free-tier/backup-remote.sh` `without_password` | `scripts/backup-remote-urls.test.ts` › an @ in the query string…. Red: wrong host | verified |

Left open, by choice: plus-addressing reaches one inbox past the per-inbox code cap (the account cap still holds); a
stranger can use up an inbox's 5 codes an hour (the holder waits an hour); a keyword=value database string in the
backup script keeps its password on the command line (use a URL, as the docs say).

## Settings files with dummy values (2026-12-30, `chore/launch-settings`)

The owner asked for one settings file per app with dummy values, to be replaced with real ones once everything works.
Gates on the merged branch, from a fresh clone with only the example files copied in: typecheck 4/4, biome clean, API
699/699, web 41/41, mobile 90/90, shared 133/133, scripts 43/43, website build. The API, the website (`next start`) and
the app's Expo config started on the examples alone. Two independent reviews; the second found nothing above Low.

| Id | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| SETTINGS-EXAMPLES | Every setting the apps read is named in an example file, and the local examples run as copied (simulated payments, logged email and texts) | `apps/{api,web,mobile}/.env.example`, `docs/LAUNCH-SETTINGS.md` | `launch-settings.test.ts` › every setting the apps read… Red: removing `JOBS=on` failed it | verified |
| SETTINGS-UPLOAD-DIR | An empty `UPLOAD_DIR=` means the default folder | `storage.ts` `LocalStorage` | `launch-settings.test.ts` › an empty UPLOAD_DIR…. Red: seeding failed (ENOENT); the test failed without the fix | verified |
| SETTINGS-PLACEHOLDER | Production refuses any setting still holding `REPLACE_ME`, and the free-tier stand-ins `MADE_BY_RENDER`; `bun run settings:check` checks a filled-in file | `config-check.ts` `placeholderSettings`, `hostMadeStandIns`; `scripts/check-settings.ts` | `launch-settings.test.ts` (both templates refused as copied, start once filled in, one value left behind stops it, each optional section turns off empty). Red: a 465/STARTTLS template failed it | verified |
| SETTINGS-COMPOSE | `docker compose` checks the settings before Postgres or Caddy start | `deploy/compose.prod.yml` `settings-check` | `launch-settings.test.ts` › compose checks…; `docker compose config` on the template | verified without a Docker daemon; a real `up` `unverified` |
| SETTINGS-BUILDS | The website build and the store app build refuse placeholder and example addresses | `apps/web/next.config.ts`; `apps/mobile/app.config.ts` | web `launch-placeholders.test.ts` (3); mobile `app-config.test.ts` (6) | verified |

## Full testing checklist (2026-12-31, `test/full-checklist`)

All 24 parts of the product testing checklist, on Linux, with GitHub CI on Linux, Windows and macOS. Coverage report
kept with the project's test notes; plain-words summary in `STATUS.md`; Windows and Linux steps in README, "How to test".
API 699/699 (95.07% lines), shared 133, web 42, mobile 90, scripts 43; web browser 114/114, app browser 69/69 (CI run
52946149373); load to 1,000 at once and 5 minutes at 100 with 0 errors; journeys 0 errors at 100.

| Id | Requirement | Implementation | Test | Status |
|---|---|---|---|---|
| E2E-HOUSEHOLD-HEADING | The app's shared-home tests find the screen's heading, not the hidden list's description | `apps/mobile/e2e/households.spec.ts`, `household-money.spec.ts` | CI app browser 69/69. Red: 3 failed on dev 74287b8 | verified |
| AUDIT-TOOLING | Build-tool packages with published fixes are upgraded within range | `bun.lock` (ws, node-forge, js-yaml, ua-parser-js) | `bun audit`: 47 → 8, the rest build-time only; every suite green | verified |
| LOAD-LOG-JOBS | The journeys load test accepts the API's jobs start-up line | `src/scripts/load-log.ts` `STARTUP` | `load-log.test.ts`. Red: 2 failed; `load:journeys` exits 0 | verified |
| WEB-HSTS | An https website sends Strict-Transport-Security | `apps/web/next.config.ts` | web `launch-placeholders.test.ts` › an https site sends… | verified |
