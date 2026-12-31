# Hostels

Subscription living for hostels and PGs in India. Food + bed bundled. No advance. Portable between properties.

This is **v0**, the foundation scaffold from `/office-hours`. Read [DESIGN.md](./DESIGN.md) for the product thesis, 90-day plan, and architecture decisions.

## Status

The build follows [the platform design](docs/superpowers/specs/2026-10-12-hostels-platform-design.md) and its [personas addendum](docs/superpowers/specs/2026-10-24-personas-addendum.md), phase by phase.

- **Phase 1, foundation (done):** Postgres via Docker, full schema and migration, seed data, shared package (types, zod schemas, pricing, IST time helpers, ids, API client), API split into route modules, hardened phone-OTP login.
- **Phase 2, API features (done):** listings, rooms, photos and uploads, search (filters, near me, rating), visit requests, partner flow, subscriptions with bed reservation, bills, Razorpay checkout and webhook, weekly menus, meal skips with IST cut-offs, headcount, moves, cancel, payouts, background jobs; plus the addendum: residencies, verified reviews, issue reporting with public transparency stats, community board, owner plans and platform bills, and a rent tracker.
- **Phase 3, website (done):** Next.js app in `apps/web` for all three personas. Seekers get search with map and filters, area pages, hostel pages with verified reviews and the public issue record, visit requests, subscribe and pay. Residents get their plan, bills, meal skips, moves, issue reporting, the community board, the neighbour list and reviews. Owners get listing setup with a map pin and photo upload, rooms, residents, rent tracker, issues and community moderation, review replies, menus, kitchen headcount, subscribers, visit requests, payouts, and plans with billing. Admins get listing and partner review, fees, subscriptions and bills, payouts, moderation, food partners and a run-jobs button.
- **Phase 4, mobile (done):** Expo SDK 58 app on the shared API client. Explore with filters, near me and a map; hostel pages with menus, ratings and verified reviews; phone login; subscribe; My Stay with the plan, bills, meal skips, move and cancel; hostel life with issues, the community board, neighbours and reviews; profile. Bills are paid on the website's checkout page: the app opens it with a one-time sign-in code, so the person never logs in twice.
- **Phase 5, hardening (done):** a Playwright golden path across all three personas, a security review with fixes ([docs/security-review.md](docs/security-review.md)), and a step-by-step [run guide](docs/RUN.md).

- **Best of both (branch `claude/hostels-best-of-both`):** this build plus the extras from the parallel `claude/hostels-platform` build: likes on the community board (web and app), hostel page views with a per-hostel owner insights row (views need Pro or Partner), an admin escalated-issues queue (open and unacknowledged for 48 hours, or unresolved after 7 days), and monthly recurring revenue on the admin overview (platform fees, paying owner plans, subscription gross, hostels in trial).

