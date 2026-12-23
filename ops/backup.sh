#!/bin/bash
# Daily, on the Mac Studio (launchd cx.casbs-agents.backup, 4:10 AM): everything in the data folder (papers,
# uploads, pages, and a consistent checked copy of every database), packed and encrypted with age, written to
# every backup drive plugged in. Kept on each: 3 nightly copies, 2 weekly, 1 monthly (keep.mjs). The databases are in the copy as _databases/<path>.db.backup: after a
# restore, move each one to <path>.db.
# Encrypted to the same public key as Ola's backups (~/.ola/backup/key.pub), so the one recovery key
# opens both:  age -d -i <key> casbs-agents-<time>.tar.age | tar -xf - -C <empty folder>
# Builder projects' computers (lib/builder/box.mjs): each one's disk is a container volume, workshop-<16 hex>, kept by
# Apple's container service in ~/Library/Application Support/com.apple.container/volumes/<name>/volume.img. Its folder
# goes into the copy as _computers/<project's public id>.tar (a tar of /work, read inside the computer as `work`, so
# the server never opens the disk or its databases). To restore one: make the project's computer again (open the project),
# then pipe the tar into `container exec -i --user 1000:1000 <name> tar -C /work -xf -`.
# The versions of each Builder project's code (lib/builder/history.mjs) go in as _code/<public id>.bundle, a copy git
# makes and checks. To restore one: git clone --bare <bundle> <data>/projects/<public id>/code.git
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
# every Builder project's computer: its folder as a tar. A computer that is asleep is read by a throwaway one with no
# network that runs only tar. A failure is reported and the rest of the backup goes on.
mkdir -p "$WORK/_computers"
for pid in $(sqlite3 "$DATA/casbs-agents.db" "SELECT public_id FROM projects WHERE type = 'builder'" </dev/null); do
  name="workshop-$(printf 'casbs-agents:%s' "$pid" | shasum -a 256 | cut -c1-16)"
  /usr/local/bin/container volume ls 2>/dev/null | awk 'NR>1 {print $1}' | grep -qx "$name" || continue
  # with the network switch on, the computer that uses the disk is <name>-net (lib/builder/box.mjs)
  running=""
  for n in "$name" "$name-net"; do
    [ "$(/usr/local/bin/container ls -a 2>/dev/null | awk -v n="$n" '$1 == n {print $5}')" = running ] && running="$n"
  done
  if [ -n "$running" ]; then
    /usr/local/bin/container exec --user 1000:1000 "$running" tar -C /work --exclude ./lost+found -cf - . > "$WORK/_computers/$pid.tar" || echo "$STAMP could not copy the computer of $pid"
  else
    /usr/local/bin/container run --rm --network none --no-dns --user 1000:1000 --entrypoint /bin/tar -v "$name:/work" workshop-box:2 -C /work --exclude ./lost+found -cf - . > "$WORK/_computers/$pid.tar" || echo "$STAMP could not copy the computer of $pid"
  fi
done
# the versions of every Builder project's code, as git's own copy: a repository can change while it is being read
mkdir -p "$WORK/_code"
for repo in "$DATA"/projects/*/code.git; do
  [ -n "$(git --git-dir "$repo" for-each-ref refs/heads/main 2>/dev/null)" ] || continue
  git --git-dir "$repo" bundle create -q "$WORK/_code/$(basename "$(dirname "$repo")").bundle" main || echo "$STAMP could not copy the versions of $(basename "$(dirname "$repo")")"
done
mkdir -p "${DESTS[@]}"
OUT="$DEST/casbs-agents-$STAMP.tar.age"
# the live database files are left out (*.db): their checked copies are in _databases; boxes/ holds only the sockets
# of the network switch, made again at start
tar -cf - --exclude '*.db' --exclude '*.db-wal' --exclude '*.db-shm' --exclude './boxes' --exclude './projects/*/code.git' -C "$DATA" . -C "$WORK" _databases _computers _code | age -r "$(cat "$PUB")" -o "$OUT.part"
test -s "$OUT.part" && mv "$OUT.part" "$OUT"
for d in "${DESTS[@]}"; do # the other drives take the same file, compared byte for byte
  [ "$d" != "$DEST" ] || continue
  cp "$OUT" "$d/$(basename "$OUT").part"
  cmp "$OUT" "$d/$(basename "$OUT").part"
  mv "$d/$(basename "$OUT").part" "$d/$(basename "$OUT")"
done
echo "$STAMP wrote $OUT ($(du -h "$OUT" | cut -f1)), on ${#DESTS[@]} drive(s)"
node "$HERE/keep.mjs" casbs-agents "${DESTS[@]}"
