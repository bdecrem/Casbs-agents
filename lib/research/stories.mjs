// A story search (Fideaux, through lib/fideaux.mjs; Bart, Dec 16, for Reporter: "We use fideaux for the searches"):
// for searches a person approved and a window of dates, bring in the stories each finds and record what each run
// found. Ordinary code: it never picks, ranks or writes, and calls no model. A search is one of
//   { service: 'pubmed', label, query }    PubMed (NCBI E-utilities), by the date a paper was added to PubMed (edat)
//   { service: 'openalex', label, query }  OpenAlex works, by publication date
//   { service: 'feed', label, url }        an outlet's RSS (2.0 or 1.0) or Atom feed, by each item's date
// Every story is kept once in the project (the same DOI, PubMed id or address is one story) with the abstract or
// summary exactly as the service gave it, so a writer may later write from that text alone. Each search's result is
// written in one transaction with its job item (store.recordStorySearch), so a run that the server restarts carries
// on from its first search not done.
//
// The pace. PubMed: at most 3 requests a second without an API key (NCBI's usage policy), so one every 350 ms. OpenAlex:
// 10 a second without a key, so one every 200 ms (half of it); it also gives a network without a key $0.10 of requests a day, and a
// search page costs $0.001 (seen in its X-RateLimit headers, Dec 17, 2026), so about 100 search pages a day, shared
// with the paper search. The pace is one for the whole server (lib/research/pace.mjs), shared with the paper search, so
// searches may run side by side: an edition's search does not wait behind a long job (lib/jobs.mjs). Feeds go through the
// polite fetcher (robots.txt, the delay per site, a refusal stops that site, only public addresses).
//
// A run takes any number of searches (Bart, Dec 23: "a TERRIBLE BUG to have some limit that just breaks the entire
// thing"): it works through them one by one, and one that fails is noted and never ends the run.
import { politeFetcher, checkUrl, request, Refused, NotGot, USER_AGENT } from './fetcher.mjs'
import { fromOpenAlex } from '../bib.mjs'
import { openalexAuth, keyRefused, keyWasRefused } from './openalex.mjs'
import { htmlToText } from './ingest.mjs'
import { cleanDoi } from './papers.mjs'
import { turn, holdOff } from './pace.mjs'
import { STORIES_PER_SEARCH, STORIES_FEED_MB, CONTACT_EMAIL, PAPER_LOOKUP_URL } from '../config.mjs'

const BASE = {
  pubmed: () => PAPER_LOOKUP_URL ? `${PAPER_LOOKUP_URL}/pubmed` : 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils',
  openalex: () => PAPER_LOOKUP_URL ? `${PAPER_LOOKUP_URL}/openalex` : 'https://api.openalex.org',
}
const NAME = { pubmed: 'PubMed', openalex: 'OpenAlex' }
const GAP = { pubmed: 350, openalex: 200 }
const TOOL = 'casbs-researcher'                    // E-utilities' tool parameter: our name, no spaces
const enc = encodeURIComponent
const sleep = ms => new Promise(r => setTimeout(r, ms))
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

class SearchFailed extends Error {}                // this search could not be done: the run goes on with the next

// ---- the days of a window, YYYY-MM-DD, both ends included
export function daysOf(since, until) {
  const out = []
  for (let t = Date.parse(`${since}T00:00:00Z`); t <= Date.parse(`${until}T00:00:00Z`); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10))
  return out
}

