# Readiness of `dev` (2026-12-27, updated 2026-12-28)

`dev` at the merge of `feat/notifications` (`ad09896`). Evidence: `docs/reviews/2026-12-27-all-together.md`,
`docs/reviews/2026-12-27-fresh-install.md`, the ledger sections dated 2026-12-27, and the runs below.

## Verdict

| Level | Holds? | Why |
|---|---|---|
| Testing-ready | Yes | Every gate below passes on `dev`; seeded demo accounts for each role. |
| Internally deployable | Yes, with limits | The Docker stack came up from the docs on Linux (migrate, health, backup, restore). Payments run simulated and nothing is sent until providers are set. |
| Production-ready | Not yet | Code side done and every gate passes, including both browser suites in CI (2026-12-28). Still untried: real Razorpay, MSG91 and SMTP sends, TLS with a real domain, the free-tier hosts, Android on a phone. |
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
| UI, E2E, accessibility (browser) | Passed | CI on 2026-12-28 (`.github/workflows/ci.yml`): website suite 114/114, app suite 69/69, on a fresh Postgres 16 |
| Compatibility: Windows, macOS | Passed with limitations | CI installs, type checks, lints, runs the unit tests and builds the website on Windows and macOS; the API and browser suites run on Linux only; `start:demo` was run on Linux only |
| Performance, load | Not tested in this round | earlier load logs in the ledger |
| Notifications with real providers | Not tested | needs the owner's accounts; drivers tested with a recording driver |
| Android on a device, payments live, SMS live | Not tested | needs the owner's accounts and devices |

## Open items that block a launch

Owner decisions and accounts: `docs/GO-LIVE.md` sections 1 and 2. Product questions and smaller open items: `TODO.md`
section 2, including the kitchen-closing question and what free text should be erased when an account is deleted.

## 2026-12-28 additions

Merged into `dev` after independent review: proved email addresses, owner bill notices, the app's reminder switches,
a truthful health report, SMS notices apart from code login, the billing code split, `bun run start:demo` (one command,
demo data), free-tier hosting (`docs/DEPLOY-FREE.md`, with a spoof probe to run before launch), draft legal pages
(`docs/legal/`, not approved), and CI. Gates on the merge: API 681/681, web 38, mobile 84, shared 133, scripts 43.
