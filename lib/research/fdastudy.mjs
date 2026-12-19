// Refreshing the FDA study (Bart and Robert's study, ola.cx/fda-study; its first loaders are apps/fda-study/ingest in
// hilma) in a project whose library ops/import-fda-study.mjs filled. A Fideaux job (lib/fideaux.mjs): Bart, Dec 18,
// 2026: "Bring over the FDA fetchers/loaders from hilma (apps/fda-study/ingest) and make them run through Fideaux, so a
// later refresh of the data (for example in February) runs from the Workshop project, with no separate script."
//
// One job of kind "fdarefresh" on the web lane, one item per step, in this order:
//   1. FDA's lists: the Novel Drug Approvals page of each year from the latest drug's year to this one (new drugs become
//      rows of drugs), and FDA's compilation of every new molecular entity since 1985 (fda_approvals, replaced whole when
//      FDA's copy changed: it is FDA's list, mirrored).
//   2. drugs@FDA through openFDA (one file): each drug's application found as ingest/fda.py found it (brand name and the
//      approval date), its submissions and the documents FDA lists; the drug's FDA columns, approval_date from FDA's record.
//   3. clinicaltrials.gov: a drug never searched gets the name search of ingest/trials.py (ingredient or brand name in
//      the interventions); every other drug its own search again (the condition search of the 2026 drugs included),
//      only for records changed since the last refresh. New trials, changed trials, posted results, links to the drug.
//   4. FDA's documents on each original approval (ingest/documents.py): the approval letter, the label and the review
//      package's reviews, read page by page (pdftotext -layout, as the study read them). Only what the library does not
//      have: an address already in the library, or one FDA said it does not have (document_fetches), is not asked again.
//      There is no OCR on this server: a page without a text layer is kept empty and the document says so.
//   5. Worked out from what is there, no fetching: boxed_at_approval and boxed_warning_about from each drug's label
//      (ingest/boxed.py), and the sheet that times every trial against its drug's approval (the study's view
//      drug_trial_timing), remade.
// Rows are updated in place by their keys: a new row is added at the end, a changed row is changed, an unchanged row is
// left alone, nothing is doubled; a second run in a row finds nothing new. Robert's spreadsheet (sheet_rows) is a file
// he hands over and is never touched; the committee votes (ac_* on drugs) were read by hand from it and are kept as
// they are. Steps that fail say why and the others still run; a step cut short (a limit, a refusal, a stop) is safe to
// run again.
import { createJob, jobsOf } from '../jobs.mjs'
import { politeFetcher, Refused, NotGot, NotFound, TooBig } from './fetcher.mjs'
import { addTable, addTextDocument, pdfPages } from './ingest.mjs'
import * as ctgov from './sources/clinicaltrials.mjs'
import * as fda from './sources/fda.mjs'
import { FDA_FILE_MB, FDA_MAX_FILES, FDA_TOTAL_MB, FETCH_MAX_HOURS } from '../config.mjs'

export const MARK = 'fda_study_import'        // the project's meta key: ops/import-fda-study.mjs filled the library
const STATE = 'fda_study_refresh'              // meta: { trials_since } (the day the last full trials step began)
const BY = 'FDA study refresh'
export const sheetFile = key => `FDA study database: ${key}`
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const nowIso = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z')

export const STEPS = [
  { key: 'lists', label: "FDA's lists of novel drug approvals" },
  { key: 'applications', label: "FDA's application records (drugs@FDA, through openFDA)" },
  { key: 'trials', label: 'Trials on clinicaltrials.gov' },
  { key: 'documents', label: "FDA's approval letters, labels and reviews" },
  { key: 'derived', label: 'Boxed warnings read from the labels, and each trial timed against its approval' },
]

export function holdsFdaStudy(store) {
  const m = store.get(MARK)
  try { return !!(m && JSON.parse(m.value).done_at) } catch { return false }
}

// ---- the study's sheets in the library: found by their file name, read and written by their column headings
export function sheetOf(store, key) {
  const doc = store.db.prepare("SELECT * FROM documents WHERE kind = 'table' AND filename = ? ORDER BY id LIMIT 1").get(sheetFile(key))
  if (!doc?.sheet_table) return null
  const cols = JSON.parse(doc.columns || '[]')
  const byHeader = new Map(cols.map(c => [c.header, c.name]))
  return { key, doc, t: doc.sheet_table, cols, col: h => byHeader.get(h) }
}
const needSheet = (store, key) => {
  const s = sheetOf(store, key)
  if (!s) throw new StepFailed(`the library has no sheet "${sheetFile(key)}"; load the study again with ops/import-fda-study.mjs`)
  return s
}
class StepFailed extends Error {}
const stmts = new WeakMap()
function prep(store, sql) {
  let m = stmts.get(store.db)
  if (!m) stmts.set(store.db, m = new Map())
  let s = m.get(sql)
  if (!s) m.set(sql, s = store.db.prepare(sql))
  return s
}
// a row as { heading: value }
const asObject = (sh, r) => r && Object.fromEntries(sh.cols.map(c => [c.header, r[c.name]]))
const rowsOf = (store, sh, where = '', ...params) => store.db.prepare(`SELECT * FROM ${sh.t}${where ? ` WHERE ${where}` : ''} ORDER BY _row`).all(...params).map(r => ({ _row: r._row, ...asObject(sh, r) }))
const q = (sh, h) => `"${sh.col(h)}"`

