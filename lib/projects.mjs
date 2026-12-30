// Researcher projects as the suite sees them: the project's row, its members, its settings, owners, and the usage
// ledger. A project's own data lives in its own file (lib/research/store.mjs). Every read is filtered by the person
// asking: a project someone is not a member of does not exist for them (the server answers 404).
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { db, tx, now } from './db.mjs'
import { OWNERS, PROJECTS_DIR, APPROVAL_TOKENS, SITES_ORIGIN } from './config.mjs'
import { slugFrom, SLUG_RE } from './names.mjs'
import { destroy as destroyBox } from './builder/box.mjs'

const publicId = () => crypto.randomBytes(9).toString('base64url')
export const cleanName = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 100)

// ---- owners: from CASBS_AGENTS_OWNERS
export const isOwner = user => !!user && OWNERS.has(user.email)

// ---- the types of project (Bart, 2026-12-16; the Reviewer, Luke, the same day), picked when a project is started. `ready`: its agent is built. Until
// then a project of that type has its name, its members and its settings, and its page says so.
export const TYPES = {
  researcher: { label: 'Researcher', what: 'Collects and reads sources, and answers with quotes and page numbers.', ready: true },
  // Luke, 2026-12-16: the Reviewer reviews one paper; checking its citations is its first part (lib/reviewer/). No agent:
  // its page has the steps as buttons, and only the addresses in REVIEWER_PATHS (lib/access.mjs) answer.
  reviewer: { label: 'Reviewer', what: 'Reviews a paper: checks whether the works it cites say what it says they do, and writes a review of it.', ready: true, agent: false },
  factchecker: { label: 'Fact Checker', what: 'Checks names, dates, numbers and quotes in your draft against sources.', ready: false },
  reporter: { label: 'Reporter', what: 'Makes an email newsletter with you, from stories it finds.', ready: true },
  // Luke, 2026-12-17: "Can the new project tab list all the components as projects for super users? This would help
  // ensure modular architecture and aid human in the loop debugging and software testing". The parts the assistants
  // are built from, each a project of its own whose assistant has that part's tools and the Library's, nothing else
  // (lib/parts.mjs). For the site's owners only (part: true): to anyone else such a project is not listed, cannot be
  // started and answers 404, as one that does not exist (seesParts). The sealed computer joins them once it exists.
  fideaux: { label: 'Fideaux', what: 'Finds the papers for a sheet of studies, searches for stories, and fetches a list of addresses.', ready: true, part: true },
  coding: { label: 'Document coding', what: 'Answers the same questions for every document or row of a sheet, one call to Claude each.', ready: true, part: true },
  validation: { label: 'Validation', what: 'Compares a coding set with codes people made, point by point.', ready: true, part: true },
  // Bart, Dec 18: "we should have a designer skill that's available in all types of projects ... have it sit there as
  // a peer to them" (lib/designer/)
  designer: { label: 'Designer', what: 'Shows the email templates and changes the one you pick, as you ask.', ready: true, part: true },
  // Bart, Dec 17 ("approved"): Builder writes and runs code in a sealed computer of the project's own (lib/builder/,
  // docs/BUILDER.md). For everyone since Dec 24, 2026 (Bart: "we need to upgrade the workshop to support this for everyone");
  // its network switch stays with the site's owners (lib/builder/network.mjs).
  builder: { label: 'Builder', what: 'Writes and runs code for your project in a sealed computer of its own.', ready: true },
}
// the types only the site's owners see, start and open: the parts
export const ownersOnly = type => !!TYPES[type]?.part
// the types a person may start: an owner every one, anyone else all but the owners-only ones
// what New project offers (and /api/me lists): never a one-off, and the owners-only types to owners only
export const typesFor = user => Object.fromEntries(Object.entries(TYPES).filter(([k, t]) => !t.oneOff && (!ownersOnly(k) || isOwner(user))))
// whether this person may see the parts: the site's owners only
export const seesParts = userId => isOwner(db.prepare('SELECT email FROM users WHERE id = ?').get(userId))
const visible = (rows, userId) => rows.some(p => ownersOnly(p.type)) && !seesParts(userId) ? rows.filter(p => !ownersOnly(p.type)) : rows

