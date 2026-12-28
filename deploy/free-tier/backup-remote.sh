#!/usr/bin/env bash
# Backs up a managed database (a free-tier host has no backups of its own) from any machine with the PostgreSQL 16+
# client tools, checks the dump can be read, and prunes old backups. docs/DEPLOY-FREE.md, "Backups".
#   DATABASE_URL='postgresql://…' deploy/free-tier/backup-remote.sh
#   deploy/free-tier/backup-remote.sh --check <backup-dir>    # restore drill into SCRATCH_URL's server; changes nothing else
# Settings (environment): DATABASE_URL (the API's, session pooler), BACKUP_DIR (default deploy/free-tier/backups),
# KEEP_DAYS (default 30), SCRATCH_URL (drill only: a Postgres you may create and drop a database on, e.g. local).
# Only the app's own schemas are dumped (public, and drizzle for the migration journal): a provider's own schemas, roles
# and extensions stay out, so the dump loads into any PostgreSQL 16 or later.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$here/backups}"
KEEP_DAYS="${KEEP_DAYS:-30}"

counts() {
  psql -v ON_ERROR_STOP=1 -At "$1" -c "select 'users', count(*) from users union all select 'hostels', count(*) from hostels
    union all select 'subscriptions', count(*) from subscriptions union all select 'invoices', count(*) from invoices
    union all select 'reviews', count(*) from reviews union all select 'issues', count(*) from issues"
}

if [[ "${1:-}" == "--check" ]]; then
  dir="${2:?usage: backup-remote.sh --check <backup-dir>}"
  scratch_server="${SCRATCH_URL:?set SCRATCH_URL to a Postgres you may create a scratch database on (never the live one)}"
  [[ -f "$dir/db.dump" && -f "$dir/SHA256SUMS" ]] || { echo "not a backup directory: $dir" >&2; exit 1; }
  (cd "$dir" && sha256sum --check --quiet SHA256SUMS) || { echo "checksum mismatch in $dir" >&2; exit 1; }
  name="restore_check_$(date -u +%s)"
  psql -v ON_ERROR_STOP=1 -q "$scratch_server" -c "create database $name"
  scratch="$(python3 -c 'import sys, urllib.parse as u; p = u.urlsplit(sys.argv[1]); print(u.urlunsplit(p._replace(path="/" + sys.argv[2])))' "$scratch_server" "$name")"
  trap 'psql -q "$scratch_server" -c "drop database if exists $name" >/dev/null' EXIT
  # Every database already has a public schema: leave its creation (and its comment) out, as a real restore does.
  pg_restore --list "$dir/db.dump" | grep -Ev 'SCHEMA - public |COMMENT - SCHEMA public ' >"$dir/.toc"
  pg_restore --no-owner --no-privileges --exit-on-error --use-list="$dir/.toc" -d "$scratch" "$dir/db.dump"
  rm -f "$dir/.toc"
  echo "restore drill ok: $dir loads cleanly. Rows:"
  counts "$scratch" | sed 's/|/: /; s/^/  /'
  exit 0
fi

url="${DATABASE_URL:?set DATABASE_URL to the database to back up}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
target="$BACKUP_DIR/$stamp"
partial="$target.partial"
mkdir -p "$partial"
chmod 700 "$BACKUP_DIR" "$partial"
trap 'rm -rf "$partial"' EXIT

pg_dump "$url" --format=custom --no-owner --no-privileges --schema=public --schema=drizzle --file="$partial/db.dump"
# A dump that pg_restore can't list is not a backup.
pg_restore --list "$partial/db.dump" >/dev/null
(cd "$partial" && sha256sum db.dump >SHA256SUMS)
mv "$partial" "$target"
trap - EXIT

find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20*Z' -mtime "+$KEEP_DAYS" ! -path "$target" -exec rm -rf {} +
echo "backup ok: $target ($(du -sh "$target" | cut -f1)). It holds personal data: keep it private and copy it off this machine."