Postgres (via Drizzle), MSG91 and Razorpay are wired in. Postgres is required. MSG91 and Razorpay run in stub mode until their keys are set in `apps/api/.env`: OTP is always `123456` without MSG91, and payments are simulated without Razorpay. See [Configuration](#configuration) for every key and how to get it.

**Where it stands for launch, in plain words: [STATUS.md](STATUS.md).** **Pulling this to run and test it on your laptop? Follow [`docs/LOCAL-TESTING.md`](docs/LOCAL-TESTING.md)** (setup, logins, a checklist of what to try, the checks, troubleshooting).

## Prerequisites

- [Bun](https://bun.sh) 1.4.4 (the lockfile needs it; Bun 1.3 can't read it)
- Docker (for Postgres), or any Postgres 16 with `hostels` and `hostels_test` databases
- For the mobile app: Expo Go on a phone, or an Android/iOS simulator

## Setup

### Try it in one command

You need [Bun](https://bun.sh) 1.4.4 or later, and either Docker (Docker Desktop on Windows and Mac) or PostgreSQL 16 with
user `postgres` / password `postgres` on port 5432. Then, from the repository's folder, the same command on **Windows**
(PowerShell), **Mac** and **Linux**:

```bash
bun run start:demo
```

It checks Bun, creates `apps/api/.env` and `apps/web/.env.local` from their examples if they are missing (it never
changes yours), installs the packages on the first run, uses the Postgres in `DATABASE_URL` or starts the Docker one,
creates the database if it is missing and loads the Hyderabad demo data, then runs the API (`http://localhost:4000`)
and the website (`http://localhost:3000`) together and prints the demo logins for each role. Press **Ctrl+C** once to
stop both.

- **Your data is safe.** It loads demo data only into a new or empty database, or one that holds only demo accounts, and
  never reloads it: a second run keeps everything. A database with any real (non-demo) account is refused and left
  untouched; give the demo its own, e.g. `DATABASE_URL=postgres://postgres:postgres@localhost:5432/hostels_demo bun run start:demo`
  (PowerShell: `$env:DATABASE_URL="postgres://postgres:postgres@localhost:5432/hostels_demo"; bun run start:demo`).
  It only uses a Postgres on this computer (`localhost`, `127.0.0.1`, `::1`, or the Docker Compose `postgres`), and it
  stops if `NODE_ENV=production` is set, so a live `DATABASE_URL` left in your shell is never seeded.
- **Ports taken?** `PORT=4100 WEB_PORT=3100 bun run start:demo` (PowerShell: `$env:PORT="4100"; $env:WEB_PORT="3100"; bun run start:demo`).
  Every address the two servers use follows the ports you pick.
- **Checked on 2026-12-28 on Linux** from a fresh clone (local Postgres 16, Bun 1.4.5): first run created and seeded the
  database and both servers answered; a second run kept the data; a database with a real account was refused; Ctrl+C
  stopped both with nothing left running. Starting Postgres through Docker was not run there (no Docker daemon).
  **Windows and Mac were not run**; the script uses no shell commands and stops servers with `taskkill /T` on Windows.

The steps below do the same by hand.

### Step by step

The same commands on **Windows** (in PowerShell), **Mac** and **Linux**, from the repository's folder:

```bash
bun install
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
bun run db:up        # Postgres 16 on localhost:5432 (creates hostels + hostels_test)
bun run db:seed      # migrates, then seeds Hyderabad demo data
```

- **Bun:** install it the way [bun.sh](https://bun.sh) shows for your system, then check that `bun --version` says 1.4.4 or later.
- **Windows:** start from a path with an upper case drive letter, such as `E:\hostel`.
- **Without Docker:** install Postgres 16 with user `postgres` and password `postgres` on port 5432, create the databases
  `hostels` and `hostels_test` (see [Postgres + Drizzle](#postgres--drizzle) for the commands), and leave out `bun run db:up`.
- **"Blocked 1 postinstall"** after `bun install` is expected: Bun skips the Biome package's install script, and
  `bun run lint` works without it.

These steps were last run on 2026-12-27, from a fresh clone of `dev` on Linux (Ubuntu 24.04, Bun 1.4.5, local
Postgres 16): install, both `.env` copies, `createdb`, `db:seed`, the API and the website, typecheck, lint and all unit
tests passed. `bun run db:up` was checked with Docker on another host port (5432 was taken by the local Postgres). The
browser tests (`e2e`) were not run: Chromium could not be downloaded in that environment. Windows and Mac were not
tried; their steps were only read through.

`bun run db:reset` wipes and reseeds.

Demo logins (OTP `123456`): admin `9000000001`, staff `9000000006`, owner `9000000002` (six partner hostels), tenant `9000000003` (three weeks into a plan, with issues and posts at Sunrise Residency). More tenants: `9000000100` to `9000000113`.

Background jobs (expire unpaid plans, generate bills, complete moves, end cancelled plans, owner bills, plan changes, auto-close issues) run inside the API on startup and every 15 minutes. Set `JOBS=off` to disable them; admins can also trigger them with `POST /admin/jobs/run`. Uploaded photos are stored under `apps/api/uploads` (override with `UPLOAD_DIR`).

## Run

```bash
bun run dev:api      # http://localhost:4000 (GET / shows db and stub status)
bun run dev:web      # http://localhost:3000
bun run dev:mobile   # Expo
```

The website reads `API_URL` (default `http://localhost:4000`) and `NEXT_PUBLIC_SITE_URL` (default `http://localhost:3000`); see `apps/web/.env.example`. It keeps the session token in an httpOnly cookie and talks to the API only from the server, so the API needs no CORS entry for it. Log in with a demo phone above; each role lands on its own home (`/account`, `/owner`, `/admin`).

Stop each one with Ctrl+C in its terminal.

Ports 4000 or 3000 taken? For the API, set `PORT` and `API_PUBLIC_URL` (photo links are built from it) in `apps/api/.env`, and the same address in `API_URL` in `apps/web/.env.local`. For the website, set `WEB_URL` (and `CORS_ORIGINS` if you use the app preview) in `apps/api/.env` and `NEXT_PUBLIC_SITE_URL` in `apps/web/.env.local`, then start it from its folder on the new port: `cd apps/web` then `bunx next dev -p 3300` (`dev:web` always uses 3000).

On a physical phone with Expo Go, point the app at your laptop's LAN address for both the API and the website (the website handles bill payment): `EXPO_PUBLIC_API_URL=http://192.168.1.10:4000 EXPO_PUBLIC_WEB_URL=http://192.168.1.10:3000 bun run dev:mobile` on Mac and Linux; in PowerShell, `$env:EXPO_PUBLIC_API_URL="http://192.168.1.10:4000"; $env:EXPO_PUBLIC_WEB_URL="http://192.168.1.10:3000"; bun run dev:mobile`. Expo Go must be on SDK 58. Maps use Leaflet with free OpenStreetMap tiles on the website and in the app (a WebView): no API key anywhere; see `docs/RUN.md`, "Maps". The web preview (`bun --filter @hostels/mobile web`) is for quick checks only; it shows a link instead of the map.

## Configuration

This section is the reference for every setting. For the step-by-step run and the checklist before real users, see [docs/RUN.md](docs/RUN.md); to deploy on a server with Docker, HTTPS and backups, see [docs/DEPLOY.md](docs/DEPLOY.md).

To see what is live, check the API's startup lines or `GET /`:

```json
{ "ok": true, "service": "hostels-api", "version": "0.2.0", "db": "up", "razorpay": "stub", "payments": "simulated", "msg91": "stub", "devMode": true }
```

That is development without keys. A production standard instance without keys reports what it will really do:

```json
{ "ok": true, "service": "hostels-api", "version": "0.2.0", "db": "up", "razorpay": "off", "payments": "off", "msg91": "off", "devMode": false }
```

`payments: off` means nothing can be paid there: simulated payments are refused in production, and real ones need the Razorpay keys. `msg91: off` means password login only. With keys, `razorpay` reads `live` and `payments` reads `razorpay_test` or `razorpay_live` (the only real money). A demo instance (`APP_MODE=demo`) always reads `stub` and `simulated`.

### Environment variables

Each app has a settings example with safe dummy values: `apps/api/.env.example`, `apps/web/.env.example` and
`apps/mobile/.env.example`. Copied as they are, everything runs with simulated payments and no real email or texts.
For a launch, `deploy/.env.prod.example` (your own server) and `deploy/free-tier/*.env.example` (free hosts) mark every
value you supply with `REPLACE_ME`; the API refuses to start while one is left, and `bun run settings:check` checks a
filled-in copy. [docs/LAUNCH-SETTINGS.md](docs/LAUNCH-SETTINGS.md) lists each value and where it comes from.

**API:** `apps/api/.env`, copied from `apps/api/.env.example`. Bun loads it when you run the root `bun run` scripts.

| Variable | Default if unset | What it does |
| --- | --- | --- |
| `DATABASE_URL` | `postgres://postgres:postgres@localhost:5432/hostels` | Postgres for the API, `db:migrate` and `db:seed`. Tests ignore it and use `TEST_DATABASE_URL`, or `hostels_test` on localhost. |
| `PORT` | `4000` | API port. |
| `NODE_ENV` | unset | `production` refuses stub OTP logins and simulated payments. |
| `APP_MODE` | `standard` | `standard` serves real users. `demo` is a public demo: only seeded demo accounts can sign in (one tap), nobody can sign up, no SMS is sent, Razorpay keys and webhooks are ignored, and payments are simulated. |
| `DEMO_LOGIN` | on outside production | Demo accounts (everyone the seed creates) in development. Ignored on a production standard instance, where demo accounts can never sign in. |
| `ADMIN_PHONES` | none (`.env.example` sets the demo admin `9000000001`) | Comma-separated 10-digit phones that become admin after an **OTP-verified** login. A password sign-up never becomes admin this way. Removing a phone takes admin away on its next request (it drops to owner). Without SMS, grant admin on the server with `bun run admin:grant <phone>` (in `apps/api`). |
| `OTP_PEPPER` | `dev-otp-pepper` | Secret mixed into stored OTP hashes. Set a long random value anywhere but your laptop. |
| `UPLOAD_SIGNING_SECRET` | `dev-upload-signing-secret` | Signs upload receipts and private photo links. A different long random value from `OTP_PEPPER`. With `NODE_ENV=production` the API won't start on either development value; see [Production settings](docs/RUN.md#production-settings). |
| `CORS_ORIGINS` | `http://localhost:3000,http://localhost:8081` | Browser origins allowed to call the API directly, such as the Expo web preview. The website calls the API from its server, so it needs no entry. |
| `API_PUBLIC_URL` | `http://localhost:<PORT>` | Public base URL of the API. Used in links to uploaded photos. |
| `WEB_URL` | `http://localhost:3000` | Website URL. Notice emails link to its `/account` page. |
| `JOBS` | on | `off` stops the background jobs inside the API. |
| `TRUST_PROXY` | unset | The number of proxies in front of the API that append to `X-Forwarded-For`: the client's address for rate limits is that many entries from the right. `1` when the API is reached only through your own proxy (Caddy) and the website; `deploy/compose.prod.yml` sets `1`. Behind a platform edge, find the count with the spoof probe in [DEPLOY-FREE.md](docs/DEPLOY-FREE.md), step 7. Unset, the header is ignored and the connection's address counts, so a made-up header can't dodge a limit. `first` is refused in production: the first entry is the client's own text whenever the edge appends. |
| `CLIENT_IP_HEADER` | unset | A header the platform's edge writes itself and overwrites (`cf-connecting-ip` behind Cloudflare, `fly-client-ip` on Fly.io), believed before `TRUST_PROXY`. Never `x-forwarded-for` or `forwarded` (refused). Check it with the same probe. |
| `WEB_FORWARD_SECRET` | empty | Only when the website runs on another host than the API: a long random value shared with the website, whose calls then name the visitor they speak for (`X-Hostels-Visitor`); requests without it can't name anyone. See [DEPLOY-FREE.md](docs/DEPLOY-FREE.md). |
| `JOBS_TRIGGER_SECRET` | empty | Turns on `POST /internal/jobs/run` for an outside scheduler (bearer token), for hosts that put an idle API to sleep. Empty: the route refuses in every mode. |
| `EPHEMERAL_DISK` | unset | `1` on a host that wipes its disk on restart: the API then refuses to start unless `STORAGE=s3`. |
| `RATE_LIMITS` | none | Per-rule overrides of the request limits in `apps/api/src/lib/rate-limit.ts`, as `rule=requests/seconds` (e.g. `login=30/600`). Rules: `signup`, `login`, `otp`, `write`, `upload`, `search`, `suggest`, `view`, `photo`, `jobs`. |
| `RATE_LIMIT_FACTOR` | `1` | Multiplies every limit. The API and browser tests raise it because all their traffic comes from one machine; production refuses a value above 1. |
| `UPLOAD_DIR` | `apps/api/uploads` | Where uploaded photos are stored. |
| `STORAGE` | `local` | `s3` keeps photos in an S3 compatible bucket shared by every API instance instead of `UPLOAD_DIR`. |
| `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | empty | All five are required with `STORAGE=s3`; production refuses to start without them. See [docs/RUN.md](docs/RUN.md#production-settings). |
| `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | empty | Set both to send real OTP texts (code login). `MSG91_AUTH_KEY` alone serves notices with `NOTIFY_SMS_DRIVER=msg91` and leaves code login off. See [MSG91](#msg91-otp-texts). |
| `NOTIFY_EMAIL_DRIVER` | `log` outside production, `off` in production | How email to residents goes: `log` records and sends nothing, `off` drops it, `smtp` sends through `SMTP_*`. Production refuses `log`. See [Notifications](docs/RUN.md#notifications-email-and-text-messages-0-by-default). |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE` | empty (port 587) | The SMTP relay for `NOTIFY_EMAIL_DRIVER=smtp`. `SMTP_USER` and `SMTP_PASS` go together; `SMTP_SECURE=1` means TLS from the start (465), otherwise STARTTLS is required. |
| `NOTIFY_SMS_DRIVER` | `log` outside production, `off` in production | How texts to residents and owners go: `log`, `off` or `msg91` (needs `MSG91_AUTH_KEY` and the eight templates below, not `MSG91_TEMPLATE_ID`). Texts go only to phones proved with a sign-in code. |
| `MSG91_NOTIFY_TEMPLATE_BILL_ISSUED`, `…_BILL_OVERDUE`, `…_RENT_RISE`, `…_PLAN_ENDED_UNPAID`, `…_MOVE_CANCELLED`, `…_REFUND_DUE`, `…_OWNER_BILL_ISSUED`, `…_OWNER_BILL_OVERDUE` | empty | One DLT-registered MSG91 flow template id per message, for `NOTIFY_SMS_DRIVER=msg91`: six for residents, two for owners' plan bills. Production refuses to start with `msg91` while any is empty. Texts and variables: `docs/RUN.md`, "Notifications". | |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | empty | Set both for real Razorpay orders and Checkout. See [Razorpay](#razorpay-payments). |
| `RAZORPAY_WEBHOOK_SECRET` | empty | Verifies `POST /webhooks/razorpay`. Without it every webhook is rejected. |

**Website:** `apps/web/.env.local`, copied from `apps/web/.env.example`.

| Variable | Default if unset | What it does |
| --- | --- | --- |
| `API_URL` | `http://localhost:4000` | Where the Next.js server calls the API. Server side only. |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` | Public site URL, used for canonical links, the sitemap and Open Graph. |
| `API_PUBLIC_URL` | same as `API_URL` | Where browsers load uploaded photos from, if that differs from `API_URL`. |
| `WEB_FORWARD_SECRET` | empty | Only when the website runs on another host than the API (the free-tier layout): the same value as the API's `WEB_FORWARD_SECRET`, sent with each call so the API believes which visitor it speaks for. Server side only. See [DEPLOY-FREE.md](docs/DEPLOY-FREE.md). |
| `VISITOR_ADDRESS_HEADER` | empty (use the last `X-Forwarded-For` entry) | Only on a website host that names the client in its own header, for example `x-nf-client-connection-ip` on Netlify. Leave empty behind Caddy or locally. |

**Mobile:** set these in your shell when you start Expo (see [Run](#run)).

| Variable | Default if unset | What it does |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | `http://localhost:4000` | API the app calls. |
| `EXPO_PUBLIC_WEB_URL` | `http://localhost:3000` | Website the app opens to pay bills. |

### Postgres + Drizzle

Postgres is required. The v0 in-memory store is gone. The schema is in `apps/api/src/db/schema.ts` and the generated migrations are in `apps/api/migrations/`. `bun run db:seed` and `bun run db:reset` run the migrations before seeding, and `bun run db:migrate` runs them on their own.

No Docker? Any local Postgres 16 works. Create the two databases, point `DATABASE_URL` at the first one, then seed:

```bash
createdb -h localhost -U postgres hostels        # asks for the password: postgres
createdb -h localhost -U postgres hostels_test
bun run db:seed
```

Without `-h localhost -U postgres`, `createdb` connects as your own login name, which fails with `role "<you>" does not exist` unless your login is also a Postgres role (it was not on the Linux machine tried; a Homebrew Postgres on a Mac usually makes one). On Windows, `createdb` is in Postgres's `bin` folder (such as `C:\Program Files\PostgreSQL\16\bin`), which the installer doesn't add to `PATH`: run it by its full path or add that folder. Tests use `hostels_test`, or the database in `TEST_DATABASE_URL`.

After you change the schema, generate a migration and apply it:

```bash
cd apps/api
bun run db:generate   # writes a new SQL file to migrations/
bun run db:migrate
bun run db:studio     # optional: browse the data in Drizzle Studio
```

### MSG91 (OTP texts)

`apps/api/src/lib/msg91.ts` sends the OTP through MSG91's OTP API once `MSG91_AUTH_KEY` and `MSG91_TEMPLATE_ID` are both set. Until then it runs in stub mode: the OTP is always `123456`, the API prints `[otp:stub] <phone> -> 123456`, and `POST /auth/otp` returns the code as `devOtp`.

1. In your MSG91 account, copy your **auth key**.
2. Create an **OTP template** that contains the `##OTP##` variable and copy its **template ID**. For Indian numbers the template and its sender ID must be DLT-approved. The API does not send a sender ID, so MSG91 uses the one on the template.
3. Set `MSG91_AUTH_KEY` and `MSG91_TEMPLATE_ID` in `apps/api/.env` and restart the API. It should print `msg91: live`.

When MSG91 is live, OTPs are random 6-digit codes and are not returned in the response. In both modes, codes are stored hashed, expire after 5 minutes, allow 5 tries, and a phone can request 5 codes an hour. The API takes 10-digit Indian numbers (a `+91`, `91` or `0` prefix is stripped) and sends them to MSG91 as `91XXXXXXXXXX`.

Stub mode lets anyone log in as any phone with `123456`, so with `NODE_ENV=production` and no MSG91 keys, text-message login is off (`POST /auth/otp` returns 403 `method_disabled`).

### Logging in without SMS (₹0)

People can always sign up and log in with **phone + password**, so the product works without paying for SMS:
- **Passwords:** 15 to 128 characters, no composition rules; common, repeated, sequential and phone-number passwords are rejected. Hashed with argon2id (`Bun.password`).
- **Lockout:** 5 wrong attempts per phone lock that phone for 15 minutes, whether or not it has an account. Errors are generic.
- **Phone verification:** a password sign-up doesn't prove the phone, so owner invites (and `ADMIN_PHONES`) apply only after the person logs in once with a text-message code. Profiles show "verified" or "not verified yet".
- **Changing a password** needs the current one, and signs out the account's other devices.
- **No self-service reset** without SMS or email. Text-message login (when MSG91 is live) works as recovery; otherwise an admin resets it.

`GET /auth/methods` tells the website and the app which methods this server offers.

### Razorpay (payments)

`apps/api/src/lib/razorpay.ts` creates orders through Razorpay's Orders API and checks payment and webhook signatures (HMAC-SHA256, compared in constant time). Tenant bills and owner plan bills are paid on the website's `/pay/[invoiceId]` page, which the mobile app opens too.

1. In the Razorpay Dashboard, switch to **Test Mode** and generate API keys (Account & Settings → API Keys).
2. Set `RAZORPAY_KEY_ID` (`rzp_test_…`) and `RAZORPAY_KEY_SECRET` in `apps/api/.env` and restart the API. It should print `razorpay: live`, and the pay page switches to Razorpay Checkout.
3. Add a webhook in the Dashboard pointing at `https://<api-host>/webhooks/razorpay` with the `payment.captured` or `order.paid` event, choose a secret, and put that secret in `RAZORPAY_WEBHOOK_SECRET`. Razorpay can't reach `localhost`, so local testing needs a tunnel such as ngrok or cloudflared.

How a payment goes through:

1. `POST /payments/:id/order` creates the Razorpay order for the bill, or reuses the one it already has.
2. The pay page opens Razorpay Checkout with the returned `keyId` and `orderId`.
3. `POST /payments/:id/verify` checks the signature, marks the bill paid, and activates a pending subscription.
4. The webhook does the same. Both paths are idempotent, so whichever arrives second changes nothing.

In stub mode (no keys), orders get `order_stub_…` ids and the key id `rzp_test_stub`, and the pay page shows a "Pay ₹… (simulated)" button that calls `POST /payments/:id/simulate`. Simulated payments are refused once Razorpay keys are set or `NODE_ENV=production`.

## How to test

Every suite below runs the same way on **Linux** and **Windows (PowerShell)**; macOS follows the Linux lines. Run them
from the repository's folder after [Setup](#setup). The full results of the last run are in [STATUS.md](STATUS.md).

What has been run where: on Linux, every command here (last on 2026-12-31). On Windows, GitHub's CI runs install,
typecheck, lint, the shared, website, phone app and script unit tests, and the website build on `windows-latest` for
every push to `dev`. The API suite, the browser suites, the load tests and the backup drill have **not** been run on
Windows; their Windows lines are written to the same commands but unverified.

The API and browser tests **wipe** the database they point at. Never point them at one with data you want.

### 1. Types, lint and unit tests (no database)

Linux and Windows (same commands):

```bash
bun run typecheck
bun run lint
bun run test:scripts
cd packages/shared; bun run test; cd ../..
cd apps/web; bun run test; cd ../..
cd apps/mobile; bun run test; cd ../..
```

Expected: every suite ends with `0 fail` (2026-12-31: shared 133, website 42, phone app 90, scripts 43).

### 2. API suite (needs PostgreSQL and the `hostels_test` database)

Linux:

```bash
cd apps/api
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/hostels_test bun test            # about 90 seconds
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/hostels_test bun test --coverage # with line coverage
```

Windows (PowerShell, unverified):

```powershell
cd apps/api
$env:TEST_DATABASE_URL = "postgres://postgres:postgres@localhost:5432/hostels_test"
bun test
bun test --coverage
```

Expected: `699 pass`, `0 fail`; coverage about 95% of the API's lines. The S3 photo store half runs only with
`S3_TEST_ENDPOINT` set (docs/LOCAL-TESTING.md, section 6).

### 3. Browser suites: website and phone app (needs Chromium once)

Linux:

```bash
cd apps/web && ./node_modules/.bin/playwright install chromium && cd ../..   # once
createdb -h localhost -U postgres hostels_e2e                                 # once
cd apps/web && bun run e2e:fresh && cd ../..       # website, about 5 minutes, ports 4200 and 3200
cd apps/mobile && bun run e2e && cd ../..          # phone app (its web build), about 4 minutes
```

Windows (PowerShell, unverified):

```powershell
cd apps/web; .\node_modules\.bin\playwright.exe install chromium; cd ../..
createdb -h localhost -U postgres hostels_e2e
cd apps/web; bun run e2e:fresh; cd ../..
cd apps/mobile; bun run e2e; cd ../..
```

These include the accessibility checks (axe) on the main pages. Last results: GitHub CI on Linux (website 114 of 114,
phone app 69 of 69).

### 4. Load, stress and endurance (a running API on a throwaway database)

Start the API on a database you may fill with test data, with the request limits raised:

Linux:

```bash
createdb -h localhost -U postgres hostels_load
cd apps/api
DATABASE_URL=postgres://postgres:postgres@localhost:5432/hostels_load bun run src/db/seed.ts
NO_COLOR=1 DATABASE_URL=postgres://postgres:postgres@localhost:5432/hostels_load RATE_LIMIT_FACTOR=1000 JOBS=off bun run src/index.ts > api.log 2>&1 &
LOAD_LEVELS=10,50,100,200 bun run load                                   # public pages: search, hostel pages
LOAD_API_LOG=api.log LOAD_LEVELS=10,50,100 bun run load:journeys         # signed-in seekers, residents, owners, writes too
LOAD_LEVELS=500,1000 bun run load                                        # stress
LOAD_LEVELS=100 LOAD_SECONDS=300 bun run load                            # endurance, 5 minutes
```

Windows (PowerShell, unverified):

```powershell
createdb -h localhost -U postgres hostels_load
cd apps/api
$env:DATABASE_URL = "postgres://postgres:postgres@localhost:5432/hostels_load"
bun run src/db/seed.ts
$env:NO_COLOR = "1"; $env:RATE_LIMIT_FACTOR = "1000"; $env:JOBS = "off"
Start-Process bun -ArgumentList "run","src/index.ts" -RedirectStandardOutput api.log -NoNewWindow
$env:LOAD_LEVELS = "10,50,100,200"; bun run load
$env:LOAD_API_LOG = "api.log"; $env:LOAD_LEVELS = "10,50,100"; bun run load:journeys
$env:LOAD_LEVELS = "500,1000"; bun run load
$env:LOAD_LEVELS = "100"; $env:LOAD_SECONDS = "300"; bun run load
```

Each exits 1 when a level breaks its error or speed limit; `load:journeys` also fails on any server error, unexpected
log line or leaked session token. Search at 5,000 and 20,000 hostels: `bun run bench:search` with
`BENCH_DATABASE_URL` pointing at a database whose name ends in `_scale` (docs/LOCAL-TESTING.md, section 6).

### 5. Settings, dependencies and backups

```bash
bun run settings:check deploy/.env.prod     # a filled-in launch settings file (docs/LAUNCH-SETTINGS.md)
bun audit                                   # known vulnerabilities in dependencies
```

Backup and restore drill (Linux and macOS; on Windows use WSL or Git Bash):

```bash
DATABASE_URL=postgres://postgres:postgres@localhost:5432/hostels_load deploy/free-tier/backup-remote.sh
SCRATCH_URL=postgres://postgres:postgres@localhost:5432/postgres deploy/free-tier/backup-remote.sh --check deploy/free-tier/backups/<time>
```

## Project structure

```
hostels/
├── apps/
│   ├── api/                Bun + Hono + Drizzle + Postgres
│   │   ├── src/routes/     public, auth, tenant, resident, owner, admin, payments, uploads
│   │   ├── src/services/   business logic
│   │   ├── src/db/         schema, migrate, seed
│   │   ├── src/lib/        env, errors, crypto, msg91, razorpay
│   │   ├── migrations/     generated SQL (drizzle-kit)
│   │   └── test/           bun test against hostels_test
│   ├── web/                Next.js 15 (App Router): public site, resident area, owner dashboard, admin console
│   └── mobile/             Expo SDK 58 + Expo Router: explore, hostel, subscribe, My Stay, hostel life, profile
├── packages/shared/        types, zod schemas, pricing, IST time, ids, API client
├── docker-compose.yml      Postgres for dev and tests
└── docs/superpowers/specs/ platform design + personas addendum
```

## Next steps (in order)

Per [DESIGN.md](./DESIGN.md), this code is the v0 shape. The next thing to do is **not more code**. It is:

1. **This week** — name 3 customers in Gachibowli. WhatsApp them the food-subscription pitch. If 0 say yes, the thesis is wrong and you saved 6 months.
2. **Days 8-30** — run the food pilot at one hostel. WhatsApp + Google Sheet. No app yet.
3. **Days 30-60** — validate unit economics.
4. **Days 60-90** — iterate this v0 toward production:
   - Razorpay: Checkout and webhook for monthly bills are wired. Next: an autopay mandate so bills charge automatically
   - ~~Wire real OTP via MSG91~~ Done: switches on with MSG91 keys
   - ~~Replace in-memory store with Postgres + Drizzle~~ Done in Phase 1
   - Build the hostel owner panel (Next.js)
   - Add KYC flow
   - Add image upload to Cloudflare R2
   - Add WhatsApp Business API tenant comms
   - Add maps + location pins
   - Add push notifications

This v0 is the shape. Ship the validation first.
