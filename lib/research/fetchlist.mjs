// Fetching documents from a list of addresses: Fideaux's third job (docs/FIDEAUX.md; docs/BUILDER.md, component 5;
// Luke, Dec 17: "an agent that is given a list of sites and is scraping those sites for documents?").
//
// Fed: addresses, from a column of a sheet in the library or from the agent. A member approves the sites one by one
// before anything is fetched; addresses on a site not approved are listed and left alone. Each address is fetched once
// with the polite fetcher (fetcher.mjs: public addresses only, the site's robots rules kept, a pause between requests
// to one site, a stop on a site that refuses), and what comes back goes into the library as an upload does (a PDF, a
// spreadsheet, or the page itself as a web page). No model, no browsing, no following links: the addresses on the
// list and nothing else. One row per address says what happened: got it, already in the library, refused by the site,
// barred by its robots rules, not found, too big, not a document, failed (and why), or not fetched (site not
// approved, or a limit reached). Limits in lib/config.mjs (FETCH_*).
//
// The interface (lib/fideaux.mjs re-exports it):
//   proposeFetchList({ store, project, cid, input })     -> { id, title, count, sites, invalid }
//   approveSites({ store, proposal, sites, by })          -> { approved, left } (sites: origins, e.g. "https://a.gov")
//   startFetchList({ store, project, user, cid, proposal }) -> { job, addresses }
//   runFetchList (the job runner, kind "fetchlist"), fetchCsv(finds), FETCH_OUTCOME
import { createJob, jobsOf } from '../jobs.mjs'
import { politeFetcher, Refused, Barred, NotFound, TooBig, NotGot } from './fetcher.mjs'
import { ingest } from './ingest.mjs'
import { filenameFor } from './collect.mjs'
import { csv } from './outputs.mjs'
import { FETCH_MAX_ADDRESSES, FETCH_FILE_MB, FETCH_TOTAL_MB, FETCH_MAX_HOURS } from '../config.mjs'

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
export const FETCH_OUTCOME = { got: 'got it', in_library: 'already in the library', refused: 'refused by the site', barred: 'barred by the site\'s robots rules',
  not_found: 'not found', too_big: 'too big', not_document: 'not a document', failed: 'failed', not_approved: 'site not approved', over_limit: 'not fetched: a limit was reached' }
export const FETCH_LIMITS = { addresses: FETCH_MAX_ADDRESSES, file_mb: FETCH_FILE_MB, total_mb: FETCH_TOTAL_MB, hours: FETCH_MAX_HOURS }

const originOf = raw => { try { const u = new URL(raw); return ['http:', 'https:'].includes(u.protocol) ? u.origin : null } catch { return null } }

// ---- the list: from the agent, or from a column of a sheet
function addressList(store, input) {
  if (input.sheet) {
    const doc = store.document(input.sheet.table)
    if (!doc?.sheet_table) throw new Error(`no spreadsheet with id ${input.sheet.table}; library_overview lists them`)
    const col = JSON.parse(doc.columns || '[]').find(c => [c.header, c.name].some(x => String(x).trim().toLowerCase() === String(input.sheet.column || '').trim().toLowerCase()))
    if (!col) throw new Error(`"${doc.title}" has no column "${input.sheet.column}"`)
    let where = ''
    if (input.sheet.rows) {
      const m = String(input.sheet.rows).trim().match(/^(\d+)\s*-\s*(\d+)$/)
      if (!m || +m[1] > +m[2]) throw new Error('rows: give a range of row numbers, e.g. "2-41"')
      where = ` WHERE _row BETWEEN ${+m[1]} AND ${+m[2]}`
    }
    return { from: `the column "${col.header}" of "${doc.title}"`, list: store.db.prepare(`SELECT "${col.name}" AS v FROM ${doc.sheet_table}${where} ORDER BY _row`).all().map(r => r.v) }
  }
  if (!Array.isArray(input.addresses) || !input.addresses.length) throw new Error('give the addresses, or a sheet and the column that holds them')
  return { from: null, list: input.addresses }
}