// JSON as the study's Python loaders wrote it (json.dumps: ", " and ": ", every character past ASCII escaped), so a value
// written here reads the same as one the study wrote
export function pyJson(v) {
  if (v === null || v === undefined) return 'null'
  if (typeof v === 'string') return `"${v.replace(/[\u0000-\u001f"\\\u007f-\uffff]/g, ch => ({ '"': '\\"', '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f' })[ch] ?? (ch === '\u007f' ? ch : `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`))}"`
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null'
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (Array.isArray(v)) return `[${v.map(pyJson).join(', ')}]`
  return `{${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${pyJson(k)}: ${pyJson(x)}`).join(', ')}}`
}
const cell = v => v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v
const text = v => v == null || v === '' ? null : String(v)
const sameJson = (a, b) => { try { return JSON.stringify(JSON.parse(a)) === JSON.stringify(JSON.parse(b)) } catch { return a === b } }

// one row by its key columns: added at the end, changed where a value differs, or left alone. Returns 'added',
// 'changed' or 'same'. page: the sheet is in the keyword search, so the row's page is rewritten with it. ignore: columns
// that change on every fetch (fetched_at): written along with a real change, never a change by themselves. json:
// columns compared as JSON values, not as text. insert: values only for a new row.
function upsert(store, sh, keys, obj, { page = false, ignore = [], json = [], insert = {} } = {}) {
  const fields = Object.keys(obj).filter(h => sh.col(h))
  const where = keys.map(k => `${q(sh, k)} IS ?`).join(' AND ')
  prep(store, `CREATE INDEX IF NOT EXISTS "${sh.t}_by_${keys.join('_')}" ON ${sh.t} (${keys.map(k => q(sh, k)).join(', ')})`).run()
  const old = prep(store, `SELECT * FROM ${sh.t} WHERE ${where} LIMIT 1`).get(...keys.map(k => cell(obj[k])))
  if (!old) {
    const all = { ...Object.fromEntries(Object.entries(insert).filter(([h]) => sh.col(h))), ...Object.fromEntries(fields.map(h => [h, obj[h]])) }
    const hs = Object.keys(all)
    const row = prep(store, `SELECT coalesce(max(_row), 1) + 1 AS n FROM ${sh.t}`).get().n
    prep(store, `INSERT INTO ${sh.t} (_row, ${hs.map(h => q(sh, h)).join(', ')}) VALUES (?, ${hs.map(() => '?').join(', ')})`).run(row, ...hs.map(h => cell(all[h])))
    if (page) store.addPage(sh.doc.id, row, pageText(sh, all))
    prep(store, 'UPDATE documents SET pages = pages + 1 WHERE id = ?').run(sh.doc.id)
    return 'added'
  }
  const differs = h => json.includes(h) ? !sameJson(old[sh.col(h)], cell(obj[h])) : text(old[sh.col(h)]) !== text(cell(obj[h]))
  const changed = fields.filter(differs)
  if (!changed.some(h => !ignore.includes(h))) return 'same'
  prep(store, `UPDATE ${sh.t} SET ${changed.map(h => `${q(sh, h)} = ?`).join(', ')} WHERE _row = ?`).run(...changed.map(h => cell(obj[h])), old._row)
  if (page) {
    prep(store, 'DELETE FROM pages WHERE doc_id = ? AND page = ?').run(sh.doc.id, old._row)
    store.addPage(sh.doc.id, old._row, pageText(sh, asObject(sh, prep(store, `SELECT * FROM ${sh.t} WHERE _row = ?`).get(old._row))))
  }
  return 'changed'
}
// the rows of a sheet that belong to one key value (an application's submissions), made to equal a new list: left alone
// when the two hold the same rows in any order, otherwise replaced. Returns { added: rows not there before, changed: 0 or 1 }
function replaceList(store, sh, key, value, list) {
  const hs = sh.cols.map(c => c.header).filter(h => list.length ? h in list[0] : true)
  const sig = o => JSON.stringify(hs.map(h => text(cell(o[h]))))
  const old = rowsOf(store, sh, `${q(sh, key)} IS ?`, value)
  const before = old.map(sig).sort(), after = list.map(sig).sort()
  if (before.join('\n') === after.join('\n')) return { added: 0, changed: 0 }
  const left = [...before]
  let added = 0
  for (const x of after) { const i = left.indexOf(x); if (i < 0) added++; else left.splice(i, 1) }
  prep(store, `DELETE FROM ${sh.t} WHERE ${q(sh, key)} IS ?`).run(value)
  let row = prep(store, `SELECT coalesce(max(_row), 1) AS n FROM ${sh.t}`).get().n
  for (const o of list) prep(store, `INSERT INTO ${sh.t} (_row, ${hs.map(h => q(sh, h)).join(', ')}) VALUES (?, ${hs.map(() => '?').join(', ')})`).run(++row, ...hs.map(h => cell(o[h] ?? null)))
  store.updateDocument(sh.doc.id, { pages: prep(store, `SELECT count(*) AS n FROM ${sh.t}`).get().n })
  return { added, changed: old.length && left.length ? 1 : 0 }
}
// a row's text for the keyword search, as ops/import-fda-study.mjs wrote it: "heading: value" per filled column
const pageText = (sh, o) => sh.cols.map(c => o[c.header] == null || o[c.header] === '' ? '' : `${c.header}: ${o[c.header]}`).filter(Boolean).join('\n')

// ---- starting one (the tool refresh_fda_study in lib/fideaux.mjs)
export function startFdaRefresh({ store, project, user, cid = null }) {
  if (!holdsFdaStudy(store)) throw new Error("this project's library does not hold the FDA study; the refresh works on a library loaded from the study's database")
  const open = jobsOf(project.id, 1000).find(j => j.kind === 'fdarefresh' && ['queued', 'running', 'waiting'].includes(j.status))
  if (open) throw new Error(`a refresh is already under way: job ${open.n}`)
  const job = createJob({ project, user, cid, kind: 'fdarefresh', lane: 'web', title: 'From FDA and clinicaltrials.gov', spec: { steps: STEPS.map(s => s.key) },
    items: STEPS.map((s, i) => ({ row: i, label: s.label })) })
  if (job.refused) throw new Error(job.refused)
  return { job }
}

// ---- the job
export async function runFdaRefresh({ job, store, update, stopped, log }) {
  const fetcher = politeFetcher({ log, refused: store.refusedSites(job.id), onRefuse: (origin, why) => store.addRefusedSite(job.id, origin, why) })
  const ctx = { job, store, fetcher, log, stopped, t0: Date.parse(job.started_at || job.created_at) || Date.now() }
  for (;;) {
    if (stopped()) break
    const item = store.nextItem(job.id)
    if (!item) break
    const t = Date.now()
    let status = 'done', reason
    try {
      if (!holdsFdaStudy(store)) throw new StepFailed("the library no longer holds the FDA study")
      reason = await RUN[STEPS[item.row]?.key](ctx)
      if (stopped()) { status = 'skipped'; reason = `stopped before the end: ${reason}` }
    } catch (e) {
      if (!(e instanceof StepFailed || e instanceof Refused || e instanceof NotGot)) log('step failed', item.label, e?.stack || e)
      status = 'failed'
      reason = String(e?.message || e).slice(0, 400)
    }
    store.finishItem(item.id, status, reason, (Date.now() - t) / 1000)
    update()
  }
  const items = store.items(job.id)
  return items.map(i => `${i.label}: ${i.status === 'waiting' ? 'not run' : i.status === 'failed' ? `could not be done (${i.reason})` : i.reason}.`).join(' ')
}

const RUN = { lists, applications, trials, documents, derived }

// ---- 1. FDA's lists
async function lists({ store, fetcher }) {
  const drugs = needSheet(store, 'drugs')
  const all = rowsOf(store, drugs)
  const thisYear = new Date().getUTCFullYear()
  const latest = Math.max(0, ...all.map(d => Number(d.approval_year) || 0))
  const years = []
  for (let y = Math.max(latest, thisYear - 2); y <= thisYear; y++) years.push(y)
  const added = [], dated = [], unpublished = []
  for (const year of years) {
    let page
    try { page = await fetcher.get(fda.novelApprovalsUrl(year), 5e6) } catch (e) {
      if (e instanceof NotFound) { unpublished.push(year); continue }
      throw e
    }
    const listed = fda.novelApprovals(page.body.toString('utf8'))
    const known = rowsOf(store, drugs)
    const byName = new Map(known.map(d => [slug(d.name || ''), d]))
    for (const x of listed) {
      const have = byName.get(slug(x.name))
      if (have) {
        // a drug FDA's yearly list brought in (not in the sheet): its date on the list
        if (!have.sheet_approval_date && have.listed_approval_date !== x.approved && Number(x.approved.slice(0, 4)) === Number(have.approval_year)) {
          upsert(store, drugs, ['id'], { id: have.id, listed_approval_date: x.approved }, { page: true })
          dated.push(have.name)
        }
        continue
      }
      let id = slug(x.name)
      if (known.some(d => d.id === id)) id = `${id}-${x.approved.slice(0, 4)}`
      upsert(store, drugs, ['id'], { id, name: x.name, active_ingredient: x.ingredient, approval_date: x.approved, listed_approval_date: x.approved,
        approval_year: Number(x.approved.slice(0, 4)), indication: x.use }, { page: true })
      byName.set(slug(x.name), { id, name: x.name })
      added.push(x.name)
    }
  }
  const parts = [added.length ? `${plural(added.length, 'new drug')} from FDA's list for ${years.join(' and ')} (${added.join(', ')})` : `no new drugs on FDA's list for ${years.join(' and ')}`]
  if (dated.length) parts.push(`the listed date changed for ${dated.join(', ')}`)
  if (unpublished.length) parts.push(`FDA has no page yet for ${unpublished.join(' and ')}`)

  // the compilation since 1985: FDA's list, mirrored; replaced whole when FDA's copy differs
  const approvals = needSheet(store, 'fda_approvals')
  const file = await fetcher.get(fda.COMPILATION_URL, 20e6)
  const rows = fda.compilation(file.body)
  if (!rows.length) throw new StepFailed("FDA's compilation came without rows")
  const heads = approvals.cols.map(c => c.header)
  const old = rowsOf(store, approvals)
  const sameRows = old.length === rows.length && old.every((o, i) => heads.every(h => text(o[h]) === text(cell(rows[i][h]))))
  const span = `${rows[0] ? Math.min(...rows.map(r => r.approval_year || 9999)) : ''} to ${Math.max(...rows.map(r => r.approval_year || 0))}`
  if (sameRows) parts.push(`FDA's list of every new molecular entity since 1985 is as before (${plural(rows.length, 'approval')}, ${span})`)
  else {
    store.tx(() => {
      store.db.prepare(`DELETE FROM ${approvals.t}`).run()
      const ins = store.db.prepare(`INSERT INTO ${approvals.t} (_row, ${heads.map(h => q(approvals, h)).join(', ')}) VALUES (?, ${heads.map(() => '?').join(', ')})`)
      rows.forEach((r, i) => ins.run(i + 2, ...heads.map(h => cell(r[h] ?? null))))
      store.updateDocument(approvals.doc.id, { pages: rows.length })
    })
    parts.push(`FDA's list of every new molecular entity since 1985 changed and was taken again: ${plural(rows.length, 'approval')} (it had ${old.length.toLocaleString('en-US')}), ${span}`)
  }
  return parts.join('; ')
}