// ---- the five steps and the Claude models an owner may pick
export const STEPS = [
  { key: 'conversation', label: 'The conversation with you' },
  { key: 'sources', label: 'Finding sources' },
  { key: 'reading', label: 'Reading each source' },
  { key: 'analysis', label: 'Analysis' },
  { key: 'artifacts', label: 'Charts and pages' },
]
export const ENGINES = { claude: 'Claude', inkling: 'Inkling 2 Mini' }
export const MODELS = {
  // weakest to strongest, the order of the menus (Luke, 2026-12-16)
  'claude-haiku-5-5': 'Claude Haiku 5.5',
  'claude-sonnet-5-6': 'Claude Sonnet 5.6',
  'claude-opus-5-6': 'Claude Opus 5.6',
  'claude-fable-5-2': 'Claude Fable 5.2',
}
// what a new project starts on (the column's own default in db.mjs is an older model and is never relied on)
export const DEFAULT_MODEL = 'claude-opus-5-6'
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
export const EFFORT_LABELS = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Maximum' }

// ---- projects. A project's address is /<owner's handle>/<slug>; `path` is that, joined in every read.
const P = `SELECT p.*, o.handle AS owner_handle, o.name AS owner_name, '/' || o.handle || '/' || p.slug AS path FROM projects p JOIN users o ON o.id = p.owner_id`
// a slug is taken for this owner when one of their projects has it now or had it before (except the project itself)
function slugTaken(ownerId, slug, exceptProjectId = null) {
  return !!db.prepare(`SELECT 1 FROM projects WHERE owner_id = ? AND slug = ? AND id IS NOT ?
    UNION SELECT 1 FROM former_names WHERE kind = 'slug' AND user_id = ? AND name = ? AND project_id IS NOT ?`).get(ownerId, slug, exceptProjectId, ownerId, slug, exceptProjectId)
}
export function createProject(userId, name, type = 'researcher') {
  if (!Object.hasOwn(TYPES, type)) throw new Error(`no such type of project: ${type}`)
  if (TYPES[type].part && !seesParts(userId)) throw new Error(`no such type of project: ${type}`)
  return tx(() => {
    const pid = publicId(), t = now()
    const slug = slugFrom(name, x => slugTaken(userId, x))
    const r = db.prepare('INSERT INTO projects (public_id, name, slug, type, owner_id, claude_model, created_at) VALUES (?,?,?,?,?,?,?)').run(pid, name, slug, type, userId, DEFAULT_MODEL, t)
    db.prepare("INSERT INTO project_members (project_id, user_id, role, added_at) VALUES (?,?,'owner',?)").run(Number(r.lastInsertRowid), userId, t)
    return projectById(Number(r.lastInsertRowid))
  })
}
export function projectsOf(userId) {
  return visible(db.prepare(`SELECT p.public_id, p.name, p.type, p.path, p.owner_handle, m.role, p.created_at, p.owner_name,
      (SELECT count(*) FROM project_members x WHERE x.project_id = p.id) AS members
    FROM project_members m JOIN (${P}) p ON p.id = m.project_id WHERE m.user_id = ? ORDER BY p.created_at DESC`).all(userId), userId)
}
// the projects of the person with this handle that the viewer is a member of
export function visibleProjectsOf(ownerId, viewerId) {
  return visible(db.prepare(`SELECT p.public_id, p.name, p.type, p.path, p.owner_handle, m.role, p.created_at, p.owner_name,
      (SELECT count(*) FROM project_members x WHERE x.project_id = p.id) AS members
    FROM project_members m JOIN (${P}) p ON p.id = m.project_id WHERE m.user_id = ? AND p.owner_id = ? ORDER BY p.created_at DESC`).all(viewerId, ownerId), viewerId)
}

