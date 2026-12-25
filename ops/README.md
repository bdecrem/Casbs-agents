# Running it on the Mac Studio

- The site: launchd `cx.casbs-agents.server`, port 4810, checkout `~/casbs-agents`, data in `~/casbs-agents-data`
  (outside the checkout), settings in `~/.casbs-agents.env`. Public address: https://casbs-agents.tunn3l.sh
  (launchd `sh.tunn3l.casbs-agents`).
- First time: `bash ops/install.sh`. After a push: `bash ~/casbs-agents/ops/update.sh` on the Studio. It first runs
  `check/rules.mjs` (the version being deployed) on the commit it is about to run; when that fails it stops before
  pulling, and the site runs on as it was.
- Logs: `~/Library/Logs/casbs-agents/`.
- Backup: launchd `cx.casbs-agents.backup`, 4:10 every night, `ops/backup.mjs` → `ops/backup.sh`. An encrypted copy
  of everything in the data folder (databases, papers, uploads) goes to `casbs-agents-backups/` on every backup drive plugged in; 3 nightly, 2 weekly and 1 monthly copy are kept (`ops/keep.mjs`). It is
  encrypted to Ola's backup key, so the same recovery key opens it (the command is at the top of `backup.sh`).
- How each backup went is on Site admin (`/owners`), with the last swap of the two drives and who was here in the last 24
  hours (Dec 24, 2026). `ops/backup.mjs` writes `<data>/backups.json` (`lib/backups.mjs`): a run counts as done only when its
  copy is on a drive. The page says so when a run failed, hung, left something out or did not happen, when no drive is
  plugged in, and when the drive that is away is more than 8 days behind.
- 2026-12-11: the first run hung at its first write to the drive. macOS asks on the Studio's screen whether the
  program may use a removable volume, and the job waits until someone clicks Allow. Ola's own backup job had been
  waiting the same way since Dec 1. If `launchctl print gui/$(id -u)/cx.casbs-agents.backup` says "running" for
  more than a minute, that question is on the screen again.
- Reporter's email (Dec 17, 2026): `CASBS_AGENTS_SENDGRID_KEY_FILE` (a file holding the SendGrid key, chmod 600) and,
  if the sender differs, `CASBS_AGENTS_MAIL_FROM` (default `reporter@ola.cx`) in `~/.casbs-agents.env`. Without
  the key file, "Email it to me" says email is not set up. The sending domain must be verified in SendGrid first.
- OpenAlex's key (Dec 17, 2026): `CASBS_AGENTS_OPENALEX_KEY_FILE=$HOME/.casbs-agents-openalex.key` in
  `~/.casbs-agents.env`; the file (chmod 600) holds the key alone. A new key works only after its owner clicks the
  link in OpenAlex's email; until then OpenAlex answers 403 `key_not_activated` and the server asks without the key.
- Bringing it back on a new computer: `docs/recovery.md` in the hilma repo, also on the backup drive. Tried Dec 15, 2026.
- The FDA study in a project (Dec 18, 2026): `ops/import-fda-study.mjs <copy of study.db> --owner <email> --name "FDA study"`
  (or `--project <handle>/<slug>`, `--continue`), run with the server's settings. study.db lives on the Mac mini
  (`~/fda-study/study.db`, read only; copy it over, never write it). Tried on a throwaway copy of the site: 24 s,
  2,782 documents, 202,643 pages, 10 sheets; the project file is about 2.2 GB, which every nightly backup copies
  and checks (6 kept copies on each drive, about 13 GB). Its Library page lists every document (900 KB of page) and
  library_overview lists the newest 300 (the sheets come first); keyword search stays under 0.1 s.
  After that the data is refreshed from the project, with no script: a person asks the assistant to refresh the FDA
  data, and a job brings in what FDA and clinicaltrials.gov have added (`docs/FIDEAUX.md`, "Refreshing the FDA
  study"). The importer is needed again only for a new project; a project loaded before Dec 18 gets the list of what
  FDA was asked for with `--continue`.
- The FDA study's 2026 report spreadsheets (Dec 18, 2026), in a project the import filled:
  `node --no-warnings ops/fda-reports.mjs --owner <email> --name "FDA study"` (or `--project <handle>/<slug>`), with the
  server's settings. Makes "FDA novel drugs 2026" and "FDA novel drugs 2026, Robert's layout" as outputs from the
  project's sheets (recipes `fda-2026`, `fda-2026-layout` in `lib/research/recipes/fda.mjs`); run again after the data
  changed and they are made again in place. The first run leaves the assistant a note about them.
- Builder's network switch and News Check (Dec 18, 2026). Before deploying this change: `bash ops/box/build.sh`
  on the Studio (image `workshop-box:2`: node, socat and the CA bundle for a computer with the switch on). Then
  update and, after a backup, move any News Check project of the old shape once:

      cd ~/casbs-agents && set -a && . ~/.casbs-agents.env && set +a && /opt/homebrew/bin/node --no-warnings ops/move-newscheck.mjs

  It brings the accounts database up to date, renames each such project's `nc_*` tables to `app_*` in its own file,
  copies its extension key's hash and its morning-briefs setting there, makes its members editors, makes it a
  Builder project with the switch on and the app `newscheck`, and stops its pending trending jobs. Safe to run twice
  ("No News Check project to move."). Restart the server after it (`update.sh` does); it installs News Check in each
  within a minute. The site is then at https://casbs.ola.cx/site/<project id>/ (the old /newscheck/<id> is gone).
- A new News Check (or another app in `apps/`) in a Builder project of an owner of the site:
  `node server.mjs install-app <handle>/<project> <app>`, with the server's settings. The switch alone is in the
  project's Settings, for owners of the site.
- A Builder project's code from Claude Code (Dec 22, 2026), with the server's settings (`cd ~/casbs-agents && set -a && . ~/.casbs-agents.env && set +a`):
  `node server.mjs code-repo <handle>/<project>`, `put-code`, `make-download` (`lib/builder/CLAUDE.md`, "Code that runs elsewhere, and changing code from outside").
- A Builder project's page on the web (Dec 24, 2026): `CASBS_AGENTS_SITES_FILE=$HOME/.ola/sites.env` in `~/.casbs-agents.env`, the file Ola's front desk
  publishes to sites.ola.cx with; the Workshop reads it and never changes it. `node server.mjs publish-page <handle>/<project> <page or folder>`
  publishes one from here (`lib/builder/CLAUDE.md`, "A page on the web"). If Ola's key is replaced, nothing has to change here.
- Sockets of computers with the switch on are in `<data>/boxes/<project id>/` (not backed up; made again at start).
  A computer with the switch on is `workshop-<16 hex>-net` beside its disk `workshop-<16 hex>`.
- `check/box.mjs` on the Studio: `CASBS_AGENTS_BOX_PREFIX=boxcheck- node --no-warnings check/box.mjs` (its own names,
  removed at the end). Dec 18: every attempt refused, 46 addresses through the proxy and 3 directly.
