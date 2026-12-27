# Readiness of `dev` (2026-12-27)

`dev` at the merge of `feat/notifications` (`ad09896`). Evidence: `docs/reviews/2026-12-27-all-together.md`,
`docs/reviews/2026-12-27-fresh-install.md`, the ledger sections dated 2026-12-27, and the runs below.

## Verdict

| Level | Holds? | Why |
|---|---|---|
| Testing-ready | Yes | Every gate below passes on `dev`; seeded demo accounts for each role. |
| Internally deployable | Yes, with limits | The Docker stack came up from the docs on Linux (migrate, health, backup, restore). Payments run simulated and nothing is sent until providers are set. |
| Production-ready | No | The browser suites have not been run on this code; real Razorpay, MSG91 and SMTP sends are untried; TLS with a real domain untried; Android not run on a phone. |
| Commercially launch-ready | No | The owner facts and approved legal text (`docs/GO-LIVE.md` section 1), and the owner's accounts (section 2), are missing. |

## Test results on `dev`

| Area (testing checklist) | Result | Evidence |
|---|---|---|
| Type checking, lint | Passed | typecheck 4/4; biome 599 files clean |
| Unit | Passed | shared 131, website 32, mobile 80 |
| Integration, API, database, multi-tenancy, money rules | Passed | API 610/610 on a fresh database, including access tests (404 to other owners), race tests and migrations from empty |
| Build | Passed | `next build`; `expo export --platform android` |
| Fresh install from the README | Passed (Linux) | `docs/reviews/2026-12-27-fresh-install.md` |
| Deployment (Docker, local) | Passed with limitations | same file; behind a TLS proxy the images were built by hand; TLS profile not run |
| Backup and restore | Passed | same file |
| Dependencies | Passed with limitations | `bun audit`: 6 advisories, all in build or development tools; none reaches runtime code |
| Independent review | Passed after fixes | three reviews, every proven defect fixed with a test |
| UI, E2E, accessibility (browser) | Not tested | no Chromium could be installed in this environment; last full browser run recorded was 2026-12-23 on Windows, before these changes |
| Compatibility: Windows, macOS | Not tested | instructions read through only |
| Performance, load | Not tested in this round | earlier load logs in the ledger |
| Notifications with real providers | Not tested | needs the owner's accounts; drivers tested with a recording driver |
| Android on a device, payments live, SMS live | Not tested | needs the owner's accounts and devices |

## Open items that block a launch

Owner decisions and accounts: `docs/GO-LIVE.md` sections 1 and 2. Product questions and smaller open items: `TODO.md`
section 2, including the kitchen-closing question and what free text should be erased when an account is deleted.
