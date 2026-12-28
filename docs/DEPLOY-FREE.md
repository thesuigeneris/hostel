# Going live on free tiers (₹0)

How to run the platform with no server and no bill, by signing up to four services and pasting settings. It is the
cheapest way to put the site in front of real people, and it has hard limits: read "Limits" before inviting paying
customers. `docs/DEPLOY.md` is the paid, one-server alternative, and it stays the reference for anything not said here.

Provider facts below were read on the providers' own pages on 2026-12-28 (links under "Sources"). Free tiers change
often: check each page again before signing up. **What was and wasn't tested here** is at the end; in short, the
configuration files and the code they rely on were tested on this machine, but no provider account was opened, so
nothing ran on Render, Netlify, Supabase or Cloudflare.

## The recommendation

| Part | Service (free plan) | Where | Why |
|---|---|---|---|
| API (Bun, Docker) | **Render** web service | Singapore | Builds `deploy/api.Dockerfile` as is, from `render.yaml`. Sleeps when idle, so a scheduler wakes it. |
| Website (Next.js) | **Netlify** | US East (Ohio) functions, global CDN | The free plan's pages set no non-commercial rule (Vercel Hobby does). |
| Database (PostgreSQL) | **Supabase** | Singapore, next to the API | Always on, no compute-hour budget to run out; never deleted for age. |
| Photos (`STORAGE=s3`) | **Cloudflare R2** | auto | 10 GB, no egress charge. The API serves photos itself, so the bucket stays private. |
| Jobs every 10 minutes | **cron-job.org** | | Free; calls the API's job trigger with a secret, which also keeps the API awake. |

**Fallback: one Oracle Cloud Always Free VM** running the existing Docker stack (`docs/DEPLOY.md`) in an Indian home
region. No sleeping, a real disk, Postgres and backups on the machine, no code or settings special to free hosting.
It needs a card at sign-up, Arm capacity is often unavailable, you run a Linux server yourself, and Oracle may reclaim
an instance it judges idle. See "Fallback: Oracle Cloud Always Free".

### The combinations compared

