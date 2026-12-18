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
// 6. with no open copy: a key the project has for the publisher (Elsevier's Article Retrieval API), then, when the
//    proposal said so and the server has a browser, the institution's access: a real browser on the university
//    network opens the article's page and its own PDF link (viaBrowser);
// 7. every row keeps its outcome (paper_finds): got it (and from where), got it through the institution's access,
//    already in the library, no DOI found, DOI but no open copy, no access (the publisher gave the abstract), needs a
//    key, stopped at the site's check (needs a person), refused by the site, wrong file, could not get it.
// Everything a row needs is read from the store as it goes, and a row's outcome, its link and its item are written in
// one transaction, so a job that the server restarts carries on from its first row not done.
import { politeFetcher, checkUrl, request, Refused, NotGot, Barred, USER_AGENT } from './fetcher.mjs'
import { fromCrossref, fromOpenAlex, authorName } from '../bib.mjs'
import { ingest, pdfPages } from './ingest.mjs'
import { launch, looksLikeCheck, looksLikeSignIn, pdfLinksFor } from './browser.mjs'
import { keyFor } from '../keys.mjs'
import { openalexAuth, keyRefused, keyWasRefused } from './openalex.mjs'
import { PAPERS_FILE_MB, PAPERS_TOTAL_MB, CONTACT_EMAIL, PAPER_LOOKUP_URL, BROWSER, BROWSER_VISIBLE, BROWSER_GAP_S, LIBRARY_PROXY } from '../config.mjs'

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

// ---- the lookup services, each at its own pace for the whole server (every caller shares NEXT: a paper search, the
// Reviewer); each question reserves its turn before it waits, so two callers never ask one service at once. 404 is
// "not there" (null).
const NEXT = {}
const turn = async (k, gap) => {
  const at = Math.max(Date.now(), NEXT[k] || 0)
  NEXT[k] = at + gap
  if (at > Date.now()) await sleep(at - Date.now())
}
function lookups(log) {
  const next = NEXT
  const ua = CONTACT_EMAIL ? `${USER_AGENT.replace(/\)$/, '')}; mailto:${CONTACT_EMAIL})` : USER_AGENT
  return async function get(k, rest) {
    const name = SERVICES[k].name
    let url = baseOf(k) + rest, keyless = false
    for (let attempt = 0, hops = 0; attempt < 4;) {
      await turn(k, SERVICES[k].gap)
      let r
      // OpenAlex's key, in a header and only to OpenAlex itself (not to a host a redirect points to)
      const auth = k === 'openalex' && !keyless && url.startsWith(baseOf(k)) ? openalexAuth() : {}
      try { r = await request(await checkUrl(url), 20e6, { Accept: 'application/json', 'User-Agent': ua, ...auth }) }
      catch (e) { attempt++; if (attempt < 4) { await sleep(2000 * attempt); continue } throw new ServiceDown(`${name} could not be reached`) }
      log('lookup', k, r.status, url.slice(0, 160))
      if (auth.Authorization && keyRefused(r.status, r.body)) { keyWasRefused(r.status); keyless = true; continue }
      if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location && hops < 3) { url = new URL(r.headers.location, url).href; hops++; continue }
      if (r.status === 404) return null
      if (r.status === 429 || r.status >= 500) {
        attempt++
        const after = Number(r.headers['retry-after'])
        next[k] = Math.max(next[k] || 0, Date.now() + Math.min(60, after > 0 ? after : 5 * attempt) * 1000)   // never earlier than a turn already reserved
        continue
      }
      if (r.status !== 200) throw new ServiceDown(`${name} answered ${r.status}`)
      try { return JSON.parse(r.body.toString('utf8')) } catch { throw new ServiceDown(`${name} sent an answer that could not be read`) }
    }
    throw new ServiceDown(`${name} was busy and asked us to wait`)
  }
}