// ---- 2. drugs@FDA (ingest/fda.py)
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
const daysApart = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400e3
function original(a) {
  const o = (a.submissions || []).filter(s => s.submission_type === 'ORIG' && s.submission_status === 'AP' && s.submission_status_date)
    .sort((x, y) => String(x.submission_status_date).localeCompare(String(y.submission_status_date)))
  return o.length ? { date: fda.isoDate(o[0].submission_status_date), sub: o[0] } : null
}
async function applications({ store, fetcher }) {
  const drugs = needSheet(store, 'drugs'), apps = needSheet(store, 'applications'), subs = needSheet(store, 'submissions')
  const adocs = needSheet(store, 'application_docs'), approvals = needSheet(store, 'fda_approvals')
  const file = await fetcher.get(fda.DRUGSFDA_URL, 100e6)
  const list = fda.drugsFda(file.body)
  const byName = new Map(), byNumber = new Map()
  for (const a of list) {
    byNumber.set(a.application_number, a)
    const names = new Set([...(a.products || []).map(p => p.brand_name), ...(a.openfda?.brand_name || [])].filter(Boolean))
    for (const b of names) { const k = norm(b); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(a) }
  }
  const listed = new Map()          // FDA's list since 1985, by application number (digits) and by name
  for (const r of rowsOf(store, approvals)) {
    for (const k of [r.application_number, r.application_number_2, r.application_number_3]) if (k && !listed.has(String(k).replace(/\D/g, ''))) listed.set(String(k).replace(/\D/g, ''), r)
    if (r.name && !listed.has(`name:${norm(r.name)}`)) listed.set(`name:${norm(r.name)}`, r)
  }
  const n = { matched: 0, newly: [], unmatched: 0, drugsChanged: 0, apps: { added: 0, changed: 0 }, subs: { added: 0, changed: 0 }, docs: { added: 0, changed: 0 } }
  const drugRows = store.db.prepare(`SELECT * FROM ${drugs.t} ORDER BY ${q(drugs, 'sheet_year')}, ${q(drugs, 'sheet_approval_order')}, _row`).all().map(r => asObject(drugs, r))
  store.tx(() => {
    for (const d of drugRows) {
      let row = listed.get(`name:${norm(d.name)}`) || null
      let best = null, how = null
      const known = d.application_number && byNumber.get(d.application_number)
      if (known) {
        const o = original(known)
        if (o) { best = { o, a: known }; how = d.fda_match }
      }
      if (!best) {
        let cands = [...(byName.get(norm(d.name)) || [])]
        if (norm(d.name)) for (const [k, v] of byName) if (k.startsWith(norm(d.name)) && k !== norm(d.name)) for (const a of v) if (!cands.includes(a)) cands.push(a)
        if (!cands.length && row && row.application_number) for (const t of ['NDA', 'BLA']) { const a = byNumber.get(t + String(row.application_number).padStart(6, '0')); if (a) cands = [a] }
        const [said, says] = d.sheet_approval_date ? [d.sheet_approval_date, 'the sheet'] : [d.listed_approval_date, "FDA's list of the year's novel approvals"]
        const scored = cands.map(a => ({ o: original(a), a })).filter(x => x.o)
        if (scored.length && said) {
          scored.sort((x, y) => daysApart(x.o.date, said) - daysApart(y.o.date, said))
          const gap = daysApart(scored[0].o.date, said)
          if (gap <= 45) { best = scored[0]; how = `brand name, and the approval dates agree${gap === 0 ? '' : ` within ${gap} days`}` }
          else {
            const sameDay = scored.filter(x => x.o.date.slice(4) === said.slice(4) && Number(x.o.date.slice(0, 4)) >= 2016 && Number(x.o.date.slice(0, 4)) <= 2024)
            if (sameDay.length === 1) { best = sameDay[0]; how = `brand name; ${says} says ${said}, FDA's record says ${sameDay[0].o.date} (the same day in another year)` }
            else how = `not matched: the application under this name was approved ${scored[0].o.date}, ${says} says ${said}`
          }
        } else if (scored.length) {
          const year = Number(d.sheet_year || d.approval_year)
          const near = scored.filter(x => year && Math.abs(Number(x.o.date.slice(0, 4)) - year) <= 1)
          if (near.length === 1) { best = near[0]; how = "brand name; the sheet has no approval date, FDA approved it in or next to the sheet's year" }
          else how = 'not matched: the sheet has no approval date and the name alone does not settle it'
        } else how = 'not matched: no approved application under this brand name in drugs@FDA'
      }
      if (!best) {
        n.unmatched++
        if (upsert(store, drugs, ['id'], { id: d.id, fda_match: how }, { page: true }) !== 'same') n.drugsChanged++
        continue
      }
      const { o: { date: approved, sub: orig }, a } = best
      const num = a.application_number
      row = listed.get(num.replace(/\D/g, '')) || row
      const of = a.openfda || {}
      const count = (k, r) => { if (typeof r === 'object') { n[k].added += r.added; n[k].changed += r.changed } else if (r !== 'same') n[k][r]++ }
      count('apps', upsert(store, apps, ['application_number'], { application_number: num, drug_id: d.id, sponsor: a.sponsor_name ?? null,
        brand_names: [...new Set((a.products || []).map(p => p.brand_name).filter(Boolean))].sort().join('; '),
        generic_names: (of.generic_name || []).join('; '), substance_names: (of.substance_name || []).join('; '), products: pyJson(a.products || []) }, { json: ['products'] }))
      // an application's submissions as one list: openFDA can list one submission number twice (a supplement tentatively
      // approved, then approved), so they have no key of their own; the list is replaced when it differs
      count('subs', replaceList(store, subs, 'application_number', num, (a.submissions || []).map(s => ({ application_number: num, submission_type: s.submission_type ?? null,
        submission_number: s.submission_number ?? null, status: s.submission_status ?? null, status_date: fda.isoDate(s.submission_status_date), review_priority: s.review_priority ?? null,
        class_code: s.submission_class_code ?? null, class_description: s.submission_class_code_description ?? null }))))
      for (const s of a.submissions || []) {
        for (const doc of s.application_docs || []) count('docs', upsert(store, adocs, ['id'], { id: doc.id ?? null, application_number: num, submission_type: s.submission_type ?? null,
          submission_number: s.submission_number ?? null, doc_type: doc.type ?? null, url: fda.secure(doc.url), doc_date: fda.isoDate(doc.date) }))
      }
      const g = k => row ? row[k] ?? null : null
      const fdaDate = approved
      const approval = fdaDate || d.sheet_approval_date || d.listed_approval_date
      if (!d.application_number) n.newly.push(d.name)
      const r = upsert(store, drugs, ['id'], { id: d.id, application_number: num, application_type: num.slice(0, 3), sponsor: a.sponsor_name ?? null, fda_approval_date: fdaDate,
        review_priority: orig.review_priority ?? null, submission_class: orig.submission_class_code_description ?? null, receipt_date: g('receipt_date'), orphan: g('orphan'),
        accelerated_approval: g('accelerated_approval'), breakthrough: g('breakthrough'), fast_track: g('fast_track'), qidp: g('qidp'), prv_issued: g('prv_issued'),
        prv_redeemed: g('prv_redeemed'), fda_match: how, approval_date: approval, approval_year: approval ? Number(approval.slice(0, 4)) : null }, { page: true })
      if (r !== 'same') n.drugsChanged++
      n.matched++
    }
  })
  const ch = x => `${x.added.toLocaleString('en-US')} new${x.changed ? `, ${x.changed.toLocaleString('en-US')} changed` : ''}`
  return `${plural(n.matched, 'drug')} matched to an FDA application${n.newly.length ? ` (newly: ${n.newly.join(', ')})` : ''}, ${n.unmatched.toLocaleString('en-US')} not; `
    + `applications ${ch(n.apps)}; submissions ${n.subs.added.toLocaleString('en-US')} new${n.subs.changed ? ` (the list changed for ${plural(n.subs.changed, 'application')})` : ''}; document links ${ch(n.docs)}; ${plural(n.drugsChanged, 'drug row')} updated`
}

