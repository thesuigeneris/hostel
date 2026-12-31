# Hostel: where it stands for launch

Last checked on 31 December 2026, on the `dev` branch. `main` holds the last release and has not changed.

## The short answer

**The code is ready for a launch. The business side is not yet.** Every automatic test passes, the app held 1,000
people at once without an error, and nothing in the code is known to be broken. What stops a public launch is outside
the code: company details, approved legal pages, and the accounts for payments, texts and email, which only the owner
can open. Until those exist, Hostel runs with simulated payments and no real texts or email.

| Stage | Where Hostel is |
|---|---|
| Ready for testing | Yes |
| Ready to run inside the company | Yes |
| Ready for real users (production) | Once the accounts and settings below are in place |
| Ready to sell (commercial launch) | Once the legal pages are approved and a live payment and refund are tried |

## What it does

- **People looking for a hostel:** search by area, price, sharing and food, see photos, maps, reviews and menus,
  request a visit, and join a hostel.
- **Residents:** pay rent, see bills and receipts, change room or food plan, report problems, talk to the hostel,
  share costs with flatmates, download or delete their data.
- **Hostel owners:** list hostels, manage beds, residents, rent, deposits, menus, staff and problems, and see money
  in and out.
- **The platform team:** check listings and reviews, handle refunds and payouts, see an audit trail.
- On the **website**, and in the **Android app** (iPhone is possible, not yet built).

## How it was tested

| Check | Result |
|---|---|
| API tests (all business rules, sign-in, permissions, money, notices, privacy) | 699 of 699 pass; 95% of the API's code lines are run by them |
| Website, phone app, shared code and script tests | 42, 90, 133 and 43; all pass |
| Website in a real browser, start to finish (with accessibility checks) | 114 of 114 pass |
| Phone app in a real browser (its web build) | 69 of 69 pass |
| Types and code style | Clean |
| Public pages under load | 1,000 people at once: 0 errors, 95% of pages in 0.7 seconds; 200 at once: 0.2 seconds |
| Signed-in use under load (sign-in, rent, visits, issues, posts) | 100 people at once: 0 errors in 18,000 requests |
| Five minutes at 100 people at once | 539,000 requests, 0 errors, memory steady |
| Search with 20,000 hostels | Slowest search 88 milliseconds |
| Backup and restore | A backup restored into an empty database with every record |
| Fresh install with one command | Worked on a clean copy |
| Security headers, unknown websites blocked, search-engine tags | Checked |
| Windows | GitHub runs the build and the quick tests on Windows for every change, and they pass. The database, browser and load tests have been run on Linux only. |

Problems this round found and fixed: one flaky phone app test, four outdated build-tool packages, the signed-in load
test failing on a start-up line, and the website not telling browsers to stay on https.

The full checklist result, all 24 parts, is in the coverage report kept with the project's test notes.

## What's still open, and who does it

| What | Who |
|---|---|
| Company name, address, and the grievance contact for the legal pages | Owner |
| Approve the privacy notice, terms and refund rules (drafts in `docs/legal/drafts/`) | Owner, with a lawyer |
| Razorpay account; try one live payment and its refund | Owner |
| MSG91 account and the text templates registered on a DLT portal (for sign-in codes and notices) | Owner |
| Email provider for notices (optional) | Owner |
| Domain, and a server or the free hosts (`docs/DEPLOY-FREE.md`) | Owner |
| Fill in the real settings (`docs/LAUNCH-SETTINGS.md`); Hostel refuses to go live while any is left | Owner |
| Google Play developer account, and the real addresses in the app's build settings | Owner |
| Someone to be told when the server has an error (today it only goes to the log) | Owner decides; Claude can set it up |
| Test on a real Android phone, and with a screen reader | Owner or a tester |
| Run the database, browser and load tests on Windows itself | Needs a Windows computer connected |
| Known limits: photos over about 4.5 MB fail on the free website host; one API server unless photos go to a bucket; refunds are made by hand in Razorpay | Accepted for launch; listed in `docs/GO-LIVE.md` |

## Steps to launch

1. Owner: open the accounts and gather the company details in the table above.
2. Owner: approve the legal pages; Claude puts the company details into them.
3. Owner: fill in the settings and run `bun run settings:check`; it names anything missing.
4. Together: decide to move `dev` to `main` after a last full test run.
5. Deploy by `docs/DEPLOY.md` (own server) or `docs/DEPLOY-FREE.md` (free hosts), then follow `docs/GO-LIVE.md`:
   first admin, one live payment and refund, a real phone, backups.

How to run every test yourself, on Windows or Linux: README, "How to test".
