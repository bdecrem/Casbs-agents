// News Check's data, in the project's own file on the Workshop (its project.db, in the nightly backup), reached
// through the door (door.mjs): nothing is kept in the computer itself, so an update or a computer made again loses
// nothing. The tables are the ones News Check had when it was part of the Workshop (project migration 22, nc_*), under
// the names the door allows (app_*); ops/move-newscheck.mjs renamed them in place for a project made before.
//   app_claims         every claim checked (a "story"): the AI's rating, summary and sources, and the owner's rating beside it
//   app_claims_fts     the claims' words, to find a repeat in other words
//   app_reviews        what editors and readers said about a story
//   app_rating_changes every change of the rating, never changed itself
//   app_briefs(_fts)   Known knowledge: a brief per news story
//   app_keys           the Chrome extension's key: its SHA-256 and last four characters only
//   app_daily          the morning briefs, on or off, and who they are metered to
//   app_trend          a morning's run: the day's stories and how far it has come (so a restart carries on)
//   app_release        the Chrome extension's download (release.mjs puts it there)
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { sql, one, batch } from './door.mjs'
import { SCHEMA, ADDED } from './schema.mjs'

export const VERDICTS = ['contradicted', 'unconfirmed', 'missing_context', 'supported']
// the words people see; "fake" and "false" never appear
export const LABELS = { contradicted: 'Contradicted', unconfirmed: 'Unconfirmed', missing_context: 'Missing context', supported: 'Supported' }
export const BRIEF_DAYS = 14

// "now": the machine's clock, or in a check the time in WORKSHOP_CLOCK_FILE
export function nowMs() {
  const f = process.env.WORKSHOP_CLOCK_FILE
  if (!f) return Date.now()
  const t = Date.parse(fs.readFileSync(f, 'utf8').trim())
  return Number.isNaN(t) ? Date.now() : t
}
export const nowIso = () => new Date(nowMs()).toISOString()

