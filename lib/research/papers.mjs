// A paper search: for the rows of a spreadsheet of studies already in the library, find each study's paper and bring
// it in. Our own code, not a model with a shell. Per row:
// 1. the DOI: from the row when it has one; else looked up by title (and first author) in Crossref, then OpenAlex,
//    and taken only when the title matches (and the year, and the author when the title is not an exact match);
// 2. an open copy: OpenAlex's locations, Unpaywall (only when the server has a contact address set: it requires one),
//    Semantic Scholar, Europe PMC, and the citation_pdf_url meta tag on the DOI's landing page, asked in that order
//    and only until a file is got;
// 3. the file is fetched through the polite fetcher (robots.txt, the delay per site, a refusal stops work on that
//    site); the lookup services themselves are asked at their own published rates (SERVICES below);
// 4. the row's title must be on the file's first pages (the same text extraction as ingest); a file that fails is
//    not kept;
// 5. a file that passes goes in through ingest() like an upload, titled with the study's title, and the row is linked
//    to it (study_papers);
// 6. every row keeps its outcome (paper_finds): got it (and from where), already in the library, no DOI found, DOI
//    but no open copy, refused by the site, wrong file, could not get it (with the reason).
// Everything a row needs is read from the store as it goes, and a row's outcome, its link and its item are written in
// one transaction, so a job that the server restarts carries on from its first row not done.
import { politeFetcher, checkUrl, request, Refused, NotGot, Barred, USER_AGENT } from './fetcher.mjs'
import { ingest, pdfPages } from './ingest.mjs'
import { PAPERS_FILE_MB, PAPERS_TOTAL_MB, CONTACT_EMAIL, PAPER_LOOKUP_URL } from '../config.mjs'

// The lookup services and the least time between two requests to each, within what each documents for clients
// without a key: Crossref's public pool allows 5 a second, one at a time; OpenAlex 10 a second; Semantic Scholar's
// pool without a key is shared by everyone, so about one a second; Europe PMC asks for reasonable use; Unpaywall
// 100,000 a day, with an email address. PAPER_LOOKUP_URL replaces every base address in checks.
const SERVICES = {
  crossref: { name: 'Crossref', base: 'https://api.crossref.org', gap: 250 },
  openalex: { name: 'OpenAlex', base: 'https://api.openalex.org', gap: 200 },
  unpaywall: { name: 'Unpaywall', base: 'https://api.unpaywall.org', gap: 200 },
  s2: { name: 'Semantic Scholar', base: 'https://api.semanticscholar.org', gap: 1100 },
  epmc: { name: 'Europe PMC', base: 'https://www.ebi.ac.uk/europepmc/webservices/rest', gap: 250 },
}
const baseOf = k => PAPER_LOOKUP_URL ? `${PAPER_LOOKUP_URL}/${k}` : SERVICES[k].base
const DOI_BASE = () => PAPER_LOOKUP_URL ? `${PAPER_LOOKUP_URL}/doi` : 'https://doi.org'
const EPMC_PDF = () => PAPER_LOOKUP_URL ? `${PAPER_LOOKUP_URL}/epmc-pdf` : 'https://europepmc.org/backend/ptpmcrender.fcgi'
const FIRST_PAGES = 3          // the title must be on one of these
const PUBLISHER = "the publisher's page"

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
const sleep = ms => new Promise(r => setTimeout(r, ms))
const enc = encodeURIComponent
const encDoi = doi => doi.split('/').map(enc).join('/')
const mailto = () => CONTACT_EMAIL ? `&mailto=${enc(CONTACT_EMAIL)}` : ''
class ServiceDown extends Error {}            // a lookup service could not be asked: go on without it

// ---- words and titles
const fold = s => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#?\w+;/g, ' ')
  .normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
// letters and digits only: case, accents, punctuation, spaces, line breaks and hyphenation all fall away
export const letters = s => fold(s).replace(/[^\p{L}\p{N}]+/gu, '')
const words = s => fold(s).match(/[\p{L}\p{N}]+/gu) || []