// ---- the row's full reference (a reference of lib/bib.mjs), kept with its outcome: what the lookup services say about
// the paper as they are asked for its DOI and its copies. The first answer stays; a later one fills what it lacked.
const empty = v => v == null || v === '' || (Array.isArray(v) && !v.length)
function noteRef(row, ref) {
  if (!ref) return
  row.ref ??= {}
  for (const [k, v] of Object.entries(ref)) if (!empty(v) && empty(row.ref[k])) row.ref[k] = v
}

// ---- finding the DOI by title
const crossrefCands = j => (j?.message?.items || []).map(it => ({
  doi: cleanDoi(it.DOI), year: it.issued?.['date-parts']?.[0]?.[0] || null,
  titles: [...(it.title || []).slice(0, 1), ...(it.title?.[0] && it.subtitle?.[0] ? [`${it.title[0]}: ${it.subtitle[0]}`] : [])],
  authors: (it.author || []).map(a => a.family || a.name || '').filter(Boolean), item: it,
}))
const openalexCand = w => w && ({ doi: cleanDoi(w.doi), year: w.publication_year || null, titles: [w.display_name || w.title || ''].filter(Boolean),
  authors: (w.authorships || []).map(a => a.author?.display_name || '').filter(Boolean), work: w })

// ---- for other parts of the suite (the Reviewer), through lib/fideaux.mjs: one service asked at its own pace, and
// the DOI of a work found by its title the way a paper search finds it (Crossref, then OpenAlex; a confident match only)
// The one DOI step, for a paper search's row and for the Reviewer: Crossref, then OpenAlex, a confident match only.
// row: { title, author, year }; ask(service, path) answers null for a service that could not be asked.
// Returns { doi, from, ref, work } (ref: the work's reference, lib/bib.mjs) or null.
async function doiByTitle(row, ask) {
  const cr = await ask('crossref', `/works?query.bibliographic=${enc(row.title)}${row.author ? `&query.author=${enc(row.author)}` : ''}&rows=5&select=DOI,title,subtitle,author,issued,container-title,volume,issue,page,type,publisher,URL${mailto()}`)
  const c = pick(row, crossrefCands(cr))
  if (c) return { doi: c.doi, from: 'crossref', ref: fromCrossref(c.item), work: null }
  const oa = await ask('openalex', `/works?search=${enc(row.title)}&per-page=5${mailto()}`)
  const o = pick(row, (oa?.results || []).map(openalexCand))
  return o ? { doi: o.doi, from: 'openalex', ref: fromOpenAlex(o.work), work: o.work } : null
}
// one question to a service, for other parts of the suite (the Reviewer asks OpenAlex for a paper's own reference list)
export function lookup(k, rest, log = () => {}) { return lookups(log)(k, rest) }
// a work's DOI by its title, for the Reviewer: { doi, from, ref } or { doi: null, notes } (notes: services that could
// not be asked, so "no confident match" and "Crossref was down" are told apart)
export async function findDoi({ title, authors = [], year = null }, log = () => {}) {
  if (!String(title || '').trim()) return { doi: null, notes: ['no title'] }
  const notes = [], api = lookups(log)
  const ask = async (k, rest) => { try { return await api(k, rest) } catch (e) { if (e instanceof ServiceDown) { notes.push(e.message); return null } throw e } }
  const found = await doiByTitle({ title, author: firstSurname(Array.isArray(authors) ? authors[0] || '' : authors) || '', year: yearOf(year) }, ask)
  return found ? { doi: found.doi, from: found.from, ref: found.ref } : { doi: null, notes }
}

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
export async function runPapers({ job, store, project, update, stopped, log }) {
  const spec = JSON.parse(job.spec)            // { doc_id, columns: { title, authors, year, doi }, rows, count }
  const sheet = store.document(spec.doc_id)
  if (!sheet?.sheet_table) throw new Error('the spreadsheet is no longer in the library')
  const cols = JSON.parse(sheet.columns || '[]').map(c => c.name)
  for (const k of Object.values(spec.columns)) if (k && !cols.includes(k)) throw new Error(`the spreadsheet has no column ${k}`)
  const getRow = store.db.prepare(`SELECT * FROM ${sheet.sheet_table} WHERE _row = ?`)
  const fetcher = politeFetcher({ log, refused: store.refusedSites(job.id), onRefuse: (origin, why) => store.addRefusedSite(job.id, origin, why) })
  const api = lookups(log)
  const ctx = { job, store, project, spec, sheet, fetcher, api, log, stopped, browser: null }
  try { await rows(ctx, spec, getRow, update) }
  finally { if (ctx.browser) await ctx.browser.then(x => x.b.close(), () => {}) }
  return report(store, job)
}
async function rows(ctx, spec, getRow, update) {
  const { job, store, stopped } = ctx
  for (;;) {
    if (stopped()) break
    const item = store.nextItem(job.id)
    if (!item) break
    const t0 = Date.now()
    const r = getRow.get(item.row) || {}
    const row = { title: String(r[spec.columns.title] ?? '').replace(/\s+/g, ' ').trim(), author: spec.columns.authors ? firstSurname(r[spec.columns.authors]) : null,
      year: spec.columns.year ? yearOf(r[spec.columns.year]) : null, doi: spec.columns.doi ? cleanDoi(r[spec.columns.doi]) : null }
    // a search over the rows an earlier one left without a copy knows their DOIs already
    const earlier = spec.dois?.[item.row]
    if (!row.doi && earlier) { row.doi = earlier.doi; row.doiFrom = earlier.from }
    let f
    try { f = await findOne(ctx, item, row) }
    catch (e) {
      if (e instanceof Stopping) break
      if (e instanceof NotGot || e instanceof ServiceDown || e instanceof Refused) f = { outcome: 'failed', reason: e.message }
      else throw e
    }
    noteRef(row, store.refForDoi(f.doi || row.doi))     // a row whose paper an earlier row already looked up
    store.recordPaper(item, { title: row.title, doi: row.doi, ...f, ref: row.ref ? JSON.stringify(row.ref) : null, seconds: (Date.now() - t0) / 1000 })
    update()
  }
}

