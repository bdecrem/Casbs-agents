// Runs one query against the corpus in a child process, so a runaway query can be killed. The database is
// opened read-only (and query_only on top): nothing the model writes can change it.
import { DatabaseSync } from 'node:sqlite'

let db
const open = file => { db = new DatabaseSync(file, { readOnly: true }); db.exec('PRAGMA query_only = 1') }

function oneStatement(q) {
  const s = String(q).trim().replace(/;\s*$/, '')
  const bare = s.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"/g, '')
  if (/;\s*\S/.test(bare)) throw new Error('one statement at a time')
  if (!/^\s*(select|with)\b/i.test(bare)) throw new Error('only SELECT (or WITH ... SELECT) statements')
  return s
}
function cell(v, max) {
  if (typeof v === 'bigint') return Number(v)
  if (v instanceof Uint8Array) return `<blob ${v.length} bytes>`
  if (typeof v === 'string' && max && v.length > max) return v.slice(0, max) + `…[+${v.length - max} chars]`
  return v
}
function pageSet(spec, last) {
  if (!spec) return null
  const keep = new Set()
  for (const part of String(spec).split(',')) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/)
    if (!m) throw new Error(`pages: cannot read "${part}" (use e.g. "1-3,7")`)
    for (let p = +m[1]; p <= Math.min(+(m[2] || m[1]), last); p++) keep.add(p)
  }
  return keep
}