// The project at /<handle>/<slug> as seen by a member. Returns { project } at its address, { redirect } when the handle
// or the slug is a former one (to the project's current address), or null when there is no such project or the viewer
// is not a member: the two answer the same, so an address says nothing about projects one may not see.
export function resolveProject(viewerId, handle, slug) {
  if (typeof handle !== 'string' || typeof slug !== 'string' || handle.length > 30 || slug.length > 60) return null
  let owner = db.prepare('SELECT id FROM users WHERE handle = ?').get(handle), moved = false
  if (!owner) { owner = db.prepare("SELECT user_id AS id FROM former_names WHERE kind = 'handle' AND name = ?").get(handle); moved = true }
  if (!owner) return null
  let row = db.prepare('SELECT id FROM projects WHERE owner_id = ? AND slug = ?').get(owner.id, slug)
  if (!row) { row = db.prepare("SELECT project_id AS id FROM former_names WHERE kind = 'slug' AND user_id = ? AND name = ?").get(owner.id, slug); moved = moved || !!row }
  if (!row) return null
  const p = db.prepare(`SELECT p.*, m.role FROM (${P}) p JOIN project_members m ON m.project_id = p.id AND m.user_id = ? WHERE p.id = ?`).get(viewerId, row.id)
  if (!p || (ownersOnly(p.type) && !seesParts(viewerId))) return null
  return moved ? { redirect: p.path } : { project: p }
}
// one project as seen by a member, by its internal id, or null (the old /p/<id> addresses)
export function projectFor(userId, pid) {
  if (typeof pid !== 'string' || pid.length > 40) return null
  const p = db.prepare(`SELECT p.*, m.role FROM (${P}) p JOIN project_members m ON m.project_id = p.id AND m.user_id = ?
    WHERE p.public_id = ?`).get(userId, pid)
  return p && !(ownersOnly(p.type) && !seesParts(userId)) ? p : null
}
export const projectById = id => db.prepare(`${P} WHERE p.id = ?`).get(id)
export const projectByPid = pid => db.prepare(`${P} WHERE p.public_id = ?`).get(String(pid))
/** The website a Builder project runs (its network switch is on, lib/builder/network.mjs): { path, app }, or null. The
 * path has the site's name; the one with the project's public id leads there too (lib/builder/forward.mjs). */