async function findOne(ctx, item, row) {
  const { job, store, sheet, fetcher, api, log } = ctx
  if (!row.title) return { outcome: 'failed', reason: 'the row has no title' }
  const notes = []                             // lookup services that could not be asked, for the reason
  const ask = async (k, rest) => { try { return await api(k, rest) } catch (e) { if (e instanceof ServiceDown) { notes.push(e.message); return null } throw e } }
  const linked = store.studyDoc(sheet.id, item.row)
  if (linked) return { outcome: 'in_library', doi: row.doi || linked.doi, doc_id: linked.doc_id, reason: 'this row is already linked to its paper in the library' }

  // 1. the DOI
  let doi = row.doi, doiFrom = doi ? row.doiFrom || 'sheet' : null, work = null
  if (!doi) {
    const found = await doiByTitle(row, ask)
    if (found) { doi = found.doi; doiFrom = found.from; work = found.work; noteRef(row, found.ref) }
    if (!doi) return { outcome: 'no_doi', reason: notes.length ? `no DOI found; ${notes.join('; ')}` : 'no confident match for the title in Crossref or OpenAlex' }
  }
  const base = { doi, doi_from: doiFrom }
  const known = store.docForDoi(doi)
  if (known) return { ...base, outcome: 'in_library', doc_id: known.doc_id, reason: 'the paper with this DOI is already in the library' }

  // 2-5. open copies, one place at a time, until a file passes
  const tried = new Set(), misses = []        // misses: { kind: wrong | refused | failed, why, url }
  const prefetched = new Map()                 // the landing page itself was a PDF
  const places = [
    ['OpenAlex', async () => { const w = work || await ask('openalex', `/works/doi:${encDoi(doi)}${mailto() ? `?${mailto().slice(1)}` : ''}`); noteRef(row, fromOpenAlex(w)); return openalexPdfs(w) }],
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
      if (overLimit(ctx)) return { ...base, outcome: 'failed', reason: `not fetched: the search reached its limit of ${PAPERS_TOTAL_MB.toLocaleString('en-US')} MB` }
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
      const kept = await keep(ctx, item, row, base, r.body, at, source, 'got')
      if (kept.outcome) return kept
      misses.push(kept)
    }
  }

  // 6. a key the project has for the publisher (Elsevier, Wiley), then 7. the institution's access through the browser.
  // Elsevier and Wiley papers never go to the browser: ScienceDirect shows a CAPTCHA to any automated browser, and
  // Wiley says mining goes through its API, not its site.
  const spec = ctx.spec
  const keyed = publisherOf(doi)
  if (keyed) {
    const got = await viaKey(ctx, item, row, base, keyed)
    if (got.outcome) return got
    misses.push(got)
  } else if (spec.browser && BROWSER) {
    const got = await viaBrowser(ctx, item, row, base)
    if (got.outcome) return got
    misses.push(got)
  } else if (spec.browser) notes.push('the browser on the server is turned off, so the institution\'s access was not used')

  const of = k => misses.filter(m => m.kind === k)
  const say = list => list.slice(0, 2).map(m => m.why).join('; ') + (list.length > 2 ? `; and ${list.length - 2} more` : '')
  if (of('wrong').length) return { ...base, outcome: 'wrong_file', url: of('wrong')[0].url, reason: `the file found is not this paper (${say(of('wrong'))}); it was not kept` }
  if (of('needs_person').length) return { ...base, outcome: 'needs_person', url: of('needs_person')[0].url, reason: say(of('needs_person')) }
  if (of('no_access').length) return { ...base, outcome: 'no_access', url: of('no_access')[0].url, reason: say(of('no_access')) }
  if (of('needs_key').length) return { ...base, outcome: 'needs_key', source: of('needs_key')[0].service, reason: say(of('needs_key')) }
  if (of('refused').length) return { ...base, outcome: 'refused', url: of('refused')[0].url, reason: say(of('refused')) }
  if (of('failed').length) return { ...base, outcome: 'failed', url: of('failed')[0].url, reason: say(of('failed')) }
  const asked = ['OpenAlex', CONTACT_EMAIL && 'Unpaywall', 'Semantic Scholar', 'Europe PMC'].filter(Boolean)
  return { ...base, outcome: 'no_open_copy', reason: `no open copy listed by ${asked.join(', ')} or ${PUBLISHER}${notes.length ? `; ${notes.join('; ')}` : ''}` }
}

