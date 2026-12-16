#!/bin/bash
# Daily, on the Mac Studio (launchd cx.casbs-agents.backup, 4:10 AM): everything in the data folder (papers,
# uploads, pages, and a consistent checked copy of every database), packed and encrypted with age, written to
# every backup drive plugged in. Kept on each: 3 nightly copies, 2 weekly, 1 monthly (keep.mjs). The databases are in the copy as _databases/<path>.db.backup: after a
# restore, move each one to <path>.db.
# Encrypted to the same public key as Ola's backups (~/.ola/backup/key.pub), so the one recovery key
# opens both:  age -d -i <key> casbs-agents-<time>.tar.age | tar -xf - -C <empty folder>
# Exits with an error, and writes nothing, when no drive is attached.
set -euo pipefail
export PATH=/opt/homebrew/bin:/usr/bin:/bin:/sbin
DATA="${CASBS_AGENTS_DATA:-$HOME/casbs-agents-data}"
HERE="$(cd "$(dirname "$0")" && pwd)"
PUB="$HOME/.ola/backup/key.pub"
STAMP="$(date -u +%Y-%m-%dT%H%M%SZ)"

# the drives Ola's backup.mjs init-drive has marked
DESTS=()
for m in /Volumes/*/ola-backups/drive.json; do
  [ ! -f "$m" ] || DESTS+=("$(dirname "$(dirname "$m")")/casbs-agents-backups")
done
[ "${#DESTS[@]}" -gt 0 ] || { echo "$STAMP no backup drive is attached: nothing written"; exit 1; }
DEST="${DESTS[0]}"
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
mkdir -p "${DESTS[@]}"
OUT="$DEST/casbs-agents-$STAMP.tar.age"
# the live database files are left out (*.db): their checked copies are in _databases
tar -cf - --exclude '*.db' --exclude '*.db-wal' --exclude '*.db-shm' -C "$DATA" . -C "$WORK" _databases | age -r "$(cat "$PUB")" -o "$OUT.part"
test -s "$OUT.part" && mv "$OUT.part" "$OUT"
for d in "${DESTS[@]}"; do # the other drives take the same file, compared byte for byte
  [ "$d" != "$DEST" ] || continue
  cp "$OUT" "$d/$(basename "$OUT").part"
  cmp "$OUT" "$d/$(basename "$OUT").part"
  mv "$d/$(basename "$OUT").part" "$d/$(basename "$OUT")"
done
echo "$STAMP wrote $OUT ($(du -h "$OUT" | cut -f1)), on ${#DESTS[@]} drive(s)"
node "$HERE/keep.mjs" casbs-agents "${DESTS[@]}"