// ---- 3. clinicaltrials.gov (ingest/trials.py, and the 2026 condition search)
// the salt or the form at the end of an ingredient's name: trials name the drug without it
const SALT = /(\s+(sodium|disodium|trisodium|potassium|calcium|magnesium|hydrochloride|dihydrochloride|hydrobromide|mesylate|tosylate|maleate|fumarate|hemifumarate|succinate|tartrate|acetate|phosphate|sulfate|citrate|besylate|dimeglumine|meglumine|monohydrate|ophthalmic solution|injection|tablets?|capsules?))+$/i
// the name search for a drug: (ingredient) OR "Brand". A combination's parts joined with AND; a biologic's four-letter
// suffix (-xvfs) dropped, since trials were registered before it existed
export function nameSearch(d) {
  const parts = []
  // the sheet's cells can carry Excel's escaped line break (_x000D_) and line breaks: one space each
  const clean = v => String(v || '').replace(/_x000D_/gi, ' ').replace(/\s+/g, ' ').trim()
  let ing = clean(d.active_ingredient)
  if (ing) {
    ing = ing.replace(/-[a-z]{4}\b/g, '').replace(/[()[\];:/]/g, ' ')
    const pieces = ing.split(/,\s*and\s+|,|\s+and\s+|\s*\+\s*/).map(p => p.trim()).filter(Boolean).map(p => p.replace(SALT, '').trim() || p)
    parts.push(`(${pieces.map(p => `"${p}"`).join(' AND ')})`)
  }
  parts.push(`"${clean(d.name).replace(/[()[\],;:/]/g, ' ').trim()}"`)
  return parts.join(' OR ')
}
// the search a drug was given, to ask again: the condition search of the 2026 drugs, or a name search
const searchOf = s => {
  const m = String(s || '').match(/^Condition: (.*) \| Other terms: (.*)$/)
  return m ? { cond: m[1], term: m[2] } : s ? { intr: s } : null
}
async function trials({ store, stopped, log }) {
  const drugs = needSheet(store, 'drugs'), tr = needSheet(store, 'trials'), links = needSheet(store, 'drug_trials'), res = needSheet(store, 'trial_results')
  const state = JSON.parse(store.get(STATE)?.value || '{}')
  const first = store.db.prepare(`SELECT min(substr(${q(tr, 'fetched_at')}, 1, 10)) AS d FROM ${tr.t}`).get().d
  const since = state.trials_since || first || null
  const began = new Date().toISOString().slice(0, 10)
  const n = { searched: 0, full: [], trials: { added: 0, changed: 0 }, links: 0, results: { added: 0, changed: 0 }, failed: [] }
  const list = store.db.prepare(`SELECT * FROM ${drugs.t} ORDER BY ${q(drugs, 'approval_date')}, _row`).all().map(r => asObject(drugs, r))
  for (const d of list) {
    if (stopped()) break
    const full = d.trials_found == null
    const s = full ? { intr: nameSearch(d) } : searchOf(d.trial_search)
    if (!s || (!full && !since)) continue
    const got = []
    try {
      for await (const record of ctgov.studies({ ...s, updatedSince: full ? null : since })) got.push(record)
    } catch (e) {
      if (e instanceof Refused) throw new StepFailed(`${e.message}; ${plural(n.searched, 'drug')} had been searched`)
      if (e instanceof NotGot) { n.failed.push(d.name); log('trials', d.name, e.message); continue }
      throw e
    }
    store.tx(() => {
      for (const record of got) {
        const row = ctgov.trialRow(record)
        if (!row) continue
        const r = upsert(store, tr, ['nct_id'], { ...row, fetched_at: nowIso() }, { ignore: ['fetched_at'] })
        if (r !== 'same') n.trials[r]++
        if (record.resultsSection) { const x = upsert(store, res, ['nct_id'], { nct_id: row.nct_id, results: pyJson(record.resultsSection) }, { json: ['results'] }); if (x !== 'same') n.results[x]++ }
        if (upsert(store, links, ['drug_id', 'nct_id'], { drug_id: d.id, nct_id: row.nct_id, in_search: 1 }, { insert: { in_sheet: 0 } }) === 'added') n.links++
      }
      const found = full ? got.length : prep(store, `SELECT count(*) AS n FROM ${links.t} WHERE ${q(links, 'drug_id')} = ? AND ${q(links, 'in_search')} = 1`).get(d.id).n
      upsert(store, drugs, ['id'], full ? { id: d.id, trial_search: s.intr, trials_found: found } : { id: d.id, trials_found: found }, { page: true })
    })
    n.searched++
    if (full) n.full.push(`${d.name} (${got.length})`)
  }
  if (!stopped() && !n.failed.length) store.set(STATE, JSON.stringify({ ...state, trials_since: began }), BY)
  const ch = x => `${x.added.toLocaleString('en-US')} new, ${x.changed.toLocaleString('en-US')} changed`
  return `${plural(n.searched, 'drug')} searched${since ? ` (for records changed since ${since})` : ''}${n.full.length ? `; searched for the first time, by name: ${n.full.join(', ')}` : ''}; `
    + `trials ${ch(n.trials)}; ${plural(n.links, 'new link')} from a drug to a trial; posted results ${ch(n.results)}`
    + (n.failed.length ? `; the search failed for ${n.failed.join(', ')} (tried again next time)` : '')
}

