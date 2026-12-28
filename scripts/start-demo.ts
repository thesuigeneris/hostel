/**
 * `bun run start:demo`: the whole project on this computer in one command, with demo data, on Windows, macOS and
 * Linux. Prepares the settings files, finds or starts Postgres, creates and fills a demo database (never one with
 * real accounts), then runs the API and the website together until Ctrl+C. See README.md, "Try it in one command".
 */
import { copyFileSync, constants, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { DEFAULT_DATABASE_URL, databaseName, demoDatabaseRefusal, demoNodeEnvRefusal, maintenanceUrl, maskUrl, otherDatabaseHint, servedByComposePostgres, withDatabase } from './quickstart/database-url';
import { decideDatabase, MARKER_CREATED, MARKER_SEEDED, readMarker, SEED_PHONE_PATTERN } from './quickstart/demo-data';
import { ENV_COPIES, parseDotenv, planEnvCopies } from './quickstart/env-files';
import { portFree } from './quickstart/net';
import { childEnvs, otherPortHint, type Ports, resolvePorts } from './quickstart/ports';
import { type Child, prefixFor, start, stop, waitForOk } from './quickstart/processes';
import { requiredBun, versionAtLeast } from './quickstart/version';

const ROOT = resolve(import.meta.dir, '..');
const API_DIR = join(ROOT, 'apps', 'api');
const WEB_DIR = join(ROOT, 'apps', 'web');

const say = (line = '') => process.stdout.write(`${prefixFor('setup')} ${line}\n`);

class Stop extends Error {}
/** Ends the run with a message and no stack trace. */
function fail(...lines: string[]): never {
  process.stderr.write('\n');
  for (const l of lines) process.stderr.write(`${l}\n`);
  process.stderr.write('\n');
  throw new Stop();
}

// ---- stopping cleanly, from the first moment ----

const children = new Set<Child>();
let stopping = false;

async function stopAll(code: number) {
  if (stopping) return;
  stopping = true;
  if (children.size) say('stopping the API and the website…');
  await Promise.all([...children].map((c) => stop(c)));
  children.clear();
  process.exit(code);
}

let interrupts = 0;
function onInterrupt() {
  interrupts++;
  if (interrupts > 1) {
    // A second Ctrl+C while stopping: don't wait for the grace period.
    for (const c of children) if (c.proc.pid) stop(c, 0);
    return;
  }
  process.stdout.write('\n');
  void stopAll(0);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const) {
  try {
    process.on(sig, onInterrupt);
  } catch {
    // signal not available on this system
  }
}

async function step(label: string, args: string[], cwd: string, env: Record<string, string>, command?: string): Promise<number | null> {
  const child = start(label, args, cwd, env, command);
  children.add(child);
  const code = await child.exited;
  children.delete(child);
  return code;
}

// ---- 1. Bun ----

function checkBun() {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { packageManager?: string };
  const required = requiredBun(pkg.packageManager) ?? '1.4.4';
  if (!versionAtLeast(Bun.version, required)) {
    fail(
      `This project needs Bun ${required} or later; this is Bun ${Bun.version}.`,
      'Update it with:  bun upgrade',
      'Then run:        bun run start:demo',
    );
  }
  say(`Bun ${Bun.version} (needs ${required} or later): ok`);
}

// ---- 2. settings files ----

function prepareEnvFiles() {
  for (const d of planEnvCopies(ENV_COPIES, (p) => existsSync(join(ROOT, p)))) {
    if (d.action === 'keep') say(`${d.target}: kept as it is`);
    else if (d.action === 'no_example') fail(`${d.example} is missing. Is this the project's folder?`);
    else {
      try {
        // COPYFILE_EXCL: never replaces a file, even one that appeared since the check.
        copyFileSync(join(ROOT, d.example), join(ROOT, d.target), constants.COPYFILE_EXCL);
        say(`${d.target}: created from ${d.example}`);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') say(`${d.target}: kept as it is`);
        else throw e;
      }
    }
  }
}

// ---- 3. packages ----

async function ensureInstalled() {
  const needed = [join(API_DIR, 'node_modules', 'postgres'), join(WEB_DIR, 'node_modules', 'next'), join(ROOT, 'packages', 'shared', 'node_modules')];
  if (needed.every((p) => existsSync(p))) return;
  say('installing the packages in bun.lock (first run only; this takes a minute)…');
  const code = await step('setup', ['install', '--frozen-lockfile'], ROOT, {});
  if (code !== 0) fail('`bun install` failed (see the lines above). Check your internet connection and run this again.');
}

// ---- 4. ports ----

async function checkPorts(ports: Ports) {
  for (const [name, port, what] of [
    ['PORT', ports.apiPort, 'API'],
    ['WEB_PORT', ports.webPort, 'website'],
  ] as const) {
    if (!(await portFree(port))) {
      const other = port + 100;
      fail(
        `Port ${port}, for the ${what}, is already in use: maybe it is already running in another window.`,
        `Stop that program, or pick another port for the ${what}:`,
        `  ${otherPortHint(name, other)}`,
      );
    }
  }
}

// ---- 5. Postgres ----

type Db = typeof import('../apps/api/src/scripts/quickstart-db');

function dockerState(): 'running' | 'stopped' | 'missing' {
  const version = spawnSync('docker', ['compose', 'version'], { stdio: 'ignore', windowsHide: true });
  if (version.error || version.status !== 0) return 'missing';
  const info = spawnSync('docker', ['info'], { stdio: 'ignore', windowsHide: true, timeout: 20_000 });
  return info.status === 0 ? 'running' : 'stopped';
}

const INSTALL_POSTGRES = [
  'Either of these works:',
  '  - Docker Desktop (Windows, macOS) or Docker Engine (Linux): https://docs.docker.com/get-docker/',
  '    Start it, then run this again; Postgres starts by itself.',
  '  - PostgreSQL 16 installed directly: https://www.postgresql.org/download/',
  '    with user postgres, password postgres, on port 5432.',
  'Or point DATABASE_URL in apps/api/.env at a Postgres 16 server you already run on this computer.',
];

async function reachPostgres(db: Db, url: string) {
  let p = await db.probe(url);
  if (!p.ok && p.reason === 'unreachable') {
    if (!servedByComposePostgres(url)) {
      fail(`Postgres at ${maskUrl(url)} doesn't answer.`, 'Start that server, or change DATABASE_URL in apps/api/.env.');
    }
    const docker = dockerState();
    if (docker === 'missing') fail('Postgres is not running on this computer and Docker is not installed.', ...INSTALL_POSTGRES);
    if (docker === 'stopped') fail('Postgres is not running and Docker is installed but not started.', 'Start Docker Desktop (or the Docker service), wait until it says it is running, then run this again.');
    say('Postgres is not running: starting it with Docker (docker compose up -d --wait postgres)…');
    const up = await step('docker', ['compose', 'up', '-d', '--wait', 'postgres'], ROOT, {}, 'docker');
    if (up !== 0) fail('Docker could not start Postgres (see the lines above).', 'If port 5432 is taken by another program, stop it or set DATABASE_URL in apps/api/.env to your own Postgres on this computer.');
    for (let i = 0; i < 30; i++) {
      p = await db.probe(url);
      if (p.ok || p.reason !== 'unreachable') break;
      await Bun.sleep(1000);
    }
  }
  return p;
}

async function prepareDatabase(db: Db, url: string): Promise<'seeded' | 'kept'> {
  const name = (() => {
    try {
      return databaseName(url);
    } catch (e) {
      return fail((e as Error).message);
    }
  })();
  say(`database: ${maskUrl(url)}`);
  const p = await reachPostgres(db, url);
  let createdNow = false;
  if (!p.ok) {
    if (p.reason === 'missing_database') {
      try {
        createdNow = await db.createDatabase(maintenanceUrl(url), name, MARKER_CREATED);
      } catch (e) {
        fail(`Postgres is running, but the database "${name}" could not be created: ${(e as Error).message}`);
      }
      say(createdNow ? `created the database "${name}"` : `the database "${name}" was just created by another program`);
    } else if (p.reason === 'login_refused') {
      fail(`Postgres refused the user name or password in DATABASE_URL (${maskUrl(url)}).`, 'Fix DATABASE_URL in apps/api/.env; the project expects user postgres, password postgres.');
    } else if (p.reason === 'unreachable') {
      fail(`Postgres at ${maskUrl(url)} still doesn't answer.`, ...INSTALL_POSTGRES);
    } else {
      fail(`Postgres answered with an error: ${p.message}`);
    }
  }

  const found = await db.inspect(url, SEED_PHONE_PATTERN);
  const decision = decideDatabase({ ...found, createdNow, marker: readMarker(found.comment) });
  if (decision.action === 'refuse') {
    fail(
      `Not using the database "${name}": ${decision.reason}.`,
      'start:demo loads demo data only into an empty database or one that holds only demo data, so it leaves this one alone.',
      'To try the demo next to it, give it a database of its own, for example:',
      `  ${otherDatabaseHint(shownUrl(withDatabase(url, 'hostels_demo')))}`,
      'To run the project on this database as it is, start it the usual way: bun run dev:api and bun run dev:web.',
    );
  }

  const env = { DATABASE_URL: url, NODE_ENV: 'development' };
  if (decision.action === 'keep') {
    if (decision.note) say(decision.note);
    say('the database already has demo data: keeping it (no reseed); applying any new migrations');
    if ((await step('setup', ['run', 'src/db/migrate.ts'], API_DIR, env)) !== 0) fail('The migrations failed (see the lines above).');
    return 'kept';
  }

  await db.setMarker(url, name, MARKER_CREATED);
  const args = ['run', 'src/db/seed.ts'];
  if (decision.action === 'reset_and_seed') {
    say(`reloading the demo data: ${decision.why}`);
    args.push('--reset');
  } else {
    say('creating the tables and loading the Hyderabad demo data…');
  }
  if ((await step('setup', args, API_DIR, env)) !== 0) fail('Loading the demo data failed (see the lines above). Run this again to retry.');
  if (!(await db.setMarker(url, name, MARKER_SEEDED))) {
    say(`note: couldn't label "${name}" as the demo's own database (only its owner can); sign-ups made while trying it will make later runs refuse it`);
  }
  return 'seeded';
}

/** The project's well-known development password is shown; any other is hidden. */
function shownUrl(url: string): string {
  return new URL(url).password === 'postgres' ? url : `${maskUrl(url)}   (put your password in place of ***)`;
}

// ---- 6. the servers ----

async function startServers(ports: Ports, envs: ReturnType<typeof childEnvs>) {
  const api = start('api', ['run', 'src/index.ts'], API_DIR, envs.api);
  children.add(api);
  const web = start('web', ['run', 'next', 'dev', '-p', String(ports.webPort)], WEB_DIR, envs.web);
  children.add(web);
  for (const c of [api, web]) {
    c.exited.then((code) => {
      // On Windows, Ctrl+C reaches the servers too and they may exit a moment before our own handler runs.
      setTimeout(() => {
        if (stopping) return;
        process.stderr.write(`\n${prefixFor(c.label)} stopped unexpectedly (exit code ${code}); stopping the other one too.\n`);
        void stopAll(1);
      }, 500);
    });
  }
  const apiUrl = envs.api.API_PUBLIC_URL!;
  const webUrl = envs.web.NEXT_PUBLIC_SITE_URL!;
  say('waiting for the API and the website to answer (the website builds its first page, up to a few minutes)…');
  const [a, w] = await Promise.all([waitForOk(`${apiUrl}/`, api, 90_000), waitForOk(`${webUrl}/`, web, 300_000)]);
  if (stopping) return;
  if (a !== 'ok' || w !== 'ok') {
    process.stderr.write(`\n${a !== 'ok' ? `The API didn't answer at ${apiUrl}. ` : ''}${w !== 'ok' ? `The website didn't answer at ${webUrl}. ` : ''}See the lines above.\n`);
    await stopAll(1);
  }
}

async function printWelcome(db: Db, url: string, envs: ReturnType<typeof childEnvs>, apiFile: Record<string, string>) {
  const { DEMO_PHONES } = await import('../apps/api/src/db/seed-data');
  const { DEV_OTP } = await import('../apps/api/src/lib/msg91');
  const present = new Set((await db.demoAccounts(url, Object.values(DEMO_PHONES))).map((a) => a.phone));
  const setting = (k: string) => process.env[k] ?? apiFile[k];
  const liveOtp = !!(setting('MSG91_AUTH_KEY') && setting('MSG91_TEMPLATE_ID'));
  const demoOff = setting('DEMO_LOGIN') === 'off';
  const web = envs.web.NEXT_PUBLIC_SITE_URL!;
  const HOME: Record<string, string> = { admin: '/admin', staff: '/admin', owner: '/owner', tenant: '/account' };
  const lines = [
    '',
    'Hostels is running.',
    `  Website  ${web}`,
    `  API      ${envs.api.API_PUBLIC_URL}`,
    '',
    `Demo logins: open ${web}/login and tap a demo account, or type the phone number and ${liveOtp ? 'the code texted to it' : `the code ${DEV_OTP}`}.`,
    ...(['admin', 'owner', 'tenant', 'staff'] as const).map((role) => {
      const phone = DEMO_PHONES[role];
      const missing = present.has(phone) ? '' : '   (not in this database)';
      return `  ${role.padEnd(7)} ${phone}   ${web}${HOME[role]}${missing}`;
    }),
    ...(demoOff ? ['  Note: DEMO_LOGIN=off in apps/api/.env turns the demo buttons off.'] : []),
    '',
    'Payments and text messages are simulated: no money moves and no SMS is sent.',
    'Press Ctrl+C to stop both.',
    '',
  ];
  for (const l of lines) process.stdout.write(`${l}\n`);
}

// ---- main ----

async function main() {
  checkBun();
  prepareEnvFiles();
  await ensureInstalled();

  const apiFile = parseDotenv(readFileSync(join(API_DIR, '.env'), 'utf8'));
  const url = process.env.DATABASE_URL || apiFile.DATABASE_URL || DEFAULT_DATABASE_URL;
  // Before any database step: never a database off this computer, and never a shell set to production (the seed's own
  // production refusal would otherwise be sidestepped by the development settings the children get).
  const refusal = demoNodeEnvRefusal(process.env.NODE_ENV) ?? demoDatabaseRefusal(url);
  if (refusal) fail(...refusal.split('\n'));
  let ports: Ports;
  try {
    ports = resolvePorts(process.env, apiFile);
  } catch (e) {
    fail((e as Error).message);
  }
  await checkPorts(ports);
  say(`ports: API ${ports.apiPort}, website ${ports.webPort}`);

  const db: Db = await import('../apps/api/src/scripts/quickstart-db');
  const result = await prepareDatabase(db, url);
  say(result === 'seeded' ? 'demo data loaded' : 'demo data kept from the last run');
  // The database step took a while; check again that nothing took the ports meanwhile.
  await checkPorts(ports);

  const envs = childEnvs(ports, url, apiFile);
  await startServers(ports, envs);
  if (stopping) return;
  await printWelcome(db, url, envs, apiFile);
}

main().catch(async (e) => {
  if (!(e instanceof Stop)) process.stderr.write(`\nstart:demo failed: ${(e as Error).stack ?? e}\n`);
  await stopAll(1);
});
