# Go-live checklist

What must hold before the platform is offered to people outside the owner's own devices, in the order it is done.
Each item names what the owner supplies, where it lands in the repository or on the server, and when it counts as done.
`docs/DEPLOY.md` holds the server procedure; `docs/security-review.md` holds the security items this list refers to.

## 1. Facts and approvals from the owner

- [ ] **Operator identity.** The legal entity's full name, its registered address and the address it operates from,
      and a company or GST number where one exists. Lands in the privacy notice and the terms.
- [ ] **Contact and grievance.** An email address that receives mail, and the grievance contact the privacy notice
      names for requests about personal data. Published only once the mailbox works.
- [ ] **Refund rules.** The cancellation and refund terms for subscriptions and bills, including confirmation of the
      seven day refund promise the product already shows (`REFUND_WITHIN_DAYS`, `packages/shared/src/pricing.ts:38`).
- [ ] **Approved legal text.** The owner, or counsel, reads and approves the privacy notice, the terms and the refunds
      page. Until then `apps/web/app/{privacy,terms,refunds}/page.tsx` render `LegalPending` and promise nothing.
- [ ] **Money rules.** Read and confirm the rules residents will live by, as written in
      `docs/superpowers/specs/2026-10-12-hostels-platform-design.md` ("Money rules" and "Cancel"): when a move starts and
      which rent it is charged at, what happens while bills are unpaid, and how a changed rent reaches a resident.
- [ ] **Commercial decisions.** The brands behind offers, ONDC buyer registration, and the licensed payment aggregator
      that collects rent. No partner, price or term appears in the product before it is decided.

Done when every fact above is written down by the owner and the three pages carry approved text, with a last updated
date, in place of `LegalPending`.

## 2. Accounts the owner opens

