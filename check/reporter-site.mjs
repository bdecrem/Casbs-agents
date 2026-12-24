// Stand-ins for Reporter's checks (check/flow.mjs, check/shots.mjs): PubMed with two made-up papers, an outlet's feed,
// and a page of popular coverage. Served under /lookup/pubmed/ and /reporter/ of a check's own small web site.
export const RPT_PAPERS = [
  { pmid: '9100001', edat: '2026-12-02', doi: '10.5555/quay.1', title: 'Night shifts on the quay and sleep', abstract: 'We followed forty dock workers for six weeks. Those on night shifts slept an hour less on average.' },
  { pmid: '9100002', edat: '2026-12-04', doi: '10.5555/quay.2', title: 'Harbour noise and blood pressure', abstract: 'In two hundred residents near the quay, harbour noise showed no effect on blood pressure.' },
]
const rptXml = r => `<PubmedArticle><MedlineCitation Status="Publisher" Owner="NLM"><PMID Version="1">${r.pmid}</PMID><Article PubModel="Electronic"><Journal><JournalIssue CitedMedium="Internet"><PubDate><Year>2026</Year></PubDate></JournalIssue><Title>Journal of Example Quays</Title></Journal><ArticleTitle>${r.title}</ArticleTitle><ELocationID EIdType="doi" ValidYN="Y">${r.doi}</ELocationID><Abstract><AbstractText>${r.abstract}</AbstractText></Abstract><AuthorList><Author ValidYN="Y"><LastName>Wick</LastName><ForeName>Rena</ForeName></Author></AuthorList></Article></MedlineCitation><PubmedData><History><PubMedPubDate PubStatus="entrez"><Year>2026</Year><Month>12</Month><Day>${+r.edat.slice(8)}</Day></PubMedPubDate></History><ArticleIdList><ArticleId IdType="pubmed">${r.pmid}</ArticleId><ArticleId IdType="doi">${r.doi}</ArticleId></ArticleIdList></PubmedData></PubmedArticle>`
export function reporterSite(req, res, send) {
  const u = new URL(req.url, 'http://x'), q = u.searchParams
  if (u.pathname === '/lookup/pubmed/esearch.fcgi') {
    const ids = RPT_PAPERS.filter(r => r.edat >= q.get('mindate').replace(/\//g, '-') && r.edat <= q.get('maxdate').replace(/\//g, '-')).map(r => r.pmid)
    return send(200, 'application/json', JSON.stringify({ header: { type: 'esearch' }, esearchresult: { count: String(ids.length), retmax: String(ids.length), retstart: '0', idlist: ids } }))
  }
  if (u.pathname === '/lookup/pubmed/efetch.fcgi') return send(200, 'text/xml', `<?xml version="1.0" ?>\n<PubmedArticleSet>${q.get('id').split(',').map(id => rptXml(RPT_PAPERS.find(r => r.pmid === id))).join('')}</PubmedArticleSet>`)
  // one made-up story for a day, a different one for every n
  if (u.pathname === '/reporter/feed.xml' && u.searchParams.get('day')) {
    const day = u.searchParams.get('day'), n = Number(u.searchParams.get('n'))
    return send(200, 'application/rss+xml', `<?xml version="1.0"?><rss version="2.0"><channel><title>Quay Paper ${n}</title><link>https://news.example.org/${n}</link>
<item><title>Tide table ${n} of ${day}</title><link>https://news.example.org/${day}/${n}</link><pubDate>${new Date(`${day}T09:00:00Z`).toUTCString()}</pubDate><description>The tide of ${day} at quay ${n}, written up for the harbour.</description></item></channel></rss>`)
  }
  if (u.pathname === '/reporter/feed.xml') return send(200, 'application/rss+xml', `<?xml version="1.0"?><rss version="2.0"><channel><title>The Example Quay Gazette</title><link>https://news.example.org/</link>
<item><title>Ferry timetable changes for winter</title><link>https://news.example.org/ferry</link><pubDate>Thu, 03 Dec 2026 09:00:00 GMT</pubDate><description>The winter ferry leaves an hour earlier from the east quay.</description></item>
<item><title>Fish market opens a night hall</title><link>https://news.example.org/hall</link><pubDate>Sat, 05 Dec 2026 09:00:00 GMT</pubDate><description>A night hall opens so the late boats can sell their catch.</description></item></channel></rss>`)
  if (u.pathname === '/reporter/coverage') return send(200, 'text/html', `<html><head><title>Sleep | Example Daily</title><meta property="og:title" content="Dock workers on nights lose an hour of sleep">
<meta property="og:site_name" content="The Example Daily"><meta property="article:published_time" content="2026-12-03T07:00:00Z"></head><body><nav>Menu</nav><article><h1>Dock workers on nights lose an hour of sleep</h1>
<p>${'A new study followed forty dock workers and found that night shifts cost them about an hour of sleep. '.repeat(8)}</p></article></body></html>`)
  send(404, 'text/plain', 'not found')
}
