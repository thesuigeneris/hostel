import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// deploy/free-tier/backup-remote.sh end to end with stand-in PostgreSQL tools, both modes: the password stays off the
// command line, whatever characters the address holds.

const SCRIPT = join(import.meta.dir, '..', 'deploy', 'free-tier', 'backup-remote.sh');
const work = mkdtempSync(join(tmpdir(), 'backup-remote-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
const bin = join(work, 'bin');
mkdirSync(bin, { recursive: true });
const log = join(work, 'calls.log');
const record = `printf '%s|argv=%s|PGPASSWORD=%s\\n' "$(basename "$0")" "$(printf '%s ' "$@" | tr '\\n' ' ')" "\${PGPASSWORD:-}" >>"${log}"`;
for (const [name, body] of [
  ['pg_dump', `${record}\nfor a in "$@"; do case "$a" in --file=*) echo dump >"\${a#--file=}";; esac; done`],
  ['pg_restore', `${record}\n[[ "$1" == --list ]] && printf '1; 2615 2200 SCHEMA - public x\\n2; 1259 1 TABLE public users x\\n'; exit 0`],
  ['psql', `${record}\necho "users|0"`],
] as const) {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
}

function backup(env: Record<string, string>, args: string[] = []) {
  writeFileSync(log, '');
  const r = spawnSync('bash', [SCRIPT, ...args], { env: { PATH: `${bin}:${process.env.PATH}`, BACKUP_DIR: join(work, 'backups'), ...env }, encoding: 'utf8' });
  return { ...r, calls: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) };
}
const argvOf = (line: string) => line.split('|PGPASSWORD=')[0]!;
const pwOf = (line: string) => line.split('|PGPASSWORD=')[1]!;

test.skipIf(process.platform !== 'linux')('a password holding an unencoded @ stays off argv and reaches the right host', () => {
  const r = backup({ DATABASE_URL: 'postgresql://u:p@ss%2Fw0rd@db.example.in:5432/postgres?sslmode=require' });
  expect(r.status).toBe(0);
  const dump = r.calls.find((l) => l.startsWith('pg_dump|'))!;
  expect(argvOf(dump)).toContain('postgresql://u@db.example.in:5432/postgres?sslmode=require');
  expect(argvOf(dump)).not.toContain('p@ss');
  expect(argvOf(dump)).not.toContain('w0rd');
  expect(pwOf(dump)).toBe('p@ss/w0rd');
});

test.skipIf(process.platform !== 'linux')('the restore drill keeps the scratch password off argv for create, restore, count and drop', () => {
  const dir = join(work, 'backups', 'drill');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'db.dump'), 'dump\n');
  spawnSync('bash', ['-c', 'sha256sum db.dump > SHA256SUMS'], { cwd: dir });
  const r = backup({ SCRATCH_URL: 'postgres://postgres:Scr4tchPw@localhost:5432/postgres' }, ['--check', dir]);
  expect(r.status).toBe(0);
  expect(r.stdout).toContain('restore drill ok');
  const tools = r.calls.map((l) => l.split('|')[0]);
  expect(tools.filter((t) => t === 'psql').length).toBeGreaterThanOrEqual(3); // create, counts, drop (trap)
  for (const line of r.calls) {
    expect(argvOf(line)).not.toContain('Scr4tchPw');
    expect(pwOf(line)).toBe('Scr4tchPw');
  }
  expect(r.calls.some((l) => argvOf(l).includes('drop database if exists restore_check_'))).toBe(true);
});

test.skipIf(process.platform !== 'linux')('a URL with no password leaves an existing PGPASSWORD alone', () => {
  const r = backup({ DATABASE_URL: 'postgresql://u@db.example.in/postgres', PGPASSWORD: 'from-env' });
  expect(r.status).toBe(0);
  expect(pwOf(r.calls.find((l) => l.startsWith('pg_dump|'))!)).toBe('from-env');
});

test.skipIf(process.platform !== 'linux')('an @ in the query string leaves the host and the password as they are', () => {
  const r = backup({ DATABASE_URL: 'postgresql://u:pw@db.example.in/postgres?application_name=me@box' });
  const dump = r.calls.find((l) => l.startsWith('pg_dump|'))!;
  expect(argvOf(dump)).toContain('postgresql://u@db.example.in/postgres?application_name=me@box');
  expect(pwOf(dump)).toBe('pw');
});