const overLimit = ctx => ctx.store.jobTake(ctx.job.id).bytes > PAPERS_TOTAL_MB * 1e6

// A file got by any route: a PDF whose first pages carry the row's title goes into the library, linked to the row.
// Gives the row's outcome, or a miss ({ kind, why, url }) when the file is not kept.
async function keep(ctx, item, row, base, data, at, source, outcome) {
  const { job, store, log } = ctx
  if (data.subarray(0, 5).toString() !== '%PDF-') return { kind: 'failed', why: `${hostOf(at)}: the file is not a PDF`, url: at }
  if (store.docByUrl(at)) return { ...base, outcome: 'in_library', doc_id: store.docByUrl(at).id, url: at, reason: 'this file is already in the library' }
  let read
  try { read = await pdfPages(data) }
  catch { return { kind: 'failed', why: `${hostOf(at)}: the PDF could not be read`, url: at } }
  if (!titleInPages(row.title, read.pages)) {
    log('wrong file', item.row, at)
    return { kind: 'wrong', why: `${hostOf(at)}: the title is not on its first pages`, url: at }
  }
  const name = `${base.doi.replace(/[^\w.-]+/g, '_').slice(0, 140)}.pdf`
  const res = await ingest(store, [{ filename: name, data, mime: 'application/pdf', url: at, read, title: row.title.slice(0, 300) }], 'Found', { job_id: job.id })
  const d = res.details[0] || {}
  if (d.result === 'added') return { ...base, outcome, source, url: at, doc_id: d.doc_id }
  if (d.result === 'duplicate') {
    const same = store.docBySha(d.sha256)
    // the same job got it before a restart cut it off: it is this row's
    if (same && same.job_id === job.id && same.source_url === at) return { ...base, outcome, source, url: at, doc_id: same.id }
    return { ...base, outcome: 'in_library', url: at, doc_id: same?.id ?? null, reason: `the same file is already in the library (${d.same_as})` }
  }
  return { kind: 'failed', why: `${hostOf(at)}: ${d.why || 'it could not be added'}`, url: at }
}

