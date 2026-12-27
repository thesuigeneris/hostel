# Run guide

Everything runs on one laptop: Postgres in Docker, the API on port 4000, the website on 3000, and the app in Expo Go. Payments and OTP texts are simulated until you add keys.

## 1. One-time setup

```bash
bun install
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
bun run db:up        # Postgres 16 with the hostels and hostels_test databases
bun run db:reset     # migrate and load the Hyderabad demo data
```

## 2. Start it

In three terminals:

```bash
bun run dev:api      # http://localhost:4000  (GET / shows database and stub status)
bun run dev:web      # http://localhost:3000
bun run dev:mobile   # scan the QR code with Expo Go (SDK 58)
```

On a phone, the app must reach your laptop. Use its LAN address:

```bash
EXPO_PUBLIC_API_URL=http://192.168.1.10:4000 EXPO_PUBLIC_WEB_URL=http://192.168.1.10:3000 bun run dev:mobile
```

In PowerShell, set each variable first: `$env:EXPO_PUBLIC_API_URL="http://192.168.1.10:4000"`, the same for `EXPO_PUBLIC_WEB_URL`, then `bun run dev:mobile`.

and add `http://192.168.1.10:8081` to `CORS_ORIGINS` in `apps/api/.env` if you also use the app's web preview.

## 3. Try each persona

All logins use OTP `123456` in dev mode.

| Who | Phone | Where | Try this |
|---|---|---|---|
| Seeker | any new number | website `/hostels`, or the app's Explore tab | Filter by area, budget and "Verified, no advance"; open a hostel; read verified reviews and the issue record; request a visit or subscribe and pay (simulated) |
| Resident | `9000000003` | website `/account` and `/stay`, or the app's My Stay tab | Skip a meal, see bills, report an issue, post on the community board, write a review |
| Owner | `9000000002` | website `/owner` | Edit a listing, upload photos, update free beds, add a resident, record rent, answer an issue, reply to a review, edit the menu, see the kitchen headcount, change plan |
| New owner | any new number, tick "I own or run a hostel" | website `/for-owners` | List a hostel from scratch, submit it, then apply for Partner once it is live |
| Admin | `9000000001` | website `/admin` | Approve listings, verify partners, set fees, generate payouts, moderate flagged reviews, run the background jobs |

## 4. Checks

```bash
bun run typecheck
bun run lint
bun run test                     # API tests use the hostels_test database
bun --filter @hostels/web e2e    # Playwright golden path + persona flows against the dev database
bun --filter @hostels/web e2e:fresh   # same tests on a freshly reset hostels_e2e database
```

The e2e suite starts the API and website if they are not running. It needs Chromium: run `bunx playwright install chromium` once from `apps/web` (that uses the pinned Playwright) (a Chromium at `/opt/pw-browsers/chromium` is used automatically). It creates a new owner, hostel and tenant on every run, so it can be repeated without a reset; the persona flows also act as seeded users, so reseed the dev database if you have run it several times.

`e2e:fresh` resets and seeds a dedicated database (`createdb -h localhost -U postgres hostels_e2e` once; override with `E2E_DATABASE_URL`) and starts its own API and production web build on ports 4200 and 3200 (`E2E_API_PORT`, `E2E_WEB_PORT`), so it never touches your dev servers or data. Its API is `apps/api/src/e2e-server.ts`: the same app plus a route that runs the clock ahead, so journeys like "review 14 days later" take seconds. It refuses to start in production; never deploy it. Against your dev servers (`e2e`), the steps that need it are skipped.

## 5. Build the Android app

Expo Go is enough for day-to-day work. To get an installable APK (testers) or an AAB (Play Store), build the native app. All commands run from `apps/mobile`.

**Per-build settings.** `app.json` holds the shared config (icon, adaptive icon, splash, `versionCode`, the `hostels://` link scheme). `app.config.ts` layers on what changes per build, read from env vars:

| Variable | What it does |
|---|---|
| `APP_VARIANT` | `development` (default), `preview` or `production`. Non-production builds are named "Hostels (preview)" etc. |
| `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_WEB_URL` | The API and website the app talks to. Baked into the bundle at build time. |
| `EXPO_PUBLIC_MAP_TILE_URL`, `EXPO_PUBLIC_MAP_ATTRIBUTION` | Optional: a map tile provider (see "Maps" below). Free OpenStreetMap tiles without them. |

