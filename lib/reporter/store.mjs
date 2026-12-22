// Reporter's data, in the project's own file (lib/research/store.mjs, project migrations 13 and 14): the brief, the
// searches (proposals of kind 'search'), the log of what was used, editions with their versions, designs, and the
// rounds of four design concepts with their logos.
// Functions over a project's store; nothing here calls a model or the network.
const now = () => new Date().toISOString()

// ---- the brief: the standing description every edition is made from, in named parts
export const PARTS = {
  about: 'What it is and who reads it',
  name: 'Name',
  mix: 'The format',
  selection: 'What gets in',
  writing: 'How it is written',
  calendar: 'When it comes out',
  thin_days: 'When there are too few stories',
}
export const PART_CHARS = 6000
export function brief(store) {
  const rows = store.db.prepare('SELECT * FROM brief').all()
  return Object.keys(PARTS).map(k => rows.find(r => r.part === k)).filter(Boolean)
}
// what the part said before is kept (brief_versions). True when it changed.
export function setPart(store, part, text, by) {
  return store.tx(() => {
    const old = store.db.prepare('SELECT * FROM brief WHERE part = ?').get(part)
    if (old?.text === text) return false
    if (old) store.db.prepare('INSERT INTO brief_versions (part, version, text, changed_by, changed_at) VALUES (?,?,?,?,?)').run(part, partVersions(store, part).length + 1, old.text, old.changed_by, old.changed_at)
    store.db.prepare('INSERT INTO brief (part, text, changed_at, changed_by) VALUES (?,?,?,?) ON CONFLICT(part) DO UPDATE SET text = excluded.text, changed_at = excluded.changed_at, changed_by = excluded.changed_by').run(part, text, now(), by)
    return true
  })
}
export const partVersions = (store, part) => store.db.prepare('SELECT version, text, changed_by, changed_at FROM brief_versions WHERE part = ? ORDER BY version').all(part)
// the newsletter's name, as the brief gives it (its first line), or null
export function nameOf(store) {
  const r = store.db.prepare("SELECT text FROM brief WHERE part = 'name'").get()
  const n = r?.text.split('\n')[0].trim()
  return n ? n.slice(0, 80) : null
}

// ---- searches: proposals of kind 'search'. spec: { service, label, query | url, replaces }
const searchRow = p => p && { ...p, spec: JSON.parse(p.spec), state: p.retired_at ? 'retired' : p.status }
export const searches = store => store.db.prepare("SELECT * FROM proposals WHERE kind = 'search' ORDER BY id").all().map(searchRow)
export const search = (store, id) => searchRow(store.db.prepare("SELECT * FROM proposals WHERE kind = 'search' AND id = ?").get(Number(id)) || null)
export const approvedSearches = store => searches(store).filter(s => s.state === 'approved')
export function retireSearch(store, id, by) {
  return store.db.prepare("UPDATE proposals SET retired_by = ?, retired_at = ? WHERE kind = 'search' AND id = ? AND status = 'approved' AND retired_at IS NULL").run(by, now(), Number(id)).changes > 0
}
// the search for Fideaux (lib/fideaux.mjs checkStorySearch / startStorySearch)
export const forFideaux = s => ({ service: s.spec.service, label: s.spec.label, ...(s.spec.query != null ? { query: s.spec.query } : {}), ...(s.spec.url != null ? { url: s.spec.url } : {}) })

// ---- the log of what was used: a story is used once an edition holding it is final, or when it was recorded as sent
// before Reporter
const USED = `SELECT es.story_id AS id, e.n, e.date FROM edition_stories es JOIN editions e ON e.id = es.edition_id WHERE e.status = 'final'`
export function usedIn(store, storyId) {
  const r = store.db.prepare(`${USED} AND es.story_id = ? ORDER BY e.n LIMIT 1`).get(Number(storyId))
  if (r) return `it was in edition ${r.n} (${r.date})`
  const s = store.db.prepare('SELECT sent_before FROM stories WHERE id = ? AND sent_before IS NOT NULL').get(Number(storyId))
  return s ? 'it was sent before Reporter' : null
}
export const usedIds = store => new Set([...store.db.prepare(USED).all().map(r => r.id), ...store.db.prepare('SELECT id FROM stories WHERE sent_before IS NOT NULL').all().map(r => r.id)])
const USED_WHERE = `(id IN (SELECT es.story_id FROM edition_stories es JOIN editions e ON e.id = es.edition_id WHERE e.status = 'final') OR sent_before IS NOT NULL)`