- [ ] **Razorpay, test mode first.** Keys and a webhook secret for test mode, and a full checkout, webhook and refund
      run against the deployed API. Then live mode with **its own webhook secret** (`docs/security-review.md`, "Separate
      webhook secrets per Razorpay mode"), switched when no checkout is open.
- [ ] **MSG91 for login codes.** An account, `MSG91_AUTH_KEY` and `MSG91_TEMPLATE_ID`, and the sender ID and the code
      template registered on a DLT platform, which Indian operators require for commercial SMS. Without both keys a
      production API turns code login off and offers phone and password login only (`apps/api/src/lib/msg91.ts:16`).
- [ ] **Email for notices (optional).** An SMTP account at a mail provider (a free tier covers a small launch), a
      sending address on the domain with SPF and DKIM verified by that provider, and `NOTIFY_EMAIL_DRIVER=smtp` with the
      `SMTP_*` settings (`docs/RUN.md`, "Notifications"). Without it, bills, rent rises and plan endings are told in the
      app only.
- [ ] **Texts for notices (optional, costs per message).** The MSG91 account above, eight notice templates registered on
      the DLT platform and as MSG91 flow templates (six for residents: bill issued, bill overdue, rent rise, plan ended
      unpaid, move cancelled, refund due; two for owners: plan bill issued, plan bill overdue), and
      `NOTIFY_SMS_DRIVER=msg91` with every `MSG91_NOTIFY_TEMPLATE_*` setting `docs/RUN.md` lists. Needs
      the owner's approval of the per-text cost first.
- [ ] **Domain and server.** A domain with two DNS records, the site and the API, and one Linux server with Docker
      (`docs/DEPLOY.md`, "First deploy"). Any spend needs the owner's approval first. To start for ₹0 instead, the
      free-tier layout in `docs/DEPLOY-FREE.md` (Render, Netlify, Supabase, Cloudflare R2) needs no server and works on
      the hosts' own subdomains; read its limits first, since free tiers keep no backups and promise no uptime.
- [ ] **Off machine backups.** A place outside the server that receives the nightly dump `deploy/backup.sh` writes.
- [ ] **Google Play Console.** A developer account for the Android listing. The release is signed with an upload key
      held in EAS credentials, never the debug key the local APK uses.
- [ ] **Apple developer account**, only if iOS ships at launch, with an EAS or Mac build.
- [ ] **Map tile provider** before heavy traffic: `MAP_TILE_URL`, `NEXT_PUBLIC_MAP_TILE_URL` and
      `EXPO_PUBLIC_MAP_TILE_URL` with their attribution (`docs/RUN.md`, "Maps"). OpenStreetMap's own tiles serve a small
      launch only.

Done when each account exists under the operator, and its keys sit only in `deploy/.env.prod` on the server or in EAS
secrets, never in the repository.

## 3. Release steps

1. **Promote `dev` to `main`** by fast-forward once sections 1 and 2 hold and the review in section 4 has passed.
2. **Production settings.** Fill `deploy/.env.prod` from `deploy/.env.prod.example`: three distinct secrets from
   `openssl rand -hex 32`, the https domains, and the Razorpay and MSG91 keys. The API refuses to start on a missing or
   development secret, a non https public link or a half set key pair.
3. **Deploy** from a clean checkout of `main` (or, on free tiers, follow `docs/DEPLOY-FREE.md` steps 1 to 9 instead):
   `docker compose -f deploy/compose.prod.yml --env-file deploy/.env.prod --profile tls up -d --build`. Every service
   is healthy, `migrate` exits 0, and the API reports the database up.
4. **First admin** with `src/scripts/grant-admin.ts`, then the Razorpay webhook pointed at `/webhooks/razorpay` for
   `payment.captured` and `order.paid`.
5. **App build.** Replace the placeholder hosts in `apps/mobile/eas.json` (`hostels.example.com`) with the real site
   and API, run `eas build --profile production` for an app bundle with every Android architecture, then `eas submit`
   to the internal track first.
6. **Backups.** The nightly cron from `docs/DEPLOY.md`, "Backups", and one restore with `deploy/restore.sh` into a
   scratch database.

## 4. Checks before the first stranger

- [ ] **Full local gate on the release commit:** typecheck, lint, shared and app unit tests, and the API, website
      browser and app browser suites, each exiting 0 (`CLAUDE.md`, "Validation gates").
- [ ] **Independent review** of the whole unreleased range in a fresh session, repeated until no finding above Low
      remains.
- [ ] **Security, performance and legal audits** on the release; the legal audit holds the pages to what the code
      collects and to the providers it calls (`packages/shared/src/legal.ts`, `LEGAL_PROVIDERS`).
- [ ] **A physical Android phone** on the production build: sign up with a real code, find and subscribe to a hostel,
      pay in Razorpay test mode, raise an issue, and use a shared home's spending, prices and group orders.
- [ ] **Production smoke**, writing nothing, after the deploy: the home page, a hostel page, the legal pages and the
      API's readiness check.
- [ ] **One live payment and its refund** through the live keys: recorded as live, refunded from the Razorpay
      dashboard and marked refunded in the admin screens.

- [ ] **Error alerts.** A failed request or job is only written to the API's log today. Someone must be told: point a log
      or uptime service at the container's output (lines from `[jobs] failed` and errors with a stack), or read it daily.
- [ ] **Bill reminders.** Nothing outside the site and app tells a resident that a bill is made, due or overdue. Decide
      who does it at launch: the hostel (it has reminders inside the app), or a mail, SMS or push channel still to build.

## 5. Limits that hold at launch

- **One API instance unless photos are in a bucket.** Photos sit on the API's disk unless `STORAGE=s3` is set; with it,
  several instances share the photos, and the shared limits, view counts and jobs lock already live in the database
  (`docs/RUN.md`, `STORAGE=s3`). Search, suggestion, page view and photo read limits still count per instance.
- **Refunds are manual.** A payment that cannot be applied is shown to admins and refunded from the Razorpay dashboard.
- **Owner added residents** can review once their rent records allow it; an admin spot check before such reviews count
  is an open product choice (`docs/security-review.md`, "Owner-added residents").
