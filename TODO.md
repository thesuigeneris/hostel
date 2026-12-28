# TODO: what is left, checked against the code

Written 2026-11-13 after checking `HANDOVER.md` (dev `0cba06b`) against the repository, GitHub and the test suites.
Tick an item only when its test passed and `PRPs/LEDGER.md` has the row (CLAUDE.md, "Definition of done").

## Checked: the handover is right about these

- [x] All 15 PRs (#1–#15) merged, none open; every branch on GitHub is contained in `dev`.
- [x] `main` = `b58a0e9` (production). `dev` = `main` + 2 docs/test commits (`b1fbeb5`, `0cba06b`).
- [x] API tests on `dev`: **272/272** (270 + `trust-boundaries.test.ts` 2). Typecheck 4/4, lint clean.
- [x] Browser suite 83/83, shared 62, web unit 20, mobile 51, Android export: run on `1acd083`, which has the same app code
      as `dev` (only docs and one API test changed since).
- [x] `docs/product/audit-admin.md` exists. It says itself that the per-screen review was never done (see below).
- [x] Edge cases T5, T6, O3, O7 closed with named tests.
- [x] Migration `0013_move_cancelled_refund` (cancelled move after a paid bill) on `main`.

## Checked: the handover was wrong or out of date here (fixed in HANDOVER.md, 2026-11-13)

- [x] §3 says migrations `0000`–`0011`: there are `0000`–`0013`.
- [x] §4 says `edge-cases.md` rows are "all closed or verified": the cross-cutting rules **X1–X8** have no status at all
      (paging limits, double-submit guards, phone normalisation, error wording, mobile network loss, keyboard-only).
- [x] §0 and §2 said `dev` = `main` and that `persona-admin`/`claude/eager-hawking-4exijr` include the docs commit: `main`, `persona-admin` and `claude/eager-hawking-4exijr` are at `b58a0e9`; only `dev` has the docs commits.
- [x] The Docker production test run on the integrated code (old task 3) is missing from §7 (now pointed to this file). The last
      Docker run was before the CSP nonce middleware and migrations 0012–0013.
- [x] Known small bugs from the previous handover were dropped from §7 without being fixed (now listed in section 2 below).

## 1. Product gaps the owner approved ("yes for all decisions")

Each needs: a spec note in `docs/superpowers/specs/`, API + web + app, edge cases, tests, ledger rows.

- [x] **1a. Change food plan or diet from the next bill**, without cancelling. Built 2026-11-13: spec
      `docs/superpowers/specs/2026-11-13-food-plan-change.md`, migration 0014, API/web/app, ledger rows FOOD-CHANGE-*.
      App screen not run on a device.
- [x] **1b. In-app signals for residents**: unread counts for updates on their issues. Built 2026-11-13: spec
      `docs/superpowers/specs/2026-11-13-resident-signals.md`, migration 0015, API/web/app, ledger rows SIGNALS-*.
      App screens not run on a device.
- [x] **1c. Account deletion and data export (DPDP Act 2023)**: built 2026-11-13: spec
      `docs/superpowers/specs/2026-11-13-account-deletion-and-export.md`, migration 0016, API/web/app, ledger DATA-*.
      **Owner questions in the spec**: how long bills are kept, a waiting period, owner self-deletion.

## 2. Bugs and gaps found in the code (each needs a test that fails without the fix)

- [x] **Completed move after an early-paid bill**: fixed with the safe default (b), a move date inside a month
      already paid at the current room is refused with the date it can be (ledger MOVE-PAID-AHEAD). Option (a), moving
      the paid month with a top-up or refund, stays open for the owner. Original note:
      (confirmed 2026-11-13 with a throwaway test): the next period's bill
      paid at the old room's rent before the move was scheduled is left alone by `regenerateUnpaidFrom` (it only redoes
      unpaid bills). After the move completes, that period stays attributed to the old hostel at the old rent, so the
      new hostel is never paid for it. The mirror of the 0013 fix. **Owner decision needed (money):** (a) move the bill
      to the new hostel and bill the rent difference as a top-up (refund it if the new room is cheaper), or (b) refuse
      move dates inside a period already paid. Safest default if no answer: (b).
- [x] **`cancelSubscription` racing a payment**: it was a real deadlock (cancel locked the plan then the bill, a
      payment the bill then the plan; one request failed with a 500). Cancel now locks the bills first. Ledger
      CANCEL-PAY-RACE; `cancel-payment-race.test.ts` (both orders; fails without the fix).