// stories, newest first, filtered: { used: 'used' | 'unused' | null, since, until, kind, search (a proposal id),
// limit, offset }. Returns { total, rows }.
export function listStories(store, f = {}) {
  const where = [], args = []
  if (f.used === 'used') where.push(USED_WHERE)
  if (f.used === 'unused') where.push(`NOT ${USED_WHERE}`)
  if (f.since) { where.push('coalesce(date, substr(first_found_at, 1, 10)) >= ?'); args.push(f.since) }
  if (f.until) { where.push('coalesce(date, substr(first_found_at, 1, 10)) <= ?'); args.push(f.until) }
  if (f.kind) { where.push('kind = ?'); args.push(f.kind) }
  if (f.search) { where.push(`id IN (SELECT f.story_id FROM story_finds f JOIN story_runs r ON r.job_id = f.job_id AND r.search_n = f.search_n WHERE r.label = ?)`); args.push(f.search) }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = store.db.prepare(`SELECT count(*) AS n FROM stories ${w}`).get(...args).n
  const rows = store.db.prepare(`SELECT * FROM stories ${w} ORDER BY coalesce(date, substr(first_found_at, 1, 10)) DESC, id DESC LIMIT ? OFFSET ?`).all(...args, f.limit ?? 50, f.offset ?? 0)
  return { total, rows: rows.map(s => ({ ...s, authors: s.authors ? JSON.parse(s.authors) : [] })) }
}
// the labels of the searches that found a story
export const foundBy = (store, storyId) => store.db.prepare(`SELECT DISTINCT r.label FROM story_finds f JOIN story_runs r ON r.job_id = f.job_id AND r.search_n = f.search_n WHERE f.story_id = ?`).all(Number(storyId)).map(r => r.label)

