// Fideaux (lib/fideaux.mjs) from a project that is not Researcher's: a Reporter project gets a paper through the door,
// then runs two story searches (stand-ins for PubMed, OpenAlex and two feeds, one of them gone) over overlapping windows.
//   node --no-warnings check/fideaux.mjs      exit code 0 only when every step passed
// Its own temporary data folder and its own stand-in for the lookup services, one open copy and the feeds; no real
// network, no model call. Made-up people, studies, stories and DOIs.
import fs from 'node:fs'
import os from 'node:os'
import http from 'node:http'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { tinyPdf } from './fake-claude.mjs'

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'casbs-agents-fideaux-'))
const TITLE = 'Lanterns of the harbour market'
const DOI = '10.5555/lantern.1'
const hits = []
const asked = []                // the stand-in services' requests, with their parameters

// ---- the stand-ins for the story search: three PubMed records (one with a reference list carrying another DOI), three
// OpenAlex works (the first is PubMed's first paper, its DOI in capitals), an RSS 2.0 feed of an outlet
const PUBMED = [
  { pmid: '9000001', edat: '2026-11-02', doi: '10.5555/harbour.1', title: 'Tide clocks in <i>harbour</i> towns.', journal: 'Journal of Example Harbours', volume: '12', issue: '3', pages: '11-19', year: '2026',
    authors: [['Wick', 'Rena'], ['Lund', 'Odo P']], abstract: [['BACKGROUND', 'Harbour towns kept time by the <i>tide</i> &amp; the bell.'], ['RESULTS', 'Seven of nine towns rang twice.']] },
  { pmid: '9000002', edat: '2026-11-04', doi: '10.5555/harbour.2', title: 'Rope lengths at the quay.', journal: 'Journal of Example Harbours', volume: '12', issue: '4', pages: '20-25', year: '2026',
    authors: [['Lund', 'Odo P']], abstract: [[null, 'Ropes were measured at dawn.']] },
  { pmid: '9000003', edat: '2026-11-05', doi: null, title: 'Gulls and the fish market.', journal: 'Example Bird Letters', volume: '3', issue: '1', pages: '1-2', year: '2026',
    authors: [['Fenn', 'Ada']], abstract: [[null, 'Gulls arrived before the boats.']] },
]
const pubmedXml = r => `<PubmedArticle><MedlineCitation Status="Publisher" Owner="NLM"><PMID Version="1">${r.pmid}</PMID><Article PubModel="Electronic"><Journal><JournalIssue CitedMedium="Internet"><Volume>${r.volume}</Volume><Issue>${r.issue}</Issue><PubDate><Year>${r.year}</Year><Month>Nov</Month></PubDate></JournalIssue><Title>${r.journal}</Title></Journal><ArticleTitle>${r.title}</ArticleTitle><Pagination><MedlinePgn>${r.pages}</MedlinePgn></Pagination>${r.doi ? `<ELocationID EIdType="doi" ValidYN="Y">${r.doi}</ELocationID>` : ''}<Abstract>${r.abstract.map(([l, t]) => `<AbstractText${l ? ` Label="${l}"` : ''}>${t}</AbstractText>`).join('')}</Abstract><AuthorList>${r.authors.map(([f, g]) => `<Author ValidYN="Y"><LastName>${f}</LastName><ForeName>${g}</ForeName></Author>`).join('')}</AuthorList></Article></MedlineCitation><PubmedData><History><PubMedPubDate PubStatus="entrez"><Year>${r.edat.slice(0, 4)}</Year><Month>${+r.edat.slice(5, 7)}</Month><Day>${+r.edat.slice(8)}</Day></PubMedPubDate></History><ArticleIdList><ArticleId IdType="pubmed">${r.pmid}</ArticleId>${r.doi ? `<ArticleId IdType="doi">${r.doi}</ArticleId>` : ''}</ArticleIdList><ReferenceList><Reference><Citation>Another paper.</Citation><ArticleIdList><ArticleId IdType="doi">10.5555/not.this.one</ArticleId><ArticleId IdType="pubmed">1</ArticleId></ArticleIdList></Reference></ReferenceList></PubmedData></PubmedArticle>`
// what PubMed's abstract of the first record says, as a person reads it
const PUBMED_1_SUMMARY = 'BACKGROUND: Harbour towns kept time by the tide & the bell.\n\nRESULTS: Seven of nine towns rang twice.'
const inverted = text => { const ix = {}; text.split(' ').forEach((w, i) => (ix[w] ??= []).push(i)); return ix }
const OA_2_ABSTRACT = 'Lamp oil prices in the harbour rose in the spring, and the lamps were lit later.'
const work = (id, doi, title, date, abstract, extra = {}) => ({ id: `https://openalex.org/${id}`, doi: doi && `https://doi.org/${doi}`, title, display_name: title, publication_date: date, publication_year: 2026,
  type: 'article', authorships: [{ author: { display_name: 'Rena Wick' } }], primary_location: { landing_page_url: doi ? `https://doi.org/${doi}` : null, source: { display_name: 'Journal of Example Harbours', type: 'journal', host_organization_name: 'Example Press' } },
  biblio: { volume: '12', issue: '3', first_page: '11', last_page: '19' }, abstract_inverted_index: abstract ? inverted(abstract) : null, ids: { openalex: `https://openalex.org/${id}`, ...(doi ? { doi: `https://doi.org/${doi}` } : {}) }, ...extra })