- [x] **First bill payable after the 30-minute hold**: until the job runs the bed is still held, so paying confirms
      the plan, and the pay page says the hold has run out and to pay now; once the job has run the bill is void.
      Tests: `cancel-payment-race.test.ts` › paying a first bill after the hold; shared `seeker.test.ts` › bed hold.
- [x] **Owner-added residents can be fictitious**: fixed 2026-11-17 with the rent-record rule (owner chose it over an
      admin spot-check). The review still shows, labelled, but counts toward the rating only once a rent record backs
      the stay: one shared predicate `services/review-rating.ts`, used by `ratingsFor` and the search CTEs.
      Ledger TRUST-RENT; `resident-trust.test.ts` fails without the fix.
- [x] **Empty `RAZORPAY_KEY_SECRET` broke stub payment signatures** (found 2026-11-17): `keySecret()` used `??`, so the
      empty value `.env.example` ships was signed with instead of the published stub secret, and
      `POST /payments/:id/verify` answered `signature_invalid`. Fixed with `||`. Ledger PAY-STUB-SECRET.
- [ ] **Signed private-photo links** can be shared for up to 90 minutes, including by someone who has just left.
- [ ] **Older private photos keep public `pho_` keys** (no real users; resetting dev databases is enough).
- [x] **One-off axe failure** on `/stay` after a Like (`resident-journey` e2e, 2026-11-13): not reproduced. With each control
      on the community tab hovered, and after 20 Like and Unlike toggles, axe reports no serious finding, and no recurrence
      is recorded since. `pageProblems` still fails the journey on any serious finding. Ledger "Browser watch items".
- [x] **Intermittent hydration attribute mismatch** (QA 2026-11-17, `.gstack/qa-reports/qa-report-localhost-2026-11-17.md`)
      and the production error `#418` (ledger HYD-418, last recorded 2026-11-25): not reproduced. No client component
      reads browser state while it renders, no markup is one the HTML parser restructures, and every role's pages,
      loaded and click-navigated in development and in a production build, before and after a full browser run, raise
      no hydration message. The one known cause is environmental: Next started from a lower case or Git Bash path
      bundles its router twice (`docs/LOCAL-TESTING.md`, section 8). The area page test and the workspace sweeps fail
      on any recurrence; `bun apps/web/scripts/hunt-hydration.mjs [laps]` against the dev servers prints React's full
      message. Ledger "Browser watch items".

- [x] **Food billed after a hostel stops serving it** (review 2026-12-27): turning food off is refused while any plan
      there eats, now or after a move or plan change. Ledger FOOD-OFF.
- [ ] **Open question for the owner:** when a kitchen closes for good, should the owner be able to move every resident
      to the plan without food from their next bill (with notice), instead of waiting for each resident to change it?
- [ ] **Open from the 2026-12-27 review** (`docs/reviews/2026-12-27-all-together.md`): free text naming a person stays
      after deletion in rent reminders, rent records and deposit notes. (The owner export now picks payouts, bills,
      expenses and listing edits by the person, ledger OWNER-EXPORT-SCOPE.)
- [x] **`billing.ts` over 600 lines** (review 2026-12-27, finding 5; branch `hardening/billing-split`): split with no
      behaviour change into `billing.ts`, `subscriptions.ts`, `subscription-end.ts`, `unpaid-plans.ts`,
      `billing-jobs.ts` and `plan-locks.ts` (which now holds both lock helpers, `lockPlan` and `lockUnpaidBills`).
- [ ] **Before building a hostel handover:** who owned a hostel when is not recorded. The export gives the hostel's
      plan (`owner_plans`, one row per hostel) and partner record (`partner_applications`) to whoever owns it now, so
      after a handover the new owner would see the plan's start and trial dates and the inspector's notes from before.
      The handover should either start a new plan row and close open applications, or record ownership periods so the
      export can cut there. Payouts and owner bills already follow the person. Expenses and listing edits go to the
      person who entered them as owner, and an admin's entries go to whoever owns the hostel now, cut only at the new
      owner's sign-up and at the previous owner's last entry: an admin's entry from the previous owner's time after
      that would still reach the new owner. Recording ownership periods closes this too.