Plain `http://` URLs (an API on your LAN) are allowed only in development and preview builds; production builds allow HTTPS only.

**Icons and splash.** The PNGs in `assets/` are drawn by `scripts/generate-assets.py` in the brand colours. Change the script and run `bun run assets` (needs Python with Pillow) to redraw them.

### Local build with Gradle

Needs JDK 17 or newer and the Android SDK (install Android Studio, or the command-line tools with `sdkmanager "platform-tools" "platforms;android-37" "build-tools;37.0.0" "ndk;27.1.12297006"`; Gradle fetches anything else it needs), with `ANDROID_HOME` set.

```bash
cd apps/mobile
EXPO_PUBLIC_API_URL=http://192.168.1.10:4000 EXPO_PUBLIC_WEB_URL=http://192.168.1.10:3000 bun run build:android:debug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
adb install android/app/build/outputs/apk/debug/app-debug.apk
```

A debug APK loads its JavaScript from the Metro server, so keep `bun run dev:mobile` running. For a standalone APK that bundles its JavaScript:

```bash
EXPO_PUBLIC_API_URL=https://api.example.com EXPO_PUBLIC_WEB_URL=https://example.com bun run build:android:release
# APK: android/app/build/outputs/apk/release/app-release.apk (signed with the debug key, fine for testing only)
```

`android/` is generated by `expo prebuild --clean` on every build and is gitignored: change `app.json`/`app.config.ts`, never the generated files. To check the JavaScript bundle without the SDK, run `bun run export:android`.

**On Windows**, the native step fails with `ninja: error: mkdir(…): No such file or directory` when a build path passes 260 characters: the Bun store's long folder names reach that limit inside `node_modules/.bun`, and CMake mirrors each source path under `CMakeFiles`. The config plugin `plugins/withCmakeObjectPathMax.js` makes CMake shorten object paths longer than 240 characters. The project must also sit at a short path: build from a copy such as `E:\hb` installed with `bun install --linker hoisted`, or enable Windows long paths. EAS builds run on Linux and need neither. At `E:\hb` the `armeabi-v7a` codegen paths still pass the limit, so a local device check builds the device's own architecture after the prebuild: `cd android && ./gradlew assembleRelease -PreactNativeArchitectures=x86_64` for the emulator, `arm64-v8a` for a phone.

### Cloud build with EAS

`eas.json` has three profiles. Set the real URLs in each profile's `env` first (the preview and production hosts are placeholders).

| Profile | Output | Use |
|---|---|---|
| `development` | debug APK, LAN `http://` API | Your own phone, with Metro running |
| `preview` | release APK | Share with testers (install link from EAS) |
| `production` | AAB, `versionCode` bumped by EAS | Upload to Google Play |

```bash
bunx eas-cli login
bunx eas-cli init                              # once: links the project to your Expo account
bun run eas:preview                            # APK
bun run eas:production                         # AAB
bunx eas-cli submit --platform android --profile production   # Play Console, internal track
```

EAS stores the Play signing key for you on the first production build. With local builds, raise `android.versionCode` in `app.json` for every Play upload.

## Maps (free by default)

The website and the app both use **Leaflet** with **OpenStreetMap** tiles: free, no API key, no billing account. (The
app shows Leaflet in a WebView, so there is no Google Maps SDK and no Google key.) Map data © OpenStreetMap
contributors; the credit line is always shown on the map, as the licence requires.

OpenStreetMap's own tile servers are run by volunteers. Their [tile policy](https://operations.osmfoundation.org/policies/tiles/)
is fine for development and a small launch but asks heavy users to move to a tile provider. When traffic grows, switch
with a setting, no code change. Give any **raster** tile URL with `{z}`, `{x}`, `{y}` (and the key, if the provider needs
one) and its credit line:

| Where | Settings | When read |
|---|---|---|
| Website | `NEXT_PUBLIC_MAP_TILE_URL`, `NEXT_PUBLIC_MAP_ATTRIBUTION` in `apps/web/.env.local` (or the build environment) | At build: rebuild the site |
| App | `EXPO_PUBLIC_MAP_TILE_URL`, `EXPO_PUBLIC_MAP_ATTRIBUTION` | At build: rebuild the app |

The website's Content Security Policy allows the configured tile host automatically. A URL that isn't `https` or lacks
the placeholders is ignored, and the map keeps using OpenStreetMap.

