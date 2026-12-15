#!/bin/bash
# Daily, on the Mac Studio (launchd cx.casbs-agents.backup, 4:10 AM): everything in the data folder (papers,
# uploads, pages, and a consistent checked copy of every database), packed and encrypted with age, written to
# the backup drive. Kept for 30 days. The databases are in the copy as _databases/<path>.db.backup: after a
# restore, move each one to <path>.db.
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
# every database, wherever it is in the data folder: SQLite's own copy, checked
while IFS= read -r db; do
  rel="${db#"$DATA"/}"
  to="$WORK/_databases/$rel.backup"
  mkdir -p "$(dirname "$to")"
  sqlite3 "$db" ".backup '$to'" </dev/null
  test "$(sqlite3 "$to" 'PRAGMA integrity_check' </dev/null)" = ok || { echo "$STAMP the copy of $db is damaged"; exit 1; }
done < <(find "$DATA" -name '*.db' -size +0)
mkdir -p "$DEST"
OUT="$DEST/casbs-agents-$STAMP.tar.age"
# the live database files are left out (*.db): their checked copies are in _databases
tar -cf - --exclude '*.db' --exclude '*.db-wal' --exclude '*.db-shm' -C "$DATA" . -C "$WORK" _databases | age -r "$(cat "$PUB")" -o "$OUT.part"
test -s "$OUT.part" && mv "$OUT.part" "$OUT"
find "$DEST" -name 'casbs-agents-*.tar.age' -mtime +30 -delete
echo "$STAMP wrote $OUT ($(du -h "$OUT" | cut -f1)), $(ls "$DEST"/*.tar.age | wc -l | tr -d ' ') kept"
