# Launch settings: what you fill in, and where it comes from

Hostel runs today on dummy values only. Every app has a settings file with safe stand-ins, so you can run and test
everything before any account exists. For a launch, you replace the stand-ins with real values. This page lists each
one and where you get it.

## The files

| File | For | Commit it? |
|---|---|---|
| `apps/api/.env.example` → `apps/api/.env` | The API on your own machine | Only the `.example` |
| `apps/web/.env.example` → `apps/web/.env.local` | The website on your own machine | Only the `.example` |
| `apps/mobile/.env.example` → `apps/mobile/.env` | The phone app on your own machine | Only the `.example` |
| `deploy/.env.prod.example` → `deploy/.env.prod` | A launch on your own server (`docs/DEPLOY.md`) | Only the `.example` |
| `deploy/free-tier/api.env.example` | The API on Render's free plan (`docs/DEPLOY-FREE.md`), pasted into Render | Only the `.example` |
| `deploy/free-tier/web.env.example` | The website on Netlify's free plan, pasted into Netlify | Only the `.example` |

The copies without `.example` are ignored by git. Never commit a real value.

- **The local files** (`apps/*`) need nothing filled in. Copied as they are, payments are simulated, email and texts are
  only recorded in the API's log, and the sign-in code is always 123456.
- **The launch templates** (`deploy/*`) mark every value you supply with `REPLACE_ME`. The API refuses to start while any
  setting still holds it, and names each one. Check a filled-in copy before you deploy; the check reads only the file:

```
bun run settings:check                              # deploy/.env.prod
bun run settings:check deploy/free-tier/api.env     # the values you will paste into Render
```

Placeholders are refused everywhere they could go live:

- **Your own server:** `docker compose` runs the same check first, and stops before the database is created or a
  certificate is asked for.
- **Render:** the API refuses to start. The four secrets Render makes itself hold `MADE_BY_RENDER` in the template;
  pasted into Render, they are refused too, so delete them there and let Render generate them.
- **Netlify:** the website build stops and names the setting.
- **Phone app store build:** a production build stops while `apps/mobile/eas.json` still has its example addresses.

## What you supply

Required for any launch:

| Setting | Where it comes from |
|---|---|
| Domain (`SITE_DOMAIN`, `API_DOMAIN`, `WEB_URL`, `API_PUBLIC_URL`, `CORS_ORIGINS`) | A domain you buy from a registrar, with two DNS records (site and `api.`). On the free layout, the `*.netlify.app` and `*.onrender.com` addresses work until you have one. |
| `POSTGRES_PASSWORD` (own server) or `DATABASE_URL` (free layout) | Your own random value (`openssl rand -hex 24`), or Supabase > Connect > Session pooler. |
| `OTP_PEPPER`, `UPLOAD_SIGNING_SECRET` | Two different random values of your own (`openssl rand -hex 32` each). Render makes them for you. |
| `ACME_EMAIL` (own server) | A mailbox you read, for certificate notices. |
| `ADMIN_PHONES` | Your own 10-digit mobile number, or leave it empty and run `bun run admin:grant <phone>`. |
| `S3_*` (free layout) | Cloudflare R2: bucket name, endpoint, and an access key for that bucket only. |

Optional: each turns a feature on, and leaving its whole section empty turns it off.

| Feature | Settings | Where it comes from |
|---|---|---|
| Payments | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay dashboard > Account & Settings > API keys (`rzp_test_` first, `rzp_live_` to launch); the webhook secret is one you choose there. |
| Sign-in codes by text | `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID` | MSG91 dashboard > Authkey, and your DLT-approved code template. Without them, people sign in with phone and password. |
| Text notices | `NOTIFY_SMS_DRIVER=msg91` and the eight `MSG91_NOTIFY_TEMPLATE_*` | One DLT-approved template per notice, registered on a DLT portal and added in MSG91. Each text costs money. |
| Email notices | `NOTIFY_EMAIL_DRIVER=smtp` and `SMTP_*` | Your mail provider's SMTP page (for example Brevo, Zoho Mail or Amazon SES), with the sending domain verified there. On Render, use port 2525. |
| Map tiles at scale | `MAP_TILE_URL`, `MAP_ATTRIBUTION` (and `NEXT_PUBLIC_…`, `EXPO_PUBLIC_…`) | A tile provider's URL and key. Free OpenStreetMap tiles are used until then. |
| Outside job scheduler (free layout) | `JOBS_TRIGGER_SECRET` | Render makes it; you copy it into cron-job.org (`docs/DEPLOY-FREE.md`, "Jobs"). |

Not settings, but needed before a launch:

- **Phone app addresses:** the `production` profile in `apps/mobile/eas.json` still points at `hostels.example.com`.
  Replace both addresses with your real site and API.
- **Company details:** the legal drafts in `docs/legal/drafts/` hold placeholders in square brackets: legal name,
  registered and operating address, CIN and GSTIN where they exist, support email, privacy contact, and the Grievance
  Officer's name, designation, email and address. `docs/legal/README.md`, "Facts the owner must supply", lists them all.
  They go live only once the text is approved.
- **Store accounts:** a Google Play Console account (and an Apple developer account if iOS ships).

`docs/GO-LIVE.md` is the full checklist these belong to.