// ---- publishers reached with a key the project has. The key goes in a header only: never in an address, a log line or a
// reason. Without one, the row needs a key.
//
// Elsevier's Article Retrieval API, from the university network. Some journals give a key only the first page: a
// one-page file is not the paper.
//
// Wiley's text-and-data-mining API. Built 2026-12-15 from secondary documentation (Wiley's own page could not be read
// that day: it showed a check for robots), and not yet tried with a real token: the address and the header as two
// university guides give them, a PDF back; at most 60 requests in 10 minutes and one a second, the stricter limit
// they state. Any answer they do not describe fails the row with its status, and nothing else is tried.
const PUBLISHERS = {
  elsevier: { name: 'Elsevier', prefixes: ['10.1016', '10.1006', '10.1053', '10.1054', '10.1067', '10.1078', '10.1383'], hosts: /(^|\.)(sciencedirect\.com|elsevier\.com)$/,
    noKey: 'an Elsevier paper: it comes only with an Elsevier key, which the project does not have (ScienceDirect shows a check to any automated browser, so it is not opened)' },
  wiley: { name: 'Wiley', prefixes: ['10.1111', '10.1002', '10.1046'], hosts: /(^|\.)wiley\.com$/,
    noKey: "a Wiley paper: it comes only with a Wiley text-and-data-mining key, which the project does not have (Wiley asks that mining go through its API, not its site, so the site is not opened)" },
}
export const publisherOf = doi => Object.keys(PUBLISHERS).find(k => PUBLISHERS[k].prefixes.includes(String(doi).split('/')[0])) || null
export const isElsevier = doi => publisherOf(doi) === 'elsevier'
const ELSEVIER_BASE = () => PAPER_LOOKUP_URL ? `${PAPER_LOOKUP_URL}/elsevier` : 'https://api.elsevier.com'
const WILEY_BASE = () => PAPER_LOOKUP_URL ? `${PAPER_LOOKUP_URL}/wiley` : 'https://api.wiley.com'
const KEY_SOURCE = { elsevier: "Elsevier, with the project's key", wiley: "Wiley, with the project's key" }
// the pace of each API, for the whole server
const pace = { elsevier: { gap: 1000, window: 0, max: 0, times: [] }, wiley: { gap: 1000, window: 600_000, max: 60, times: [] } }
async function waitTurn(k) {
  const p = pace[k]
  for (;;) {
    const now = Date.now()
    p.times = p.times.filter(t => now - t < (p.window || p.gap))
    const last = p.times.length ? Math.max(...p.times) : 0
    let wait = last + p.gap - now
    if (p.max && p.times.length >= p.max) wait = Math.max(wait, Math.min(...p.times) + p.window - now)
    if (wait <= 0) { p.times.push(now); return }
    await sleep(Math.min(wait, 1000))
  }
}
async function viaKey(ctx, item, row, base, k) {
  const pub = PUBLISHERS[k]
  const key = keyFor(ctx.project.id, k)
  if (!key) return { kind: 'needs_key', service: pub.name, why: pub.noKey }
  if (overLimit(ctx)) return { kind: 'failed', why: `not fetched: the search reached its limit of ${PAPERS_TOTAL_MB.toLocaleString('en-US')} MB` }
  const at = k === 'elsevier' ? `${ELSEVIER_BASE()}/content/article/doi/${encDoi(base.doi)}` : `${WILEY_BASE()}/onlinelibrary/tdm/v1/articles/${encDoi(base.doi)}`
  const headers = k === 'elsevier' ? { 'X-ELS-APIKey': key, Accept: 'application/pdf' } : { 'Wiley-TDM-Client-Token': key }
  await waitTurn(k)
  let r
  try { r = await request(await checkUrl(at), PAPERS_FILE_MB * 1e6, { ...headers, 'User-Agent': USER_AGENT }) }
  catch (e) { return { kind: 'failed', why: `${pub.name} could not be reached (${e instanceof NotGot ? e.message : 'no answer'})`, url: at } }
  ctx.log(k, r.status, base.doi)
  const pdf = r.status === 200 && r.body.subarray(0, 5).toString() === '%PDF-'
  if (k === 'wiley') {
    if (r.status === 429) return { ...base, outcome: 'failed', url: at, reason: 'Wiley asked us to wait (429); try the row again later' }
    if (!pdf) return { ...base, outcome: 'failed', url: at, reason: r.status === 200 ? "Wiley's API answered with something that is not a PDF" : `Wiley's API answered ${r.status}` }
    return keep(ctx, item, row, base, r.body, at, KEY_SOURCE.wiley, 'got')
  }
  if (r.status === 401) return { kind: 'needs_key', service: pub.name, why: "Elsevier did not accept the project's key", url: at }
  if (r.status === 403) return { kind: 'no_access', why: "Elsevier does not give this paper to the project's key from this network", url: at }
  if (r.status === 404) return { kind: 'failed', why: 'Elsevier does not have this DOI', url: at }
  if (r.status === 429) return { kind: 'failed', why: 'Elsevier asked us to wait (429); try the row again later', url: at }
  if (r.status !== 200) return { kind: 'failed', why: `Elsevier answered ${r.status}`, url: at }
  if (!pdf) return { kind: 'no_access', why: 'Elsevier sent the record, not the paper', url: at }
  let pages
  try { pages = (await pdfPages(r.body)).pages } catch { return { kind: 'failed', why: 'Elsevier sent a PDF that could not be read', url: at } }
  if (pages.length <= 1) return { kind: 'no_access', why: 'Elsevier sent only a one-page preview: ask Elsevier support to enable full-text retrieval for the key', url: at }
  return keep(ctx, item, row, base, r.body, at, KEY_SOURCE.elsevier, 'got')
}

