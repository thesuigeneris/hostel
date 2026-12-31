# Fresh install check, 2026-12-27

Goal: follow `README.md` as a newcomer would, on a fresh clone, then the production path in `docs/DEPLOY.md` and
`deploy/`, and fix the documentation where it was wrong.

- **Code:** `dev` at `6f38d93`, cloned fresh (local clone) into a new folder. Documentation fixes are on
  `docs/fresh-install-check`.
- **Machine:** Linux (Ubuntu 24.04, x86_64), Bun 1.4.5, Node 22.24, Postgres 16.16 running locally on 5432
  (`postgres` / `postgres`), Docker 29.10 with compose v5.8 (the daemon was started for this check). Outbound HTTPS
  goes through a TLS-inspecting proxy.
- **Deviations on purpose:** databases were named `hostels_readme` and `hostels_readme_test` instead of `hostels` and
  `hostels_test`, and the API and website ran on 4300 and 3300 instead of 4000 and 3000, so nothing else on the machine
  was touched. Every process, container, volume and image started for the check was stopped or removed afterwards, and
  the two test databases were dropped.
- **Not touched:** no code changed; no secrets committed (the throwaway `deploy/.env.prod` was deleted).

## README, Linux

| # | Step (README) | Command | Outcome | README right? |
|---|---|---|---|---|
| 1 | Prerequisites | `bun --version` → 1.4.5; `psql --version` → 16.16 | Passed | Yes (1.4.4 or later) |
| 2 | Install | `bun install` | Passed: 624 packages. Printed "Blocked 1 postinstall" (Biome's install script) | Mostly: the message wasn't explained. Fixed: README says it is expected |
| 3 | Configuration | `cp apps/api/.env.example apps/api/.env`; `cp apps/web/.env.example apps/web/.env.local` | Passed. Edited `DATABASE_URL`, `PORT`, `API_PUBLIC_URL`, `WEB_URL` (API) and `API_URL`, `NEXT_PUBLIC_SITE_URL` (web) for the test names and ports | Yes. The env table missed `STORAGE` and the five `S3_*` settings that `.env.example` has. Fixed |
| 4 | Database without Docker | `createdb hostels_readme` (as the README's `createdb hostels`) | **Failed:** `role "root" does not exist` | No. Fixed: `createdb -h localhost -U postgres <name>`, with a note on why and where `createdb` lives on Windows |
| 4b | Same, corrected | `createdb -h localhost -U postgres hostels_readme` (and `_test`) with the password `postgres` | Passed | — |
| 5 | Migrate + seed | `bun run db:seed` | Passed: migrations applied (64 tables), 12 hostels seeded, exit 0. Output also lists staff `9000000006` | Mostly: the README's demo logins left out the staff login. Fixed |
| 6 | Docker database | `bun run db:up` | Passed with limitations: 5432 was taken by the local Postgres, so the same `docker-compose.yml` ran under a throwaway project with the port overridden to 5433. Postgres 16 came up healthy with `hostels` and `hostels_test`; `db:seed` against it exited 0; then `down -v` | Yes |
| 7 | Run the API | `bun run dev:api` | Passed: listening, stub payments and OTP printed; `GET /` returned `{"ok":true,…,"db":"up","razorpay":"stub","payments":"simulated","msg91":"stub","devMode":true}`; `POST /auth/otp` + `/auth/verify` with `123456` signed in the demo tenant | Mostly: the sample `GET /` output was out of date. Fixed |
| 8 | Run the website | `bun run dev:web` always uses port 3000, so `cd apps/web && bunx next dev -p 3300` | Passed: 200 on `/`, `/login`, `/hostels` (shows seeded hostels from the API) | The README didn't say how to use other ports. Added one line |
| 9 | Typecheck | `bun run typecheck` | Passed: 4 workspaces, exit 0 (14 s) | Yes |
| 10 | Lint | `bun run lint` | Passed: 587 files, no problems | Yes |
| 11 | Unit and API tests | `TEST_DATABASE_URL=…/hostels_readme_test bun run test` | Passed: 804 tests, 0 failures (shared 131, web 29, mobile 80, API 564). The S3 store contract was skipped: `S3_TEST_ENDPOINT` not set | Yes. README now also names `TEST_DATABASE_URL` |
| 12 | Browser tests | `bunx playwright install chromium` (from `apps/web`) | **Not tested:** the Chromium download failed in this environment's network, and no Chromium was installed | The README didn't say Chromium is needed or that `e2e:fresh` needs `hostels_e2e` created. Added |
| 13 | Stop | killed the started processes by pid | Passed. Note: killing only the `bun --filter` parent left the API child running; Ctrl+C in a terminal stops both | Added "Stop each one with Ctrl+C" |

## README, Windows and macOS

**Not tested** (no Windows or macOS machine here). Read through for consistency:

- The setup commands work as written in PowerShell (`cp` is an alias of `Copy-Item`) and on macOS.
- The inline `NAME=value command` form for `EXPO_PUBLIC_*` doesn't work in PowerShell. Fixed: README, `docs/RUN.md` and
  `docs/LOCAL-TESTING.md` now give the `$env:NAME="…"` form.
- `createdb` isn't on `PATH` after the Windows Postgres installer, and a bare `createdb` fails on macOS as on Linux
  when your login name isn't a Postgres role. Covered by the fix in step 4.
- The note about an upper case drive letter on Windows matches `docs/LOCAL-TESTING.md`.

## Production path (docs/DEPLOY.md, deploy/)

| # | Step | Command | Outcome | Docs right? |
|---|---|---|---|---|
| P1 | Docker | `dockerd` started, `docker info` | Passed; `docker pull postgres:16-alpine` worked | — |
| P2 | Settings | `cp deploy/.env.prod.example deploy/.env.prod`; three `openssl rand -hex 32` secrets; `localhost` hosts; `WEB_URL=http://localhost:3300`, `API_PUBLIC_URL=http://localhost:4300`; `API_HOST_PORT=4300`, `WEB_HOST_PORT=3300`; `TAG=readmecheck` | Passed | The host port settings weren't documented. Fixed in DEPLOY.md and `.env.prod.example` |
| P3 | Start, as documented (no `tls` profile) | `docker compose -f deploy/compose.prod.yml --env-file deploy/.env.prod up -d --build` | **Failed:** web image `bun install` → `SELF_SIGNED_CERT_IN_CHAIN`; compose doesn't pass the proxy CA secret | Environment-specific, but undocumented. Fixed: DEPLOY.md gives the `docker build --secret id=build_ca,…` commands, then `up -d` without `--build` |
| P3b | Build images with the CA, then start | `docker build --secret id=build_ca,src=<proxy CA> -f deploy/api.Dockerfile -t hostels-api:readmecheck .`; the web image the same way with `--build-arg API_PUBLIC_URL`, `SITE_URL`; then `up -d` | Passed: postgres healthy → `migrate` exit 0 ("migrations complete") → API healthy → web healthy | — |
| P4 | Health | `curl localhost:4300/`, `/ready`; website `/`, `/hostels`, `/login`, `/robots.txt` | Passed: `"db":"up"`, `/ready` 200, website 200 on all four | Partly: the docs didn't say that without keys the status reads `"payments":"simulated"`, `"devMode":true`, `"msg91":"off"`. Simulated payments are refused in production (checked in `services/payments.ts`), so this is a label only. Documented |
| P5 | Settings check | `docker run --rm -e NODE_ENV=production hostels-api:readmecheck` | Passed: exit 1, six problems listed | Yes |
| P6 | First admin | sign-up `POST /auth/register` (through the API: no browser), then `docker compose … exec api bun run src/scripts/grant-admin.ts <phone>` | Passed with limitations: next password login has the admin role; `POST /auth/otp` → 403 `method_disabled`. Not done through the website's sign-up page | Yes |
| P7 | Backup | `deploy/backup.sh` | Passed: `db.dump`, `uploads.tgz`, `SHA256SUMS` | Yes |
| P8 | Restore drill | `deploy/restore.sh --check <backup>` | Passed: loaded into a scratch database, row counts printed, dropped | Yes |
| P9 | Restore refused | `echo "" \| deploy/restore.sh <backup>` | Passed: "cancelled: nothing was changed", exit 1 | Yes |
| P10 | Restore for real | after a new account and a new file in the uploads volume: `RESTORE_CONFIRM=hostels deploy/restore.sh <backup>` | Passed: users back to 1, the file gone, `migrate` exit 0, API and web healthy again | Yes |
| P11 | Tear down | `docker compose … down -v`; images and build cache removed; `dockerd` stopped | Passed | — |
| P12 | HTTPS (`--profile tls`), real certificates, Razorpay, MSG91, off-machine backup copies | — | **Not tested:** out of scope for this check (no TLS profile, no domain, no paid accounts) | — |

`docs/DEPLOY.md`'s check step now uses `ps -a`, because `ps` hides `migrate` once it has exited.

## Fixes made (documentation only)

- `README.md`: working `createdb` commands and why; the Biome "Blocked 1 postinstall" note; staff demo login; current
  `GET /` output and what it means in production; `STORAGE` and `S3_*` in the env table; PowerShell form for the
  Expo variables; other ports; Ctrl+C; Chromium and `hostels_e2e` for browser tests; `TEST_DATABASE_URL`; the
  last-run note updated to this run.
- `docs/LOCAL-TESTING.md`, `docs/RUN.md`: the same `createdb` and PowerShell fixes; Playwright install from `apps/web`.
- `docs/DEPLOY.md`: building behind a TLS-inspecting proxy; `API_HOST_PORT` / `WEB_HOST_PORT`; what health reads without
  keys; `ps -a`; a 2026-12-27 "What was tested" section.
- `deploy/.env.prod.example`: the two optional host port settings, commented out.

## Worth a code follow-up (not changed here)

- (Fixed 2026-12-28: both now report `payments: off` and `devMode: false` there.) `GET /` and the startup line said `payments: simulated` and `devMode: true` on a production standard instance without
  Razorpay keys, where simulation is refused. A status of `off` (as `msg91` already does) would be clearer to operators.
- `dev:web` hard-codes port 3000; reading `PORT` would make other ports simpler.
