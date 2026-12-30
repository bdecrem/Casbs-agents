// The web the checks collect from: made-up sites and services on this machine (a records site, the paper lookups, two
// publishers), so nothing here ever asks the real ones. check/flow/world.mjs points the server under test at them.
import http from 'node:http'
import { tinyPdf } from '../fake-claude.mjs'
import { reporterSite } from '../reporter-site.mjs'

// a small web site to collect from: a page listing three files (one of them barred by robots.txt), a refused address
export const site = http.createServer((req, res) => {
  const send = (status, type, body) => { res.writeHead(status, { 'content-type': type }); res.end(body) }
  site.hits.push(req.url)
  site.visits.push({ url: req.url, ua: String(req.headers['user-agent'] || ''), key: req.headers['x-els-apikey'] || null, token: req.headers['wiley-tdm-client-token'] || null, auth: req.headers.authorization || null, at: Date.now() })
  // OpenAlex with a key that is not activated yet: 403 key_not_activated to any request that carries one
  if (site.oaInactive && req.url.startsWith('/lookup/openalex/') && req.headers.authorization) return send(403, 'application/json', JSON.stringify({ error: 'key_not_activated', message: 'Activate your key from the email' }))
  if (req.url.startsWith('/pub/')) return publisher(req, res, send)
  if (req.url === '/robots.txt') return send(200, 'text/plain', 'User-agent: *\nDisallow: /private/\n')
  if (req.url === '/records') return send(200, 'text/html', `<html><head><title>Harbour records</title></head><body><nav>Menu</nav><h1>Records</h1>
    <ul><li><a href="/files/wages-1901.pdf">Wages 1901</a></li><li><a href="files/ships.csv">Ships</a></li><li><a href="/private/secret.pdf">Kept</a></li></ul></body></html>`)
  if (req.url === '/files/wages-1901.pdf') return send(200, 'application/pdf', tinyPdf(['Quay wages for 1901', 'A docker earned twenty shillings a week in summer.']))
  if (req.url === '/files/ships.csv') return send(200, 'text/csv', 'ship,year,tons\nAurora,1901,300\nHope,1902,450\n')
  if (site.holdFeed && req.url === '/reporter/feed.xml') { site.held.push(res); return }      // the schedule's restart in the middle
  if (req.url.startsWith('/lookup/pubmed/') || req.url.startsWith('/reporter/')) return reporterSite(req, res, send)
  if (req.url.startsWith('/lookup/') || req.url.startsWith('/oa/')) return paperSite(req, res, send)
  // for fetching from a list: a file too big for the check's limit of 1 MB, a picture, an address that is not there
  if (req.url === '/list/big.pdf') return send(200, 'application/pdf', Buffer.alloc(1_500_000, 32))
  if (req.url === '/list/picture.png') return send(200, 'image/png', Buffer.from('89504e470d0a1a0a', 'hex'))
  if (req.url === '/list/gone.pdf') return send(404, 'text/plain', 'not here')
  if (req.url === '/list/notes.txt') return send(200, 'text/plain', 'a plain text file, with commas, that is not a table\n')
  // a file that is not answered until the check lets it go (a source left out while its collection runs)
  if (req.url === '/held/late.pdf') { site.late = () => send(200, 'application/pdf', tinyPdf(['A late ledger', 'It came after the source was left out.'])); return }
  if (req.url === '/held/after.pdf') return send(200, 'application/pdf', tinyPdf(['The ledger after', 'It was never asked for.']))
  if (req.url === '/notes') return send(200, 'text/html', `<html><head><title>Notes on the quays</title><script>evil()</script></head><body><p>${'The dockers of the harbour worked by the tide. '.repeat(40)}</p></body></html>`)
  send(403, 'text/plain', 'no')
})
site.hits = []; site.visits = []
// stand-ins for the lookup services and the open copies a paper search finds (CASBS_AGENTS_PAPER_LOOKUP_URL points
// here). Made-up studies and DOIs. The OpenAlex answer for 10.5555/slow.5 is held while site.hold is set, so the
// check can restart the server in the middle of the search.
const paperSite = (req, res, send) => {
  const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname)
  const json = (o, status = 200) => send(status, 'application/json', JSON.stringify(o))
  const pdfAt = name => `${SITE}/oa/${name}`
  if (p === '/lookup/crossref/works') {
    const q = u.searchParams.get('query.bibliographic') || ''
    if (/Tidal rhythms/.test(q)) return json({ message: { items: [{ DOI: '10.5555/TIDE.1', title: ['Tidal Rhythms of Dock Labour in Harbour Towns'], author: [{ family: 'Quill', given: 'Ada' }, { family: 'Marsh', given: 'Bo' }], issued: { 'date-parts': [[2003]] },
      'container-title': ['Harbour Studies'], volume: '12', issue: '3', page: '101-120', type: 'journal-article' }] } })
    if (/Ships of the harbour/.test(q)) return json({ message: { items: [{ DOI: '10.5555/SHIPS.1', title: ['Ships of the harbour'], author: [{ family: 'Hope' }], issued: { 'date-parts': [[1901]] } }] } })
    if (/made-up study/.test(q)) return json({ message: { items: [{ DOI: '10.5555/other.9', title: ['Something else entirely about ports'], author: [{ family: 'Nobody' }], issued: { 'date-parts': [[1999]] } }] } })
    return json({ message: { items: [] } })
  }
  if (p === '/lookup/openalex/works') {
    const q = u.searchParams.get('search') || ''
    if (/Ships and wages on the quay/.test(q)) return json({ results: [{ doi: 'https://doi.org/10.5555/quay.9', display_name: 'Ships and wages on the quay', publication_year: 1950, authorships: [] }] })
    return json({ results: [] })
  }
  if (p.startsWith('/lookup/openalex/works/doi:')) {
    const doi = p.slice('/lookup/openalex/works/doi:'.length)
    if (doi === '10.5555/slow.5' && site.hold) { site.held.push(res); return }
    const pdf = { '10.5555/tide.1': 'tide.pdf', '10.5555/quay.2': 'quay.pdf', '10.5555/ships.1': 'ships.pdf' }[doi]
    const about = doi === '10.5555/night.3' ? { type: 'article', publication_year: 2001, authorships: [{ author: { display_name: 'Dora Lamp' } }], primary_location: { source: { type: 'journal', display_name: 'Night Work' } }, biblio: { volume: '7', first_page: '55', last_page: '70' } } : { type: 'article' }
    return pdf ? json({ doi: `https://doi.org/${doi}`, ...about, locations: [{ is_oa: true, pdf_url: pdfAt(pdf) }] }) : json({ doi: `https://doi.org/${doi}`, ...about, locations: [] })
  }
  if (p.startsWith('/lookup/s2/graph/v1/paper/DOI:')) return p.endsWith('10.5555/shut.6') ? json({ openAccessPdf: { url: `${SITE}/closed/shut.pdf` } }) : json({ error: 'not found' }, 404)
  if (p === '/lookup/epmc/search') return /slow\.5/.test(u.searchParams.get('query') || '')
    ? json({ resultList: { result: [{ fullTextUrlList: { fullTextUrl: [{ documentStyle: 'pdf', availabilityCode: 'OA', url: pdfAt('slow.pdf') }] } }] } }) : json({ resultList: { result: [] } })
  if (p.startsWith('/lookup/doi/')) {
    const doi = p.slice('/lookup/doi/'.length).toLowerCase()
    const at = { '10.5555/press.21': `${SITE}/pub/article/press.21`, '10.5555/walled.22': `${SITE}/pub/article/walled.22`,
      '10.5555/guarded.23': `${GUARD}/pub/article/guarded.23`, '10.5555/guarded.24': `${GUARD}/pub/article/guarded.24` }[doi]
    if (at) { res.writeHead(302, { location: at }); return res.end() }
    return send(200, 'text/html', '<html><head><title>An article</title></head><body><p>Subscribe to read.</p></body></html>')
  }
  // Elsevier's Article Retrieval API: the key in its header; one paper whole, one only as a one-page preview
  if (p.startsWith('/lookup/elsevier/content/article/doi/')) {
    if (req.headers['x-els-apikey'] !== ELS_KEY) return json({ error: 'APIKEY_INVALID' }, 401)
    const doi = p.slice('/lookup/elsevier/content/article/doi/'.length)
    if (doi === '10.1016/kept.25') return send(200, 'application/pdf', tinyPdf(['Ledgers kept by the company', 'C. Clerk, 2011'], 3))
    if (doi === '10.1016/preview.26') return send(200, 'application/pdf', tinyPdf(['A preview of the ledgers', 'First page only']))
    return json({ error: 'RESOURCE_NOT_FOUND' }, 404)
  }
  // Wiley's text-and-data-mining API: the token in its header; one paper, and one answer the guides do not describe
  if (p.startsWith('/lookup/wiley/onlinelibrary/tdm/v1/articles/')) {
    if (req.headers['wiley-tdm-client-token'] !== WILEY_KEY) return json({ error: 'no token' }, 403)
    const doi = p.slice('/lookup/wiley/onlinelibrary/tdm/v1/articles/'.length)
    if (doi === '10.1111/moor.27') return send(200, 'application/pdf', tinyPdf(['Mooring lines of the estuary', 'M. Moor, 2010'], 2))
    return send(503, 'text/plain', 'busy')
  }
  if (p === '/oa/tide.pdf') return send(200, 'application/pdf', tinyPdf(['Tidal rhythms of dock-', 'labour in harbour towns', 'A. Quill and B. Marsh, 2003']))
  if (p === '/oa/ships.pdf') return send(200, 'application/pdf', tinyPdf(['Ships of the harbour', 'A. Hope, 1901', 'Ships left the harbour at dawn in summer.']))
  if (p === '/oa/quay.pdf') return send(200, 'application/pdf', tinyPdf(['A different paper altogether', 'about the price of rope']))
  if (p === '/oa/slow.pdf') return send(200, 'application/pdf', tinyPdf(['THE NIGHT LEDGERS OF', 'SLOW HARBOURS', 'An account in three parts']))
  return json({ error: 'not here' }, 404)
}
site.hold = false; site.held = []
// a publisher's site, opened by the browser: an article whose page lists a recommended article's PDF before its own,
// and one whose PDF link gives the abstract (no access)
const publisher = (req, res, send) => {
  const page = (title, body) => send(200, 'text/html', `<html><head><title>${title}</title></head><body>${body}</body></html>`)
  if (req.url === '/pub/article/press.21') return page('Pressing matters of the harbour board', '<h1>Pressing matters of the harbour board</h1><aside><p>Recommended</p><a href="/pub/pdf/rec.77.pdf">PDF</a></aside><p>Abstract: made up.</p><a href="/pub/article/press.21/pdf">Download PDF</a>')
  if (req.url === '/pub/article/press.21/pdf') return send(200, 'application/pdf', tinyPdf(['Pressing matters of the', 'harbour board', 'P. Press, 2012']))
  if (req.url === '/pub/pdf/rec.77.pdf') return send(200, 'application/pdf', tinyPdf(['A recommended article', 'about something else']))
  if (req.url === '/pub/article/walled.22') return page('Walls around the reading room', '<h1>Walls around the reading room</h1><p>Abstract: made up.</p><a href="/pub/article/walled.22/pdf">PDF</a>')
  if (req.url === '/pub/article/walled.22/pdf') return page('Walls around the reading room: abstract', '<p>Abstract: made up.</p><p>Buy this article to read it.</p><a href="/pub/article/walled.22/pdf">PDF</a>')
  send(404, 'text/plain', 'no')
}
// a second publisher, which answers every article with a "Validate User" page
export const guard = http.createServer((req, res) => {
  guard.visits.push({ url: req.url, ua: String(req.headers['user-agent'] || '') })
  if (req.url === '/robots.txt') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('User-agent: *\nAllow: /\n') }
  res.writeHead(200, { 'content-type': 'text/html' })
  res.end('<html><head><title>Validate User</title></head><body><p>Please confirm that you are not a robot.</p><form><input name="answer"></form></body></html>')
})
guard.visits = []
await new Promise(r => guard.listen(0, '127.0.0.1', r))
export const GUARD = `http://127.0.0.1:${guard.address().port}`
export const ELS_KEY = 'made-up-els-key-0000-7Q4z'
export const WILEY_KEY = 'made-up-wiley-token-0000-W9x2'
export const OA_KEY = 'made-up-openalex-key-0000-K3y9'
await new Promise(r => site.listen(0, '127.0.0.1', r))
export const SITE = `http://127.0.0.1:${site.address().port}`