export function websiteOf(p) {
  const r = p.type === 'builder' ? db.prepare('SELECT n.app, n.name FROM box_network n JOIN projects x ON x.id = n.project_id WHERE x.public_id = ?').get(p.public_id) : null
  return r ? { path: `/site/${r.name || p.public_id}`, app: r.app } : null
}
/** Where "Website" beside a Builder project leads: the site its computer runs, else its page on the web (lib/builder/publish.mjs). */
export function siteLinkOf(p) {
  if (p.type !== 'builder') return null
  const r = websiteOf(p)
  if (r) return r.path
  const w = db.prepare('SELECT w.name FROM web_pages w JOIN projects x ON x.id = w.project_id WHERE x.public_id = ?').get(p.public_id)
  return w ? `${SITES_ORIGIN}/${w.name}/` : null
}
export function membersOf(projectId) {
  return db.prepare(`SELECT u.id, u.name, u.email, m.role FROM project_members m JOIN users u ON u.id = m.user_id
    WHERE m.project_id = ? ORDER BY m.role = 'owner' DESC, u.name COLLATE NOCASE`).all(projectId)
}
// Someone joins by an invitation (lib/invitations.mjs). A newsletter that was emailed to someone who goes is emailed to
// the owner from then on, on the owner's allowance.
// A note for the developers that the person took in this project (lib/notes.mjs) stays, with their name; its copy of a
// conversation stays in the project's file, and only they could open it, so after this nobody can.
export function removeMember(project, userId) {
  return tx(() => {
    if (!db.prepare("DELETE FROM project_members WHERE project_id = ? AND user_id = ? AND role IN ('member', 'editor')").run(project.id, userId).changes) return false
    editionsGoTo(project.id, userId, project.owner_id)
    return true
  })
}
// who gets a newsletter's editions by email and pays for them (lib/reporter/schedule.mjs). True when it was `from`.
function editionsGoTo(projectId, from, to) {
  if (!db.prepare('UPDATE schedules SET user_id = ? WHERE project_id = ? AND user_id = ?').run(to, projectId, from).changes) return false
  db.prepare('DELETE FROM edition_copies WHERE project_id = ? AND user_id = ?').run(projectId, to)
  return true
}
/** Whether this person, once a member, can open such a project: the parts are for the site's owners. */
export const canOpen = (project, user) => !ownersOnly(project.type) || isOwner(user)
/** The members who can become the owner. */
export const heirsOf = project => membersOf(project.id).filter(m => m.role !== 'owner' && canOpen(project, m))
// Transfer ownership (Bart, Dec 23: "transfer ownership and then checkbox ... stay a member"). The address moves under the
// new owner's name and the one before keeps leading there. A newsletter emailed to the old owner goes to the new one; the
// old owner, when they stay, keeps getting a copy. Returns the project as it is now and whether that happened, or null.
export function transfer(project, toUserId, stay) {
  if (!heirsOf(project).some(m => m.id === toUserId)) return null
  return tx(() => {
    const from = project.owner_id
    const slug = slugFrom(project.slug, x => slugTaken(toUserId, x, project.id))
    db.prepare("DELETE FROM former_names WHERE kind = 'slug' AND project_id = ? AND ((user_id = ? AND name = ?) OR (user_id = ? AND name = ?))").run(project.id, toUserId, slug, from, project.slug)
    db.prepare("INSERT INTO former_names (kind, user_id, project_id, name, created_at) VALUES ('slug', ?, ?, ?, ?)").run(from, project.id, project.slug, now())
    db.prepare('UPDATE projects SET owner_id = ?, slug = ? WHERE id = ?').run(toUserId, slug, project.id)
    db.prepare("UPDATE project_members SET role = 'owner' WHERE project_id = ? AND user_id = ?").run(project.id, toUserId)
    const editions = editionsGoTo(project.id, from, toUserId)
    if (!stay) db.prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?').run(project.id, from)
    else {
      db.prepare("UPDATE project_members SET role = 'member' WHERE project_id = ? AND user_id = ?").run(project.id, from)
      if (editions) db.prepare('INSERT INTO edition_copies (project_id, user_id) VALUES (?,?)').run(project.id, from)
    }
    return { project: projectById(project.id), editions }
  })
}
// The roles below the owner (Bart, Dec 18: "Add an editor role, so people other than the owner can contribute to the
// repository of checked stories"). A role of the project, kept for every type; what an editor may do beyond a member is
// up to the code that reads it: today a Builder project's own server, which gets the role with each request through
// lib/builder/forward.mjs (News Check: editors add stories and reviews). Settings shows the three roles in every project
// (Bart, Dec 23: "three levels of participation: owner, member, and editor"); in the project itself a member and an
// editor can do the same.
export const ROLES = { member: 'Member', editor: 'Editor' }
export function setRole(project, userId, role) {
  if (!Object.hasOwn(ROLES, role)) return false
  return db.prepare("UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ? AND role IN ('member', 'editor')").run(role, project.id, userId).changes > 0
}
export const roleOf = (projectId, userId) => db.prepare('SELECT role FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId)?.role || null
export const renameProject = (id, name) => db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(name, id)
// '' when the slug is fine for this project, else a message
export function slugProblem(project, slug) {
  if (!slug) return 'Give the project an address.'
  if (!SLUG_RE.test(slug)) return 'Use lower-case letters, digits and hyphens only, at most 60, starting and ending with a letter or digit.'
  if (slugTaken(project.owner_id, slug, project.id)) return 'Another of your projects has or had that address. Choose another.'
  return ''
}
export function setSlug(project, slug) {
  tx(() => {
    const old = db.prepare('SELECT slug FROM projects WHERE id = ?').get(project.id).slug
    if (old === slug) return
    db.prepare("DELETE FROM former_names WHERE kind = 'slug' AND project_id = ? AND name = ?").run(project.id, slug)
    db.prepare("INSERT INTO former_names (kind, user_id, project_id, name, created_at) VALUES ('slug', ?, ?, ?, ?)").run(project.owner_id, project.id, old, now())
    db.prepare('UPDATE projects SET slug = ? WHERE id = ?').run(slug, project.id)
  })
}

// Which steps can be switched to Inkling 2 Mini. The conversation and finding sources stay on Claude (the
// conversation is the Opus loop Bart chose; finding sources uses Claude's own web search): a form cannot change them.
export const CHOOSABLE = ['reading', 'analysis', 'artifacts']
export function setSteps(projectId, form) {
  const v = CHOOSABLE.map(k => form[`step_${k}`])
  if (!v.every(e => e in ENGINES)) return false
  db.prepare(`UPDATE projects SET step_conversation = 'claude', step_sources = 'claude', step_reading = ?, step_analysis = ?, step_artifacts = ? WHERE id = ?`)
    .run(...v, projectId)
  return true
}
export function setClaude(projectId, model, effort, byUserId) {
  if (!(model in MODELS) || !EFFORTS.includes(effort)) return false
  db.prepare('UPDATE projects SET claude_model = ?, claude_effort = ?, claude_set_by = ?, claude_set_at = ? WHERE id = ?').run(model, effort, byUserId, now(), projectId)
  return true
}
export const projectDir = pid => {
  if (!/^[\w-]{6,40}$/.test(pid)) throw new Error('bad project id')
  return path.join(PROJECTS_DIR, pid)
}
// the project's row and its folder (its database and everything in it)
export function deleteProject(project) {
  db.prepare('DELETE FROM projects WHERE id = ?').run(project.id)
  fs.rmSync(projectDir(project.public_id), { recursive: true, force: true })
  // a Builder project's computer and its disk go too (in the background; it waits for a command still running)
  if (project.type === 'builder') destroyBox(project.public_id).catch(e => console.error('box: could not remove', project.public_id, e?.message || e))
}
// for an account being deleted: the projects it owns that have other members (they block the deletion)
export function ownedProjectsWithOthers(userId) {
  return db.prepare(`SELECT p.public_id, p.name, p.path FROM (${P}) p WHERE p.owner_id = ?
    AND (SELECT count(*) FROM project_members m WHERE m.project_id = p.id) > 1 ORDER BY p.name`).all(userId)
}
export function deleteOwnedProjects(userId) {
  for (const p of db.prepare('SELECT * FROM projects WHERE owner_id = ?').all(userId)) deleteProject(p)
}

// ---- the usage ledger
const MONTH = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' })
export const monthKey = (d = new Date()) => MONTH.format(d).slice(0, 7)
export function recordUsage({ userId, projectId, step, model, usage }) {
  const u = usage || {}
  db.prepare(`INSERT INTO usage (user_id, project_id, step, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, month, at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(userId, projectId, step, model, u.input_tokens || 0, u.output_tokens || 0,
    u.cache_creation_input_tokens || 0, u.cache_read_input_tokens || 0, monthKey(), now())
}
// Claude tokens only: Inkling's calls are in the ledger as their own model and count against no allowance
const TOTAL = "coalesce(sum(CASE WHEN model LIKE 'claude%' THEN input_tokens + output_tokens + cache_write_tokens + cache_read_tokens ELSE 0 END), 0)"
export const usedThisMonth = userId => db.prepare(`SELECT ${TOTAL} AS n FROM usage WHERE user_id = ? AND month = ?`).get(userId, monthKey()).n
export const projectUsedThisMonth = projectId => db.prepare(`SELECT ${TOTAL} AS n FROM usage WHERE project_id = ? AND month = ?`).get(projectId, monthKey()).n
// null when the person may still use Claude this month, or a message saying why not
export function overLimit(user) {
  const fresh = db.prepare('SELECT claude_limit FROM users WHERE id = ?').get(user.id)
  if (usedThisMonth(user.id) < fresh.claude_limit) return null
  return 'You have used your Claude allowance for this month. It starts again on the 1st. An owner can raise it: ask Bart Decrem or Luke Miratrix.'
}
export function usersWithUse() {
  return db.prepare(`SELECT u.id, u.name, u.email, u.claude_limit,
      (SELECT ${TOTAL} FROM usage x WHERE x.user_id = u.id AND x.month = ?) AS used
    FROM users u ORDER BY used DESC, u.name COLLATE NOCASE`).all(monthKey())
}
export function setLimit(userId, limit) {
  return db.prepare('UPDATE users SET claude_limit = ? WHERE id = ?').run(limit, userId).changes > 0
}
export function allProjects() {
  return db.prepare(`SELECT p.*, s.name AS set_by_name,
      (SELECT ${TOTAL} FROM usage x WHERE x.project_id = p.id AND x.month = ?) AS used
    FROM (${P}) p LEFT JOIN users s ON s.id = p.claude_set_by ORDER BY p.created_at DESC`).all(monthKey())
}

// ---- jobs waiting for an owner (the jobs themselves: lib/jobs.mjs)
export const APPROVAL_SIZE = APPROVAL_TOKENS
export function jobs(status) {
  return db.prepare(`SELECT j.*, p.name AS project_name, u.name AS user_name, d.name AS decided_by_name FROM jobs j
    LEFT JOIN projects p ON p.id = j.project_id LEFT JOIN users u ON u.id = j.user_id LEFT JOIN users d ON d.id = j.decided_by
    WHERE ${status === 'waiting' ? "j.status = 'waiting'" : 'j.decided_at IS NOT NULL'} ORDER BY j.created_at DESC LIMIT 100`).all()
}
export function decideJob(jobId, approve, byUserId) {
  return db.prepare("UPDATE jobs SET status = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'waiting'")
    .run(approve ? 'queued' : 'declined', byUserId, now(), jobId).changes > 0
}