export function proposeFetchList({ store, project, cid = null, input }) {
  const { from, list } = addressList(store, input)
  const seen = new Set(), addresses = [], invalid = []
  for (const raw of list) {
    const a = String(raw ?? '').trim()
    if (!a || seen.has(a)) continue
    seen.add(a)
    if (originOf(a)) addresses.push(a); else invalid.push(a.slice(0, 300))
  }
  if (!addresses.length) throw new Error(`no web addresses in it${invalid.length ? `; for example "${invalid[0]}"` : ''}`)
  if (addresses.length > FETCH_MAX_ADDRESSES) throw new Error(`that is ${addresses.length.toLocaleString('en-US')} addresses; one list takes at most ${FETCH_MAX_ADDRESSES.toLocaleString('en-US')}: give rows, and propose the rest as a second list`)
  const bySite = new Map()
  for (const a of addresses) { const o = originOf(a); bySite.set(o, (bySite.get(o) || 0) + 1) }
  const sites = [...bySite].map(([origin, count]) => ({ origin, count })).sort((x, y) => y.count - x.count || x.origin.localeCompare(y.origin))
  const title = (String(input.title || '').replace(/\s+/g, ' ').trim() || `Documents from ${plural(addresses.length, 'address', 'addresses')}`).slice(0, 200)
  const spec = { addresses, invalid: invalid.slice(0, 200), invalid_count: invalid.length, sites, from, approved_sites: [] }
  const id = store.addProposal({ conversation_id: cid, title, kind: 'fetch', location: plural(sites.length, 'site'), why: String(input.why || '').slice(0, 1000),
    estimate: plural(addresses.length, 'address', 'addresses'), est_count: addresses.length, spec })
  return { id, title, count: addresses.length, sites, invalid }
}

// a member's yes, site by site: the ticked sites are approved; with none ticked nothing changes
export function approveSites({ store, proposal, sites, by }) {
  const p = store.proposal(proposal)
  if (!p || p.kind !== 'fetch') throw new Error('not a list of addresses')
  if (p.status !== 'proposed') throw new Error(`${p.title} was already ${p.status}`)
  const spec = JSON.parse(p.spec)
  const known = new Set(spec.sites.map(s => s.origin))
  const yes = [...new Set(sites)].filter(o => known.has(o))
  if (!yes.length) return { approved: [], left: spec.sites.map(s => s.origin) }
  store.tx(() => {
    store.setProposalSpec(p.id, { ...spec, approved_sites: yes })
    store.decideProposal(p.id, true, by)
  })
  return { approved: yes, left: spec.sites.map(s => s.origin).filter(o => !yes.includes(o)) }
}

export function startFetchList({ store, project, user, cid = null, proposal }) {
  const p = store.proposal(proposal)
  if (!p || p.kind !== 'fetch' || !p.spec) throw new Error(`no proposed list of addresses with id ${proposal}`)
  if (p.status !== 'approved') throw new Error(`"${p.title}" (id ${p.id}) is ${p.status === 'proposed' ? 'not approved yet: a member approves its sites with the check boxes in the app' : 'declined'}`)
  const started = jobsOf(project.id, 1000).find(j => j.kind === 'fetchlist' && JSON.parse(j.spec).proposal === p.id && !['failed', 'cancelled', 'declined'].includes(j.status))
  if (started) throw new Error(`it has started already: job ${started.n}`)
  const spec = JSON.parse(p.spec)
  const job = createJob({ project, user, cid, kind: 'fetchlist', lane: 'web', title: p.title,
    spec: { proposal: p.id, sites: spec.approved_sites, invalid: spec.invalid, invalid_count: spec.invalid_count, from: spec.from },
    items: [...spec.addresses.map(url => ({ url, proposal_id: p.id, label: url.slice(0, 500) })), ...spec.invalid.map(a => ({ url: null, proposal_id: p.id, label: a }))] })
  if (job.refused) throw new Error(job.refused)
  return { job, addresses: spec.addresses.length }
}