Options, roughly from free to scalable (check each provider's current free limits and commercial terms before choosing;
they change):
1. **OpenStreetMap tiles** (today): free, no key; for development and a small launch.
2. **A provider's free tier** (MapTiler, Stadia Maps, Thunderforest, Geoapify and others offer raster tiles with a free
   monthly quota and an API key): same maps, more headroom; set the two variables above.
3. **Paid tier of the same provider** when the free quota runs out: the same two variables.
4. **Self-hosted tiles** (e.g. an OpenStreetMap extract for Telangana served by your own tile server): no per-request
   cost, but a server to run.

## 6. Going live

To run it on a server with Docker (images, HTTPS, backups, upgrades and rollback), follow [DEPLOY.md](DEPLOY.md). The rest of this section is the settings checklist both paths need.

Run `bun run db:migrate` (in `apps/api`) before starting a new API version. The API doesn't migrate on start, and new code expects the new columns.

Login works without SMS (phone + password). On a production standard instance, seeded demo accounts can't sign in and `db:reset` refuses to run. For a public demo instead, set `APP_MODE=demo` on a separate database; see the README.

If SMS isn't set up, make your first admin from the server shell after they sign up: `bun run admin:grant <phone>`. To take admin away again: `bun run admin:revoke <phone>` (live sessions lose it at their next request; if the phone is also in `ADMIN_PHONES`, remove it there too).

### Production settings

With `NODE_ENV=production` the API checks its settings before it listens and refuses to start, listing every problem at once, when a secret is missing, too short or a development value, a public link isn't https (localhost is allowed, to try the production build on your machine), keys that come in pairs are half set, real Razorpay keys have no webhook secret, or an admin phone is invalid. The rules are in `apps/api/src/lib/config-check.ts`.

Before real users, set these in `apps/api/.env` (the API refuses stub OTP and stub payments when `NODE_ENV=production`):

- `MSG91_AUTH_KEY` and `MSG91_TEMPLATE_ID` for OTP texts (optional: without them people use passwords)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`, with the webhook pointed at `https://<api-host>/webhooks/razorpay`. Every bill records how it was paid: only payments taken with live keys (`rzp_live_…`) count as money in payouts and revenue; `rzp_test_…` keys are recorded as test mode and simulated payments as simulated. The API logs the mode at start (`payments: …`) and reports it as `payments` at `/`. Use different webhook secrets for Razorpay test and live mode. Payments that arrive after their bill closed are listed under **Payments to refund** on the admin billing page: refund them in the Razorpay dashboard, then mark them refunded there.
- `OTP_PEPPER` and `UPLOAD_SIGNING_SECRET` to two different long random values (at least 32 characters each, e.g. `openssl rand -hex 32`), and `ADMIN_PHONES` to your team's numbers. `UPLOAD_SIGNING_SECRET` signs private photo links and upload receipts, so changing it breaks links already handed out (they last at most 90 minutes) and photos uploaded but not yet attached; changing `OTP_PEPPER` voids codes already sent and restarts every shared rate limit window.
- `STORAGE=s3` and the five `S3_*` settings to run more than one API instance: photos then live in one shared bucket instead of each machine's `UPLOAD_DIR`. Rate limits for sign-up, login, OTP, writes and uploads, the page view count and the scheduled jobs are already shared through the database, so instances need nothing else in common.
- `TRUST_PROXY=1` when the API sits behind Caddy (the production compose file sets it) or another proxy you run that puts the client's address last in `X-Forwarded-For`. Rate limits (sign-up, login, OTP, writes, uploads, search, page views) count per signed-in person, or per address for people who are signed out; without this every visitor would share the proxy's address. Don't set it on an API reachable directly from the internet. Limits can be tuned with `RATE_LIMITS` (see the README); a `RATE_LIMIT_FACTOR` above 1 is refused in production.
- `API_PUBLIC_URL`, `WEB_URL` and `CORS_ORIGINS` to the real hostnames, all on HTTPS. `API_PUBLIC_URL` is where browsers and the app load photos from. Photo links are built for each response, so changing it needs no data change (set it to your computer's LAN address to load photos in the app on a phone). The website also reads it when it is built, for the images its Content Security Policy allows, so rebuild the website after changing it.

See [security-review.md](security-review.md) for what was checked and what is still open.