// ---- 4. FDA's documents (ingest/documents.py)
const words = t => (String(t).match(/[A-Za-z]{3,}/g) || []).length
const tidy = t => t.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
const FETCHES_COLUMNS = [{ name: 'url', type: 'TEXT' }, { name: 'drug_id', type: 'TEXT' }, { name: 'status', type: 'TEXT' }, { name: 'note', type: 'TEXT' }, { name: 'at', type: 'TEXT' }]
export function fetchesSheet(store, rows = []) {
  return sheetOf(store, 'document_fetches') || (addTable(store, { title: 'Every file the FDA documents were asked for: added, missing (FDA has no such file), failed, or listed (a review package read)',
    filename: sheetFile('document_fetches'), columns: FETCHES_COLUMNS, rows, pageOf: null, note: 'Its rows are for queries (sql); they are not in the keyword search.' }), sheetOf(store, 'document_fetches'))
}
const WEEK = 7 * 86400e3
async function documents({ store, fetcher, stopped, t0 }) {
  const drugs = needSheet(store, 'drugs'), adocs = needSheet(store, 'application_docs'), fdocs = needSheet(store, 'fda_documents')
  const fetches = fetchesSheet(store)
  const statusOf = url => prep(store, `SELECT ${q(fetches, 'status')} AS s, ${q(fetches, 'at')} AS at FROM ${fetches.t} WHERE ${q(fetches, 'url')} = ?`).get(url) || null
  const mark = (url, drug, status, note = null) => upsert(store, fetches, ['url'], { url, drug_id: drug, status, note, at: nowIso() })
  const byFilename = id => prep(store, "SELECT id FROM documents WHERE kind = 'pdf' AND filename = ?").get(id)
  const n = { added: 0, pages: 0, noText: [], partly: 0, missing: 0, failed: [], packages: 0, bytes: 0, drugs: new Set() }
  let stop = null
  const list = store.db.prepare(`SELECT * FROM ${drugs.t} WHERE ${q(drugs, 'application_number')} IS NOT NULL ORDER BY ${q(drugs, 'approval_date')}, _row`).all().map(r => asObject(drugs, r))
  for (const d of list) {
    if (stop || stopped()) break
    const listedDocs = store.db.prepare(`SELECT ${q(adocs, 'doc_type')} AS doc_type, ${q(adocs, 'url')} AS url, ${q(adocs, 'doc_date')} AS doc_date FROM ${adocs.t}
      WHERE ${q(adocs, 'application_number')} = ? AND ${q(adocs, 'submission_type')} = 'ORIG' ORDER BY ${q(adocs, 'doc_type')}`).all(d.application_number)
    const hasReviews = prep(store, `SELECT count(*) AS n FROM ${fdocs.t} WHERE ${q(fdocs, 'drug_id')} = ? AND ${q(fdocs, 'doc_type')} NOT IN ('approval letter', 'label')`).get(d.id).n > 0
    const todo = []
    for (const x of listedDocs) {
      const url = String(x.url || ''), pdf = /\.pdf$/i.test(url)
      if (x.doc_type === 'Letter' && pdf) todo.push({ url, kind: 'approval letter', date: x.doc_date })
      else if (x.doc_type === 'Label' && pdf) todo.push({ url, kind: 'label', date: x.doc_date })
      else if (x.doc_type === 'Summary Review' && pdf) todo.push({ url, kind: 'summary review', date: x.doc_date })
      else if (x.doc_type === 'Review') {
        if (pdf) { todo.push({ url, kind: 'review', date: x.doc_date }); continue }
        // a review package's contents page: read while the drug has no reviews in the library (FDA posts a package
        // whole, weeks or months after the approval), at most once a week
        const st = statusOf(url)
        if (hasReviews || st?.s === 'missing' || (st?.s === 'listed' && Date.now() - Date.parse(st.at) < WEEK)) continue
        let page
        try { page = await fetcher.get(url, 5e6) } catch (e) {
          if (e instanceof Refused) { stop = e.message; break }
          if (e instanceof NotGot) { mark(url, d.id, e instanceof NotFound ? 'missing' : 'failed', `contents page: ${e.message}`); continue }
          throw e
        }
        const files = fda.packageFiles(page.body.toString('utf8'), page.url)
        n.packages++
        mark(url, d.id, 'listed', `${plural(files.length, 'file')} listed`)
        for (const f of files) {
          const [kind, taken] = fda.REVIEW_KINDS[f.key] || [f.key ? `review (${f.key})` : 'review', true]
          if (taken) todo.push({ url: f.url, kind, date: x.doc_date })
        }
      }
    }
    if (stop) break
    const seen = new Set()
    const pending = todo.filter(t => { const f = t.url.split('/').pop().toLowerCase(); if (seen.has(f)) return false; seen.add(f); return true })
      .filter(t => !store.hasUrl(t.url) && !['added', 'missing'].includes(statusOf(t.url)?.s))
    for (const t of pending) {
      if (stopped()) break
      if (n.added + n.missing + n.failed.length >= FDA_MAX_FILES) { stop = `it reached its limit of ${FDA_MAX_FILES.toLocaleString('en-US')} files for one run`; break }
      if (n.bytes >= FDA_TOTAL_MB * 1e6) { stop = `it reached its limit of ${FDA_TOTAL_MB.toLocaleString('en-US')} MB for one run`; break }
      if (Date.now() - t0 > FETCH_MAX_HOURS * 3600e3) { stop = `it ran for its ${FETCH_MAX_HOURS} hours`; break }
      const file = t.url.split('/').pop()
      const id = `${String(d.application_number).toLowerCase()}-${slug(file.replace(/\.pdf$/i, ''))}`
      if (byFilename(id)) { mark(t.url, d.id, 'added', 'already in the library under another address'); continue }
      let r
      try { r = await fetcher.get(t.url, FDA_FILE_MB * 1e6) } catch (e) {
        if (e instanceof Refused) { stop = e.message; break }
        if (e instanceof NotFound) { mark(t.url, d.id, 'missing'); n.missing++; continue }
        if (e instanceof NotGot) { mark(t.url, d.id, 'failed', e instanceof TooBig ? `larger than ${FDA_FILE_MB} MB` : e.message); n.failed.push(file); continue }
        throw e
      }
      n.bytes += r.body.length
      if (r.body.subarray(0, 5).toString() !== '%PDF-') { mark(t.url, d.id, 'failed', 'not a PDF'); n.failed.push(file); continue }
      let pages
      try { pages = (await pdfPages(r.body, { layout: true })).pages.map(tidy) } catch (e) { mark(t.url, d.id, 'failed', String(e.message || e).slice(0, 200)); n.failed.push(file); continue }
      if (!pages.length) { mark(t.url, d.id, 'failed', 'no pages'); n.failed.push(file); continue }
      const bare = pages.filter(p => words(p) < 25).length
      const title = `${d.name}: ${t.kind[0].toUpperCase()}${t.kind.slice(1)}`
      store.tx(() => {
        const doc = addTextDocument(store, { title: t.date ? `${title}, ${t.date}` : title, filename: id, source_url: t.url, pages: pages.map((text, i) => ({ page: i + 1, text })),
          note: bare ? `${bare} of ${pages.length} pages have no text layer (scanned or redacted); this server cannot read them, so they are stored empty.` : null })
        upsert(store, fdocs, ['study_document'], { library_document: doc.doc_id, study_document: id, drug_id: d.id, drug: d.name, application_number: d.application_number,
          doc_type: t.kind, doc_date: t.date, title, source_url: t.url, pages: pages.length,
          text: { ok: 'readable', partly: 'over half the pages empty', no_text: 'no readable text' }[doc.status] || null })
        mark(t.url, d.id, 'added', `${pages.length} pages`)
        n.added++; n.pages += pages.length; n.drugs.add(d.name)
        if (doc.status === 'no_text') n.noText.push(title)
        if (doc.status === 'partly') n.partly++
      })
    }
  }
  const parts = [n.added ? `${plural(n.added, 'new document')} (${plural(n.pages, 'page')}) on ${plural(n.drugs.size, 'drug')}: ${[...n.drugs].slice(0, 12).join(', ')}${n.drugs.size > 12 ? ', ...' : ''}` : 'no new documents']
  if (n.noText.length) parts.push(`${plural(n.noText.length, 'document')} without readable text, kept with a note (${n.noText.slice(0, 5).join('; ')}${n.noText.length > 5 ? '; ...' : ''})`)
  if (n.partly) parts.push(`${plural(n.partly, 'more document')} with over half the pages empty`)
  if (n.packages) parts.push(`${plural(n.packages, 'review package')} read for their files`)
  if (n.missing) parts.push(`${plural(n.missing, 'file')} FDA lists but does not have`)
  if (n.failed.length) parts.push(`${plural(n.failed.length, 'file')} failed (${n.failed.slice(0, 5).join(', ')}${n.failed.length > 5 ? ', ...' : ''}), tried again next time`)
  if (stop) parts.push(`it stopped early: ${stop}; a second refresh carries on from there`)
  return parts.join('; ')
}

