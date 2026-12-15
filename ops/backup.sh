#!/bin/bash
# Daily, on the Mac Studio (launchd cx.casbs-agents.backup, 4:10 AM): a consistent copy of every database in
# the data folder and of each project's file in projects/, packed and encrypted with age, written to the backup drive. Kept for 30 days.
# Encrypted to the same public key as Ola's backups (~/.ola/backup/key.pub), so the one recovery key
# opens both:  age -d -i <key> casbs-agents-<time>.tar.age | tar -xf - -C <empty folder>
# Exits with an error, and writes nothing, when the drive is not attached.
set -euo pipefail
export PATH=/opt/homebrew/bin:/usr/bin:/bin:/sbin
DATA="${CASBS_AGENTS_DATA:-$HOME/casbs-agents-data}"
DRIVE="${CASBS_AGENTS_BACKUP_DRIVE:-/Volumes/OlaBackup1}"
DEST="$DRIVE/casbs-agents-backups"
PUB="$HOME/.ola/backup/key.pub"
STAMP="$(date -u +%Y-%m-%dT%H%M%SZ)"

mount | grep -q " on $DRIVE " || { echo "$STAMP the backup drive $DRIVE is not attached: nothing written"; exit 1; }
test -s "$PUB" || { echo "$STAMP missing $PUB"; exit 1; }
ls "$DATA"/*.db >/dev/null 2>&1 || { echo "$STAMP no database in $DATA"; exit 1; }

WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
for db in "$DATA"/*.db; do
  sqlite3 "$db" ".backup '$WORK/$(basename "$db")'"
  test "$(sqlite3 "$WORK/$(basename "$db")" 'PRAGMA integrity_check')" = ok || { echo "$STAMP the copy of $db is damaged"; exit 1; }
done
# each Researcher project's own file
for db in "$DATA"/projects/*/project.db; do
  test -e "$db" || continue
  id="$(basename "$(dirname "$db")")"
  mkdir -p "$WORK/projects/$id"
  sqlite3 "$db" ".backup '$WORK/projects/$id/project.db'"
  test "$(sqlite3 "$WORK/projects/$id/project.db" 'PRAGMA integrity_check')" = ok || { echo "$STAMP the copy of $db is damaged"; exit 1; }
done
mkdir -p "$DEST"
OUT="$DEST/casbs-agents-$STAMP.tar.age"
tar -cf - -C "$WORK" . | age -r "$(cat "$PUB")" -o "$OUT.part"
test -s "$OUT.part" && mv "$OUT.part" "$OUT"
find "$DEST" -name 'casbs-agents-*.tar.age' -mtime +30 -delete
echo "$STAMP wrote $OUT ($(du -h "$OUT" | cut -f1)), $(ls "$DEST"/*.tar.age | wc -l | tr -d ' ') kept"