| | A. Render + Netlify + Supabase + R2 (**recommended**) | B. Oracle Always Free VM (**fallback**) | C. Render + Vercel Hobby + Neon (not chosen) |
|---|---|---|---|
| Cost | ₹0. Render's free page describes running with no payment method on file; the other pages read here don't ask for one (R2: see step 2) | ₹0 within Always Free; a card is required for identity checks | ₹0 |
| Stops being free | Render: 750 instance hours or 5 GB bandwidth a month, then free services are suspended until the month ends. Supabase: 500 MB database, 5 GB egress. Netlify: 300 credits a month (a production deploy costs 15). R2: 10 GB stored | Beyond 2 Arm OCPUs and 12 GB memory, 200 GB of disk, 10 TB of outbound data a month | Vercel Hobby is for personal or non-commercial use only. Neon: 100 compute-hours a month per project |
| Sleep and jobs | API sleeps after 15 min with no traffic and takes about a minute to wake; the 10-minute job trigger keeps it awake and runs the jobs even if it slept | Never sleeps; jobs run in the API every 15 minutes, as on any server | Same as A for Render; Neon wakes in a few hundred milliseconds |
| Data persistence | Supabase keeps data while paused; it pauses a project after a week with little activity (the jobs prevent that). **No backups on the free plan**: you take them (step 10) | Data on the VM's disk; `deploy/backup.sh` as in `docs/DEPLOY.md`. Reclaimed idle instances are stopped | Neon keeps data; 6 hours of history. Render's own free Postgres **expires 30 days after creation** (deleted after a further 14-day grace period) |
| Region near India | API and database in Singapore; website functions in Ohio (the free plan can't move them) | Mumbai or Hyderabad if offered as your home region at sign-up | Not compared: the plan was ruled out on the two points below |
| Custom domain + HTTPS | Yes on Render and Netlify, certificates managed by them; `*.onrender.com` and `*.netlify.app` work for ₹0 | Yes, through Caddy (the `tls` profile); needs a domain | Yes |
| Why not | | More work, card, capacity, reclaim risk | Commercial use of Vercel Hobby, and the jobs would spend most of Neon's compute-hours (see below) |

Why the jobs matter for the choice: the API runs its jobs every 15 minutes (bills, holds that run out, moves,
notifications), so the database is woken at least every 15 minutes, day and night. Neon suspends a compute only after
5 minutes with no queries, so the jobs alone keep a 0.25 CU compute up for roughly a third or more of the month (about
60 CU-hours) before a single visitor, and daytime traffic would pass the 100 CU-hour budget; when it runs out Neon
suspends the database until the next month. Supabase has no such budget.

## Limits that hold on this layout

Free tiers are not built for paying customers' data. Render's own page advises against free instances for production,
Supabase's free plan keeps no backups, and none of these services promises uptime on a free plan. Use this layout for a
pilot with hostels that know it is a pilot, keep the nightly backup of step 10, and move the API and database to paid
plans (or to `docs/DEPLOY.md`) before you hold money or data you can't afford to lose.

| Limit | Value (free plan) | What it means here |
|---|---|---|
| Render instance hours | 750 a month per workspace, shared by every free service in it | The API awake all month uses 744 of 750 (31 × 24). **Run no other free service in that workspace.** |
| Render bandwidth | 5 GB a month included; without a card, using it up suspends all free services for the rest of the month | Photos are served by the API, so photo views count. Browsers cache each photo, but a busy month of listings can reach it: watch it in the dashboard. |
| Render build minutes | 500 a month | `render.yaml` rebuilds only when API files change. |
| Render disk | Wiped on every restart, deploy or spin-down; no persistent disk | Photos must go to R2. The API refuses to start with `EPHEMERAL_DISK=1` unless `STORAGE=s3`. |
| Render shell | None on free services; no pre-deploy command | Migrations run at start (`src/start.ts`); the first admin is granted from your own computer (step 6). |
| Render outbound mail | Ports 25, 465 and 587 blocked | Email notices need an SMTP provider that also listens on another port such as 2525 (`SMTP_PORT=2525`, `SMTP_SECURE=0`); otherwise leave email off. |
| Render restarts | "Can be restarted at any time"; waking takes about a minute | The job trigger after a restart may time out once (cron-job.org waits 30 seconds); the run that wakes the API still happens, because the API runs its jobs on start. |
| Netlify credits | 300 a month, hard limit: a production deploy 15, 1 GB bandwidth 20, 10,000 requests 2, 1 GB-hour of functions 10 | About 20 deploys a month at most. `apps/web/netlify.toml` skips builds when nothing the site uses changed. The page doesn't say what happens at the limit: plan for the site to stop. |
| Netlify functions region | US East (Ohio) on the free plan; changing it needs Pro | Each page is rendered in Ohio and calls the API in Singapore: expect slower pages than `docs/DEPLOY.md` gives. |
| Netlify function request size | 6 MB buffered; binary uploads are Base64-encoded, so about **4.5 MB** of file in practice ([Netlify: functions configuration](https://docs.netlify.com/build/functions/configuration/), read 2026-12-28) | The website sends photos through server actions, which run as Netlify functions. A photo of about 4.5 to 5 MB, which the API and the website's hints accept, fails on this layout, and so does a flat form's batch of photos over about 4.5 MB in all (its hint says 6 MB at a time). Tell hostels to keep photos under 4 MB, or upload them from the phone app, which sends them to the API directly. `TODO.md` holds the fix. |
| Supabase database | 500 MB, shared CPU, 500 MB RAM | Plenty for a pilot; watch the size in the dashboard. |
| Supabase egress | 5 GB a month | Query results the API reads count. |
| Supabase pausing | After a week with too little database activity | The jobs touch the database every 10 to 15 minutes; if Render is suspended for a week, Supabase may pause too (data is kept). |
| Supabase backups | None on the free plan, and no point-in-time recovery | Step 10 is not optional. |
| Supabase PostgreSQL version | Whatever Supabase gives new projects | The app is tested on PostgreSQL 16 only. If the dashboard shows a newer major version, it is untested here. |
| Cloudflare R2 | 10 GB-month stored, 1 million writes and 10 million reads a month, free egress | Ample for photos. |
| cron-job.org | Free; requests time out after 30 seconds; runs as often as every minute | The job trigger answers well within that on a small instance. |

## Step by step

You need: a GitHub account with this repository, and about an hour. Steps 1 to 5 are sign-ups; 6 to 9 are checks;
10 is the routine. Use the services' own subdomains to start; a custom domain (step 9) costs money and needs the
owner's approval.

Generate nothing by hand except where a step says so: Render makes the four secrets.

### 1. Database: Supabase

1. Sign up at supabase.com and create a project. **Region: Southeast Asia (Singapore)**, the same city as the API.
   Set a long database password and keep it in your password manager.
2. Open **Connect**, choose the **Session pooler** connection string (port **5432**). Do not use the direct connection
   (IPv6 only on the free plan, which Render may not reach) or the transaction pooler (port 6543), which loses the
   session-level lock the jobs use so that two runs never overlap.
3. Put your password in it (percent-encode `&`, `#`, `?` and spaces) and add `?sslmode=require` at the end:
   `postgresql://postgres.<project-ref>:<password>@<pooler-host>:5432/postgres?sslmode=require`.
   This is `DATABASE_URL`. Supabase's own Data API isn't used; nothing else to set up there.

### 2. Photos: Cloudflare R2

1. Sign up at cloudflare.com, open **R2 object storage** and create a bucket, for example `hostels-photos`
   (location: Asia-Pacific if offered). Leave public access off: the API reads and serves the photos itself.
   Cloudflare may ask for a payment method before R2 can be enabled; its pages read here don't say. If it asks and you
   don't want to give one, Supabase's own Storage also speaks S3 (1 GB free, counted in the same 5 GB egress): create a
   private bucket there, generate S3 access keys in the project settings (S3 configuration), and use the endpoint
   (`https://<project-ref>.storage.supabase.co/storage/v1/s3`) and region it shows instead. Those keys reach every
   bucket in the project: they stay in Render only.
2. Under **API Tokens**, create a token with **Object Read & Write**, limited to that bucket. Copy the Access Key ID and
   Secret Access Key at once (the secret is shown only once).
3. Your settings: `S3_BUCKET=hostels-photos`, `S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com`,
   `S3_REGION=auto`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`.

### 3. API: Render

1. Sign up at render.com with GitHub and give it access to this repository.
2. **New > Blueprint**, pick the repository. Render reads `render.yaml`: one free Docker web service, `hostels-api`,
   in Singapore. It generates `OTP_PEPPER`, `UPLOAD_SIGNING_SECRET`, `JOBS_TRIGGER_SECRET` and `WEB_FORWARD_SECRET`,
   and asks for the rest:

   | Setting | Value |
   |---|---|
   | `DATABASE_URL` | the Supabase session pooler string from step 1 |
   | `API_PUBLIC_URL` | `https://hostels-api.onrender.com` (the address Render shows for the service; adjust if it differs) |
   | `WEB_URL` | `https://<your-site>.netlify.app` (step 4; you can fill it now and correct it after) |
   | `CORS_ORIGINS` | the same website address |
   | `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | from step 2 (`S3_REGION` is preset to `auto`) |
   | `ADMIN_PHONES` | leave empty unless you have MSG91 (step 6 explains) |
   | `RAZORPAY_*`, `MSG91_*` | leave empty for now (step 8, and `docs/GO-LIVE.md`) |

3. Deploy. The log should show `migrations complete`, then `hostels-api listening`, `clients: X-Forwarded-For entry 1
   from the right` and `jobs: … outside trigger on`. If a setting is unsafe, the API lists every problem and exits instead.
4. Open `https://hostels-api.onrender.com/`: it should report `"db":"up"` and `"devMode":false`. Without Razorpay keys
   it reads `"razorpay":"off","payments":"off"`: nothing can be paid until the keys are set (simulated payments are
   refused in production). Without MSG91's code login settings it reads `"msg91":"off"` (password login only).
5. In the service's **Environment** page, copy `JOBS_TRIGGER_SECRET` and `WEB_FORWARD_SECRET` for steps 4 and 5.

### 4. Website: Netlify

1. Sign up at netlify.com with GitHub, **Add new project > Import an existing project**, pick the repository.
2. Build settings: **Package directory `apps/web`**, Base directory empty. Netlify then reads `apps/web/netlify.toml`
   (Bun 1.4.4, Node 22, the build command) and installs from the repository root. Leave the publish directory to the
   Next.js adapter.
3. **Environment variables** (Project configuration > Environment variables), each for all scopes (builds and
   functions), because the site reads some when it is built and others when it runs:

   | Setting | Value |
   |---|---|
   | `API_URL` | `https://hostels-api.onrender.com` |
   | `API_PUBLIC_URL` | the same (photos load from it; read at build) |
   | `NEXT_PUBLIC_SITE_URL` | `https://<your-site>.netlify.app` |
   | `WEB_FORWARD_SECRET` | the value copied from Render in step 3 |
   | `VISITOR_ADDRESS_HEADER` | `x-nf-client-connection-ip` |
   | `NEXT_PUBLIC_MAP_TILE_URL`, `NEXT_PUBLIC_MAP_ATTRIBUTION` | optional (`docs/RUN.md`, "Maps") |

4. Deploy. If the site address differs from what you gave Render, correct `WEB_URL` and `CORS_ORIGINS` there.
   Changing `API_PUBLIC_URL` later needs a new website deploy (it is part of the Content Security Policy).

Why the two last settings: Render's edge records the website's server, not the visitor, as the client of every call
the website makes, so every signed-out visitor would share one set of sign-up and login limits, and one person could
lock everyone out. With them, the website names the visitor it is speaking for, and the API believes that only from a
request carrying the shared secret. The secret stays on the website's server; browsers never see it.

### 5. Jobs: cron-job.org

1. Sign up at cron-job.org and create a job:
   - URL `https://hostels-api.onrender.com/internal/jobs/run`, method **POST**.
   - Schedule: every 10 minutes (shorter than Render's 15 idle minutes, so the API never sleeps).
   - Header `Authorization: Bearer <JOBS_TRIGGER_SECRET>`.
   - Notifications: on failure, after 3 failures in a row (one failure after a restart is normal, see the limits).
2. Save and run it once. A good answer is HTTP 200 with `{"ran":true,"changed":{…}}`, or `{"ran":false}` when the
   API's own timer was running the jobs at that moment. A 401 means the secret doesn't match (the same answer when the API
   has no secret set: its start-up log says which); a 429 means too many wrong secrets from that address.

The trigger refuses without the secret in every mode and compares it in constant time. It checks the secret first and
counts only wrong ones, 20 per address in 10 minutes, so other people's guesses from cron-job.org's shared addresses
can't lock the real job out. It shares the jobs lock with the API's timer, so the two never run the jobs at once. A failing job
answers 500, which cron-job.org reports by email: that is also the cheapest error alert `docs/GO-LIVE.md` asks for.

### 6. First admin

Render's free services have no shell, so grant admin from your own computer, which talks to the same database:

1. Sign up on the website with your phone and a password.
2. On a computer with Bun 1.4 and this repository (`bun install` once):
   ```bash
   cd apps/api
   DATABASE_URL='<the Supabase session pooler string>' bun run admin:grant <phone>
   # to take it away: DATABASE_URL='…' bun run admin:revoke <phone>
   ```
   In PowerShell, set it first: `$env:DATABASE_URL='…'`, then `bun run admin:grant <phone>`.
3. Sign out and in again: the next login has the admin role. (`ADMIN_PHONES` only works after a login with an SMS code,
   which needs MSG91.)

Your computer then holds the database password in its shell history: clear it, or type it into a prompt instead.

### 7. Check the client address, and that nobody can forge it

Rate limits for people who are signed out count per network address. This check decides whether one person can lock
everyone else out, and whether anyone can dodge the sign-in, sign-up and OTP limits by claiming another address. Do it
once after the first deploy, and again after changing hosts or proxy settings. **Don't launch until both parts of
step 1 pass.**

`GET /client-address` answers only an admin's session or the job trigger secret, so it is no help to a stranger testing
a forged header. It reports the address the API counts you as, how it found it, which forwarding headers arrived
(names only) and how many `X-Forwarded-For` entries.

1. **Direct to the API** (the mobile app's path). In a terminal, with the `JOBS_TRIGGER_SECRET` from step 3 typed at the
   prompt so it stays out of your shell history:
   ```bash
   read -rs T    # paste the secret, then Enter
   curl -s -H "Authorization: Bearer $T" https://hostels-api.onrender.com/client-address
   curl -s -H "Authorization: Bearer $T" -H 'X-Forwarded-For: 203.0.113.9' https://hostels-api.onrender.com/client-address
   ```
   In PowerShell: `$T = Read-Host -MaskInput 'secret'`, then the same lines with `curl.exe` in place of `curl` (and
   `"X-Forwarded-For: 203.0.113.9"` in double quotes).
   - **Honest request** (the first answer): `"source":"forwarded"` and your own public address (compare with what your
     router or any "what is my IP" page shows).
   - **Spoof probe** (the second answer): the **same** address as the first. `forwardedForEntries` should be one more
     than in the first answer, which shows the edge kept your forged entry and the API ignored it. **If the second
     answer shows `203.0.113.9`, anyone can choose their own address: don't launch.** Lower `TRUST_PROXY` and repeat.
   - If the first answer shows an address that isn't yours (for example a `10.x` address of Render's own proxy), raise
     `TRUST_PROXY` in Render by one (`2`, then `3`) and repeat both requests. Keep the smallest value at which the first
     answer shows your address: one higher would believe the entry you forged.
   - If your platform documents a header that its edge writes itself and overwrites when a client sends one (Cloudflare
     in front of your own domain: `cf-connecting-ip`; Fly.io: `fly-client-ip`), you can set `CLIENT_IP_HEADER` to it
     instead. `forwardedHeaders` in the answer lists what arrived. Probe it the same way, forging that header as well
     (for example `-H 'CF-Connecting-IP: 203.0.113.9'`).
   - If no setting passes both requests, don't launch on this layout: every visitor would either share the same limits
     or be able to choose them. Use the fallback below instead.
2. **Through the website**: sign in as admin and open `/admin`. The **Connection check** card should say
   *named by this website* and show the same address. *From the proxy in front of the API* there means the secret or
   the header name in step 4 doesn't match; fix that before launch. (Netlify's `x-nf-client-connection-ip` has not been
   checked against a forged value: this repository has no Netlify account to try it on.)

What Render says: its own article on DDoS handling tells you to read `x-forwarded-for` for the client address, but not
which entry, nor whether a header the client sent is kept. A staff reply on its feedback board (2021) says the first
entry is the real client; a later customer report on the same page says Render appends to a header the client sent,
which would make the first entry the client's own text. Render's documentation doesn't settle it, so `render.yaml`
starts at `TRUST_PROXY=1`, which can never believe a forged entry (at worst it shows Render's proxy, and the first
request above tells you to raise it), and the probe decides. `TRUST_PROXY=first` is refused at start-up.

### 8. Payments (when the Razorpay account is approved)

Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` in Render (it redeploys), and point the
Razorpay webhook (`payment.captured`, `order.paid`) at `https://hostels-api.onrender.com/webhooks/razorpay`. Use
different webhook secrets for test and live mode. Everything else in `docs/GO-LIVE.md`, section 2, applies unchanged.

### 9. Custom domains (optional, costs money)

A domain is the one part that isn't free. With one, add `api.example.in` to the Render service and `example.in` to the
Netlify project (each shows the DNS records to create and issues the HTTPS certificate itself). Then change
`API_PUBLIC_URL`, `WEB_URL` and `CORS_ORIGINS` in Render, `API_URL`, `API_PUBLIC_URL` and `NEXT_PUBLIC_SITE_URL` in
Netlify, redeploy the website, move the cron-job.org URL and the Razorpay webhook to the new API address, and repeat
step 7. The mobile app takes the API address at build time (`apps/mobile/eas.json`).

### 10. Backups (nightly) and the restore drill (monthly)

Supabase's free plan keeps no backups, so take your own from any machine with the PostgreSQL client tools, such as
your own computer or a small always-on box. The client must be **at least the server's major version** (`pg_dump`
refuses a newer server): check the version Supabase shows in its dashboard, and use 16 or later. The script needs
only bash and what stock Linux and macOS have (`sha256sum`, or `shasum` on macOS); on a Mac, install the PostgreSQL
client tools themselves, for example with Homebrew (`brew install postgresql@17`, or the version that matches).

```bash
DATABASE_URL='<the Supabase session pooler string>' deploy/free-tier/backup-remote.sh
# writes deploy/free-tier/backups/<UTC time>/{db.dump,SHA256SUMS}, checks it can be read, keeps 30 days (KEEP_DAYS)

# monthly drill: loads a backup into a scratch database on a Postgres you control (never the live one), prints
# row counts, drops it
SCRATCH_URL=postgres://postgres:postgres@localhost:5432/postgres deploy/free-tier/backup-remote.sh --check deploy/free-tier/backups/<time>
```

On Linux or macOS, keep the address out of the cron line: put `export DATABASE_URL='…'` in a file only you can read
(`touch ~/.hostels-backup.env && chmod 600 ~/.hostels-backup.env`, then edit it), and in `crontab -e`:
`30 21 * * * cd /path/to/repo && . ~/.hostels-backup.env && deploy/free-tier/backup-remote.sh`. Cron uses the machine's
own time zone: on a machine set to UTC that runs at 21:30 UTC, which is 03:00 IST (UTC+5:30); on a machine set to IST,
as a computer in India usually is, write `0 3 * * *` for the same time. The script hands the password to `pg_dump`
through its environment (`PGPASSWORD`), never on its command line, where other users of the machine could read it. On
Windows, run it from WSL or Git Bash with the PostgreSQL client installed, from Task Scheduler.
The dump holds personal data: the folder is created private to your user and is ignored by git and by Docker builds
(`.dockerignore`); copy it to a second place you control.

It dumps only the app's own schemas (`public`, and `drizzle` for the migration journal), so it loads into any
PostgreSQL 16 or later, a fresh Supabase project included. **Restore for real** (replaces data; stop the cron-job.org
job and wait for it to finish first):

```bash
pg_restore --list db.dump | grep -Ev 'SCHEMA - public |COMMENT - SCHEMA public ' > toc
pg_restore --no-owner --no-privileges --exit-on-error --use-list=toc -d '<an EMPTY database URL>' db.dump
```

Restore into an empty database (a new Supabase project is simplest), point `DATABASE_URL` in Render at it, and let the
API start: it migrates an older dump forward and makes bills that came due in the meantime.

**Photos** live in R2, which keeps them across API restarts. To also copy them elsewhere, use any S3 tool with the same
keys (for example `rclone sync` from the bucket to a local folder).

### Upgrades and rollback

Render deploys the API when API files change on the repository's default branch, and Netlify the website when site
files change. Take a backup (step 10) before merging a change with a migration. **Rollback:** pick the previous deploy
in Render's and Netlify's dashboards. Migrations only move forward: if the new version applied one the old code can't
run on, restore the backup taken before the upgrade instead.

## Fallback: Oracle Cloud Always Free

When the limits above don't hold, or the free layout stops working, the next ₹0 option is one Oracle Cloud VM with the
stack exactly as `docs/DEPLOY.md` runs it (`deploy/compose.prod.yml`, Caddy for HTTPS, `deploy/backup.sh`). None of the
free-host settings above are needed there.

- **Free resources:** Ampere A1 (Arm) up to the equivalent of 2 OCPUs and 12 GB memory, 200 GB of boot and block
  volumes, 10 TB of outbound data a month. The images build for Arm (Bun, Node, Postgres and Caddy publish Arm images),
  but that build was not run here.
- **Region:** Always Free compute must be in your **home region**, chosen once at sign-up: pick Mumbai or Hyderabad if
  the sign-up offers them.
- **Card:** required at sign-up for identity checks (prepaid, virtual and single-use cards are refused).
- **Capacity:** Arm instances are often unavailable in busy regions; retrying later is the only fix on the free tier.
- **Reclaim:** Oracle may reclaim an Always Free instance that is idle for 7 days (95th percentile CPU under 20%, and
  network and memory use under 20%). A quiet pilot could look idle by that measure; Oracle's FAQ doesn't say that a
  paid account is exempt. Watch for its notice email.
- **Off-machine backups:** Always Free includes 20 GB of Object Storage; whether its S3-compatible API suits `rclone`
  was not checked here. Any second place works.
- Needs a domain for Caddy's certificates (or a free DNS name pointing at the VM).

## Sources (read 2026-12-28)

- Render free instances (spin-down, 750 hours, ephemeral disk, blocked ports, bandwidth, Postgres 30-day expiry):
  https://render.com/docs/free
- Render pricing (512 MB free instance, 5 GB bandwidth, 500 build minutes, no free cron jobs): https://render.com/pricing
- Render regions (Singapore): https://render.com/docs/regions
- Render Blueprint spec (`plan: free`, `generateValue`, `sync: false`, no `preDeployCommand` on free):
  https://render.com/docs/blueprint-spec
- Render Docker (BuildKit, environment as build arguments): https://render.com/docs/docker
- Render edge and `X-Forwarded-For`: the article says to read `x-forwarded-for` but not which entry
  (https://render.com/articles/how-render-handles-ddos-attacks); a 2021 staff reply says the first entry is the real
  client and a later customer report on the same page says a client's own header is appended to
  (https://feedback.render.com/features/p/send-the-correct-xforwardedfor); a community thread reports the same
  appending (https://community.render.com/t/accessing-client-ips-in-a-node-express-app/36282). Read 2026-12-28.
- Netlify credit plans (300 credits, credit prices): https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/
- Netlify functions region (Ohio default, Pro to change): https://docs.netlify.com/build/functions/configuration/
- Netlify monorepos (package directory, `netlify.toml` location): https://docs.netlify.com/build/configure-builds/monorepos/
- Netlify Bun (`BUN_VERSION`, `BUN_FLAGS`): https://docs.netlify.com/build/configure-builds/manage-dependencies/ and
  `bun.lock` support: https://answers.netlify.com/t/support-new-bun-lock-text-lockfile-for-bun/134716
- Netlify HTTPS (free certificates for custom domains): https://docs.netlify.com/manage/domains/secure-domains-with-https/https-ssl/
- Vercel terms, Hobby plan for personal or non-commercial use: https://vercel.com/legal/terms
- Supabase pricing (500 MB, 1 GB storage, 5 GB egress, no backups, pause after a week): https://supabase.com/pricing
- Supabase pausing: https://supabase.com/kb/faqs/platform/free-project-pausing
- Supabase connections (session vs transaction pooler, IPv4, advisory locks): https://supabase.com/docs/guides/database/connecting-to-postgres
- Supabase regions: https://supabase.com/docs/guides/platform/regions
- Supabase S3 access keys: https://supabase.com/docs/guides/storage/s3/authentication
- Neon plans and free limits (100 CU-hours, 5-minute scale to zero, 1 GB): https://neon.com/docs/introduction/plans,
  https://neon.com/faqs/free-plan-limits-and-quotas and https://neon.com/docs/introduction/compute-lifecycle
- Cloudflare R2 pricing (10 GB-month, operations, free egress): https://developers.cloudflare.com/r2/pricing/ and
  S3 setup (endpoint, region `auto`, tokens): https://developers.cloudflare.com/r2/get-started/s3/
- Koyeb free instance (one per organisation, Frankfurt or Washington only; considered, not chosen):
  https://www.koyeb.com/docs/reference/instances
- cron-job.org (free, 30-second timeout, custom headers, POST, failure emails): https://cron-job.org/en/faq/ and
  https://docs.cron-job.org/rest-api.html
- Oracle Always Free resources and reclaim rule: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm
  and FAQ (card, home region, trial end): https://www.oracle.com/cloud/free/faq/

## What was tested (2026-12-28, this repository's container, no provider accounts)

- **API code** for free hosting, in the API suite against a disposable database: the job trigger (off without the
  secret in standard and demo mode; refuses missing, wrong, partial, non-bearer secrets and session tokens; runs the
  jobs and reports what changed; doesn't run while the jobs lock is held; wrong secrets limited per address while the
  right one is never limited), the client address (`TRUST_PROXY=<n>` counted from the right, `CLIENT_IP_HEADER`, the
  old `first` ignored and refused in production, a forged entry behind an appending edge ignored, `/client-address`
  only for an admin or the trigger secret, the website's secret and visitor header, junk ignored, login limits following
  the named visitor), and the production check of the settings in step 3 (`apps/api/test/free-host.test.ts`,
  `apps/api/test/client-address-spoofing.test.ts`).
- **Production start** (before `TRUST_PROXY=first` was withdrawn; not repeated since): `bun run src/start.ts` with
  `NODE_ENV=production`, the step 3 settings (example values, R2-style endpoint), `TRUST_PROXY=first` and a local database: migrations applied, the API listened, `/ready` 200,
  `/client-address` answered `forwarded` and `website` as expected, the trigger answered 401 without the secret and 200
  with it. With a short `JOBS_TRIGGER_SECRET` and no `STORAGE` it exited listing both problems before migrating.
- **Website build** as Netlify runs it: a fresh `bun install --frozen-lockfile` at the root, then
  `cd apps/web && bun run build`, passed (a `--linker hoisted` install broke the type check, so it isn't used).
- **Backups**: `backup-remote.sh` against a seeded local database, then `--check` into a scratch database (row counts
  printed, scratch dropped); a corrupted dump was refused by its checksum.
- **Not tested**: anything on Render, Netlify, Supabase, R2 or cron-job.org; which `TRUST_PROXY` count Render's edge
  needs, and whether it keeps a forged header (step 7 checks both); Netlify's header `x-nf-client-connection-ip` (step 7
  checks it); the Docker image on Render (no Docker daemon here; the image itself is unchanged and was built in earlier
  tests, `docs/DEPLOY.md`); PostgreSQL versions other than 16; the Oracle fallback; Supabase Storage as the photo bucket
  (its endpoint carries a path, which the app's S3 client was not tried with); `backup-remote.sh` on macOS (it uses
  `shasum` there).
- **Known limit, not tried**: Netlify's function request size, which stops website photo uploads of about 4.5 MB and
  more (Limits table above; Netlify's own page states it).