// ---- the job
export async function runFetchList({ job, store, update, stopped, log }) {
  const spec = JSON.parse(job.spec)
  const approved = new Set(spec.sites)
  const fetcher = politeFetcher({ log, refused: store.refusedSites(job.id), onRefuse: (origin, why) => store.addRefusedSite(job.id, origin, why) })
  const t0 = Date.parse(job.started_at || job.created_at) || Date.now()
  let bytes = store.db.prepare('SELECT coalesce(sum(bytes), 0) AS n FROM fetch_finds WHERE job_id = ?').get(job.id).n
  for (;;) {
    if (stopped()) break
    const item = store.nextItem(job.id)
    if (!item) break
    const t = Date.now()
    const put = f => { store.recordFetch(item, { ...f, seconds: (Date.now() - t) / 1000 }); update() }
    if (!item.url) { put({ outcome: 'failed', reason: 'not a web address' }); continue }
    const origin = originOf(item.url)
    if (!approved.has(origin)) { put({ outcome: 'not_approved', reason: `${origin} was not approved` }); continue }
    if (Date.now() - t0 > FETCH_MAX_HOURS * 3600e3) { put({ outcome: 'over_limit', reason: `the job ran for its ${FETCH_MAX_HOURS} hours` }); continue }
    if (bytes > FETCH_TOTAL_MB * 1e6) { put({ outcome: 'over_limit', reason: `the job reached its size limit of ${FETCH_TOTAL_MB} MB` }); continue }
    if (store.hasUrl(item.url)) { put({ outcome: 'in_library' }); continue }
    let r
    try { r = await fetcher.get(item.url, FETCH_FILE_MB * 1e6) }
    catch (e) {
      if (e instanceof Refused) {
        put({ outcome: 'refused', reason: e.message })
        // a refusal stops all work on that site: every address still waiting there is marked the same
        for (const other of store.items(job.id)) if (other.status === 'waiting' && originOf(other.url) === origin) store.recordFetch(other, { outcome: 'refused', reason: e.message })
      } else if (e instanceof Barred) put({ outcome: 'barred', reason: e.message })
      else if (e instanceof NotFound) put({ outcome: 'not_found', reason: e.message })
      else if (e instanceof TooBig) put({ outcome: 'too_big', reason: e.message })
      else if (e instanceof NotGot) put({ outcome: 'failed', reason: e.message })
      else throw e
      continue
    }
    bytes += r.body.length
    // only what an upload would take as a document: a PDF, a spreadsheet, or a web page. A plain text file is not taken,
    // even with commas in it (an upload named .txt with commas would be read as a table)
    const name = filenameFor(r.url, r.type)
    const isPdf = r.body.subarray(0, 5).toString() === '%PDF-'
    const sheetLike = /^(text\/csv|text\/tab-separated-values|application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet)$/.test(r.type) || /\.(csv|tsv|xlsx)$/i.test(name)
    if (!isPdf && !sheetLike && !/html/.test(r.type)) { put({ outcome: 'not_document', reason: `the site sent ${r.type || 'a file of no stated kind'}, not a PDF, a spreadsheet or a web page`, bytes: r.body.length }); continue }
    const res = await ingest(store, [{ filename: name, data: r.body, mime: r.type, url: r.url }], 'Collected', { job_id: job.id })
    const d = res.details[0] || {}
    if (d.result === 'added') put({ outcome: 'got', doc_id: d.doc_id ?? store.db.prepare('SELECT id FROM documents WHERE job_id = ? ORDER BY id DESC LIMIT 1').get(job.id)?.id, bytes: r.body.length,
      reason: d.status && d.status !== 'ok' ? (d.status === 'no_text' ? 'no readable text: probably a scan' : 'some pages have no readable text') : null })
    else if (d.result === 'duplicate') put({ outcome: 'in_library', reason: `the same file is already in the library (${d.same_as})`, bytes: r.body.length })
    else if (d.result === 'not_taken') put({ outcome: 'not_document', reason: `the site sent ${r.type || 'a file of no stated kind'}, not a PDF, a spreadsheet or a web page`, bytes: r.body.length })
    else put({ outcome: 'failed', reason: d.why || 'it could not be read', bytes: r.body.length })
  }
  // the report, in plain words
  const counts = store.db.prepare('SELECT outcome, count(*) AS n FROM fetch_finds WHERE job_id = ? GROUP BY outcome').all(job.id)
  const n = Object.fromEntries(counts.map(c => [c.outcome, c.n]))
  const total = counts.reduce((s, c) => s + c.n, 0)
  const parts = [`Of ${plural(total, 'address', 'addresses')}, it got ${(n.got || 0).toLocaleString('en-US')} into the library.`]
  const rest = Object.keys(FETCH_OUTCOME).filter(k => k !== 'got' && n[k]).map(k => `${FETCH_OUTCOME[k]} ${n[k].toLocaleString('en-US')}`)
  if (rest.length) parts.push(`The others: ${rest.join(', ')}. Each address and what happened to it is on the job's page and in its CSV.`)
  return parts.join(' ')
}

// the rows as CSV: every address with what happened to it
export function fetchCsv(finds) {
  return csv(['address', 'outcome', 'why', 'document_id', 'bytes'], finds.map(f => [f.url, FETCH_OUTCOME[f.outcome], f.reason ?? '', f.doc_id ?? '', f.bytes ?? '']))
}