// Is this the same title? exact: the same letters; else nearly the same words (one or two differ), or the shorter is
// the longer without its subtitle (and long enough to mean something on its own).
export function sameTitle(a, b) {
  const la = letters(a), lb = letters(b)
  if (!la || !lb) return { ok: false, exact: false }
  if (la === lb) return { ok: true, exact: true }
  const [s, l] = la.length <= lb.length ? [la, lb] : [lb, la]
  if (s.length >= 30 && l.startsWith(s)) return { ok: true, exact: false }
  const wa = words(a), wb = words(b), count = new Map()
  for (const w of wa) count.set(w, (count.get(w) || 0) + 1)
  let common = 0
  for (const w of wb) if (count.get(w)) { common++; count.set(w, count.get(w) - 1) }
  return { ok: wa.length >= 4 && 2 * common / (wa.length + wb.length) >= 0.9, exact: false }
}

// Is the title on the file's first pages? The whole title, or (a long one) the part before its subtitle.
export function titleInPages(title, pages) {
  const text = letters(pages.slice(0, FIRST_PAGES).join('\n'))
  const t = letters(title)
  if (!t || !text) return false
  if (text.includes(t)) return true
  const main = letters(String(title).split(/:\s|\s[-–—]\s|\?\s/)[0])
  return main.length >= 30 && main !== t && text.includes(main)
}