- [x] **Email and SMS notifications** (2026-12-27, branch `feat/notifications`): an outbox written with each change, sent
      by the jobs through a `log`, SMTP or MSG91 driver; new bill, overdue bill, rent rise, plan ended for unpaid bills,
      move cancelled, money owed back. ₹0 by default: nothing is sent until a provider is configured. Ledger NOTIFY-*.
- [ ] **Notifications, still open:** a real SMTP and MSG91 account (owner's accounts and approval of the text cost; the
      MSG91 flow variable names are untried).
- [x] **Proved email addresses and owner bill notices** (2026-12-28, branch `hardening/notify-more`): mail goes only to
      an address proved by a code mailed through the outbox (website account page and app profile); existing addresses
      start unproved (docs/RUN.md); owners are told of new and overdue plan bills. Ledger NOTIFY-EMAIL-PROOF, NOTIFY-OWNER-*.
- [ ] **Proved email, still open:** nothing asks existing users to confirm their address after the upgrade (the account
      page shows it); the website and app screens are checked by type only (no browser or device run); a code whose
      immediate send fails waits for the next jobs run (up to 15 minutes) and may be skipped as expired; two accounts
      may prove the same address (both get its mail); two new MSG91 templates for owner bills need DLT registration.
- [x] **Notifications review (reviewer E) fixed** (2026-12-27): batch cap real (materialised CTE), loop within a 2-minute
      budget, hold re-asserted before each send, tries counted at send start, sends outside the jobs lock; rent rise to
      people moving into the room and conditional wording (email only) for a rise that applies only if a move falls
      through; rent rises held 45 minutes and re-checked; every kind re-checked at send time; overdue notices for told
      bills found however late; no rows for deleted accounts; impossible SMTP TLS/port pairs refused. Ledger NOTIFY-*.
- [x] **App switch for bill reminders** (2026-12-28): email and text switches on the profile screen, saved through
      `PATCH /me`. Ledger NOTIFY-OPTOUT-APP. Screen not run on a device.
- [x] **Health report on production without Razorpay keys** (2026-12-28): reported `payments: simulated` and
      `devMode: true` though production refuses simulated payments; now `off` and `false`. Ledger HEALTH-TRUTH.
- [x] **MSG91 notices forced code login on** (2026-12-28): the key-pair check needed `MSG91_TEMPLATE_ID` for notices;
      decoupled, with the production check still refusing half-set settings. Ledger MSG91-DECOUPLE.
- [ ] **Pay page on an instance without Razorpay keys** (found 2026-12-28): offers "Pay (simulated)", which production
      refuses, and no other way to pay. Needs the owner's choice of wording (`docs/security-review.md`, "Still open").