const ops = {
  sql({ query, maxRows = 100, cellMax = 600 }) {
    const stmt = db.prepare(oneStatement(query))
    const columns = stmt.columns().map(c => c.name)
    stmt.setReturnArrays(true)
    const rows = []; let more = false
    for (const r of stmt.iterate()) {
      if (rows.length >= maxRows) { more = true; break }
      rows.push(r.map(v => cell(v, cellMax)))
    }
    return { columns, rows, more }
  },

  search({ query, where = '1=1', limit = 20 }) {
    const base = `FROM papers_fts f JOIN papers p ON p.rowid = f.rowid WHERE papers_fts MATCH ?1 AND (${where})`
    const total = db.prepare(`SELECT count(*) AS n ${base}`).get(query).n
    const papers = db.prepare(`SELECT p.id, p.year, p.title, p.authors ${base} ORDER BY f.rank LIMIT ?2`).all(query, limit)
    const range = db.prepare('SELECT min(rowid) AS lo, max(rowid) AS hi FROM pages WHERE paper_id = ?')
    const hits = db.prepare('SELECT count(*) AS n FROM pages_fts WHERE pages_fts MATCH ?1 AND rowid BETWEEN ?2 AND ?3')
    const best = db.prepare(`SELECT page, snippet(pages_fts, 2, '[', ']', '…', 16) AS snippet FROM pages_fts
      WHERE pages_fts MATCH ?1 AND rowid BETWEEN ?2 AND ?3 ORDER BY rank LIMIT 1`)
    for (const p of papers) {
      const r = range.get(p.id)
      if (r.lo == null) { p.hits = 0; p.page = null; p.snippet = '(no full text; matched the title or the GAMI summary)'; continue }
      p.hits = hits.get(query, r.lo, r.hi).n
      const b = p.hits ? best.get(query, r.lo, r.hi) : null
      p.page = b?.page ?? null
      p.snippet = b ? b.snippet.replace(/\s+/g, ' ') : '(matched the title or the GAMI summary)'
    }
    return { total, papers }
  },

  paper({ id, pages }) {
    const meta = db.prepare(`SELECT id, title, authors, year, journal, doi, pages, words, summary,
      geography AS region, geography_country AS country, sector, hazards, responsetype AS response_type,
      actors_institutions AS actors, implementation_stage FROM papers WHERE id = ?`).get(String(id))
    if (!meta) throw new Error(`no paper with id ${id}`)
    const all = db.prepare('SELECT page, text FROM pages WHERE paper_id = ? ORDER BY page').all(String(id))
    const keep = pageSet(pages, all.length ? all[all.length - 1].page : 0)
    return { meta, total: all.length, pages: keep ? all.filter(p => keep.has(p.page)) : all }
  },

  // the pages of one paper that match an FTS5 query
  hits({ id, query }) {
    const r = db.prepare('SELECT min(rowid) AS lo, max(rowid) AS hi FROM pages WHERE paper_id = ?').get(String(id))
    if (r.lo == null) return []
    return db.prepare('SELECT DISTINCT p.page FROM pages_fts f JOIN pages p ON p.rowid = f.rowid WHERE pages_fts MATCH ?1 AND f.rowid BETWEEN ?2 AND ?3')
      .all(query, r.lo, r.hi).map(x => x.page)
  },

  // The candidate pool for a question: every paper with full text that matches any of the searches (in its text,
  // or in its title and GAMI summary), or whose coded fields contain one of the coded words. Per paper: which
  // searches match where, and the best bm25 rank it got.
  pool({ terms = [], coded = [] }) {
    const out = new Map(), counts = []
    const get = (id) => { let x = out.get(id); if (!x) out.set(id, x = { id, body: [], ts: [], coded: [], best: 1e9 }); return x }
    terms.forEach((t, i) => {
      try {
        const rows = db.prepare(`SELECT p.id FROM papers_fts f JOIN papers p ON p.rowid = f.rowid WHERE papers_fts MATCH ?1 AND p.body IS NOT NULL ORDER BY f.rank`).all(t)
        rows.forEach((r, k) => { const x = get(r.id); x.body.push(i); x.best = Math.min(x.best, k) })
        let ts = []
        try { ts = db.prepare(`SELECT p.id FROM papers_fts f JOIN papers p ON p.rowid = f.rowid WHERE papers_fts MATCH ?1 AND p.body IS NOT NULL`).all(`{title summary} : (${t})`) } catch {}
        for (const r of ts) get(r.id).ts.push(i)
        counts.push({ term: t, papers: rows.length, title_or_summary: ts.length })
      } catch (e) { counts.push({ term: t, error: String(e.message || e).slice(0, 160) }) }
    })
    const codedSql = db.prepare(`SELECT id FROM papers WHERE body IS NOT NULL AND lower(coalesce(responsetype,'') || ' ' || coalesce(implementation_tools,'') || ' ' || coalesce(cross_cutting_topics,'') || ' ' || coalesce(summary,'')) LIKE ?`)
    coded.forEach((w, i) => { for (const r of codedSql.all(`%${String(w).toLowerCase()}%`)) get(r.id).coded.push(i) })
    const meta = db.prepare('SELECT title, year, authors, summary FROM papers WHERE id = ?')
    const papers = [...out.values()].map(x => ({ ...x, ...meta.get(x.id) }))
    return { counts, papers, full_text: db.prepare('SELECT count(*) AS n FROM papers WHERE body IS NOT NULL').get().n }
  },

  // the best-matching passages of one paper for a query
  snips({ id, query, n = 2 }) {
    const r = db.prepare('SELECT min(rowid) AS lo, max(rowid) AS hi FROM pages WHERE paper_id = ?').get(String(id))
    if (r.lo == null) return []
    return db.prepare(`SELECT page, snippet(pages_fts, 2, '', '', '…', 40) AS text FROM pages_fts WHERE pages_fts MATCH ?1 AND rowid BETWEEN ?2 AND ?3 ORDER BY rank LIMIT ?4`)
      .all(query, r.lo, r.hi, n).map(x => ({ page: x.page, text: x.text.replace(/\s+/g, ' ') }))
  },

  stats() {
    const totals = db.prepare(`SELECT count(*) AS papers, count(body) AS full_text, sum(words) AS words,
      min(year) AS first_year, max(year) AS last_year, count(year) AS with_year FROM papers`).get()
    const tags = db.prepare('SELECT field, value, count(DISTINCT paper_id) AS n FROM tags GROUP BY field, value ORDER BY field, n DESC').all()
    return { totals, tags }
  },
}

process.once('message', ({ file, op, args }) => {
  let out
  try {
    if (!ops[op]) throw new Error(`unknown op ${op}`)
    open(file)
    out = { result: ops[op](args || {}) }
  } catch (e) { out = { error: String(e?.message || e) } }
  process.send(out, () => process.exit(0))
})