export function cleanDoi(s) {
  const m = String(s ?? '').match(/10\.\d{4,9}\/[^\s"<>]+/)
  if (!m) return null
  let d = m[0].replace(/[.,;]+$/, '')
  while (d.endsWith(')') && (d.match(/\(/g) || []).length < (d.match(/\)/g) || []).length) d = d.slice(0, -1)
  return d.toLowerCase()
}
// the first author's surname, from "Smith, J.; Jones, K.", "J. Smith and K. Jones", "Smith J, Jones K"
export function firstSurname(s) {
  const first = String(s ?? '').split(/;|\s+and\s+|\s*&\s*|\n/i)[0].trim()
  if (!first) return null
  if (first.includes(',')) return first.split(',')[0].trim() || null
  const parts = first.split(/\s+/).filter(Boolean)
  if (parts.length === 1) return parts[0]
  const last = parts[parts.length - 1].replace(/\./g, '')
  return last.length <= 2 && last === last.toUpperCase() ? parts[0] : parts[parts.length - 1]
}
const yearOf = s => { const m = String(s ?? '').match(/\b(1[6-9]\d\d|20\d\d)\b/); return m ? Number(m[1]) : null }

// the candidate that is this study, or null
function pick(row, cands) {
  for (const c of cands) {
    if (!c.doi) continue
    const m = c.titles.map(t => sameTitle(row.title, t)).find(x => x.ok)
    if (!m) continue
    if (row.year && c.year && Math.abs(row.year - c.year) > 1) continue
    if (!m.exact && row.author && c.authors.length && !c.authors.some(a => letters(a).includes(letters(row.author)))) continue
    return c
  }
  return null
}

// ---- the lookup services, each at its own pace; 404 is "not there" (null)
function lookups(log) {
  const next = {}
  const ua = CONTACT_EMAIL ? `${USER_AGENT.replace(/\)$/, '')}; mailto:${CONTACT_EMAIL})` : USER_AGENT
  return async function get(k, rest) {
    const name = SERVICES[k].name
    let url = baseOf(k) + rest
    for (let attempt = 0, hops = 0; attempt < 4;) {
      const wait = (next[k] || 0) - Date.now()
      if (wait > 0) await sleep(wait)
      next[k] = Date.now() + SERVICES[k].gap
      let r
      try { r = await request(await checkUrl(url), 20e6, { Accept: 'application/json', 'User-Agent': ua }) }
      catch (e) { attempt++; if (attempt < 4) { await sleep(2000 * attempt); continue } throw new ServiceDown(`${name} could not be reached`) }
      log('lookup', k, r.status, url.slice(0, 160))
      if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location && hops < 3) { url = new URL(r.headers.location, url).href; hops++; continue }
      if (r.status === 404) return null
      if (r.status === 429 || r.status >= 500) {
        attempt++
        const after = Number(r.headers['retry-after'])
        next[k] = Date.now() + Math.min(60, after > 0 ? after : 5 * attempt) * 1000
        continue
      }
      if (r.status !== 200) throw new ServiceDown(`${name} answered ${r.status}`)
      try { return JSON.parse(r.body.toString('utf8')) } catch { throw new ServiceDown(`${name} sent an answer that could not be read`) }
    }
    throw new ServiceDown(`${name} was busy and asked us to wait`)
  }
}

// ---- finding the DOI by title
const crossrefCands = j => (j?.message?.items || []).map(it => ({
  doi: cleanDoi(it.DOI), year: it.issued?.['date-parts']?.[0]?.[0] || null,
  titles: [...(it.title || []).slice(0, 1), ...(it.title?.[0] && it.subtitle?.[0] ? [`${it.title[0]}: ${it.subtitle[0]}`] : [])],
  authors: (it.author || []).map(a => a.family || a.name || '').filter(Boolean),
}))
const openalexCand = w => w && ({ doi: cleanDoi(w.doi), year: w.publication_year || null, titles: [w.display_name || w.title || ''].filter(Boolean),
  authors: (w.authorships || []).map(a => a.author?.display_name || '').filter(Boolean), work: w })

// ---- where open copies are listed: each gives file addresses, best first
function openalexPdfs(w) {
  if (!w) return []
  const locs = [w.best_oa_location, ...(w.locations || [])].filter(l => l && (l.is_oa ?? true))
  return [...locs.map(l => l.pdf_url), w.open_access?.oa_url && /\.pdf($|\?)/i.test(w.open_access.oa_url) ? w.open_access.oa_url : null]
}
const unpaywallPdfs = j => j ? [j.best_oa_location?.url_for_pdf, ...(j.oa_locations || []).map(l => l.url_for_pdf)] : []
const s2Pdfs = j => j ? [j.openAccessPdf?.url] : []
function epmcPdfs(j) {
  const r = j?.resultList?.result?.[0]
  if (!r) return []
  const listed = (r.fullTextUrlList?.fullTextUrl || []).filter(u => u.documentStyle === 'pdf' && ['OA', 'F'].includes(u.availabilityCode)).map(u => u.url)
  if (r.pmcid && (r.isOpenAccess === 'Y' || r.inPMC === 'Y')) listed.push(`${EPMC_PDF()}?accid=${enc(r.pmcid)}&blobtype=pdf`)
  return listed
}
// the citation_pdf_url meta tag a scholarly landing page carries
export function citationPdf(html, base) {
  for (const m of String(html).matchAll(/<meta\b[^>]*>/gi)) {
    const attr = n => (m[0].match(new RegExp(`\\b${n}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i')) || [])
    const name = attr('name')[2] ?? attr('name')[3] ?? attr('property')[2] ?? attr('property')[3] ?? ''
    if (!/^citation_pdf_url$/i.test(name.trim())) continue
    const c = (attr('content')[2] ?? attr('content')[3] ?? '').replace(/&amp;/g, '&').trim()
    try { return new URL(c, base).href } catch {}
  }
  return null
}
const clean = list => [...new Set(list.filter(u => typeof u === 'string' && /^https?:\/\//i.test(u)).map(u => u.trim()))]
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return u } }
// a refusal, short, for a row's reason: "europepmc.org refused us (403)"
function refusedWhy(url, e) {
  const code = (String(e.message).match(/\((\d{3})\)/) || [])[1]
  return e instanceof Barred ? `${hostOf(url)} asks robots not to fetch it`
    : /robot check|challenge|captcha/i.test(e.message) ? `${hostOf(url)} showed a check for robots`
    : /robots\.txt/.test(e.message) ? `${hostOf(url)} could not be asked (its robots.txt did not answer)`
    : `${hostOf(url)} refused us${code ? ` (${code})` : ''}`
}

// ---- the job
export async function runPapers({ job, store, update, stopped, log }) {
  const spec = JSON.parse(job.spec)            // { doc_id, columns: { title, authors, year, doi }, rows, count }
  const sheet = store.document(spec.doc_id)
  if (!sheet?.sheet_table) throw new Error('the spreadsheet is no longer in the library')
  const cols = JSON.parse(sheet.columns || '[]').map(c => c.name)
  for (const k of Object.values(spec.columns)) if (k && !cols.includes(k)) throw new Error(`the spreadsheet has no column ${k}`)
  const getRow = store.db.prepare(`SELECT * FROM ${sheet.sheet_table} WHERE _row = ?`)
  const fetcher = politeFetcher({ log, refused: store.refusedSites(job.id), onRefuse: (origin, why) => store.addRefusedSite(job.id, origin, why) })
  const api = lookups(log)
  const ctx = { job, store, sheet, fetcher, api, log }
  for (;;) {
    if (stopped()) break
    const item = store.nextItem(job.id)
    if (!item) break
    const t0 = Date.now()
    const r = getRow.get(item.row) || {}
    const row = { title: String(r[spec.columns.title] ?? '').replace(/\s+/g, ' ').trim(), author: spec.columns.authors ? firstSurname(r[spec.columns.authors]) : null,
      year: spec.columns.year ? yearOf(r[spec.columns.year]) : null, doi: spec.columns.doi ? cleanDoi(r[spec.columns.doi]) : null }
    let f
    try { f = await findOne(ctx, item, row) }
    catch (e) {
      if (e instanceof NotGot || e instanceof ServiceDown || e instanceof Refused) f = { outcome: 'failed', reason: e.message }
      else throw e
    }
    store.recordPaper(item, { title: row.title, doi: row.doi, ...f, seconds: (Date.now() - t0) / 1000 })
    update()
  }
  return report(store, job)
}

async function findOne(ctx, item, row) {
  const { job, store, sheet, fetcher, api, log } = ctx
  if (!row.title) return { outcome: 'failed', reason: 'the row has no title' }
  const notes = []                             // lookup services that could not be asked, for the reason
  const ask = async (k, rest) => { try { return await api(k, rest) } catch (e) { if (e instanceof ServiceDown) { notes.push(e.message); return null } throw e } }
  const linked = store.studyDoc(sheet.id, item.row)
  if (linked) return { outcome: 'in_library', doi: row.doi || linked.doi, doc_id: linked.doc_id, reason: 'this row is already linked to its paper in the library' }

  // 1. the DOI
  let doi = row.doi, doiFrom = doi ? 'sheet' : null, work = null
  if (!doi) {
    const cr = await ask('crossref', `/works?query.bibliographic=${enc(row.title)}${row.author ? `&query.author=${enc(row.author)}` : ''}&rows=5&select=DOI,title,subtitle,author,issued${mailto()}`)
    const c = pick(row, crossrefCands(cr))
    if (c) { doi = c.doi; doiFrom = 'crossref' }
    else {
      const oa = await ask('openalex', `/works?search=${enc(row.title)}&per-page=5${mailto()}`)
      const o = pick(row, (oa?.results || []).map(openalexCand))
      if (o) { doi = o.doi; doiFrom = 'openalex'; work = o.work }
    }
    if (!doi) return { outcome: 'no_doi', reason: notes.length ? `no DOI found; ${notes.join('; ')}` : 'no confident match for the title in Crossref or OpenAlex' }
  }
  const base = { doi, doi_from: doiFrom }
  const known = store.docForDoi(doi)
  if (known) return { ...base, outcome: 'in_library', doc_id: known.doc_id, reason: 'the paper with this DOI is already in the library' }

  // 2-5. open copies, one place at a time, until a file passes
  const tried = new Set(), misses = []        // misses: { kind: wrong | refused | failed, why, url }
  const prefetched = new Map()                 // the landing page itself was a PDF
  const places = [
    ['OpenAlex', async () => openalexPdfs(work || await ask('openalex', `/works/doi:${encDoi(doi)}${mailto() ? `?${mailto().slice(1)}` : ''}`))],
    ...(CONTACT_EMAIL ? [['Unpaywall', async () => unpaywallPdfs(await ask('unpaywall', `/v2/${encDoi(doi)}?email=${enc(CONTACT_EMAIL)}`))]] : []),
    ['Semantic Scholar', async () => s2Pdfs(await ask('s2', `/graph/v1/paper/DOI:${encDoi(doi)}?fields=openAccessPdf`))],
    ['Europe PMC', async () => epmcPdfs(await ask('epmc', `/search?query=${enc(`DOI:"${doi}"`)}&format=json&resultType=core&pageSize=1`))],
    [PUBLISHER, async () => {
      try {
        const r = await fetcher.get(`${DOI_BASE()}/${encDoi(doi)}`, PAPERS_FILE_MB * 1e6)
        if (r.body.subarray(0, 5).toString() === '%PDF-') { prefetched.set(r.url, r); return [r.url] }
        const u = /html/.test(r.type) ? citationPdf(r.body.toString('utf8'), r.url) : null
        return u ? [u] : []
      } catch (e) {
        if (!(e instanceof NotGot || e instanceof Refused)) throw e
        notes.push(`${PUBLISHER} could not be read (${e.message})`)
        return []
      }
    }],
  ]
  for (const [source, list] of places) {
    for (const url of clean(await list())) {
      if (tried.has(url)) continue
      tried.add(url)
      const there = store.docByUrl(url)
      if (there) return { ...base, outcome: 'in_library', doc_id: there.id, url, reason: 'this file is already in the library' }
      if (store.jobTake(job.id).bytes > PAPERS_TOTAL_MB * 1e6) return { ...base, outcome: 'failed', reason: `not fetched: the search reached its limit of ${PAPERS_TOTAL_MB.toLocaleString('en-US')} MB` }
      let r, at = url               // the address asked for: kept as the file's address (redirects can end at one-time links)
      try { r = prefetched.get(url) || await fetcher.get(url, PAPERS_FILE_MB * 1e6) }
      catch (e) {
        if (e instanceof Refused || e instanceof Barred) { misses.push({ kind: 'refused', why: refusedWhy(url, e), url }); continue }
        if (e instanceof NotGot) { misses.push({ kind: 'failed', why: `${hostOf(url)}: ${e.message}`, url }); continue }
        throw e
      }
      // a page instead of the file: follow its citation_pdf_url once
      if (r.body.subarray(0, 5).toString() !== '%PDF-' && /html/.test(r.type)) {
        const u = citationPdf(r.body.toString('utf8'), r.url)
        if (u && !tried.has(u)) {
          tried.add(u)
          at = u
          try { r = await fetcher.get(u, PAPERS_FILE_MB * 1e6) }
          catch (e) {
            if (e instanceof Refused || e instanceof Barred) { misses.push({ kind: 'refused', why: refusedWhy(u, e), url: u }); continue }
            if (e instanceof NotGot) { misses.push({ kind: 'failed', why: `${hostOf(u)}: ${e.message}`, url: u }); continue }
            throw e
          }
        }
      }
      if (r.body.subarray(0, 5).toString() !== '%PDF-') {
        misses.push({ kind: 'failed', why: `${hostOf(at)}: the address gave ${/html/.test(r.type) ? 'a web page' : 'a file'} that is not a PDF`, url: at })
        continue
      }
      if (store.docByUrl(at)) return { ...base, outcome: 'in_library', doc_id: store.docByUrl(at).id, url: at, reason: 'this file is already in the library' }
      let read
      try { read = await pdfPages(r.body) }
      catch (e) { misses.push({ kind: 'failed', why: `${hostOf(at)}: the PDF could not be read`, url: at }); continue }
      if (!titleInPages(row.title, read.pages)) {
        log('wrong file', item.row, at)
        misses.push({ kind: 'wrong', why: `${hostOf(at)}: the title is not on its first pages`, url: at })
        continue
      }
      const name = `${doi.replace(/[^\w.-]+/g, '_').slice(0, 140)}.pdf`
      const res = await ingest(store, [{ filename: name, data: r.body, mime: 'application/pdf', url: at, read, title: row.title.slice(0, 300) }], 'Found', { job_id: job.id })
      const d = res.details[0] || {}
      if (d.result === 'added') return { ...base, outcome: 'got', source, url: at, doc_id: d.doc_id }
      if (d.result === 'duplicate') {
        const same = store.docBySha(d.sha256)
        // the same job got it before a restart cut it off: it is this row's
        if (same && same.job_id === job.id && same.source_url === at) return { ...base, outcome: 'got', source, url: at, doc_id: same.id }
        return { ...base, outcome: 'in_library', url: at, doc_id: same?.id ?? null, reason: `the same file is already in the library (${d.same_as})` }
      }
      misses.push({ kind: 'failed', why: `${hostOf(at)}: ${d.why || 'it could not be added'}`, url: at })
    }
  }
  const of = k => misses.filter(m => m.kind === k)
  const say = list => list.slice(0, 2).map(m => m.why).join('; ') + (list.length > 2 ? `; and ${list.length - 2} more` : '')
  if (of('wrong').length) return { ...base, outcome: 'wrong_file', url: of('wrong')[0].url, reason: `the open copy found is not this paper (${say(of('wrong'))}); it was not kept` }
  if (of('refused').length) return { ...base, outcome: 'refused', url: of('refused')[0].url, reason: say(of('refused')) }
  if (of('failed').length) return { ...base, outcome: 'failed', url: of('failed')[0].url, reason: say(of('failed')) }
  const asked = ['OpenAlex', CONTACT_EMAIL && 'Unpaywall', 'Semantic Scholar', 'Europe PMC'].filter(Boolean)
  return { ...base, outcome: 'no_open_copy', reason: `no open copy listed by ${asked.join(', ')} or ${PUBLISHER}${notes.length ? `; ${notes.join('; ')}` : ''}` }
}

// ---- the report, in plain words
export const OUTCOME = { got: 'Got it', in_library: 'Already in the library', no_doi: 'No DOI found', no_open_copy: 'No open copy', refused: 'Refused by the site',
  wrong_file: 'Wrong file, not kept', failed: 'Could not get it' }
export function report(store, job) {
  const finds = store.db.prepare('SELECT outcome, source FROM paper_finds WHERE job_id = ?').all(job.id)
  const n = k => finds.filter(f => f.outcome === k).length
  const total = store.itemCounts(job.id).total || 0
  const parts = []
  const got = finds.filter(f => f.outcome === 'got')
  const by = new Map()
  for (const f of got) by.set(f.source, (by.get(f.source) || 0) + 1)
  parts.push(got.length ? `Of ${plural(total, 'row')}, it got ${plural(got.length, 'paper')} (${[...by].sort((a, b) => b[1] - a[1]).map(([s, k]) => `${k} from ${s}`).join(', ')}).`
    : `Of ${plural(total, 'row')}, it got no papers.`)
  if (n('in_library')) parts.push(`The paper for ${plural(n('in_library'), 'row was', 'rows were')} already in the library.`)
  if (n('no_doi')) parts.push(`No DOI could be found for ${plural(n('no_doi'), 'row')}.`)
  if (n('no_open_copy')) parts.push(`${plural(n('no_open_copy'), 'row has', 'rows have')} a DOI but no open copy.`)
  if (n('refused')) {
    const sites = [...new Set(Object.keys(store.refusedSites(job.id)).map(hostOf))]
    parts.push(`For ${plural(n('refused'), 'row')} the sites holding a copy refused us.${sites.length ? ` Sites that refused during the search: ${sites.slice(0, 8).join(', ')}${sites.length > 8 ? ` and ${sites.length - 8} more` : ''}.` : ''}`)
  }
  if (n('wrong_file')) parts.push(`For ${plural(n('wrong_file'), 'row')} the file found was not the paper, so it was not kept.`)
  if (n('failed')) parts.push(`${plural(n('failed'), 'row')} could not be got for other reasons.`)
  const left = total - finds.length
  if (left > 0) parts.push(`${plural(left, 'row was', 'rows were')} not reached.`)
  if (finds.length > got.length + n('in_library')) parts.push('The job page lists every row with its DOI and what happened.')
  return parts.join(' ')
}

// the rows as CSV, for download
export function papersCsv(rows) {
  const cell = v => { const t = String(v ?? ''); return /[",\n\r]/.test(t) || /^[=+\-@]/.test(t) ? `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"` : t }
  const head = ['row', 'title', 'doi', 'doi_found_in', 'outcome', 'found_at', 'file_address', 'document_id', 'reason']
  const from = { sheet: 'the spreadsheet', crossref: 'Crossref', openalex: 'OpenAlex' }
  const body = rows.map(r => [r.row, r.title || r.label, r.doi, from[r.doi_from] || '', r.outcome ? OUTCOME[r.outcome] : 'Not reached', r.source, r.url, r.doc_id, r.reason])
  return [head, ...body].map(x => x.map(cell).join(',')).join('\r\n') + '\r\n'
}

// ---- for the agent's tools: a sheet's column by its name or its header
export function resolveColumn(doc, given) {
  if (given == null || given === '') return null
  const cols = JSON.parse(doc.columns || '[]')
  const g = String(given).trim().toLowerCase()
  const c = cols.find(c => c.name === g) || cols.find(c => c.header.trim().toLowerCase() === g)
  if (!c) throw new Error(`the sheet has no column "${given}"; its columns are ${cols.map(c => `"${c.header}"`).join(', ')}`)
  return c
}
