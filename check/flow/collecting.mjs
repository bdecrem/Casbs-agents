// Proposed sources, collecting them from the web, and reading each one on Inkling.
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DATA, inkling, step, has, expect } from './world.mjs'
import { site, SITE } from './web.mjs'
import { M, N, proj, conv, lastCall, quiet } from './researcher.mjs'

await step('proposed sources: one table; members approve what they tick and that starts the collecting; outsiders cannot; the agent hears of it', async () => {
  await M.get(conv)
  const r = await M.submit(`${conv}/send`, { text: 'Propose some sources.' })
  const ids = [...r.html.matchAll(/type="checkbox" name="s(\d+)"/g)].map(m => m[1])
  expect(ids.length === 2 && has(r, 'Quay wage books, 1891-1908') && (r.html.match(/<form class="sources"/g) || []).length === 1, `not one table with a box a row: ${ids}`)
  const out = await N.post(`${conv}/sources`, { [`s${ids[0]}`]: '1' })
  expect(out.status === 404, `outsider approved: ${out.status}`)
  const nothing = await M.submit(`${conv}/sources`, { table: ids[0] })
  expect(has(nothing, 'Tick the sources you want first.'), 'approving nothing is not said')
  const page = await M.get(conv)
  expect(!has(page, 'Waiting for you'), 'the line above the message box repeats the ask right above it')
  expect((page.html.match(/name="s\d+" value="1" checked/g) || []).length === 2 && page.html.lastIndexOf('class="table-actions"') > page.html.lastIndexOf('class="answer"'), 'the sources are not ticked, or their buttons are not under the answer')
  const a = await M.submit(`${conv}/sources`, { table: ids[0], [`s${ids[0]}`]: '1' })
  expect(has(a, '2 sources, 1 approved') && has(a, `name="s${ids[1]}"`) && !has(a, `name="s${ids[0]}"`), 'not approved, or the other row is closed')
  expect(!has(a, 'Please collect the 1 source I approved.'), 'the go-ahead shows as something the person wrote')
  await quiet(M, conv)
  const told = lastCall().messages.at(-1).content.map(c => c.text || '').join(' ')
  expect(/approved the proposed source "Quay wage books/.test(told) && /Not approved so far: "/.test(told) && /Please collect the 1 source I approved\./.test(told), 'the agent was not told')
  expect(!has(await M.get(conv), 'Waiting for you'), 'a source left out still waits')
})
await step('collecting: the agent searches the web and proposes; only approved sources are collected, politely', async () => {
  await M.get(conv)
  const r = await M.submit(`${conv}/send`, { text: `Please find online ${SITE}/records` })
  expect(has(r, 'Searched the web for') && has(r, 'Harbour wage records online'), 'no web search or proposal')
  const id = [...r.html.matchAll(/type="checkbox" name="s(\d+)"/g)].map(m => m[1]).at(-1)
  // not approved yet: the agent is refused
  const early = await M.submit(`${conv}/send`, { text: `Now collect ${id}` })
  expect(has(early, 'I could not start it') && has(early, 'not approved yet'), 'collected without approval')
  expect(!site.hits.includes('/records'), 'fetched before approval')
  const ok = await M.submit(`${conv}/sources`, { [`s${id}`]: '1' })
  expect(ok.status === 200, 'not approved')
  await quiet(M, conv)
  expect(/Please collect the 1 source I approved\./.test(JSON.stringify(lastCall().messages.at(-1))), 'approving did not ask the agent to collect')
  await M.get(conv)
  const go = await M.submit(`${conv}/send`, { text: `Now collect ${id}` })
  expect(has(go, 'The collection has started') && has(go, 'Collection 1'), 'not started')
  let job
  for (let i = 0; i < 100; i++) { job = await M.get(`${proj}/jobs/1`); if (/Finished/.test(job.html)) break; await new Promise(r => setTimeout(r, 100)) }
  expect(has(job, 'Finished') && has(job, '1 PDF (1 page)') && has(job, '1 spreadsheet'), `job: ${job.html.match(/<h1[\s\S]*?<\/section>/)?.[0]?.slice(0, 600)}`)
  expect(has(job, 'barred by the site') || has(job, 'robots.txt'), 'the robots.txt refusal is not listed')
  expect(site.hits.includes('/robots.txt') && !site.hits.includes('/private/secret.pdf'), `hits: ${site.hits}`)
  const lib = await M.get(`${proj}/library`)
  expect(has(lib, 'From 127.0.0.1, collection 1') && has(lib, 'wages-1901.pdf'), 'library does not show where it came from')
  // the agent tells the conversation when it ends
  let c
  for (let i = 0; i < 50; i++) { c = await M.get(conv); if (/The collection ended/.test(c.html)) break; await new Promise(r => setTimeout(r, 100)) }
  expect(has(c, 'The collection ended') && has(c, 'Collection 1 (Harbour wage records online) has finished'), 'no report in the conversation')
  // outsiders cannot see the job; a refused site stops; a web page comes in as text
  expect((await N.get(`${proj}/jobs/1`)).status === 404, 'outsider sees the job')
})
export const waitFor = async (b, url, re, tries = 100) => { let r; for (let i = 0; i < tries; i++) { r = await b.get(url); if (re.test(r.html)) break; await new Promise(x => setTimeout(x, 100)) } return r }
await step('reading on Inkling: one call per document, every quote checked, results as a table and a CSV, no Claude allowance used', async () => {
  const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'))
  const claudeBefore = main.prepare("SELECT count(*) AS n FROM usage WHERE step = 'reading'").get().n
  await M.get(conv)
  const r = await M.submit(`${conv}/send`, { text: 'Please read all the documents.' })
  expect(has(r, 'Started a reading job') && has(r, 'The reading job has started. queued'), 'not started')
  const job = await waitFor(M, `${proj}/jobs/2`, /Finished/)
  expect(has(job, 'Reading job 2: Dockers and pay') && has(job, '4 of 4 documents') && has(job, 'What it found'), 'job page')
  expect(has(job, 'not found in the document') && /href="[^"]+\/library\/\d+\?page=1&(amp;)?q=[^"]+#quote">p\. 1</.test(job.html), `quote checks not shown: ${job.html.match(/<ul class="findings">[\s\S]{0,700}/)?.[0]}`)
  expect(/It read 4 documents: 2 bear on the brief, 0 partly, 2 not\. Of 4 quotes, 2 are on the page cited, and 2 could not be found in the document\./.test(job.html), `report: ${job.html.match(/It read[^<]*/)?.[0]}`)
  expect(inkling.calls.length >= 6 && inkling.calls.filter(c => c.messages[0].content.includes('how dockers were paid')).length === 4, `inkling calls ${inkling.calls.length}`)
  const csv = await M.get(`${proj}/jobs/2/results.csv`)
  expect(csv.status === 200 && csv.html.includes('document_id,document,bears_on_brief') && csv.html.includes('On the page') && csv.html.includes('Not found in the document'), 'csv')
  expect((await N.get(`${proj}/jobs/2/results.csv`)).status === 404, 'outsider got the csv')
  const ink = main.prepare("SELECT count(*) AS n FROM usage WHERE step = 'reading' AND model = 'inkling-2-mini'").get().n
  expect(ink >= 6 && claudeBefore === 0, `ledger: ${ink}`)
  const acc = await M.get('/account')
  main.close()
  const told = await waitFor(M, conv, /Reading job 2 \(Dockers and pay\) has finished/)
  expect(has(told, 'Reading job 2 (Dockers and pay) has finished'), 'no report in the conversation')
  expect(/made-table" data-made>\s*<h3><a [^>]*>Reading job 2: Dockers and pay/.test(told.html) && !has(told, 'The results are output'), 'the reading table is not shown in the conversation')
  const q = await M.get(`${proj}/library`)
  expect(q.status === 200, 'library')
})