// ---- 5. worked out from what is there
// whether the label FDA approved carries a boxed warning, and its heading (ingest/boxed.py)
export function boxedFrom(name, labels) {
  let boxed = null, about = null
  for (const pages of labels) {
    boxed ??= 0
    const top = pages.slice(0, 3).join(' ')
    if (/boxed\s+warning/i.test(top) || /\bWARNING:(?!\s*TITLE OF WARNING)/.test(top)) {
      boxed = 1
      const m = pages.join(' ').match(/FULL PRESCRIBING INFORMATION\s+WARNINGS?:\s*((?:[A-Z0-9][A-Z0-9,/()\-®™]*\s+)+)/)
      if (m && !about) {
        about = m[1].replace(/\s+/g, ' ').replace(/^[ .:;,-]+|[ .:;,-]+$/g, '')
        const esc = String(name).toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        about = about.replace(new RegExp(`(\\s+(?:[A-Z]|${esc}))+$`), '') || null
      }
    }
  }
  return { boxed, about }
}
const TIMING = [['drug_id', 'TEXT'], ['drug', 'TEXT'], ['approval_date', 'TEXT'], ['nct_id', 'TEXT'], ['title', 'TEXT'], ['phases', 'TEXT'], ['study_type', 'TEXT'],
  ['allocation', 'TEXT'], ['enrollment', 'INTEGER'], ['status', 'TEXT'], ['sponsor_class', 'TEXT'], ['in_sheet', 'INTEGER'], ['in_search', 'INTEGER'], ['start_date', 'TEXT'],
  ['primary_completion_date', 'TEXT'], ['completion_date', 'TEXT'], ['results_first_posted', 'TEXT'], ['started_before_approval', 'INTEGER'],
  ['primary_done_before_approval', 'INTEGER'], ['results_before_approval', 'INTEGER']].map(([name, type]) => ({ name, type }))