// ---- asking PubMed or OpenAlex, at its pace. 429 and 5xx are tried again a few times; a wait longer than a minute
// (OpenAlex's daily allowance used up) ends the search with the reason.
async function ask(k, url, accept) {
  const ua = CONTACT_EMAIL ? `${USER_AGENT.replace(/\)$/, '')}; mailto:${CONTACT_EMAIL})` : USER_AGENT
  let keyless = false
  for (let attempt = 1; ; attempt++) {
    await turn(k, GAP[k])
    let r
    // OpenAlex's key, in a header, never in the address (lib/research/openalex.mjs)
    const auth = k === 'openalex' && !keyless ? openalexAuth() : {}
    try { r = await request(await checkUrl(url), 50e6, { Accept: accept, 'User-Agent': ua, ...auth }) }
    catch (e) {
      if (attempt < 3) { await sleep(2000 * attempt); continue }
      throw new SearchFailed(`${NAME[k]} could not be reached (${e instanceof NotGot ? e.message : 'no answer'})`)
    }
    if (auth.Authorization && keyRefused(r.status, r.body)) { keyWasRefused(r.status); keyless = true; attempt--; continue }
    if (r.status === 200 && !r.cut) return r.body.toString('utf8')
    if (r.cut) throw new SearchFailed(`${NAME[k]} sent more than 50 MB`)
    if (r.status === 429 || r.status >= 500) {
      const after = Number(r.headers['retry-after'])
      if (after > 60) throw new SearchFailed(`${NAME[k]} asked us to wait ${after >= 3600 ? `about ${Math.round(after / 3600)} hours` : `${Math.round(after / 60)} minutes`} (${r.status}${k === 'openalex' ? (auth.Authorization ? ': the daily allowance of this server\'s key is probably used up' : ': the free daily allowance of this server\'s network is probably used up') : ''}); try the search again later`)
      if (attempt < 4) { holdOff(k, (after > 0 ? after : 5 * attempt) * 1000); continue }
      throw new SearchFailed(`${NAME[k]} was busy and asked us to wait (${r.status}); try the search again later`)
    }
    let said = ''
    try { const j = JSON.parse(r.body.toString('utf8')); said = j.error || j.message || j.esearchresult?.ERROR || '' } catch {}
    throw new SearchFailed(`${NAME[k]} answered ${r.status}${said ? `: ${String(said).slice(0, 200)}` : ''}`)
  }
}

// ---- small XML reading, no dependency: enough for PubMed's records and for feeds
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
export const decode = s => String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#'
  ? (n => Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m)(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
  : ENT[e.toLowerCase()] ?? m)