// a story already sent before Reporter: { id, isNew }. The same DOI, PubMed id or address is one story; a story the
// searches found is marked, not added again.
export function recordSentBefore(store, s) {
  return store.tx(() => {
    const old = store.db.prepare(`SELECT id FROM stories WHERE (? IS NOT NULL AND doi = ?) OR (? IS NOT NULL AND pmid = ?) OR (? IS NOT NULL AND url = ?) ORDER BY id LIMIT 1`)
      .get(s.doi, s.doi, s.pmid, s.pmid, s.url, s.url)
    if (old) { store.db.prepare('UPDATE stories SET sent_before = coalesce(sent_before, ?) WHERE id = ?').run(now(), old.id); return { id: old.id, isNew: false } }
    const kind = s.doi || s.pmid ? 'paper' : 'page'
    const url = s.url || (s.doi ? `https://doi.org/${s.doi}` : s.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${s.pmid}/` : null)
    const id = Number(store.db.prepare(`INSERT INTO stories (kind, title, source, date, url, doi, pmid, summary, summary_from, first_job_id, first_found_at, sent_before)
      VALUES (?,?,?,?,?,?,?,NULL,NULL,NULL,?,?)`).run(kind, s.title, s.source ?? null, s.date ?? null, url, s.doi ?? null, s.pmid ?? null, now(), now()).lastInsertRowid)
    return { id, isNew: true }
  })
}

// ---- editions
export const editions = store => store.db.prepare(`SELECT e.*, v.subject, v.version, v.created_at AS version_at FROM editions e
  JOIN edition_versions v ON v.edition_id = e.id AND v.version = (SELECT max(version) FROM edition_versions WHERE edition_id = e.id) ORDER BY e.n DESC`).all()
export function edition(store, n) {
  const e = store.db.prepare('SELECT * FROM editions WHERE n = ?').get(Number(n))
  if (!e) return null
  const v = store.db.prepare('SELECT * FROM edition_versions WHERE edition_id = ? ORDER BY version DESC LIMIT 1').get(e.id)
  return { ...e, ...withContent(v), id: e.id, version_id: v.id }
}
const withContent = v => ({ ...v, content: JSON.parse(v.content) })
export const editionForDate = (store, date) => store.db.prepare('SELECT * FROM editions WHERE date = ? ORDER BY n DESC LIMIT 1').get(date) || null
export const newestDraft = store => store.db.prepare("SELECT n FROM editions WHERE status = 'draft' ORDER BY n DESC LIMIT 1").get()?.n ?? null

// a new version of an edition (a new edition when n is null): its stories replace the ones it had. Returns { n, version }.
export function saveEdition(store, { n, date, subject, content, account, designId, html, text, by, stories }) {
  return store.tx(() => {
    const at = now()
    let e = n != null ? store.db.prepare('SELECT * FROM editions WHERE n = ?').get(n) : null
    if (!e) {
      const next = store.db.prepare('SELECT coalesce(max(n), 0) + 1 AS n FROM editions').get().n
      e = store.db.prepare('INSERT INTO editions (n, date, created_at, updated_at) VALUES (?,?,?,?) RETURNING *').get(next, date, at, at)
    } else store.db.prepare('UPDATE editions SET updated_at = ? WHERE id = ?').run(at, e.id)
    const version = store.db.prepare('SELECT coalesce(max(version), 0) + 1 AS v FROM edition_versions WHERE edition_id = ?').get(e.id).v
    store.db.prepare(`INSERT INTO edition_versions (edition_id, version, subject, content, account, design_id, html, text, made_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(e.id, version, subject, JSON.stringify(content), account, designId ?? null, html, text, by, at)
    store.db.prepare('DELETE FROM edition_stories WHERE edition_id = ?').run(e.id)
    const ins = store.db.prepare('INSERT OR IGNORE INTO edition_stories (edition_id, story_id, role) VALUES (?,?,?)')
    for (const s of stories) ins.run(e.id, s.id, s.role)
    return { n: e.n, version }
  })
}
// mark an edition final: its stories count as used from now on. There is no undo (Bart's brief keeps none).
export function markFinal(store, n, by) {
  return store.db.prepare("UPDATE editions SET status = 'final', final_by = ?, final_at = ? WHERE n = ? AND status = 'draft'").run(by, now(), Number(n)).changes > 0
}

// ---- designs: the newest is in force
export const design = store => { const d = store.db.prepare('SELECT * FROM designs ORDER BY id DESC LIMIT 1').get(); return d ? { ...d, palette: JSON.parse(d.palette), images: JSON.parse(d.images || '[]'), pictures: JSON.parse(d.pictures || '[]') } : null }
// pictures: the design's pictures besides its logo, [{ role: 'art' | 'ornament', id }] (rows of logos)
export function addDesign(store, { template, palette, images, brief: b, by, logoId = null, conceptId = null, pictures = [] }) {
  return Number(store.db.prepare('INSERT INTO designs (template, palette, images, brief, made_by, created_at, logo_id, concept_id, pictures) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(template, JSON.stringify(palette), JSON.stringify(images || []), b, by, now(), logoId, conceptId, JSON.stringify(pictures)).lastInsertRowid)
}

// ---- design concepts: rounds of four, each with a name, a line, a template, colours and a logo
export function addRound(store, { cid, asked, editionN, by }) {
  return Number(store.db.prepare('INSERT INTO design_rounds (conversation_id, asked, edition_n, made_by, created_at) VALUES (?,?,?,?,?)')
    .run(cid ?? null, JSON.stringify(asked), editionN, by, now()).lastInsertRowid)
}
export function addConcept(store, c) {
  return Number(store.db.prepare('INSERT INTO concepts (round_id, n, name, line, direction, template, palette, logo_id, html, created_at, pictures) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(c.roundId, c.n, c.name, c.line, c.direction, c.template, JSON.stringify(c.palette), c.logoId, c.html, now(), JSON.stringify(c.pictures || [])).lastInsertRowid)
}
const conceptRow = c => c && { ...c, palette: JSON.parse(c.palette), pictures: JSON.parse(c.pictures || '[]') }
const CONCEPT = 'SELECT c.*, l.token AS logo_token, l.width AS logo_width, l.height AS logo_height FROM concepts c LEFT JOIN logos l ON l.id = c.logo_id'
export const concept = (store, id) => conceptRow(store.db.prepare(`${CONCEPT} WHERE c.id = ?`).get(Number(id)) || null)
export const conceptsOf = (store, roundId) => store.db.prepare(`${CONCEPT} WHERE c.round_id = ? ORDER BY c.n`).all(Number(roundId)).map(conceptRow)
export const round = (store, id) => store.db.prepare('SELECT * FROM design_rounds WHERE id = ?').get(Number(id)) || null
// a conversation's rounds, oldest first, each with its concepts (a round where none could be made is left out)
export function roundsIn(store, cid) {
  return store.db.prepare('SELECT * FROM design_rounds WHERE conversation_id = ? ORDER BY id').all(Number(cid))
    .map(r => ({ ...r, concepts: conceptsOf(store, r.id) })).filter(r => r.concepts.length)
}
export const markChosen = (store, id, by) => store.db.prepare('UPDATE concepts SET chosen_by = ?, chosen_at = ? WHERE id = ?').run(by, now(), Number(id))
// the concept the design in force started from, or null
export const conceptInForce = store => design(store)?.concept_id ?? null
