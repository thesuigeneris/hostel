#!/usr/bin/env bash
# Backs up a managed database (a free-tier host has no backups of its own) from any machine with the PostgreSQL client
# tools (pg_dump refuses a server newer than itself, so at least the server's major version, and 16 or later), checks
# the dump can be read, and prunes old backups. docs/DEPLOY-FREE.md, "Backups". Needs only bash and the tools stock Linux
# and macOS have (sha256sum or shasum; no python).
#   DATABASE_URL='postgresql://…' deploy/free-tier/backup-remote.sh
#   deploy/free-tier/backup-remote.sh --check <backup-dir>    # restore drill into SCRATCH_URL's server; changes nothing else
# Settings (environment): DATABASE_URL (the API's, session pooler), BACKUP_DIR (default deploy/free-tier/backups),
# KEEP_DAYS (default 30), SCRATCH_URL (drill only: a postgres:// URL of a Postgres you may create and drop a database on,
# e.g. local).
# Only the app's own schemas are dumped (public, and drizzle for the migration journal): a provider's own schemas, roles
# and extensions stay out, so the dump loads into any PostgreSQL 16 or later.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$here/backups}"
KEEP_DAYS="${KEEP_DAYS:-30}"

# Prints the URL in "$1" without its password and puts the password, decoded, in PGPASSWORD, which libpq reads. The
# password then never sits on a command line, where any local user could read it (ps, /proc). A URL with no password
# is printed as it is (libpq then uses PGPASSWORD or ~/.pgpass as usual).
without_password() {
  # The password is everything between the first ':' and the last '@' of the authority (before any / ? #), so an '@'
  # in the path or query never moves the split.
  local re='^([A-Za-z][A-Za-z0-9+.-]*://)([^:@/?#]*):([^/?#]*)@([^@/?#]*)(.*)$'
  if [[ "$1" =~ $re ]]; then
    local encoded="${BASH_REMATCH[3]//\\/\\\\}" # backslashes doubled first, so %b decodes only %XX
    PGPASSWORD="$(printf '%b' "${encoded//%/\\x}")"
    export PGPASSWORD
    printf '%s%s@%s%s\n' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[4]}" "${BASH_REMATCH[5]}"
  else
    printf '%s\n' "$1"
  fi
}

# SHA-256 lines in the `sha256sum` format: GNU coreutils on Linux, `shasum` (Perl, shipped with macOS) elsewhere.
if command -v sha256sum >/dev/null 2>&1; then
  sha256() { sha256sum "$@"; }
elif command -v shasum >/dev/null 2>&1; then
  sha256() { shasum -a 256 "$@"; }
else
  echo "need sha256sum or shasum to checksum the dump" >&2
  exit 1
fi

# The same connection with another database: the path of a postgres:// URL replaced, its query kept; for a
# keyword=value string, a dbname keyword appended (libpq uses the last one).
with_database() {
  local url="$1" name="$2" base query rest scheme authority
  case "$url" in
    postgres://* | postgresql://*)
      base="${url%%\?*}"
      query="${url#"$base"}"
      scheme="${base%%://*}"
      rest="${base#*://}"
      authority="${rest%%/*}"
      printf '%s://%s/%s%s\n' "$scheme" "$authority" "$name" "$query"
      ;;
    *) printf '%s dbname=%s\n' "$url" "$name" ;;
  esac
}

counts() {
  psql -v ON_ERROR_STOP=1 -At "$1" -c "select 'users', count(*) from users union all select 'hostels', count(*) from hostels
    union all select 'subscriptions', count(*) from subscriptions union all select 'invoices', count(*) from invoices
    union all select 'reviews', count(*) from reviews union all select 'issues', count(*) from issues"
}

if [[ "${1:-}" == "--check" ]]; then
  dir="${2:?usage: backup-remote.sh --check <backup-dir>}"
  : "${SCRATCH_URL:?set SCRATCH_URL to a Postgres you may create a scratch database on (never the live one)}"
  without_password "$SCRATCH_URL" >/dev/null # sets PGPASSWORD in this shell (a command substitution would lose it)
  scratch_server="$(without_password "$SCRATCH_URL")"
  [[ -f "$dir/db.dump" && -f "$dir/SHA256SUMS" ]] || { echo "not a backup directory: $dir" >&2; exit 1; }
  (cd "$dir" && sha256 -c SHA256SUMS >/dev/null) || { echo "checksum mismatch in $dir" >&2; exit 1; }
  name="restore_check_$(date -u +%s)"
  psql -v ON_ERROR_STOP=1 -q "$scratch_server" -c "create database $name"
  scratch="$(with_database "$scratch_server" "$name")"
  trap 'psql -q "$scratch_server" -c "drop database if exists $name" >/dev/null' EXIT
  # Every database already has a public schema: leave its creation (and its comment) out, as a real restore does.
  pg_restore --list "$dir/db.dump" | grep -Ev 'SCHEMA - public |COMMENT - SCHEMA public ' >"$dir/.toc"
  pg_restore --no-owner --no-privileges --exit-on-error --use-list="$dir/.toc" -d "$scratch" "$dir/db.dump"
  rm -f "$dir/.toc"
  echo "restore drill ok: $dir loads cleanly. Rows:"
  counts "$scratch" | sed 's/|/: /; s/^/  /'
  exit 0
fi

: "${DATABASE_URL:?set DATABASE_URL to the database to back up}"
without_password "$DATABASE_URL" >/dev/null # sets PGPASSWORD in this shell (a command substitution would lose it)
url="$(without_password "$DATABASE_URL")"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
target="$BACKUP_DIR/$stamp"
partial="$target.partial"
mkdir -p "$partial"
chmod 700 "$BACKUP_DIR" "$partial"
trap 'rm -rf "$partial"' EXIT

pg_dump "$url" --format=custom --no-owner --no-privileges --schema=public --schema=drizzle --file="$partial/db.dump"
# A dump that pg_restore can't list is not a backup.
pg_restore --list "$partial/db.dump" >/dev/null
(cd "$partial" && sha256 db.dump >SHA256SUMS)
mv "$partial" "$target"
trap - EXIT

find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -name '20*Z' -mtime "+$KEEP_DAYS" ! -path "$target" -exec rm -rf {} +
echo "backup ok: $target ($(du -sh "$target" | cut -f1)). It holds personal data: keep it private and copy it off this machine."