// the sheet that times every trial against its drug's approval (the study's view drug_trial_timing), made again from
// the drugs, the trials and the links. Returns its row count.
export function buildTiming(store) {
  const drugs = needSheet(store, 'drugs'), tr = needSheet(store, 'trials'), links = needSheet(store, 'drug_trials')
  let sh = sheetOf(store, 'drug_trial_timing')
  if (!sh) {
    addTable(store, { title: "Each drug's trials, timed against the drug's approval (made again by each refresh)", filename: sheetFile('drug_trial_timing'), columns: TIMING, rows: [], pageOf: null,
      note: 'Its rows are for queries (sql); they are not in the keyword search. A date counts as before when it is on or before the approval date; a trial with no such date is in neither.' })
    sh = sheetOf(store, 'drug_trial_timing')
  }
  // a column the study's database did not have is empty here
  const D = h => drugs.col(h) ? `d.${q(drugs, h)}` : 'NULL', T = h => tr.col(h) ? `t.${q(tr, h)}` : 'NULL', L = h => links.col(h) ? `l.${q(links, h)}` : 'NULL'
  const before = h => `CASE WHEN ${T(h)} IS NULL THEN NULL WHEN ${T(h)} <= ${D('approval_date')} THEN 1 ELSE 0 END`
  return store.tx(() => {
    store.db.prepare(`DELETE FROM ${sh.t}`).run()
    store.db.prepare(`INSERT INTO ${sh.t} (_row, ${TIMING.map(c => q(sh, c.name)).join(', ')})
      SELECT row_number() OVER (ORDER BY ${D('approval_date')}, ${D('name')}, ${T('nct_id')}) + 1, ${L('drug_id')}, ${D('name')}, ${D('approval_date')}, ${T('nct_id')}, ${T('title')}, ${T('phases')},
        ${T('study_type')}, ${T('allocation')}, ${T('enrollment')}, ${T('status')}, ${T('sponsor_class')}, ${L('in_sheet')}, ${L('in_search')}, ${T('start_date')},
        ${T('primary_completion_date')}, ${T('completion_date')}, ${T('results_first_posted')}, ${before('start_date')}, ${before('primary_completion_date')}, ${before('results_first_posted')}
      FROM ${links.t} l JOIN ${drugs.t} d ON d.${q(drugs, 'id')} = l.${q(links, 'drug_id')} JOIN ${tr.t} t ON t.${q(tr, 'nct_id')} = l.${q(links, 'nct_id')}`).run()
    const rows = store.db.prepare(`SELECT count(*) AS n FROM ${sh.t}`).get().n
    store.updateDocument(sh.doc.id, { pages: rows })
    return rows
  })
}
async function derived({ store }) {
  const drugs = needSheet(store, 'drugs'), fdocs = needSheet(store, 'fda_documents')
  let changed = 0, labelled = 0, boxed = 0
  store.tx(() => {
    for (const d of rowsOf(store, drugs)) {
      const docs = store.db.prepare(`SELECT ${q(fdocs, 'library_document')} AS id FROM ${fdocs.t} WHERE ${q(fdocs, 'drug_id')} = ? AND ${q(fdocs, 'doc_type')} = 'label' AND ${q(fdocs, 'library_document')} IS NOT NULL ORDER BY _row`).all(d.id)
      const b = boxedFrom(d.name, docs.map(x => store.pagesOf(x.id).map(p => p.text || '')))
      if (b.boxed != null) { labelled++; boxed += b.boxed }
      if (upsert(store, drugs, ['id'], { id: d.id, boxed_at_approval: b.boxed, boxed_warning_about: b.about }, { page: true }) !== 'same') changed++
    }
  })
  const rows = buildTiming(store)
  return `${plural(labelled, 'drug')} with a label in the library, ${boxed.toLocaleString('en-US')} of them with a boxed warning in it; ${plural(changed, 'drug')} changed there; `
    + `${plural(rows, 'trial of a drug', 'trials of a drug')} timed against the approval`
}
