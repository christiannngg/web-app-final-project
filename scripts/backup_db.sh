#!/usr/bin/env bash
# Save a copy of the production database to a file on your own computer.
#
#   DATABASE_URL='postgresql://...' bash scripts/backup_db.sh
#   DATABASE_URL='postgresql://...' bash scripts/backup_db.sh --check   # also prove it can be read
#
# Use the database's PUBLIC connection string from Railway (Postgres service > Connect). Needs
# `pg_dump` (and `pg_restore` for --check) from the postgresql-client package.
# Backups hold every user's data: keep them private. They are git-ignored in backups/.
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL to the public connection string of the production database}"
command -v pg_dump >/dev/null || { echo "pg_dump not found. Install the PostgreSQL client tools."; exit 2; }

dir="$(git rev-parse --show-toplevel 2>/dev/null || pwd)/backups"
mkdir -p "$dir"
umask 077
file="$dir/flashcards-$(date -u +%Y%m%dT%H%M%SZ).dump"

# Custom format: compressed, and pg_restore can restore any part of it.
pg_dump --format=custom --no-owner --no-privileges --file="$file" "$DATABASE_URL"
echo "Saved $file ($(du -h "$file" | cut -f1))"

if [ "${1:-}" = "--check" ]; then
  tables=$(pg_restore --list "$file" | grep -c "TABLE DATA" || true)
  echo "The file is readable and holds data for $tables tables."
  [ "$tables" -gt 5 ] || { echo "That is fewer tables than expected. Check the connection string."; exit 1; }
fi

cat <<MSG

To restore into an EMPTY database (never over the live one):
  pg_restore --no-owner --no-privileges --dbname "<new database url>" "$file"
MSG