// ---- the institution's access: a browser on the university network opens the article's page, then its own PDF
// link. One article at a time on a site, at least BROWSER_GAP_S apart (slower where a site has asked for it), and the
// moment a site shows a check, a "validate" page or a refusal, nothing more is opened on it in this search.
const INSTITUTION = "the institution's access"
const SLOWER = { 'emerald.com': 120 }          // seconds between articles: Emerald answered 45 s with "Validate User"
const nextVisit = new Map()                     // site -> when the next article may be opened, for the whole server
class Stopping extends Error {}
const siteOf = u => { try { return new URL(u).host.replace(/^www\./, '').toLowerCase() } catch { return String(u) } }   // with its port, if any
const gapFor = site => Math.max(BROWSER_GAP_S, ...Object.entries(SLOWER).filter(([s]) => site === s || site.endsWith(`.${s}`)).map(([, g]) => BROWSER_GAP_S >= 30 ? g : 0))
function viaProxy(u) {
  if (!LIBRARY_PROXY) return u
  if (LIBRARY_PROXY.includes('://')) return LIBRARY_PROXY + u
  const x = new URL(u)
  x.hostname = `${x.hostname.replace(/-/g, '--').replace(/\./g, '-')}.${LIBRARY_PROXY}`
  return x.href
}
async function browserOf(ctx) {
  if (!ctx.browser) ctx.browser = launch({ binary: BROWSER, visible: BROWSER_VISIBLE, log: ctx.log }).then(async b => ({ b, page: await b.newPage() }))
  return ctx.browser
}
async function viaBrowser(ctx, item, row, base) {
  const { job, store, stopped, log } = ctx
  const doiUrl = `${DOI_BASE()}/${encDoi(base.doi)}`
  // where the DOI points (one question to doi.org), so the site is known before anything is opened on it
  let target
  try {
    const r = await request(await checkUrl(doiUrl), 1e6, { 'User-Agent': USER_AGENT })
    target = [301, 302, 303, 307, 308].includes(r.status) && r.headers.location ? new URL(r.headers.location, doiUrl).href : r.status === 200 ? doiUrl : null
  } catch {}
  if (!target) return { kind: 'failed', why: "doi.org did not say where the paper is, so the institution's access was not tried" }
  const site = siteOf(target)
  const keyedSite = Object.keys(PUBLISHERS).find(k => PUBLISHERS[k].hosts.test(site.replace(/:\d+$/, '')))
  if (keyedSite) return viaKey(ctx, item, row, base, keyedSite)     // never opened in the browser
  const stopKey = `browser:${site}`
  const earlier = store.refusedSites(job.id)[stopKey]
  if (earlier) return { kind: 'needs_person', why: `${site} stopped us earlier in this search (${earlier}); a person needs to get it`, url: target }
  for (;;) {                                    // one article at a time on a site
    const wait = (nextVisit.get(site) || 0) - Date.now()
    if (wait <= 0) break
    if (stopped()) throw new Stopping()
    await sleep(Math.min(wait, 1000))
  }
  nextVisit.set(site, Infinity)
  try {
    let page
    try { page = (await browserOf(ctx)).page }
    catch (e) { return { kind: 'failed', why: `the browser on the server could not be started (${e.message})` } }
    const stop = why => { store.addRefusedSite(job.id, stopKey, why); log('browser stopped on', site, why); return { kind: 'needs_person', why: `${site}: ${why}; work on the site stopped for this search, and a person needs to get it`, url: target } }
    const max = PAPERS_FILE_MB * 1e6
    let r = await page.go(viaProxy(target), { maxBytes: max })
    const fromFile = async (pdf, fallback) => {
      if (pdf.tooBig) return { kind: 'failed', why: `${siteOf(pdf.url)}: the file is larger than ${PAPERS_FILE_MB} MB`, url: pdf.url }
      if (pdf.error) return { kind: 'failed', why: `${siteOf(pdf.url)}: the file could not be read from the browser`, url: pdf.url }
      return keep(ctx, item, row, base, pdf.data, fallback || pdf.url, INSTITUTION, 'got_access')
    }
    if (r.pdf) return fromFile(r.pdf, target)
    if (r.error) return { kind: 'failed', why: `${site}: the page did not open (${r.error})`, url: target }
    let check = looksLikeCheck(r)
    if (check) return stop(check)
    if (looksLikeSignIn(r)) return { kind: 'no_access', why: `${site} asked to sign in (nothing was filled in)`, url: r.info.url }
    if (r.status >= 400) return { kind: 'failed', why: `${site}: the article page answered ${r.status}`, url: target }
    const tried = new Set()
    const links = pdfLinksFor(r.info, base.doi)
    if (!links.length) return { kind: 'no_access', why: `${site}: the article's page has no link to its PDF from this network`, url: r.info.url }
    let last = null
    for (const link of links.slice(0, 2)) {
      tried.add(link)
      try { await checkUrl(link) } catch { continue }
      let p = await page.go(link, { referrer: r.info.url, maxBytes: max })
      // a viewer page around the file: its own link to the file, once
      if (!p.pdf && !p.error && !looksLikeCheck(p) && !looksLikeSignIn(p)) {
        const inner = pdfLinksFor(p.info, base.doi, tried)[0]
        if (inner) { tried.add(inner); try { await checkUrl(inner); p = await page.go(inner, { referrer: p.info.url, maxBytes: max }) } catch {} }
      }
      if (p.pdf) {
        const got = await fromFile(p.pdf, link)
        if (got.outcome) return got
        last = got
        if (got.kind === 'wrong') continue
        break
      }
      if (p.error) { last = { kind: 'failed', why: `${siteOf(link)}: the PDF did not open (${p.error})`, url: link }; continue }
      check = looksLikeCheck(p)
      if (check) return stop(check)
      if (looksLikeSignIn(p)) return { kind: 'no_access', why: `${siteOf(link)} asked to sign in for the PDF (nothing was filled in)`, url: link }
      last = { kind: 'no_access', why: `${siteOf(link)}: the PDF link gave the article's page, not the file (no access from this network)`, url: link }
    }
    return last || { kind: 'no_access', why: `${site}: the PDF could not be opened`, url: r.info.url }
  } finally {
    nextVisit.set(site, Date.now() + gapFor(site) * 1000)
  }
}

