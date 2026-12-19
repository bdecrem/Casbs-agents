// One time, on the server, after a backup (ops/README.md, "News Check moves into a Builder project"): every project
// made as News Check when it was part of the Workshop (type newscheck, Dec 18) becomes a Builder project with News
// Check installed (apps/newscheck) and its network switch on, its data kept. Safe to run twice: a project already moved
// is no longer of type newscheck, and every step looks before it acts. Prints what it did, never a key or an email.
//
//   cd ~/casbs-agents && set -a && . ~/.casbs-agents.env && set +a && /opt/homebrew/bin/node --no-warnings ops/move-newscheck.mjs
//
// For each such project:
//   1. its owner must be an owner of the site (Builder, and its network switch, are theirs only); else it is left as it is
//   2. in the project's own file, the News Check tables get the names the door allows: nc_claims -> app_claims (and
//      _fts, reviews, rating_changes, briefs, briefs_fts), with the claim a check is for (meter_user) added, and the
//      key and morning-briefs settings copied in from the site's database (app_keys, app_daily). The extension's key
//      stays the same key: only its hash is moved.
//   3. the morning-briefs runs still queued in the site's jobs are cancelled (the project's server runs them now)
//   4. its members become editors (they could add stories and reviews before); its owner stays owner
//   5. it becomes a Builder project with the network on and the app newscheck; the server, once restarted, copies the
//      app into its computer and starts it. Its address in the Workshop and its id stay the same.
import { db, now, migrate } from '../lib/db.mjs'
import { storeFor } from '../lib/research/store.mjs'
import { isOwner } from '../lib/projects.mjs'
import { userById } from '../lib/auth.mjs'
import { SCHEMA } from '../apps/newscheck/schema.mjs'

const RENAMES = [['nc_claims', 'app_claims'], ['nc_claims_fts', 'app_claims_fts'], ['nc_reviews', 'app_reviews'],
  ['nc_rating_changes', 'app_rating_changes'], ['nc_briefs', 'app_briefs'], ['nc_briefs_fts', 'app_briefs_fts']]
const has = (d, name) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(name)

migrate()                 // the site's database up to date first (17: the editor role and box_network)
const list = db.prepare("SELECT * FROM projects WHERE type = 'newscheck' ORDER BY id").all()
if (!list.length) { console.log('No News Check project to move.'); process.exit(0) }
let moved = 0
for (const p of list) {
  const owner = userById(p.owner_id)
  if (!owner || !isOwner(owner)) { console.log(`${p.public_id} "${p.name}": left as it is; its owner is not an owner of the site.`); continue }
  const store = storeFor(p.public_id), d = store.db
  const key = db.prepare('SELECT k.*, u.name AS by_name FROM newscheck_keys k JOIN users u ON u.id = k.created_by WHERE k.project_id = ?').get(p.id)
  const daily = db.prepare('SELECT d.*, u.name AS by_name FROM newscheck_daily d JOIN users u ON u.id = d.user_id WHERE d.project_id = ?').get(p.id)

  d.exec('BEGIN IMMEDIATE')
  try {
    if (has(d, 'nc_claims') && !has(d, 'app_claims')) {
      for (const [from, to] of RENAMES) d.exec(`ALTER TABLE ${from} RENAME TO ${to}`)
      d.exec(`DROP TRIGGER IF EXISTS nc_rating_changes_kept;
        CREATE TRIGGER app_rating_changes_kept BEFORE UPDATE ON app_rating_changes BEGIN SELECT RAISE(ABORT, 'rating changes are never changed'); END;
        DROP INDEX IF EXISTS nc_claims_norm; DROP INDEX IF EXISTS nc_claims_created; DROP INDEX IF EXISTS nc_reviews_claim;
        ALTER TABLE app_claims ADD COLUMN meter_user INTEGER`)
    }
    for (const s of SCHEMA) d.exec(s)          // the indexes and the app's own tables, where not there yet
    const meter = key?.created_by ?? p.owner_id
    const n = d.prepare("UPDATE app_claims SET meter_user = ? WHERE meter_user IS NULL AND status = 'checking'").run(meter).changes
    if (key) d.prepare(`INSERT INTO app_keys (id, hash, last4, created_by, created_by_name, created_at, used_at) VALUES (1,?,?,?,?,?,?)
      ON CONFLICT(id) DO NOTHING`).run(key.hash, key.last4, key.created_by, key.by_name, key.created_at, key.used_at)
    if (daily) d.prepare('INSERT INTO app_daily (id, user_id, user_name, set_at, last_day) VALUES (1,?,?,?,?) ON CONFLICT(id) DO NOTHING')
      .run(daily.user_id, daily.by_name, daily.set_at, daily.last_day)
    d.exec('COMMIT')
    const counts = d.prepare('SELECT (SELECT count(*) FROM app_claims) AS claims, (SELECT count(*) FROM app_reviews) AS reviews, (SELECT count(*) FROM app_briefs) AS briefs').get()
    console.log(`${p.public_id} "${p.name}": ${counts.claims} stories, ${counts.reviews} reviews, ${counts.briefs} briefs kept${key ? ', the extension key kept' : ''}${daily ? ', the morning briefs kept on' : ''}${n ? `, ${n} unfinished checks to carry on` : ''}.`)
  } catch (e) { d.exec('ROLLBACK'); console.error(`${p.public_id}: not moved: ${e.message}`); process.exitCode = 1; continue }

  db.exec('BEGIN IMMEDIATE')
  try {
    const jobs = db.prepare("UPDATE jobs SET status = 'cancelled', finished_at = coalesce(finished_at, ?) WHERE project_id = ? AND kind = 'trending' AND status IN ('waiting', 'queued', 'running')").run(now(), p.id).changes
    const eds = db.prepare("UPDATE project_members SET role = 'editor' WHERE project_id = ? AND role = 'member'").run(p.id).changes
    db.prepare("UPDATE projects SET type = 'builder' WHERE id = ?").run(p.id)
    db.prepare(`INSERT INTO box_network (project_id, app, set_by, set_at) VALUES (?, 'newscheck', NULL, ?)
      ON CONFLICT(project_id) DO UPDATE SET app = 'newscheck'`).run(p.id, now())
    db.prepare('DELETE FROM newscheck_keys WHERE project_id = ?').run(p.id)
    db.prepare('DELETE FROM newscheck_daily WHERE project_id = ?').run(p.id)
    db.exec('COMMIT')
    console.log(`${p.public_id} "${p.name}": now a Builder project with News Check, network on${eds ? `, ${eds} members made editors` : ''}${jobs ? `, ${jobs} morning runs cancelled` : ''}.`)
    moved++
  } catch (e) { db.exec('ROLLBACK'); console.error(`${p.public_id}: not moved: ${e.message}`); process.exitCode = 1 }
}
console.log(`${moved} of ${list.length} moved. Restart the server: it installs News Check in each within a minute.`)