// the text of a piece of XML (PubMed's records): tags dropped (inline markup such as <i>), entities read
export const textOf = s => decode(String(s ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '')).trim()
// the text of a feed's field, which may hold HTML escaped as entities or inside CDATA: the HTML is taken out, then its
// tags are stripped (a paragraph or line break becomes a line break) and its entities read
export function htmlText(s) {
  const html = String(s ?? '').replace(/<!--[\s\S]*?-->/g, '').split(/(<!\[CDATA\[[\s\S]*?\]\]>)/)
    .map(p => p.startsWith('<![CDATA[') ? p.slice(9, -3) : decode(p.replace(/<[^>]*>/g, ''))).join('')
  return decode(html.replace(/<\/(p|div|li|h[1-6]|blockquote)\s*>|<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''))
    .split('\n').map(l => l.replace(/[ \t\u00a0]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
const esc = n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// every element of this name (prefix included, e.g. dc:date): [{ attrs, inner }]; elements of this name are not nested
function elements(xml, name) {
  const out = []
  const re = new RegExp(`<${esc(name)}(?=[\\s/>])([^>]*?)(/?)>`, 'g')
  let m
  while ((m = re.exec(xml))) {
    if (m[2]) { out.push({ attrs: m[1], inner: '' }); continue }
    const close = xml.indexOf(`</${name}>`, re.lastIndex)
    if (close < 0) break
    out.push({ attrs: m[1], inner: xml.slice(re.lastIndex, close) })
    re.lastIndex = close + name.length + 3
  }
  return out
}
const first = (xml, name) => elements(xml, name)[0] || null
const attr = (attrs, n) => { const m = String(attrs).match(new RegExp(`(?:^|\\s)${esc(n)}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)); return m ? decode(m[1] ?? m[2]) : '' }
const pad = n => String(n).padStart(2, '0')
// a date in a feed, as YYYY-MM-DD: an ISO date is read as written (its own day, whatever its time zone); any other
// form (RFC 822, as RSS 2.0 has) is read by Date and given in UTC
export function dayOf(s) {
  const t = String(s ?? '').trim()
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const ms = Date.parse(t)
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null
}

// ---- PubMed: esearch for the ids added in the window (edat), then efetch for their records as XML
export function pubmedRecords(xml) {
  return elements(xml, 'PubmedArticle').map(({ inner: a }) => {
    const art = first(a, 'Article')?.inner || ''
    const journal = first(art, 'Journal')?.inner || ''
    const issue = first(journal, 'JournalIssue')?.inner || ''
    const pubDate = first(issue, 'PubDate')?.inner || ''
    const year = (first(pubDate, 'Year')?.inner || first(pubDate, 'MedlineDate')?.inner || '').match(/\d{4}/)?.[0] || ''
    // the ids of this record, not of the papers in its reference list
    const data = (first(a, 'PubmedData')?.inner || '').replace(/<ReferenceList[\s\S]*?<\/ReferenceList>/g, '')
    const ids = Object.fromEntries(elements(first(data, 'ArticleIdList')?.inner || '', 'ArticleId').map(x => [attr(x.attrs, 'IdType'), textOf(x.inner)]))
    const doi = cleanDoi(ids.doi || elements(art, 'ELocationID').filter(x => attr(x.attrs, 'EIdType') === 'doi').map(x => textOf(x.inner))[0] || '') || null
    const pmid = textOf(first(a, 'PMID')?.inner) || ids.pubmed || null
    const entrez = elements(first(data, 'History')?.inner || '', 'PubMedPubDate').find(x => attr(x.attrs, 'PubStatus') === 'entrez')?.inner || ''
    const date = entrez ? `${textOf(first(entrez, 'Year')?.inner)}-${pad(textOf(first(entrez, 'Month')?.inner))}-${pad(textOf(first(entrez, 'Day')?.inner))}` : null
    const authors = elements(first(art, 'AuthorList')?.inner || '', 'Author').map(({ inner }) => {
      const family = textOf(first(inner, 'LastName')?.inner), given = textOf(first(inner, 'ForeName')?.inner)
      return family ? { family, given } : { name: textOf(first(inner, 'CollectiveName')?.inner) }
    }).filter(x => x.family || x.name)
    // the abstract as PubMed gives it: each part, with its label where it has one, a blank line between parts
    const parts = elements(first(art, 'Abstract')?.inner || '', 'AbstractText').map(x => { const l = attr(x.attrs, 'Label'); const t = textOf(x.inner); return l ? `${l}: ${t}` : t })
    const title = textOf(first(art, 'ArticleTitle')?.inner)
    const source = textOf(first(journal, 'Title')?.inner)
    const ref = { title, authors, year, doi: doi || '', journal: source, volume: textOf(first(issue, 'Volume')?.inner), issue: textOf(first(issue, 'Issue')?.inner),
      pages: textOf(first(art, 'MedlinePgn')?.inner).replace(/-+/g, '--'), url: pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : '', type: 'article' }
    return { kind: 'paper', title, source, date, authors: authors.map(x => x.name || [x.given, x.family].filter(Boolean).join(' ')), url: ref.url || null,
      doi, pmid, summary: parts.join('\n\n'), summary_from: 'PubMed', ref }
  }).filter(s => s.title)
}
async function pubmed(search, since, until) {
  const contact = `&tool=${TOOL}${CONTACT_EMAIL ? `&email=${enc(CONTACT_EMAIL)}` : ''}`
  const range = `&datetype=edat&mindate=${since.replace(/-/g, '/')}&maxdate=${until.replace(/-/g, '/')}`
  const raw = await ask('pubmed', `${BASE.pubmed()}/esearch.fcgi?db=pubmed&term=${enc(search.query)}${range}&retmax=${STORIES_PER_SEARCH}&sort=pub_date&retmode=json${contact}`, 'application/json')
  let r
  try { r = JSON.parse(raw).esearchresult } catch { throw new SearchFailed('PubMed sent an answer that could not be read') }
  if (!r) throw new SearchFailed('PubMed sent an answer that could not be read')
  if (r.ERROR) throw new SearchFailed(`PubMed: ${String(r.ERROR).slice(0, 200)}`)
  const total = Number(r.count) || 0, ids = (r.idlist || []).slice(0, STORIES_PER_SEARCH)
  if (!ids.length) return { stories: [], total }
  const xml = await ask('pubmed', `${BASE.pubmed()}/efetch.fcgi?db=pubmed&id=${ids.join(',')}&retmode=xml${contact}`, 'application/xml')
  return { stories: pubmedRecords(xml), total }
}

// ---- OpenAlex: works matching the words, published in the window, a page of up to 100 at a time
export function abstractOf(inverted) {
  if (!inverted || typeof inverted !== 'object') return ''
  const at = []
  for (const [word, places] of Object.entries(inverted)) for (const i of places) at[i] = word
  return at.filter(w => w != null).join(' ')
}
export function openalexStory(w) {
  const ref = fromOpenAlex(w)
  const pmid = String(w.ids?.pmid || '').match(/(\d+)\/?$/)?.[1] || null
  return { kind: 'paper', title: ref.title, source: w.primary_location?.source?.display_name || null, date: w.publication_date || null,
    authors: ref.authors, url: ref.url || (ref.doi ? `https://doi.org/${ref.doi}` : w.id || null), doi: ref.doi || null, pmid,
    summary: abstractOf(w.abstract_inverted_index), summary_from: 'OpenAlex', ref }
}
const OA_FIELDS = 'id,doi,title,display_name,publication_date,publication_year,authorships,primary_location,abstract_inverted_index,ids,type,biblio'
async function openalex(search, since, until) {
  const stories = []
  let total = 0
  for (let page = 1; stories.length < STORIES_PER_SEARCH; page++) {
    const per = Math.min(100, STORIES_PER_SEARCH - stories.length)
    const raw = await ask('openalex', `${BASE.openalex()}/works?search=${enc(search.query)}&filter=from_publication_date:${since},to_publication_date:${until}&per-page=${per}&page=${page}&select=${OA_FIELDS}${CONTACT_EMAIL ? `&mailto=${enc(CONTACT_EMAIL)}` : ''}`, 'application/json')
    let j
    try { j = JSON.parse(raw) } catch { throw new SearchFailed('OpenAlex sent an answer that could not be read') }
    total = Number(j.meta?.count) || 0
    const list = j.results || []
    stories.push(...list.map(openalexStory).filter(s => s.title))
    if (list.length < per || page * 100 >= total) break
  }
  return { stories: stories.slice(0, STORIES_PER_SEARCH), total }
}

// ---- feeds: RSS 2.0, RSS 1.0 (RDF) and Atom
export function feedItems(xml) {
  const atom = /<feed[\s>]/.test(xml) && !/<rss[\s>]|<rdf:RDF[\s>]/.test(xml)
  const head = xml.slice(0, Math.max(0, xml.search(atom ? /<entry[\s>]/ : /<item[\s>]/)) || xml.length)
  const outlet = htmlText(first(atom ? head : first(head, 'channel')?.inner || head, 'title')?.inner) || null
  const pick = (inner, names) => { for (const n of names) { const e = first(inner, n); if (e && htmlText(e.inner)) return e } return null }
  return elements(xml, atom ? 'entry' : 'item').map(({ attrs, inner }) => {
    let link = ''
    if (atom) {
      const links = elements(inner, 'link')
      const l = links.find(x => !attr(x.attrs, 'rel') || attr(x.attrs, 'rel') === 'alternate') || links[0]
      link = l ? attr(l.attrs, 'href') : ''
    } else link = htmlText(first(inner, 'link')?.inner) || attr(attrs, 'rdf:about') || (/isPermaLink\s*=\s*["']?true/i.test(first(inner, 'guid')?.attrs || 'isPermaLink="true"') ? htmlText(first(inner, 'guid')?.inner) : '')
    const summary = pick(inner, atom ? ['summary', 'content'] : ['description', 'content:encoded'])
    const date = pick(inner, atom ? ['published', 'updated'] : ['pubDate', 'dc:date'])
    const authors = atom ? elements(inner, 'author').map(a => htmlText(first(a.inner, 'name')?.inner)).filter(Boolean)
      : [...elements(inner, 'dc:creator'), ...elements(inner, 'author')].map(a => htmlText(a.inner)).filter(Boolean)
    const doi = cleanDoi(htmlText(first(inner, 'prism:doi')?.inner) || htmlText(first(inner, 'dc:identifier')?.inner)) || null
    return { kind: 'item', title: htmlText(first(inner, 'title')?.inner), source: htmlText(first(inner, 'prism:publicationName')?.inner) || outlet,
      date: date ? dayOf(htmlText(date.inner)) : null, authors, url: link.trim() || null, doi, pmid: null,
      summary: summary ? htmlText(summary.inner) : '' }
  }).filter(s => s.title)
}
async function feed(search, since, until, fetcher) {
  let r
  try { r = await fetcher.get(search.url, STORIES_FEED_MB * 1e6) }
  catch (e) { if (e instanceof NotGot || e instanceof Refused) throw new SearchFailed(`the feed could not be read: ${e.message}`); throw e }
  const xml = r.body.toString('utf8')
  if (!/<(rss|feed|rdf:RDF)[\s>]/.test(xml.slice(0, 5000))) throw new SearchFailed(`the address gave ${/html/.test(r.type) ? 'a web page' : 'something'} that is not an RSS or Atom feed`)
  const all = feedItems(xml).map(s => ({ ...s, summary_from: search.label }))
  const dated = all.filter(s => s.date)
  const stories = dated.filter(s => s.date >= since && s.date <= until)
  const notes = []
  if (all.length > dated.length) notes.push(`${plural(all.length - dated.length, 'item')} in the feed had no date and ${all.length - dated.length === 1 ? 'was' : 'were'} left out`)
  const oldest = dated.map(s => s.date).sort()[0]
  if (oldest && oldest > since) notes.push(`the feed lists only its latest ${plural(all.length, 'item')}, back to ${new Date(`${oldest}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })}`)
  if (!all.length) notes.push('the feed had no items')
  return { stories: stories.slice(0, STORIES_PER_SEARCH), total: stories.length, note: notes.join('; ') || null }
}

// ---- the job: one item per search, in order
export async function runStories({ job, store, update, stopped, log }) {
  const spec = JSON.parse(job.spec)            // { searches: [...], since, until }
  const days = daysOf(spec.since, spec.until)
  const fetcher = politeFetcher({ log, refused: store.refusedSites(job.id), onRefuse: (origin, why) => store.addRefusedSite(job.id, origin, why) })
  for (;;) {
    if (stopped()) break
    const item = store.nextItem(job.id)
    if (!item) break
    const search = spec.searches[item.row]
    const t0 = Date.now()
    let run
    try {
      const got = search.service === 'pubmed' ? await pubmed(search, spec.since, spec.until)
        : search.service === 'openalex' ? await openalex(search, spec.since, spec.until)
        : await feed(search, spec.since, spec.until, fetcher)
      const notes = [got.note, got.total > got.stories.length && search.service !== 'feed' ? `${NAME[search.service]} lists ${plural(got.total, 'match', 'matches')}; the first ${plural(got.stories.length, 'was', 'were')} kept` : null].filter(Boolean)
      run = { status: 'done', total: got.total, note: notes.join('; ') || null, stories: got.stories }
    } catch (e) {
      if (!(e instanceof SearchFailed)) log('search broke', item.row, e?.stack || e)
      run = { status: 'failed', reason: e instanceof SearchFailed ? e.message : 'a fault on the server', stories: [] }
    }
    const r = store.recordStorySearch(item, { ...run, search, days, seconds: (Date.now() - t0) / 1000 }, run.stories)
    log('stories', item.row, search.service, run.status, r.found, r.new)
    update()
  }
  return report(store, job)
}

// ---- the report, in plain words
export function report(store, job) {
  const spec = JSON.parse(job.spec)
  const runs = store.storyRuns(job.id)
  const parts = [`Searched for stories from ${spec.since} to ${spec.until}.`]
  for (const r of runs) {
    parts.push(r.status === 'failed' ? `${r.label} failed: ${r.reason}.`
      : `${r.label}: ${plural(r.found, 'story', 'stories')}, ${r.new.toLocaleString('en-US')} new${r.note ? ` (${r.note})` : ''}.`)
  }
  const all = store.db.prepare('SELECT count(DISTINCT f.story_id) AS n, count(DISTINCT CASE WHEN s.first_job_id = ? THEN f.story_id END) AS fresh FROM story_finds f JOIN stories s ON s.id = f.story_id WHERE f.job_id = ?').get(job.id, job.id)
  parts.push(`In all ${plural(all.n, 'story', 'stories')}, ${all.fresh.toLocaleString('en-US')} new to the project.`)
  const left = spec.searches.length - runs.length
  if (left > 0) parts.push(`${plural(left, 'search was', 'searches were')} not reached.`)
  return parts.join(' ')
}

// the same in one line, for the person: how many, from how many sources, and which could not be read
export function shortReport(store, job) {
  const runs = store.storyRuns(job.id), failed = runs.filter(r => r.status === 'failed'), ok = runs.length - failed.length
  const n = store.db.prepare('SELECT count(DISTINCT story_id) AS n FROM story_finds WHERE job_id = ?').get(job.id).n
  const found = `Found ${plural(n, 'story', 'stories')} in ${failed.length ? `${ok} of ${plural(runs.length, 'source')}` : plural(ok, 'source')}.`
  return `${job.status === 'cancelled' ? 'The search was stopped early. ' : ''}${found}${failed.length ? ` Could not read ${failed.map(r => r.label).join(', ')}.` : ''}`
}

// a feed's address, read once before it is offered as a source: null, or why it cannot be one
// (several tried in one go share a fetcher, so a site is still asked no faster than politely)
const TRY_MS = 15_000
export async function feedProblem(url, fetcher = politeFetcher()) {
  const slow = new Promise(r => { setTimeout(() => r(`it did not answer within ${TRY_MS / 1000} seconds`), TRY_MS).unref() })
  const read = feed({ url, label: '' }, '0000-01-01', '9999-12-31', fetcher).then(r => /had no items/.test(r.note || '') ? 'the feed had no items' : null)
  try { return await Promise.race([read, slow]) } catch (e) { if (e instanceof SearchFailed) return e.message; throw e }
}
export const feedTrier = () => { const f = politeFetcher(); return url => feedProblem(url, f) }

// ---- one page from the open web, kept as a story by its address (Bart's example pairs papers with popular coverage
// and "an open web search each run": the agent finds the page with its web search, and this keeps it, so a writer
// still writes only from kept text). Through the polite fetcher: robots.txt, the delay per site, a refusal or a check
// for robots stops it, public http(s) addresses only; nothing changes how it looks to a site, it never answers a
// check and never signs in. It keeps the page's title, outlet, date and authors where the page states them (its meta
// tags, JSON-LD or <time>), and its readable text, cut at PAGE_CHARS, as the story's text. One story per address.
export const PAGE_MB = 5                     // the largest page downloaded
export const PAGE_CHARS = 30_000             // the most text kept for one page
export class PageNotKept extends Error {}    // why this page was not kept, in plain words

const metaOf = (html, names) => {
  for (const n of names) {
    const m = html.match(new RegExp(`<meta\\b[^>]*(?:property|name|itemprop)\\s*=\\s*["']${esc(n)}["'][^>]*>`, 'i'))
    const v = m && attr(m[0], 'content')
    if (v && v.trim()) return htmlText(v).replace(/\s+/g, ' ').trim()
  }
  return ''
}
// what a page says about itself in JSON-LD: the first object with a headline or a datePublished
function ldOf(html) {
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let j
    try { j = JSON.parse(m[1].trim()) } catch { continue }
    const all = [j, ...(Array.isArray(j) ? j : []), ...(Array.isArray(j?.['@graph']) ? j['@graph'] : [])].flat()
    const hit = all.find(x => x && typeof x === 'object' && (x.datePublished || x.headline))
    if (hit) return hit
  }
  return {}
}
const names = v => (Array.isArray(v) ? v : v ? [v] : []).map(a => typeof a === 'string' ? a : a?.name).filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()).slice(0, 20)

// the page's own facts and text: { title, source, date, authors, text, cut }
export function pageStory(html, url) {
  const ld = ldOf(html)
  const title = metaOf(html, ['og:title', 'twitter:title', 'citation_title']) || (typeof ld.headline === 'string' ? ld.headline.trim() : '')
    || htmlText((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').replace(/\s+/g, ' ').trim()
  const source = metaOf(html, ['og:site_name', 'citation_journal_title', 'application-name']) || (typeof ld.publisher?.name === 'string' ? ld.publisher.name.trim() : '') || new URL(url).hostname.replace(/^www\./, '')
  const rawDate = metaOf(html, ['article:published_time', 'citation_publication_date', 'citation_date', 'date', 'dc.date', 'DC.date.issued', 'pubdate'])
    || (typeof ld.datePublished === 'string' ? ld.datePublished : '') || attr((html.match(/<time\b[^>]*datetime\s*=[^>]*>/i) || [''])[0], 'datetime')
  const date = rawDate ? dayOf(rawDate.replace(/\//g, '-')) : null
  const authors = [...html.matchAll(/<meta\b[^>]*name\s*=\s*["'](?:citation_author|author)["'][^>]*>/gi)].map(m => htmlText(attr(m[0], 'content')).trim()).filter(Boolean).slice(0, 20)
  // the article itself where the page marks it, else the whole body; scripts, navigation and forms left out
  const body = (html.match(/<article\b[\s\S]*<\/article>/i) || html.match(/<main\b[\s\S]*<\/main>/i) || [html])[0]
  const full = htmlToText(body)
  const text = full.length > PAGE_CHARS ? full.slice(0, PAGE_CHARS).replace(/\s+\S*$/, '') : full
  return { title: title.slice(0, 500), source: source.slice(0, 200), date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null, authors: authors.length ? authors : names(ld.author), text, cut: full.length > text.length }
}

// keep one page as a story: { story (the row, as store.story gives it), isNew, cut }. Throws PageNotKept with the reason.
export async function keepPage({ store, url, log = () => {} }) {
  const asked = String(url ?? '').trim()
  let u
  try { u = new URL(asked) } catch { throw new PageNotKept('give the page\'s full web address (https://...)') }
  if (!['http:', 'https:'].includes(u.protocol)) throw new PageNotKept('only http and https addresses are kept')
  const had = store.db.prepare('SELECT id FROM stories WHERE url = ? ORDER BY id LIMIT 1').get(u.href)
  if (had) return { story: store.story(had.id), isNew: false, cut: false }
  let r
  try { r = await politeFetcher({ log }).get(u.href, PAGE_MB * 1e6) }
  catch (e) { if (e instanceof NotGot || e instanceof Refused) throw new PageNotKept(`the page could not be read: ${e.message}`); throw e }
  const isHtml = /html/.test(r.type) || (!r.type && /<html/i.test(r.body.subarray(0, 2000).toString()))
  if (!isHtml) throw new PageNotKept(`the address gave ${r.type || 'something'} rather than a web page`)
  const p = pageStory(r.body.toString('utf8'), r.url)
  if (!p.title) throw new PageNotKept('the page has no title')
  if ((p.text.match(/\S+/g) || []).length < 50) throw new PageNotKept('the page has almost no text of its own')
  const kept = store.keepPageStory({ ...p, asked: u.href, url: r.url })
  return { story: store.story(kept.id), isNew: kept.isNew, cut: p.cut }
}
