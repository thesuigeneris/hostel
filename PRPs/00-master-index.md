# Master completion index

The source of the plan is `INITIAL.md`. Evidence is in `00-completion-map.md`; status is tracked in `LEDGER.md`.
Each PRP is bounded: one workflow, its own migration if needed, its own tests, and a commit.
Execute in this order. A PRP starts only after the ones it depends on are `done` in the ledger.

| # | PRP | Covers (map ids) | Depends on | Status |
|---|---|---|---|---|
| 01 | [Auth modes: demo isolation and zero-cost secure login](01-auth-demo-isolation-and-password-login.md) | M1, M2, M3, M4 (login) | none | done (mobile runtime unverified) |
| 02 | Authorization: property, resident and invite access audit; invite links that don't depend on phone ownership | access helpers, invites, staff/org question | 01 | done: access helpers and `trust-boundaries.test.ts`; staff (13), hostel team (23) and invite links (24) answer the staff/org and invite questions |
| 03 | Bed allocation and dates: atomic room edits, order call outside the transaction, IST and month-end period tests | M5, M6 | 01 | done: M5 and M6 fixed (LEDGER BF-M5, BF-M6); IST and month-end dates in `packages/shared/test/time.test.ts` and `resident.test.ts` (billing periods across month ends and leap years) |
| 04 | Financial records: payment mode (simulated/test/live/waived), payouts and revenue counting real money only, late payments revived or refunded (edge case M1) | M7 | 03 | done on branch `payment-mode` (mobile screens unverified; see `LEDGER.md`) |
| 05 | Workflow completeness: booking, stay, complaint and review flows checked line by line against the spec, gaps filled | spec §3–6, addendum §2–6 | 02, 03, 04 | done: checked persona by persona (seeker, resident, owner, admin audits in LEDGER), gaps filled there and in 14 to 24 |
| 06 | Uploads: relative keys, private attachments behind auth, metadata stripping, fallback images, local demo photos | M8, M9, M10, photo loading | 02 | done for M8 to M10 (LEDGER BF-M8 to BF-M10); object storage waits for the hosting decision |
| 07 | Responsive and accessible web: automated accessibility checks in Playwright, mobile-width checks per page, fixes | M11 | 05, 06 | done: axe checks in 17 browser specs, overflow checks at five widths (`design.spec.ts`, `workspaces.spec.ts`) |
| 08 | Mobile runtime verification: Expo web build driven in Chromium against the API, smoke flows; native device checklist | mobile unverified items | 01, 06 | done: the web build (`apps/mobile/e2e`, every persona) and the Android release build on an emulator, every role (LEDGER "Native Android"); iOS unverified |
| 09 | Zero-cost deployment configuration: Dockerfiles, production compose with TLS proxy, env hardening, free-tier research (no deploy) | M12 | 06 | done: `deploy/` (Dockerfiles, production compose, Caddy TLS), `docs/DEPLOY.md`; no deploy |
| 10 | Backup and recovery: `pg_dump` and upload backup scripts, restore drill on a disposable DB, runbook | M13 | 09 | done: `deploy/backup.sh`, `deploy/restore.sh` with a restore drill (LEDGER "Deployment and backups") |
| 11 | Remaining hardening and spec items: general rate limiting, nonce-based CSP, review weighting for owner-added residents (open question) | M4 (general), M14 | 01–10 | done: general limits in `middleware/rate-limit.ts` (`rate-limits.test.ts`), nonce-based CSP (`csp.spec.ts`), owner-added reviews weighted by a rent record (LEDGER TRUST-RENT) |
| 12 | [Frontend design system and visual upgrade](12-frontend-design-system-and-visual-upgrade.md): tokens, primitives, homepage with lazy 3D hero, search, property, owner onboarding, workspaces (requested separately; runs alongside 02–11 because it changes no API contracts) | UI, part of M11 | 01 | done (summary: `docs/design/CHANGES.md`) |
| 13 | [A staff role for field reps](13-staff-role.md): listings and partner visits without fees, money or moderation; deny by default | the staff part of 02's staff/org question | 01 | done (mobile unverified on a device) |
| 14 | [Payment receipts for residents](14-payment-receipts.md): a printable receipt per paid bill, web and app; never passes test money off as real; not a tax invoice | owner request 2026-11-20 | 04 | done |
| 15 | [Household ledger](15-household-ledger.md): shared rent and expenses, who owes whom, rent-only or expenses-only settling, family spending; records only, never moves money | owner request 2026-11-19/20 | 01 | done |
| 16 | [Roommate finding](16-roommate-finding.md): opt-in profiles, safe gender rules, phone shown only after both accept, block and report | owner request; v1 spec listed it out of scope | 15 | done (see LEDGER) |
| 17 | [Flats and rooms](17-flats-and-rooms.md): a second kind of listing, reviewed before it goes live, expiring unless renewed; request to see it | owner request | 16 | done |
| 18 | [Partner offers and coupons](18-partner-offers.md): the whole system (brands, offers, codes, limits, claims, reports), filled in by an admin once each deal is signed; no invented partners, no cashback | owner request 2026-11-20 | 13 | done (see LEDGER) |

| 19 | [Enquiry follow-ups](19-enquiry-follow-ups.md): notes, call-back dates, a due list and outcomes on visit requests | owner request 2026-11-22 ("CRM … every feature for the owners") | 17 | done |
| 20 | [Deposits](20-deposits.md): collected per resident, refunded with deductions at move-out (records only) | same request | 19 | done |
| 21 | [Expenses and profit](21-expenses-and-profit.md): an owner's monthly costs against rent collected | same request | 20 | done |
| 22 | [Rent reminders](22-rent-reminders.md): sent by the owner from the rent tracker, seen by the resident in the app and acknowledged (no paid SMS, no push) | same request | 21 | done |
| 23 | [Hostel team](23-hostel-team.md): a manager or warden with their own login, deny by default by role, audited | same request; the staff/org question in 02 | 22 | done |
| 24 | [Invite links](24-invite-links.md): claim an owner's invite (stay or team place) without SMS | the invite-link part of 02, deferred by 01 | 23 | done |
| 25 | [Household money](25-household-money.md): where it was bought, budgets, spending nudges, a price board, group orders split into one expense, offers matched to spending (records only) | owner request 2026-12-21 | 15, 18 | done |

## Decisions waiting on the owner

- **Charging seekers** (2026-11-22, "where is the charge to the people who are searching"): the specs keep searching
  free, with no advance and no booking fee; money comes from owner plans and the partner fee. Default: unchanged until
  the owner picks a model and a price.
- **Resident ID documents** (ID proof, police verification): storing ID copies has legal limits. Default: not built.
- **Logins for an owner's own staff** (manager, warden): built as PRP-23 with the defaults in its open questions.

## Blocked items (owner approval or credentials)

- **Live SMS (MSG91):** paid. PRP-01 makes it optional.
- **Razorpay test and live:** needs an account; PRP-04 makes the mode explicit so records stay correct when keys arrive.
- **Public deployment:** needs hosting approval; PRP-09 delivers configuration only.
- **Native mobile run:** Android is covered on an emulator with the release build (LEDGER "Native Android"); iOS needs a Mac or a cloud build, and a physical Android phone is still unverified.

## Rules
- Generate each PRP with `.claude/commands/generate-prp.md`, review it with that file's checklist, then execute it with
  `.claude/commands/execute-prp.md`.
- Ledger first: a PRP is `done` only when every one of its ledger rows is `verified`, or explicitly `unverified` with a reason.
