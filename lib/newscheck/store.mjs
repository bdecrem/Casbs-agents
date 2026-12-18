// News Check's data, in the project's own file (lib/research/store.mjs, project migration 22): the claims it checked
// ("stories" on the Stories page), people's reviews of them, every change of a rating, and the briefs of Known
// knowledge. Functions over a project's store; nothing here calls a model or the network. Ported from Calm Filter's
// check server (hilma apps/calm-filter/server/lib/store.mjs), one project per file instead of one shared file.
import { randomUUID } from 'node:crypto'
import { nowIso } from '../clock.mjs'

export const VERDICTS = ['contradicted', 'unconfirmed', 'missing_context', 'supported']
// the words people see; "fake" and "false" never appear
export const LABELS = { contradicted: 'Contradicted', unconfirmed: 'Unconfirmed', missing_context: 'Missing context', supported: 'Supported' }
export const BRIEF_DAYS = 14

export const norm = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const STOP = new Set('the a an and or of to in on at for by with from as is are was were be been has have had this that these those it its said says will would than then there their they them he she his her who what when where which about after before over into new not but just more most very can could did does how why our your you we all one two out up'.split(' '))
export const words = s => [...new Set(norm(s).split(' ').filter(w => w.length > 2 && !STOP.has(w)))]
const match = ws => ws.map(w => `"${w}"`).join(' OR ')

const row = r => r && { ...r, sources: JSON.parse(r.sources || '[]'), post: JSON.parse(r.post || '{}') }
// the rating in force: a project owner's when there is one, else the AI's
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

export const claim = (store, id) => row(store.db.prepare('SELECT * FROM nc_claims WHERE id = ?').get(Number(id)))
export const claimByUid = (store, uid) => row(store.db.prepare('SELECT * FROM nc_claims WHERE uid = ?').get(String(uid)))
export const unfinished = store => store.db.prepare("SELECT id FROM nc_claims WHERE status = 'checking' ORDER BY id").all().map(r => r.id)

/** The newest claim with the same words (not a failed one), or null. */
export const exact = (store, text) => row(store.db.prepare("SELECT * FROM nc_claims WHERE norm = ? AND status != 'failed' ORDER BY id DESC LIMIT 1").get(norm(text)))

/** Up to five stored claims that share words with this one, best first. */
export function candidates(store, text) {
  const ws = words(text)
  if (!ws.length) return []
  return store.db.prepare(`SELECT c.* FROM nc_claims_fts f JOIN nc_claims c ON c.id = f.rowid
    WHERE nc_claims_fts MATCH ? AND c.status != 'failed' ORDER BY bm25(nc_claims_fts) LIMIT 5`).all(match(ws)).map(row)
}

export function addClaim(store, { claim: text, post = {}, cameFrom, addedBy = null, conversationId = null, briefId = null }) {
  return store.tx(() => {
    const r = store.db.prepare(`INSERT INTO nc_claims (uid, claim, norm, status, post, came_from, added_by, conversation_id, brief_id, created_at)
      VALUES (?,?,?, 'checking', ?,?,?,?,?,?)`).run(randomUUID(), text, norm(text), JSON.stringify(post || {}), cameFrom, addedBy, conversationId, briefId, nowIso())
    const id = Number(r.lastInsertRowid)
    store.db.prepare('INSERT INTO nc_claims_fts (rowid, claim) VALUES (?, ?)').run(id, text)
    return id
  })
}

export function finish(store, id, { verdict, summary, sources, seconds, briefId }) {
  store.db.prepare(`UPDATE nc_claims SET status = 'done', verdict = ?, summary = ?, sources = ?, checked_at = ?, seconds = ?, error = NULL,
    brief_id = coalesce(?, brief_id) WHERE id = ?`).run(verdict, summary, JSON.stringify(sources || []), nowIso(), seconds ?? null, briefId ?? null, id)
}
/** A first check that failed marks the claim failed; a failed check again leaves the old answer standing. */
export function fail(store, id, error, seconds) {
  const c = claim(store, id)
  if (c?.status === 'checking') store.db.prepare("UPDATE nc_claims SET status = 'failed', error = ?, seconds = ? WHERE id = ?").run(error, seconds ?? null, id)
  else store.db.prepare('UPDATE nc_claims SET error = ? WHERE id = ?').run(error, id)
}
/** A failed claim asked again is checked again. */
export const retry = (store, id) => store.db.prepare("UPDATE nc_claims SET status = 'checking', error = NULL WHERE id = ? AND status = 'failed'").run(id).changes > 0