const OPENALEX = [
  work('W1', '10.5555/HARBOUR.1', 'Tide clocks in harbour towns', '2026-11-03', 'Harbour towns kept time by the tide.', { ids: { openalex: 'https://openalex.org/W1', doi: 'https://doi.org/10.5555/HARBOUR.1', pmid: 'https://pubmed.ncbi.nlm.nih.gov/9000001' } }),
  work('W2', '10.5555/harbour.3', 'Lamp oil in the harbour', '2026-11-04', OA_2_ABSTRACT),
  work('W3', '10.5555/harbour.4', 'Night ferries', '2026-11-05', 'Ferries ran at night in winter.'),
]
const FEED = `<?xml version="1.0"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>The Example Harbour Gazette</title><link>https://news.example.org/</link>
<item><title>Old pier reopens</title><link>https://news.example.org/pier</link><pubDate>Sun, 01 Nov 2026 09:00:00 GMT</pubDate><description>Outside the window.</description></item>
<item><title>Bell tower &amp; tide clock restored</title><link>https://news.example.org/bell</link><pubDate>Tue, 03 Nov 2026 09:00:00 GMT</pubDate><dc:creator>Ola Brine</dc:creator><description><![CDATA[<p>The bell rings <b>twice</b> at high tide.</p><p>Town &amp; harbour paid.</p>]]></description></item>
<item><title>Fish market moves</title><link>https://news.example.org/market</link><pubDate>Thu, 05 Nov 2026 09:00:00 GMT</pubDate><description>&lt;p&gt;Stalls move to the east quay.&lt;/p&gt;</description></item>
<item><title>Undated notice</title><link>https://news.example.org/notice</link><description>No date.</description></item>
</channel></rss>`
// a page from the open web, kept by its address: its own title, outlet, date and author in its meta tags
const PAGE = `<html><head><title>Lamps | Example Gazette</title><meta property="og:title" content="Harbour lamps are lit later this spring">
<meta property="og:site_name" content="The Example Harbour Gazette"><meta property="article:published_time" content="2026-11-04T08:00:00Z"><meta name="author" content="Ola Brine">
<script>track()</script></head><body><nav>Home News Sport</nav><article><h1>Harbour lamps are lit later this spring</h1>
<p>${'Lamp oil cost more this spring, so the harbour lit its lamps an hour later. '.repeat(12)}</p></article><footer>Subscribe</footer></body></html>`
const site = http.createServer((req, res) => {
  const send = (status, type, body) => { res.writeHead(status, { 'content-type': type }); res.end(body) }
  const json = o => send(200, 'application/json', JSON.stringify(o))
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  hits.push(p)
  if (p === '/robots.txt') return send(200, 'text/plain', 'User-agent: *\nAllow: /\n')
  if (p === `/lookup/openalex/works/doi:${DOI}`) return json({ doi: `https://doi.org/${DOI}`, locations: [{ is_oa: true, pdf_url: `${SITE}/oa/lantern.pdf` }] })
  if (p === '/oa/lantern.pdf') return send(200, 'application/pdf', tinyPdf(['Lanterns of the harbour', 'market', 'R. Wick, 2004']))
  const q = new URL(req.url, 'http://x').searchParams
  if (p === '/lookup/pubmed/esearch.fcgi') {
    asked.push({ p, q: Object.fromEntries(q) })
    const ids = PUBMED.filter(r => r.edat >= q.get('mindate').replace(/\//g, '-') && r.edat <= q.get('maxdate').replace(/\//g, '-')).map(r => r.pmid)
    return json({ header: { type: 'esearch' }, esearchresult: { count: String(ids.length), retmax: String(ids.length), retstart: '0', idlist: ids } })
  }
  if (p === '/lookup/pubmed/efetch.fcgi') {
    asked.push({ p, q: Object.fromEntries(q) })
    return send(200, 'text/xml', `<?xml version="1.0" ?>\n<PubmedArticleSet>\n${q.get('id').split(',').map(id => pubmedXml(PUBMED.find(r => r.pmid === id))).join('\n')}\n</PubmedArticleSet>`)
  }
  if (p === '/lookup/openalex/works') {
    asked.push({ p, q: Object.fromEntries(q) })
    const [from, to] = q.get('filter').match(/from_publication_date:([\d-]+),to_publication_date:([\d-]+)/).slice(1)
    const results = OPENALEX.filter(w => w.publication_date >= from && w.publication_date <= to)
    return json({ meta: { count: results.length, page: 1, per_page: 100 }, results })
  }
  if (p === '/feeds/harbour.xml') return send(200, 'application/rss+xml', FEED)
  if (p === '/news/lamps') return send(200, 'text/html', PAGE)
  if (p === '/news/moved') { res.writeHead(301, { location: '/news/lamps' }); return res.end() }
  if (p === '/news/bare') return send(200, 'text/html', '<html><head><title>Almost nothing</title></head><body><p>Two words.</p></body></html>')
  send(404, 'text/plain', 'not here')
})
await new Promise(r => site.listen(0, '127.0.0.1', r))
const SITE = `http://127.0.0.1:${site.address().port}`

// the settings are read when lib/ is first imported
Object.assign(process.env, { CASBS_AGENTS_DATA: DATA, CASBS_AGENTS_ORIGIN: 'http://localhost:4899', CASBS_AGENTS_PAPER_LOOKUP_URL: `${SITE}/lookup`,
  CASBS_AGENTS_COLLECT_ALLOW_HOSTS: SITE.replace('http://', ''), CASBS_AGENTS_COLLECT_DELAY_MS: '50' })
for (const k of ['CASBS_AGENTS_BROWSER', 'CASBS_AGENTS_CONTACT_EMAIL', 'CASBS_AGENTS_LIBRARY_PROXY', 'CASBS_AGENTS_CLAUDE_URL', 'CASBS_AGENTS_CLAUDE_TOKEN_FILE']) delete process.env[k]
const { migrate } = await import('../lib/db.mjs')
migrate()
const { createUser } = await import('../lib/auth.mjs')
const { createProject } = await import('../lib/projects.mjs')
const { storeFor } = await import('../lib/research/store.mjs')
const { ingest } = await import('../lib/research/ingest.mjs')
const jobs = await import('../lib/jobs.mjs')
const fideaux = await import('../lib/fideaux.mjs')
const agent = await import('../lib/research/agent.mjs')

let failed = 0
async function step(name, fn) {
  try { await fn(); console.log(`ok   ${name}`) } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`) }
}
const expect = (ok, why) => { if (!ok) throw new Error(why) }

await step("Researcher's agent offers exactly the door's tools", async () => {
  for (const p of [{}, { step_analysis: 'inkling', step_artifacts: 'inkling' }]) {
    const offered = agent.toolsFor(p).filter(t => fideaux.has(t.name))
    expect(offered.length === fideaux.TOOLS.length && offered.every((t, i) => t === fideaux.TOOLS[i] || isDeepStrictEqual(t, fideaux.TOOLS[i])), `the tools differ: ${offered.map(t => t.name).join(', ')}`)
  }
  expect(agent.SYSTEM.includes(fideaux.GUIDE.split('\n')[0]) && agent.SYSTEM.includes(fideaux.GUIDE.split('\n')[1]), "the door's guide is not in Researcher's system prompt")
})

fideaux.register()
const user = createUser({ email: 'rena.wick@example.org', name: 'Rena Wick', password: 'a made-up password', fellowship_year: 2026, affiliation: 'Example College', handle: 'renawick' })
const project = createProject(user.id, 'Harbour newsletter', 'reporter')
const store = storeFor(project.public_id)
let sheet, job

await step('a Reporter project has a sheet of studies in its library', async () => {
  expect(project.type === 'reporter', `the project is ${project.type}`)
  const csv = `Title,Authors,Year,DOI\n${TITLE},"Wick, R.",2004,${DOI}\n`
  await ingest(store, [{ filename: 'studies.csv', data: Buffer.from(csv) }], user.name)
  sheet = store.db.prepare("SELECT * FROM documents WHERE filename = 'studies.csv'").get()
  expect(sheet?.sheet_table, 'the sheet did not come in as a table')
})

await step('the search is proposed, refused before approval, approved, and started through the door', async () => {
  const r = fideaux.proposeSearch({ store, project, input: { table: sheet.id, title_column: 'Title', authors_column: 'Authors', year_column: 'Year', doi_column: 'DOI', why: 'The newsletter quotes these studies.' } })
  expect(r.count === 1 && r.id, `proposed: ${JSON.stringify(r)}`)
  let early = null
  try { fideaux.startSearch({ store, project, user, proposal: r.id }) } catch (e) { early = e.message }
  expect(/not approved yet/.test(early || ''), `started without approval: ${early}`)
  expect(!hits.some(h => h.startsWith('/lookup/')), 'a service was asked before approval')
  // as the proposal's approve button does (POST .../sources/<id>/approve)
  expect(store.decideProposal(r.id, true, user.name), 'not approved')
  store.addNote(`${user.name} approved the proposed source "${r.title}" (id ${r.id}).`)
  const s = fideaux.startSearch({ store, project, user, proposal: r.id })
  job = s.job
  expect(s.rows === 1 && job.kind === 'papers' && job.lane === 'web', `started: ${JSON.stringify({ rows: s.rows, kind: job.kind })}`)
})

await step("the job runs to its end and the paper is in the Reporter project's own file, linked to its row", async () => {
  jobs.startJobs()
  let j
  for (let i = 0; i < 300; i++) { j = jobs.jobById(job.id); if (['done', 'failed', 'cancelled'].includes(j.status)) break; await new Promise(r => setTimeout(r, 100)) }
  expect(j.status === 'done' && j.reported, `the job is ${j.status}: ${j.report}`)
  const [f] = store.paperFinds(job.id)
  expect(f?.outcome === 'got' && f.doi === DOI && f.doc_id, `row: ${JSON.stringify(f)}`)
  const link = store.db.prepare('SELECT * FROM study_papers WHERE sheet_doc_id = ? AND row = ?').get(sheet.id, f.row)
  expect(link?.doc_id === f.doc_id, `link: ${JSON.stringify(link)}`)
  const paper = store.db.prepare('SELECT d.title, d.kind, f.data FROM documents d JOIN files f ON f.id = d.file_id WHERE d.id = ?').get(f.doc_id)
  expect(paper?.kind === 'pdf' && paper.title === TITLE && Buffer.from(paper.data).subarray(0, 5).toString() === '%PDF-', `paper: ${paper?.title} ${paper?.kind}`)
  const file = path.join(DATA, 'projects', project.public_id, 'project.db')
  expect(fs.existsSync(file) && store.db.prepare("SELECT count(*) AS n FROM notes WHERE text LIKE 'Paper search%'").get().n === 1, 'the report is not a note in the project')
})


// ---- the story search
const pubmedLabel = 'PubMed: harbour clocks', oaLabel = 'OpenAlex: harbour', feedLabel = 'Harbour Gazette', goneLabel = 'Closed paper'
const SEARCHES = [
  { service: 'pubmed', label: pubmedLabel, query: 'harbour[tiab]' },
  { service: 'openalex', label: oaLabel, query: 'harbour' },
  { service: 'feed', label: feedLabel, url: `${SITE}/feeds/harbour.xml` },
  { service: 'feed', label: goneLabel, url: `${SITE}/feeds/gone.xml` },
]
const waitFor = async job => {
  let j
  for (let i = 0; i < 300; i++) { j = jobs.jobById(job.id); if (['done', 'failed', 'cancelled'].includes(j.status)) return j; await new Promise(r => setTimeout(r, 100)) }
  return j
}
let run1, run2

await step('a search is checked in plain words before anything is asked', async () => {
  expect(fideaux.checkStorySearch({ service: 'pubmed', label: 'x', query: 'a' }) === null, 'a good search was refused')
  expect(/not one of/.test(fideaux.checkStorySearch({ service: 'scholar', label: 'x', query: 'a' })), 'an unknown service was taken')
  expect(/label/.test(fideaux.checkStorySearch({ service: 'feed', url: 'https://news.example.org/rss' })), 'a search without a label was taken')
  expect(/address/.test(fideaux.checkStorySearch({ service: 'feed', label: 'x', url: 'news.example.org' })), 'a feed without a full address was taken')
  expect(/takes no url/.test(fideaux.checkStorySearch({ service: 'openalex', label: 'x', query: 'a', url: 'https://x.example.org' })), 'a stray field was taken')
  let why = null
  try { fideaux.startStorySearch({ store, project, user, searches: SEARCHES, since: '2026-11-05', until: '2026-11-02' }) } catch (e) { why = e.message }
  expect(/ends before it starts/.test(why || ''), `a backwards window: ${why}`)
  expect(!asked.length, 'a service was asked')
})

await step('a story search runs over four searches; the gone feed fails with its reason and the others finish', async () => {
  run1 = fideaux.startStorySearch({ store, project, user, searches: SEARCHES, since: '2026-11-02', until: '2026-11-04' }).job
  expect(run1.kind === 'stories' && run1.lane === 'web' && run1.total === 4, `job: ${run1.kind} ${run1.lane} ${run1.total}`)
  const j = await waitFor(run1)
  expect(j.status === 'done' && j.reported, `the job is ${j.status}: ${j.report}`)
  expect(j.report.includes(`${goneLabel} failed:`) && /404/.test(j.report), `the report does not say why the feed failed: ${j.report}`)
  const es = asked.find(a => a.p.endsWith('esearch.fcgi'))
  expect(es.q.datetype === 'edat' && es.q.mindate === '2026/11/02' && es.q.maxdate === '2026/11/04' && es.q.tool && es.q.db === 'pubmed', `esearch was asked ${JSON.stringify(es.q)}`)
  const counts = fideaux.storyCounts(store, j)
  const by = Object.fromEntries(counts.searches.map(s => [s.label, s]))
  expect(by[pubmedLabel].status === 'done' && by[pubmedLabel].found === 2 && by[pubmedLabel].new === 2, `PubMed: ${JSON.stringify(by[pubmedLabel])}`)
  expect(by[oaLabel].found === 2 && by[oaLabel].new === 2, `OpenAlex: ${JSON.stringify(by[oaLabel])}`)
  expect(by[feedLabel].found === 1 && by[feedLabel].new === 1 && /no date/.test(by[feedLabel].note || ''), `the feed: ${JSON.stringify(by[feedLabel])}`)
  expect(by[goneLabel].status === 'failed' && /404/.test(by[goneLabel].reason) && by[goneLabel].found === 0, `the gone feed: ${JSON.stringify(by[goneLabel])}`)
  expect(JSON.stringify(by[pubmedLabel].by_day) === JSON.stringify({ '2026-11-02': { found: 1, new: 1 }, '2026-11-03': { found: 0, new: 0 }, '2026-11-04': { found: 1, new: 1 } }), `PubMed per day: ${JSON.stringify(by[pubmedLabel].by_day)}`)
  expect(JSON.stringify(counts.by_day) === JSON.stringify([{ date: '2026-11-02', found: 1, new: 1 }, { date: '2026-11-03', found: 1, new: 1 }, { date: '2026-11-04', found: 2, new: 2 }]), `per day: ${JSON.stringify(counts.by_day)}`)
})

await step('one row per story: the paper PubMed and OpenAlex both found is one story, with its reference and the services\' own text', async () => {
  const all = fideaux.storiesOfRun(store, run1)
  expect(all.length === 4 && store.db.prepare('SELECT count(*) AS n FROM stories').get().n === 4, `${all.length} stories: ${all.map(s => s.title).join(' | ')}`)
  const tide = all.find(s => s.doi === '10.5555/harbour.1')
  expect(tide && tide.pmid === '9000001' && tide.kind === 'paper', `the shared paper: ${JSON.stringify(tide)}`)
  expect(tide.found_by.map(f => f.label).sort().join('|') === [oaLabel, pubmedLabel].sort().join('|') && tide.first_found_at, `found by: ${JSON.stringify(tide.found_by)}`)
  expect(tide.title === 'Tide clocks in harbour towns.' && tide.source === 'Journal of Example Harbours' && tide.date === '2026-11-02', `the story: ${tide.title} / ${tide.source} / ${tide.date}`)
  expect(tide.summary === PUBMED_1_SUMMARY && tide.summary_from === 'PubMed', `the summary is not PubMed's own: ${JSON.stringify(tide.summary)}`)
  expect(tide.authors.join('; ') === 'Rena Wick; Odo P Lund', `authors: ${tide.authors}`)
  const r = tide.ref
  expect(r && r.title === tide.title && r.year === '2026' && r.doi === '10.5555/harbour.1' && r.journal === 'Journal of Example Harbours' && r.volume === '12' && r.issue === '3' && r.pages === '11--19'
    && r.authors[0].family === 'Wick' && r.authors[0].given === 'Rena' && r.type === 'article', `the reference: ${JSON.stringify(r)}`)
  expect(!store.db.prepare("SELECT 1 FROM stories WHERE doi = '10.5555/not.this.one' OR pmid = '1'").get(), 'a DOI from a reference list became a story')
  const lamp = all.find(s => s.doi === '10.5555/harbour.3')
  expect(lamp.summary === OA_2_ABSTRACT && lamp.summary_from === 'OpenAlex' && lamp.ref?.journal === 'Journal of Example Harbours' && lamp.found_by.length === 1, `the OpenAlex story: ${JSON.stringify(lamp)}`)
  const bell = all.find(s => s.kind === 'item')
  expect(bell.title === 'Bell tower & tide clock restored' && bell.source === 'The Example Harbour Gazette' && bell.date === '2026-11-03' && bell.url === 'https://news.example.org/bell'
    && bell.summary === 'The bell rings twice at high tide.\nTown & harbour paid.' && bell.authors[0] === 'Ola Brine' && bell.summary_from === feedLabel && !bell.ref, `the feed's story: ${JSON.stringify(bell)}`)
  const inWindow = fideaux.storiesIn(store, { since: '2026-11-03', until: '2026-11-04' })
  expect(inWindow.length === 3 && inWindow.every(s => s.date >= '2026-11-03'), `stories in a window: ${inWindow.map(s => s.date)}`)
})

await step('a second run over an overlapping window counts the stories already known as not new', async () => {
  run2 = fideaux.startStorySearch({ store, project, user, searches: SEARCHES.slice(0, 3), since: '2026-11-03', until: '2026-11-05', title: 'This week' }).job
  const j = await waitFor(run2)
  expect(j.status === 'done' && j.title === 'This week', `the job is ${j.status}: ${j.report}`)
  const counts = fideaux.storyCounts(store, j)
  const by = Object.fromEntries(counts.searches.map(s => [s.label, s]))
  expect(by[pubmedLabel].found === 2 && by[pubmedLabel].new === 1, `PubMed: ${JSON.stringify(by[pubmedLabel])}`)
  expect(by[oaLabel].found === 3 && by[oaLabel].new === 1, `OpenAlex: ${JSON.stringify(by[oaLabel])}`)
  expect(by[feedLabel].found === 2 && by[feedLabel].new === 1, `the feed: ${JSON.stringify(by[feedLabel])}`)
  expect(JSON.stringify(counts.by_day) === JSON.stringify([{ date: '2026-11-03', found: 2, new: 0 }, { date: '2026-11-04', found: 2, new: 0 }, { date: '2026-11-05', found: 3, new: 3 }]), `per day: ${JSON.stringify(counts.by_day)}`)
  expect(store.db.prepare('SELECT count(*) AS n FROM stories').get().n === 7, 'not seven stories in the project')
  const tide = fideaux.storiesOfRun(store, j).find(s => s.doi === '10.5555/harbour.1')
  expect(tide && tide.found_by.length === 3 && tide.date === '2026-11-02' && tide.summary === PUBMED_1_SUMMARY, `the shared paper after two runs: ${JSON.stringify(tide?.found_by)}`)
  expect(/In all 7 stories, 3 new to the project\./.test(j.report), `the report: ${j.report}`)
})

await step('one page from the open web is kept as a story by its address, once, with its own title, outlet, date and text', async () => {
  const before = hits.length
  const r = await fideaux.keepPage({ store, url: `${SITE}/news/moved` })
  const s = r.story
  expect(r.isNew && s.kind === 'page' && s.title === 'Harbour lamps are lit later this spring' && s.source === 'The Example Harbour Gazette' && s.date === '2026-11-04', `the story: ${JSON.stringify(s)}`)
  expect(s.url === `${SITE}/news/lamps` && s.authors[0] === 'Ola Brine' && s.first_job_id === null, `its address or author: ${s.url} ${s.authors}`)
  expect(s.summary.startsWith('Harbour lamps are lit later this spring') && !/track\(\)|Home News|Subscribe/.test(s.summary), `its text: ${s.summary.slice(0, 120)}`)
  expect(hits.slice(before).includes('/robots.txt') || hits.slice(0, before).includes('/robots.txt'), 'robots.txt was not read')
  const again = await fideaux.keepPage({ store, url: `${SITE}/news/lamps` })
  expect(!again.isNew && again.story.id === s.id, 'the same address became a second story')
  const n = hits.length
  await fideaux.keepPage({ store, url: `${SITE}/news/lamps` })
  expect(hits.length === n, 'a page kept before was fetched again')
  let why = ''
  try { await fideaux.keepPage({ store, url: `${SITE}/news/bare` }) } catch (e) { why = e instanceof fideaux.PageNotKept ? e.message : `not a plain refusal: ${e.message}` }
  expect(/almost no text/.test(why), `a bare page: ${why}`)
  why = ''
  try { await fideaux.keepPage({ store, url: 'http://10.0.0.1/inside' }) } catch (e) { why = e.message }
  expect(/public internet/.test(why), `a private address: ${why}`)
})

site.close()
fs.rmSync(DATA, { recursive: true, force: true })
if (failed) { console.log(`${failed} step(s) failed`); process.exit(1) }
console.log('fideaux: all steps passed (a Reporter project got its paper and ran two story searches through lib/fideaux.mjs)')
process.exit(0)
