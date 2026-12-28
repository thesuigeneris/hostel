import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Security review G, NOTE-7: the backup script put the database URL, password included, on pg_dump's command line,
// where any local user can read it (`ps`, /proc). The password must reach the PostgreSQL tools only through their
// environment. The script runs under bash, as on Linux and in WSL; stand-in tools record what they were given.

const SCRIPT = join(import.meta.dir, '..', 'deploy', 'free-tier', 'backup-remote.sh');
const work = mkdtempSync(join(tmpdir(), 'backup-remote-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));

function fakeTool(name: string, body: string) {
  const path = join(work, 'bin', name);
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path, 0o755);
}

test.skipIf(process.platform !== 'linux')('the database password never reaches a command line', () => {
  spawnSync('mkdir', ['-p', join(work, 'bin')]);
  const log = join(work, 'calls.log');
  // Each stand-in logs its arguments and the password it can see; pg_dump writes a file where it was told to.
  const record = `printf '%s|argv=%s|PGPASSWORD=%s\\n' "$(basename "$0")" "$*" "\${PGPASSWORD:-}" >>"${log}"`;
  fakeTool('pg_dump', `${record}\nfor a in "$@"; do case "$a" in --file=*) echo dump >"\${a#--file=}";; esac; done`);
  fakeTool('pg_restore', record);
  const password = 's3cret-Pa55%2Fword';
  const r = spawnSync('bash', [SCRIPT], {
    env: {
      PATH: `${join(work, 'bin')}:${process.env.PATH}`,
      DATABASE_URL: `postgresql://postgres.abc:${password}@db.example.in:5432/postgres?sslmode=require`,
      BACKUP_DIR: join(work, 'backups'),
    },
    encoding: 'utf8',
  });
  expect(r.stderr).toBe('');
  expect(r.status).toBe(0);
  const calls = readFileSync(log, 'utf8').trim().split('\n');
  const dump = calls.find((l) => l.startsWith('pg_dump|'))!;
  expect(dump).toContain('db.example.in');
  expect(dump).toContain('sslmode=require');
  for (const line of calls) expect(line.split('|PGPASSWORD=')[0]).not.toContain('Pa55');
  // Percent-encoded in the URL, plain in the environment, as libpq reads it.
  expect(dump.endsWith('|PGPASSWORD=s3cret-Pa55/word')).toBe(true);
});

test('the backups folder never goes into a Docker build context', () => {
  const ignored = readFileSync(join(import.meta.dir, '..', '.dockerignore'), 'utf8').split('\n').map((l) => l.trim());
  expect(ignored).toContain('deploy/free-tier/backups');
});