// ---- the Stories page
/** Newest first; q searches the claim's words; rating is a verdict, or "checking". Returns { rows, total }. */
export function listClaims(store, { q = '', rating = '', limit = 50, offset = 0 } = {}) {
  const where = ["(c.status != 'failed' OR c.human_verdict IS NOT NULL)"], args = []
  if (rating === 'checking') where.push("c.status = 'checking' AND c.human_verdict IS NULL")
  else if (VERDICTS.includes(rating)) { where.push('coalesce(c.human_verdict, c.verdict) = ?'); args.push(rating) }
  for (const w of norm(q).split(' ').filter(Boolean).slice(0, 8)) { where.push('c.norm LIKE ?'); args.push(`%${w}%`) }
  const w = where.join(' AND ')
  const total = store.db.prepare(`SELECT count(*) AS n FROM nc_claims c WHERE ${w}`).get(...args).n
  const rows = store.db.prepare(`SELECT c.*, (SELECT count(*) FROM nc_reviews r WHERE r.claim_id = c.id) AS reviews
    FROM nc_claims c WHERE ${w} ORDER BY c.id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset).map(row)
  return { rows, total }
}
export const counts = store => Object.fromEntries(store.db.prepare(`SELECT coalesce(human_verdict, verdict, status) AS v, count(*) AS n FROM nc_claims GROUP BY 1`).all().map(r => [r.v, r.n]))

export const reviews = (store, id) => store.db.prepare('SELECT * FROM nc_reviews WHERE claim_id = ? ORDER BY at, id').all(Number(id))
export function addReview(store, id, { kind = 'person', by = null, verdict = null, note = null, link = null }) {
  store.db.prepare('INSERT INTO nc_reviews (claim_id, by_kind, by_name, verdict, note, link, at) VALUES (?,?,?,?,?,?,?)').run(Number(id), kind, by, verdict, note, link, nowIso())
}
export const ratingChanges = (store, id) => store.db.prepare('SELECT * FROM nc_rating_changes WHERE claim_id = ? ORDER BY id DESC').all(Number(id))
/** A person's rating: it stands over the AI's, and a check again no longer changes what is shown and returned. */
export function setRating(store, id, { verdict, reason, by }) {
  store.tx(() => {
    const c = claim(store, id)
    const at = nowIso()
    store.db.prepare('UPDATE nc_claims SET human_verdict = ?, human_summary = ?, human_by = ?, human_at = ? WHERE id = ?').run(verdict, reason, by, at, c.id)
    store.db.prepare('INSERT INTO nc_rating_changes (claim_id, by_name, from_verdict, to_verdict, reason, at) VALUES (?,?,?,?,?,?)').run(c.id, by, ratingOf(c), verdict, reason, at)
  })
}

// ---- Known knowledge: briefs per topic
const briefRow = r => r && { ...r, names: JSON.parse(r.names), established: JSON.parse(r.established), unknown: JSON.parse(r.unknown), misleading: JSON.parse(r.misleading) }
const since = () => new Date(Date.parse(nowIso()) - BRIEF_DAYS * 864e5).toISOString()
export const briefs = store => store.db.prepare('SELECT * FROM nc_briefs ORDER BY updated_at DESC, id DESC').all().map(briefRow)
export const brief = (store, id) => briefRow(store.db.prepare('SELECT * FROM nc_briefs WHERE id = ?').get(Number(id)))
/** The briefs in use (changed in the last two weeks), for the daily job to say which a trending story refreshes. */
export const currentBriefs = store => store.db.prepare('SELECT * FROM nc_briefs WHERE updated_at > ? ORDER BY updated_at DESC').all(since()).map(briefRow)

function indexBrief(store, b) {
  store.db.prepare('DELETE FROM nc_briefs_fts WHERE rowid = ?').run(b.id)
  store.db.prepare('INSERT INTO nc_briefs_fts (rowid, topic, names, facts) VALUES (?,?,?,?)').run(b.id, b.topic, b.names.join(' · '),
    [b.story, ...b.established.map(f => f.fact), ...b.misleading.map(m => m.version)].filter(Boolean).join(' '))
}
/** A new brief, or a refresh of one (same id). Returns its id. */
export function saveBrief(store, b) {
  return store.tx(() => {
    const at = nowIso()
    const vals = [b.topic, b.story ?? null, JSON.stringify(b.names), JSON.stringify(b.established), JSON.stringify(b.unknown), JSON.stringify(b.misleading)]
    let id = b.id && store.db.prepare('SELECT id FROM nc_briefs WHERE id = ?').get(Number(b.id))?.id
    if (id) store.db.prepare('UPDATE nc_briefs SET topic = ?, story = ?, names = ?, established = ?, unknown = ?, misleading = ?, trended_on = coalesce(?, trended_on), job_id = coalesce(?, job_id), updated_at = ? WHERE id = ?')
      .run(...vals, b.trended_on ?? null, b.job_id ?? null, at, id)
    else id = Number(store.db.prepare('INSERT INTO nc_briefs (topic, story, names, established, unknown, misleading, made_by, trended_on, job_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(...vals, b.made_by, b.trended_on ?? null, b.job_id ?? null, at, at).lastInsertRowid)
    indexBrief(store, { ...b, id })
    return id
  })
}
/** Briefs not changed for two weeks are dropped. */
export function pruneBriefs(store) {
  const old = store.db.prepare('SELECT id FROM nc_briefs WHERE updated_at < ?').all(since())
  for (const { id } of old) { store.db.prepare('DELETE FROM nc_briefs WHERE id = ?').run(id); store.db.prepare('DELETE FROM nc_briefs_fts WHERE rowid = ?').run(id) }
  return old.length
}
/**
 * The brief a claim is about, or null: found by its words in the briefs' names, topic and facts, then kept only when
 * one of the brief's names is in the claim or two of the claim's words are in its names and topic.
 */
export function briefFor(store, text) {
  const ws = words(text)
  if (!ws.length) return null
  const rows = store.db.prepare(`SELECT b.* FROM nc_briefs_fts f JOIN nc_briefs b ON b.id = f.rowid
    WHERE nc_briefs_fts MATCH ? AND b.updated_at > ? ORDER BY bm25(nc_briefs_fts, 4.0, 3.0, 1.0) LIMIT 3`).all(match(ws), since()).map(briefRow)
  const c = ` ${norm(text)} `
  for (const r of rows) {
    const names = [r.topic, ...r.names].map(norm).filter(n => n.length > 2)
    if (names.some(n => c.includes(` ${n} `))) return r
    const nameWords = new Set(words(names.join(' ')))
    if (ws.filter(w => nameWords.has(w)).length >= 2) return r
  }
  return null
}