- [ ] **Website photo uploads on the free-tier layout** (found 2026-12-28, launch review): the website sends each photo
      browser → server action (`apps/web/lib/upload.ts`, `next.config.ts` `serverActions.bodySizeLimit: '6mb'`) → API
      `/uploads` (5 MB, `MAX_UPLOAD_BYTES`). On Netlify the server action is a function with a 6 MB buffered request
      limit, and binary uploads are Base64-encoded, so about 4.5 MB of file gets through
      ([Netlify: functions configuration](https://docs.netlify.com/build/functions/configuration/)). Photos of about
      4.5 to 5 MB, and flat-form batches over about 4.5 MB ("6 MB at a time"), fail there. The phone app is not affected
      (it calls the API directly). Not a config-only fix, because the session token lives in an httpOnly cookie on the
      website and never reaches the browser (`apps/web/lib/api.ts`), so the browser cannot call `/uploads` itself:
      1. **Direct upload (the fix):** a server action asks the API for a short-lived upload ticket bound to the person,
         the purpose (`listing`/`attachment`) and an expiry (signed like the photo links, `UPLOAD_SIGNING_SECRET`); the
         browser posts the file with that ticket straight to `API_PUBLIC_URL/uploads`; the form then submits only the
         receipt. Needs a new API route or auth mode for the ticket, its tests (expired, reused, wrong purpose, wrong
         person, over 5 MB), `connect-src` in `apps/web/lib/csp.ts` widened to the API origin, and the forms changed
         to upload before submit. CORS already allows the website origin. Uploads would then also skip Ohio.
      2. **Interim, if (1) waits:** a website setting that lowers the server-action limit and the hints to 4 MB when
         hosted on Netlify, and the flat form sending one photo per request. `docs/DEPLOY-FREE.md` ("Limits") tells
         operators about the limit meanwhile.
- [ ] **Notifications, left open after review:**
      a bill made again for the same month (`regenerateUnpaidFrom` after a move we cancelled, or a food change) is not
      announced again with its new amount; the old notice, if still queued, is skipped (the bill was replaced) (F7);
      when a booked move falls through, a rise that applied only if they stayed is not sent again as a plain notice (the
      email told it conditionally; the app shows it); a send that times out (2 minutes) is tried again and may arrive
      twice if the provider did deliver it; `pruneNotifications` scans without an index on `updated_at` (fine at
      current scale); SMTP sends open a new connection each (no pooling).

## 3. Admin per-screen audit (the gap in `audit-admin.md`)

- [x] Loading, empty, error and success states of every admin page; error codes in plain words (`audit-admin.md`).
- [x] Keyboard-only completion of moderation and the partner checklist (e2e).
- [x] Admin tables page beyond their caps on the web (listings, partners, subscriptions, moves). App: first page only.
- [x] `admin:revoke` script.
- [x] Cross-cutting rules X1–X8 in `edge-cases.md`: each has a status and evidence (2026-11-13). Open within them:
      paging for the community feed, my issues and the moderation queues (capped, not paged); keyboard-only runs of
      every journey; a real screen reader; network loss tested on a phone.

## 4. Docker production test run

- [x] Docker production run on `dev` (2026-11-13): images built, stack healthy in order, 17 migrations, browser check
      (search, photos, sign-in, new pages, no console errors / 5xx / CSP violations), backup → check → real restore,
      Caddy HTTPS with local certificates (`docs/DEPLOY.md`, "What was tested"). Real certificates need real DNS.

## 5. Before running more than one API instance

- [x] Uploads to object storage: `STORAGE=s3` keeps photos in an S3 compatible bucket (ledger S3-PHOTOS). Photos are
      still served through the API's `/uploads` route, so CSP `img-src` is unchanged.
- [x] Rate limits and the job scheduler across instances: sign-up, login, OTP, write and upload limits live in
      `rate_limit_windows`, and one instance at a time runs the jobs (ledger SHARED-LIMITS, SHARED-VIEWS, JOBS-LOCK).
      Search, suggestion, page view and photo read limits still count per process (`docs/security-review.md`, "Rate limits").

## 6. Needs the owner's accounts or approval (cannot be done in this sandbox)

The full launch list, in the order it is done, is `docs/GO-LIVE.md`; the items below are its open parts recorded here.

- [x] Android release build on the emulator (2026-12-22): `x86_64` built from `E:\hb` per `docs/RUN.md`, ledger row
      "Android release on the emulator".
- [ ] Android release build on a physical phone, and every Android architecture through EAS (`docs/GO-LIVE.md`, sections 3 and 4).
- [ ] Owner facts and approved text for the privacy notice, terms and refunds pages, which render `LegalPending` today.
- [ ] Google Play Console account and an upload key in EAS credentials; the real hosts in `apps/mobile/eas.json`.
- [ ] Razorpay test, then live, with **separate webhook secrets** per mode (approved). MSG91 SMS.
- [ ] A real domain for Caddy HTTPS; copying `deploy/backups/` off the machine.
- [ ] Print shops rendering Devanagari in the brand kit.

## 7. Branches

- [x] **Owner decision (2026-11-13): keep every branch.** Do not delete any branch, merged or not.

## 7b. Maps

- [x] Free maps everywhere (owner, 2026-11-13): Leaflet + OpenStreetMap on the website and in the app (WebView); no
      Google key. Scaling is a setting (`docs/RUN.md`, "Maps"): a provider's free tier, then paid or self-hosted.
- [ ] Before heavy traffic: pick a tile provider and set its URL and credit line (OpenStreetMap's tile policy).
- [x] The app's map in a release build on the emulator (2026-12-22): Leaflet from unpkg.com, OpenStreetMap tiles,
      12 pins, a pin's popup opening the hostel page (ledger "Android release map on the emulator"). The physical phone
      run is part of `docs/GO-LIVE.md`, section 4.

## 8. Phase 2 and later

- Ideas (food add-ons, coupons, rewards, referrals, UPI AutoPay, staff accounts and more) with verdicts and owner
  questions: `docs/product/future-enhancements.md`. Nothing there is approved yet.