// ---- the report, in plain words
export const OUTCOME = { got: 'Got it', got_access: "Got it through the institution's access", in_library: 'Already in the library', no_doi: 'No DOI found',
  no_open_copy: 'No open copy', no_access: 'No access: the publisher gave the abstract', needs_key: 'Needs a key', needs_person: "Stopped at the site's check: needs a person",
  refused: 'Refused by the site', wrong_file: 'Wrong file, not kept', failed: 'Could not get it' }
export function report(store, job) {
  const finds = store.db.prepare('SELECT outcome, source FROM paper_finds WHERE job_id = ?').all(job.id)
  const n = k => finds.filter(f => f.outcome === k).length
  const total = store.itemCounts(job.id).total || 0
  const parts = []
  const got = finds.filter(f => f.outcome === 'got' || f.outcome === 'got_access')
  const by = new Map()
  for (const f of got) by.set(f.source, (by.get(f.source) || 0) + 1)
  parts.push(got.length ? `Of ${plural(total, 'row')}, it got ${plural(got.length, 'paper')} (${[...by].sort((a, b) => b[1] - a[1]).map(([s, k]) => `${k} from ${s}`).join(', ')}).`
    : `Of ${plural(total, 'row')}, it got no papers.`)
  if (n('in_library')) parts.push(`The paper for ${plural(n('in_library'), 'row was', 'rows were')} already in the library.`)
  if (n('no_doi')) parts.push(`No DOI could be found for ${plural(n('no_doi'), 'row')}.`)
  if (n('no_open_copy')) parts.push(`${plural(n('no_open_copy'), 'row has', 'rows have')} a DOI but no open copy.`)
  if (n('no_access')) parts.push(`For ${plural(n('no_access'), 'row')} the publisher gave the abstract, not the paper: the institution has no access to ${n('no_access') === 1 ? 'it' : 'them'} from this network.`)
  if (n('needs_key')) {
    const by = new Map()
    for (const f of finds.filter(f => f.outcome === 'needs_key')) by.set(f.source || 'a publisher', (by.get(f.source || 'a publisher') || 0) + 1)
    parts.push(`${plural(n('needs_key'), 'row needs', 'rows need')} a key the project does not have (${[...by].map(([s, k]) => `${k} ${s}`).join(', ')}).`)
  }
  if (n('needs_person')) {
    const sites = Object.keys(store.refusedSites(job.id)).filter(k => k.startsWith('browser:')).map(k => k.slice(8))
    parts.push(`For ${plural(n('needs_person'), 'row')} a site showed a check for robots or refused the browser, so the search stopped opening it; a person needs to get ${n('needs_person') === 1 ? 'that paper' : 'those papers'}.${sites.length ? ` Those sites: ${sites.slice(0, 8).join(', ')}.` : ''}`)
  }
  if (n('refused')) {
    const sites = [...new Set(Object.keys(store.refusedSites(job.id)).filter(k => !k.startsWith('browser:')).map(hostOf))]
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
  const head = ['row', 'title', 'doi', 'doi_found_in', 'outcome', 'found_at', 'file_address', 'document_id', 'reason', 'authors', 'year', 'journal', 'volume', 'issue', 'pages']
  const from = { sheet: 'the spreadsheet', crossref: 'Crossref', openalex: 'OpenAlex' }
  const refOf = r => { try { return r.ref ? JSON.parse(r.ref) : {} } catch { return {} } }     // the reference the search kept, where it has one
  const body = rows.map(r => { const b = refOf(r); return [r.row, r.title || r.label, r.doi, from[r.doi_from] || '', r.outcome ? OUTCOME[r.outcome] : 'Not reached', r.source, r.url, r.doc_id, r.reason,
    (b.authors || []).map(authorName).join('; '), b.year, b.journal || b.booktitle, b.volume, b.issue, String(b.pages ?? '').replace(/--/g, '-')] })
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
