# Review: `fix/all-together` into `dev` (2026-12-27)

`fix/all-together` is `dev` (`35108e7`) plus seven fix branches: `move-rent`, `rent-rise-notice`, `unpaid-plans`,
`account-deletion-and-export`, `small-faults`, `package-updates` and `identity-in-files`. Its head was `6ceb27a`.
Fixes for what this review found are on `fix/council-findings`, which starts from that head.

## How it was reviewed

Three reviewers read the code and ran the tests separately, each in its own copy of the repository, before seeing
the others' findings:

- **A, money and billing:** moves and rent, rent rises and notice, unpaid plans, meal credits, food changes, refunds.
- **B, security and privacy:** account deletion and the data export, access on new routes, the package updates,
  personal details in files, notifications.
- **C, architecture and data:** the two migrations, how the seven branches were merged together, regressions against
  `dev`, locking, code size.

A defect counts only with a test that fails on `fix/all-together`. Each finding was then checked against the code,
the spec and the ledger before anything was changed. Test results outrank a reviewer's opinion.

## Gates

| Check | `fix/all-together` | `fix/council-findings` |
|---|---|---|
| Typecheck (shared, api, web, mobile) | 4/4 | 4/4 |
| Lint (biome) | 583 files, clean | 584 files, clean |
| Shared unit | 131/131 | 131/131 |
| Website unit | 29/29 | 29/29 |
| Mobile unit | 80/80 | 80/80 |
| API | 547/547 | 551/551 |
| `next build` | not run | passes |
| Website and app browser suites | not run | not run |
| `drizzle-kit generate` | "No schema changes" (reviewer C) | no schema change |
| `bun audit` | 6 advisories (1 high, 5 moderate) | same |

The browser suites could not run because no Chromium could be downloaded in the review environment. They need a
machine with a browser (`docs/LOCAL-TESTING.md`). A smoke run of the API and the built website on a freshly seeded
database answered the home, login, for-owners and hostel list requests with 200, and redirected a signed-out visitor away
from the account page (307).

## Findings and what was done

| # | Severity | Found by | Finding | Outcome |
|---|---|---|---|---|
| 1 | Major | A | After the hostel ended a plan for unpaid bills, a resident's own cancel changed nothing (the screens also hid Cancel). Paying what was owed then brought the plan back and made a bill for the next month. | Fixed: the cancel now clears the unpaid reason and keeps the same last day; "Leave anyway" on the website and the app. `review-findings.test.ts` |
| 2 | Minor | A and C, separately | A payment after the last day, before the 15-minute job closed the plan, brought the plan back. | Fixed: a plan is kept only when paid up by its last day. Paying on the last day still keeps it. |
| 3 | Minor | B | A data export found by a proved phone listed team places that were removed before anyone claimed them. Numbers are reissued, so a new holder could see an earlier holder's name and hostel. | Fixed: only open places count on the phone branch. |
| 4 | Minor | B | The seeker's export includes the owner's private note on their visit request. | **Not changed. The reviewers disagreed with the ledger.** Ledger row ENQ-NOTE records the decision that the note is never shown in the app but is in the seeker's export, and `enquiries.test.ts` checks it. A data export is the person's right to see what is held about them, so that decision stands unless the owner chooses otherwise. |
| 5 | Minor | C | `billing.ts` grew from 518 to 615 lines (now 631), past the ~500-line rule. The two lock helpers live in different modules. | Fixed on `hardening/billing-split`: split by responsibility into six modules under 250 lines each, with no behaviour change; `lockPlan` and `lockUnpaidBills` now sit together in `services/plan-locks.ts`. |
| 6 | Note | A | When a hostel turns food off, current residents and people moving in are still billed for food. Not in this diff. | Open: needs its own check and fix. |
| 7 | Note | B | Free text that can name a person stays after deletion in rent reminders, rent records and deposit notes; the spec decided this only for reviews and issues. Admin audit lines keep the owner's name and phone as text. | Open: a product decision for the owner. |
| 8 | Note | B | The owner export picks payouts and owner plans by hostel, not by owner, so a future handover could show a previous owner's payouts. No code changes ownership today. | Open, unreachable today. |
| 9 | Note | A | A meal skip at the same moment a payment keeps the plan could lose its credit (suspected, not reproduced). Bills for paid move months are corrected after unpaid ones are remade (unreachable today). | Open. |
| 10 | Note | C | `fix/unpaid-plans` and `fix/rent-rise-notice` must not be merged on their own any more: the first carries its own `0036` migration, which would collide in the journal. Merge `fix/all-together` (or `fix/council-findings`) instead. | Recorded. |

## Checked and found correct

- **Migrations `0036` (rent changes) and `0037` (end reason):** both only add, and keep existing data. They apply on
  a database at `dev`'s level that holds `dev`'s seed (user, plan and room counts unchanged), on an empty database,
  and on databases that took `fix/unpaid-plans` or `fix/rent-rise-notice` alone.
- **Merging the seven branches:** every line a fix branch added is in the result, except where a later combined
  version replaced it on purpose, and no line a fix branch removed came back. Each conflicted merge was read with
  `--remerge-diff`.
- **Money and billing:** the 30-day rent notice (the boundary day, cuts, several changes in a row, moves), credit
  windows and caps, moves starting on the first day of a billing month, the cheaper-room rule and refunds, and the
  conditions for ending a plan for unpaid bills.
- **Locking:** the order is always bills, then plan, so there is no deadlock cycle. State changes use one conditional
  `UPDATE … RETURNING`.
- **Deletion:** team places and shared-home invites end, and their names and numbers are erased. Rows found only by
  phone are erased only when the phone was proved, and invite links can't bring an erased place back.
- **Access:** on the new end-plan route, another owner gets 404, team members and tenants get 403, and admin actions
  are audited. Overdue amounts are counted for that hostel only.
- **Dependencies:** every advisory left is in a build or development tool: zod 3.25.76 used only by the Expo CLI, and
  drizzle-kit's esbuild, Expo's glob and minimatch. The API and shared code use zod 4.6.7, which is patched. The
  lockfile holds only registry packages, each with a hash.
- **Personal details in tracked files:** none left. The phone numbers are test fixtures. Commit author names and
  addresses remain in the history, and removing them would need a history rewrite.