export async function setUp() {
  await batch(SCHEMA.map(s => [s]))
  for (const [table, column, type] of ADDED) {
    const { sql: made } = await one('SELECT sql FROM sqlite_master WHERE name = ?', table)
    if (!new RegExp(`\\b${column}\\b`).test(made)) await sql(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
  }
}

export const norm = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const STOP = new Set('the a an and or of to in on at for by with from as is are was were be been has have had this that these those it its said says will would than then there their they them he she his her who what when where which about after before over into new not but just more most very can could did does how why our your you we all one two out up'.split(' '))
export const words = s => [...new Set(norm(s).split(' ').filter(w => w.length > 2 && !STOP.has(w)))]
const match = ws => ws.map(w => `"${w}"`).join(' OR ')

const row = r => r && { ...r, sources: JSON.parse(r.sources || '[]'), post: JSON.parse(r.post || '{}') }
// the rating in force: the project owner's when there is one, else the AI's
export const ratingOf = c => c.human_verdict || c.verdict || null
export const summaryOf = c => c.human_verdict ? c.human_summary : c.summary

/** What the extension gets (the contract of Calm Filter's check server): a person's rating stands over the AI's. */
export function record(c) {
  if (!c) return null
  const human = !!c.human_verdict
  return {
    id: c.uid, status: human ? 'done' : c.status, claim: c.claim,
    verdict: ratingOf(c), summary: summaryOf(c) ?? null,
    sources: c.sources, checked_at: (human ? c.human_at : c.checked_at) || null,
  }
}

export const claim = async id => row(await one('SELECT * FROM app_claims WHERE id = ?', Number(id)))
export const claimByUid = async uid => row(await one('SELECT * FROM app_claims WHERE uid = ?', String(uid)))
export const unfinished = async () => (await sql("SELECT id, meter_user FROM app_claims WHERE status = 'checking' ORDER BY id"))

/** The newest claim with the same words (not a failed one), or null. */
export const exact = async text => row(await one("SELECT * FROM app_claims WHERE norm = ? AND status != 'failed' ORDER BY id DESC LIMIT 1", norm(text)))

/** Up to five stored claims that share words with this one, best first. */
export async function candidates(text) {
  const ws = words(text)
  if (!ws.length) return []
  return (await sql(`SELECT c.* FROM app_claims_fts f JOIN app_claims c ON c.id = f.rowid
    WHERE app_claims_fts MATCH ? AND c.status != 'failed' ORDER BY bm25(app_claims_fts) LIMIT 5`, match(ws))).map(row)
}

export async function addClaim({ claim: text, post = {}, cameFrom, addedBy = null, briefId = null, meterUser }) {
  const uid = randomUUID()
  await batch([
    [`INSERT INTO app_claims (uid, claim, norm, status, post, came_from, added_by, brief_id, meter_user, created_at)
      VALUES (?,?,?, 'checking', ?,?,?,?,?,?)`, uid, text, norm(text), JSON.stringify(post || {}), cameFrom, addedBy, briefId, meterUser, nowIso()],
    ['INSERT INTO app_claims_fts (rowid, claim) SELECT id, claim FROM app_claims WHERE uid = ?', uid],
  ])
  return (await one('SELECT id FROM app_claims WHERE uid = ?', uid)).id
}

export const finish = (id, { verdict, summary, sources, seconds, briefId }) =>
  sql(`UPDATE app_claims SET status = 'done', verdict = ?, summary = ?, sources = ?, checked_at = ?, seconds = ?, error = NULL,
    brief_id = coalesce(?, brief_id) WHERE id = ?`, verdict, summary, JSON.stringify(sources || []), nowIso(), seconds ?? null, briefId ?? null, id)
/** A first check that failed marks the claim failed; a failed check again leaves the old answer standing. */
export async function fail(id, error, seconds) {
  const c = await claim(id)
  if (c?.status === 'checking') await sql("UPDATE app_claims SET status = 'failed', error = ?, seconds = ? WHERE id = ?", error, seconds ?? null, id)
  else await sql('UPDATE app_claims SET error = ? WHERE id = ?', error, id)
}
/** A failed claim asked again is checked again. */
export const retry = async (id, meterUser) => (await sql("UPDATE app_claims SET status = 'checking', error = NULL, meter_user = ? WHERE id = ? AND status = 'failed'", meterUser, id)).changes > 0

// ---- the Stories page
/** Newest first; q searches the claim's words; rating is a verdict, or "checking". Returns { rows, total }. */
export async function listClaims({ q = '', rating = '', limit = 50, offset = 0 } = {}) {
  const where = ["(c.status != 'failed' OR c.human_verdict IS NOT NULL)"], args = []
  if (rating === 'checking') where.push("c.status = 'checking' AND c.human_verdict IS NULL")
  else if (VERDICTS.includes(rating)) { where.push('coalesce(c.human_verdict, c.verdict) = ?'); args.push(rating) }
  for (const w of norm(q).split(' ').filter(Boolean).slice(0, 8)) { where.push('c.norm LIKE ?'); args.push(`%${w}%`) }
  const w = where.join(' AND ')
  const [[{ n: total }], rows] = await batch([
    [`SELECT count(*) AS n FROM app_claims c WHERE ${w}`, ...args],
    [`SELECT c.*, (SELECT count(*) FROM app_reviews r WHERE r.claim_id = c.id) AS reviews FROM app_claims c WHERE ${w} ORDER BY c.id DESC LIMIT ? OFFSET ?`, ...args, limit, offset],
  ])
  return { rows: rows.map(row), total }
}
export const counts = async () => Object.fromEntries((await sql('SELECT coalesce(human_verdict, verdict, status) AS v, count(*) AS n FROM app_claims GROUP BY 1')).map(r => [r.v, r.n]))

export const reviews = id => sql('SELECT * FROM app_reviews WHERE claim_id = ? ORDER BY at, id', Number(id))
export const addReview = (id, { kind = 'person', by = null, verdict = null, note = null, link = null }) =>
  sql('INSERT INTO app_reviews (claim_id, by_kind, by_name, verdict, note, link, at) VALUES (?,?,?,?,?,?,?)', Number(id), kind, by, verdict, note, link, nowIso())
export const ratingChanges = id => sql('SELECT * FROM app_rating_changes WHERE claim_id = ? ORDER BY id DESC', Number(id))
/** The owner's rating: it stands over the AI's, and a check again no longer changes what is shown and returned. */
export async function setRating(id, { verdict, reason, by }) {
  const c = await claim(id), at = nowIso()
  await batch([
    ['UPDATE app_claims SET human_verdict = ?, human_summary = ?, human_by = ?, human_at = ? WHERE id = ?', verdict, reason, by, at, c.id],
    ['INSERT INTO app_rating_changes (claim_id, by_name, from_verdict, to_verdict, reason, at) VALUES (?,?,?,?,?,?)', c.id, by, ratingOf(c), verdict, reason, at],
  ])
}

// ---- Known knowledge: briefs per topic
const briefRow = r => r && { ...r, names: JSON.parse(r.names), established: JSON.parse(r.established), unknown: JSON.parse(r.unknown), misleading: JSON.parse(r.misleading) }
const since = () => new Date(nowMs() - BRIEF_DAYS * 864e5).toISOString()
export const briefs = async () => (await sql('SELECT * FROM app_briefs ORDER BY updated_at DESC, id DESC')).map(briefRow)
export const brief = async id => briefRow(await one('SELECT * FROM app_briefs WHERE id = ?', Number(id)))
/** The briefs in use (changed in the last two weeks), for the morning run to say which a trending story refreshes. */
export const currentBriefs = async () => (await sql('SELECT * FROM app_briefs WHERE updated_at > ? ORDER BY updated_at DESC', since())).map(briefRow)

/** A new brief, or a refresh of one (same id). Returns its id. by: the person who corrected it (null for the AI's). */
export async function saveBrief(b, by = null) {
  const at = nowIso()
  const vals = [b.topic, b.story ?? null, JSON.stringify(b.names), JSON.stringify(b.established), JSON.stringify(b.unknown), JSON.stringify(b.misleading)]
  let id = b.id && (await one('SELECT id FROM app_briefs WHERE id = ?', Number(b.id)))?.id
  if (id) await sql('UPDATE app_briefs SET topic = ?, story = ?, names = ?, established = ?, unknown = ?, misleading = ?, trended_on = coalesce(?, trended_on), updated_at = CASE WHEN ? THEN updated_at ELSE ? END, edited_by = ?, edited_at = ? WHERE id = ?', ...vals, b.trended_on ?? null, by ? 1 : 0, at, by, by ? at : null, id)
  else id = (await sql('INSERT INTO app_briefs (topic, story, names, established, unknown, misleading, made_by, trended_on, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)', ...vals, b.made_by, b.trended_on ?? null, at, at)).lastId
  await batch([
    ['DELETE FROM app_briefs_fts WHERE rowid = ?', id],
    ['INSERT INTO app_briefs_fts (rowid, topic, names, facts) VALUES (?,?,?,?)', id, b.topic, b.names.join(' · '), [b.story, ...b.established.map(f => f.fact), ...b.misleading.map(m => m.version)].filter(Boolean).join(' ')],
  ])
  return id
}
/** Briefs not changed for two weeks are dropped. */
export async function pruneBriefs() {
  const old = await sql('SELECT id FROM app_briefs WHERE updated_at < ?', since())
  if (old.length) await batch(old.flatMap(({ id }) => [['DELETE FROM app_briefs WHERE id = ?', id], ['DELETE FROM app_briefs_fts WHERE rowid = ?', id]]))
  return old.length
}
/**
 * The brief a claim is about, or null: found by its words in the briefs' names, topic and facts, then kept only when
 * one of the brief's names is in the claim or two of the claim's words are in its names and topic.
 */
export async function briefFor(text) {
  const ws = words(text)
  if (!ws.length) return null
  const rows = (await sql(`SELECT b.* FROM app_briefs_fts f JOIN app_briefs b ON b.id = f.rowid
    WHERE app_briefs_fts MATCH ? AND b.updated_at > ? ORDER BY bm25(app_briefs_fts, 4.0, 3.0, 1.0) LIMIT 3`, match(ws), since())).map(briefRow)
  const c = ` ${norm(text)} `
  for (const r of rows) {
    const names = [r.topic, ...r.names].map(norm).filter(n => n.length > 2)
    if (names.some(n => c.includes(` ${n} `))) return r
    const nameWords = new Set(words(names.join(' ')))
    if (ws.filter(w => nameWords.has(w)).length >= 2) return r
  }
  return null
}

// ---- the extension's download
/** { version, file, at } of the download, or null. */
export const release = () => one('SELECT version, file, at FROM app_release WHERE id = 1')
export const releaseZip = async () => Buffer.from((await one('SELECT zip_base64 FROM app_release WHERE id = 1'))?.zip_base64 || '', 'base64')
export const setRelease = ({ version, file, zip }) => sql(`INSERT INTO app_release (id, version, file, zip_base64, at) VALUES (1,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET version = excluded.version, file = excluded.file, zip_base64 = excluded.zip_base64, at = excluded.at`, version, file, zip, nowIso())
