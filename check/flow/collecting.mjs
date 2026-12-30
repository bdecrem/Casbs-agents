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
await step('the conversation: each kind of line has its mark, what opens shows it, a failure says why, a report folds its addresses, a finding is marked', async () => {
  const c = await M.get(conv)
  const mark = k => `<svg class="kind kind-${k}"`
  // a step that failed: its own mark, and why
  expect(/<li class="failed"><svg class="kind kind-k-failed"[^>]*>[\s\S]*?<\/svg>The collection could not start: a source is not approved yet\.<\/li>/.test(c.html), `a failed step has no mark or no reason: ${c.html.match(/[^>]*could not start[^<]*/)?.[0]}`)
  // "Proposed ..." goes to its table, which is on the page
  const to = [...c.html.matchAll(/<a href="#sources-(\d+)">Proposed (?:a source|\d+ sources)\.<\/a>/g)].map(m => m[1])
  expect(to.length > 0 && to.every(id => has(c, `id="sources-${id}"`)), `the proposed line does not go to its table: ${to}`)
  // a decided table and the folded steps: a details with the kind's mark in its summary
  expect(new RegExp(`<details class="table-done"><summary>${mark('k-sources')}`).test(c.html), 'a decided table has no mark')
  expect(!/<summary>(?!<svg class="kind)[^<]*(sources?, |Searched|Looked)/.test(c.html), 'a line that opens has no mark')
  expect(has(c, mark('k-steps')), 'steps have no mark')
  // the app's report of a job: its mark, the job, and the addresses it could not get folded
  const ev = c.html.match(/<div class="msg-event">[\s\S]*?Collection 1 \(Harbour wage records online\) has finished\.[\s\S]*?<\/div>/)?.[0] || ''
  expect(ev.includes(mark('k-report')) && ev.includes(`href="${proj}/jobs/1"`), `the report has no mark or no link to its job: ${ev.slice(0, 300)}`)
  expect(/<details class="event-more"><summary>\d+ address(es)? it could not get<\/summary>/.test(ev) && !/<\/svg>[^<]*Could not get/.test(ev), `the addresses are not folded: ${ev.slice(0, 600)}`)
  // a long title is cut; the words after it stay
  const { eventParts, isFailed } = await import('../../lib/work-line.mjs')
  // only the app's own line makes a failure, never a title, a query or a decision that says the same words
  const not = [{ text: 'Logged a decision:', title: 'The schema was not changed after review' }, { text: 'Made a document:', title: 'Why the trial could not start' }, 'Searched the web for why the 1934 strike could not start', { said: 'The design was not changed.' }]
  const yes = ['The collection could not start.', 'The collection could not start: a source is not approved yet.', 'Could not propose the paper search.', 'The design was not changed.', 'The designs were not made.', 'The command could not run.', 'The steps were not passed over.', 'Could not make the table.']
  expect(not.every(s => !isFailed(s)) && yes.every(isFailed), `failures are told by more or less than the app's own line: ${not.filter(isFailed).map(s => JSON.stringify(s))} | ${yes.filter(s => !isFailed(s))}`)
  expect(Array.from(eventParts(`Collection 2 (${'🚢'.repeat(120)}) has finished.`).title).every(ch => ch === '🚢' || ch === '…'), 'a long title is cut inside a letter')
  const long = eventParts(`Collection 4 (${'A very long name of a source; '.repeat(8)}end) has finished. It added 7 PDFs (156 pages) to the library. Could not get 2 addresses: https://a.example/x (refused); https://b.example/y (not found).`)
  expect(long.n === '4' && long.title.length <= 91 && long.title.endsWith('…') && long.said === 'It added 7 PDFs (156 pages) to the library.' && long.missed === '2 addresses' && long.list.length === 2, `a long report is not shortened: ${JSON.stringify(long)}`)
  const plain = eventParts('Something the app said.')
  expect(plain.n === null && plain.said === 'Something the app said.' && !plain.list.length, 'a line that is not a job report is changed')
  // a finding: a block of the answer that cites a document of the library, and only that
  const { markdown } = await import('../../lib/research/markdown.mjs')
  const out = markdown('The papers arrived.\n\nTeens "far higher odds" [p. 3](doc:7#3) in the South.\n\n- one\n- "two" [p. 1](doc:7#1)\n\nSee [the site](https://example.org).', { base: '/p/x', findings: true }).map(String)
  expect(out.length === 4 && !out[0].includes('finding') && /^<p class="finding"><svg class="kind kind-k-finding"/.test(out[1]) && /^<div class="finding"><svg class="kind kind-k-finding"[^>]*>[\s\S]*?<\/svg><ul>/.test(out[2]) && !out[3].includes('finding'), `findings are not marked by their citations: ${out.join(' | ').slice(0, 500)}`)
  expect(!markdown('"x" [p. 3](doc:7#3)', { base: '/p/x' }).map(String)[0].includes('finding'), 'a finding is marked outside the conversation')
})
await step('Sources page: every source of the project in one list; a member takes in, leaves out and changes a decision, each press one Lab Notebook entry; an outsider cannot; what added a source is shown', async () => {
  const page = await M.get(`${proj}/sources`)
  expect(page.status === 200 && has(page, 'Quay wage books, 1891-1908') && has(page, 'Harbour wage records online') && has(page, 'In the library'), `the list is not whole: ${page.status}`)
  expect(/\d+ sources: 1 to decide, 2 in, 0 out\./.test(page.html), `the count is wrong: ${page.html.match(/<p class="sources-where">[^<]*/)?.[0]}`)
  expect((await N.get(`${proj}/sources`)).status === 404, 'an outsider sees the sources')
  const rows = st => [...page.html.matchAll(new RegExp(`<tr id="src-(\\d+)" class="${st}">`, 'g'))].map(m => m[1])
  const open = rows('proposed')[0], quay = [...page.html.matchAll(/<tr id="src-(\d+)" class="approved">[\s\S]*?<\/tr>/g)].find(m => m[0].includes('Quay wage books'))?.[1]
  expect(open && quay, `no row to decide or no row that is in: ${open} ${quay}`)
  expect((await N.post(`${proj}/sources`, { act: 'out', [`s${quay}`]: '1' })).status === 404, 'an outsider decided')
  // a row proposed before the Added words existed says when and where it was proposed
  expect(new RegExp(`Proposed<span class="sub"><a href="${conv}#source-${open}">`).test(page.html), 'an older source does not say where it was proposed')
  const entries = async () => ((await M.get(`${proj}/decisions`)).html.match(/<li class="decision"/g) || []).length
  const before = await entries()
  const none = await M.submit(`${proj}/sources`, { act: 'in' })
  expect(has(none, 'Tick the sources first.') && await entries() === before, 'a press with nothing ticked is not answered, or is logged')
  // take in the one that waited; leave out one that was in
  const took = await M.submit(`${proj}/sources`, { act: 'in', [`s${open}`]: '1' })
  expect(has(took, '1 source taken in.') && new RegExp(`<tr id="src-${open}" class="approved">`).test(took.html) && /0 to decide, 3 in, 0 out/.test(took.html), 'not taken in')
  const left = await M.submit(`${proj}/sources`, { act: 'out', [`s${quay}`]: '1' })
  expect(has(left, '1 source left out.') && new RegExp(`<tr id="src-${quay}" class="declined">`).test(left.html), 'a source that was in is not left out')
  const again = await M.submit(`${proj}/sources`, { act: 'out', [`s${quay}`]: '1' })
  expect(has(again, 'Nothing changed'), 'a press that changes nothing is not said')
  const nb = await M.get(`${proj}/decisions`)
  expect(await entries() === before + 2 && /Took in 1 source: “[^”]+”\./.test(nb.html) && has(nb, 'Left out 1 source that was in: “Quay wage books, 1891-1908”.') && has(nb, `<a href="${proj}/sources">Sources</a>`), `the Lab Notebook does not have one entry a press: ${await entries() - before}`)
  // the conversation's table agrees, and the assistant is told at its next turn
  const c = await M.get(conv)
  expect(new RegExp(`<tr id="source-${quay}" class="declined">`).test(c.html) && has(c, `href="${proj}/sources"`), 'the conversation does not show the changed decision, or has no way to the list')
  await M.get(conv)
  const r = await M.submit(`${conv}/send`, { text: 'do propose_sources {"added_for":"To fill out wages by trade","sources":[{"title":"Trade wage tables","area":"Wages","why":"Pay by trade.","location":"The port archive"},{"title":"Guild pay rolls","area":"Wages","why":"Pay by guild.","location":"The guild hall"}]}' })
  await quiet(M, conv)
  const told = JSON.stringify(lastCall().messages)
  expect(/left out the source \\"Quay wage books, 1891-1908\\" \(id \d+\) on the Sources page/.test(told), 'the assistant was not told of the change')
  // what the assistant says the set is for stands beside each of its sources; approving in the conversation is logged too
  const id = [...r.html.matchAll(/type="checkbox" name="s(\d+)"/g)].map(m => m[1]).at(-2)     // the second one stays to decide, for the steps after this
  const p2 = await M.get(`${proj}/sources?show=to-decide`)
  expect(has(p2, 'Trade wage tables') && has(p2, 'To fill out wages by trade<span class="sub">') && !has(p2, 'Quay wage books'), 'the words for what added a source are not shown, or the list is not narrowed')
  await M.get(conv)
  await M.submit(`${conv}/sources`, { table: id, [`s${id}`]: '1' })
  await quiet(M, conv)
  expect(has(await M.get(`${proj}/decisions`), 'Took in 1 source: “Trade wage tables”.'), 'approving in the conversation is not in the Lab Notebook')
  expect(has(await M.get(`${proj}/sources?show=out`), 'Quay wage books') && (await M.get('/help/sources')).status === 200, 'the list of what is out is wrong')
})
export const waitFor = async (b, url, re, tries = 100) => { let r; for (let i = 0; i < tries; i++) { r = await b.get(url); if (re.test(r.html)) break; await new Promise(x => setTimeout(x, 100)) } return r }
await step('Sources page: a source left out while its collection runs brings nothing more in, not even the file on its way, and the job says so', async () => {
  // in a project of its own, so the numbers of the jobs in the steps after this stay as they are
  const made = await M.submit('/new', { type: 'researcher', name: 'Late ledger' })
  const at = made.at.split('?')[0]
  const r = await M.submit(`${at}/send`, { text: `do propose_sources {"added_for":"Initial list","sources":[{"title":"Late ledgers","why":"Two files.","links":["${SITE}/held/late.pdf","${SITE}/held/after.pdf"]}]}` })
  const c2 = r.at.split('?')[0].split('#')[0]
  await quiet(M, c2)
  const id = [...(await M.get(c2)).html.matchAll(/type="checkbox" name="s(\d+)"/g)].map(m => m[1]).at(-1)
  expect(id, 'the source was not proposed')
  await M.submit(`${c2}/sources`, { [`s${id}`]: '1' })
  await quiet(M, c2)
  await M.get(c2)
  site.late = null
  const go = await M.submit(`${c2}/send`, { text: `Now collect ${id}` })
  expect(has(go, 'The collection has started'), 'not started')
  for (let i = 0; i < 100 && !site.late; i++) await new Promise(x => setTimeout(x, 50))
  expect(site.late, 'the first file was never asked for')
  const out = await M.submit(`${at}/sources`, { act: 'out', [`s${id}`]: '1' })
  expect(has(out, '1 source left out.'), 'not left out')
  site.late()
  const job = await waitFor(M, `${at}/jobs/1`, /Finished/)
  expect(has(job, 'Finished') && has(job, 'the source was left out while this was fetched') && has(job, 'not fetched: the source was left out'), `the job does not say what was left: ${job.html.match(/<h1[\s\S]*?<\/section>/)?.[0]?.slice(0, 900)}`)
  expect(!site.hits.includes('/held/after.pdf'), 'a file of a source that was left out was fetched')
  const lib = await M.get(`${at}/library`)
  expect(!has(lib, 'late.pdf') && !has(lib, 'after.pdf'), 'a file of a source that was left out came into the library')
  // a word that every object has is not a way to narrow the list
  const odd = await M.get(`${at}/sources?show=__proto__`)
  expect(odd.status === 200 && has(odd, 'Late ledgers'), 'an odd word after show= hides the sources')
})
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
