// Fideaux's paper search: the proposal, the free copies, a restart in the middle, OpenAlex's key, the institution's access.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ROOT, DATA, BROWSER, env, server, serverLog, startServer, step, has, expect } from './world.mjs'
import { site, guard, OA_KEY } from './web.mjs'
import { O, M, N, pid, proj, conv } from './researcher.mjs'
import { waitFor } from './collecting.mjs'

// ---- finding the papers for a list of studies (made-up studies and DOIs; the lookup services are the test site)
let paperJob = 0, paperDoc = 0
const studiesCsv = 'Title,Authors,Year,DOI\n' +
  '"Tidal rhythms of dock labour in harbour towns","Quill, A.; Marsh, B.",2003,\n' +
  'Seasonal pay on the quays,"Rope, C.",1998,10.5555/quay.2\n' +
  'Ledgers of the night shift,"Lamp, D.",2001,doi:10.5555/night.3\n' +
  'A made-up study nobody indexed,"Nobody, N.",1999,\n' +
  'The night ledgers of slow harbours,"Slow, E.",2005,10.5555/slow.5\n' +
  '"Tidal rhythms of dock labour in harbour towns (second listing)","Quill, A.",2003,https://doi.org/10.5555/TIDE.1\n' +
  'Shut away in the archive,"Shut, F.",2010,10.5555/shut.6\n'
const projDb = () => new DatabaseSync(path.join(DATA, 'projects', pid, 'project.db'), { readOnly: true })
await step('finding papers: proposed with what it will look for, refused before a member approves it', async () => {
  const cv = proj + conv.slice(conv.indexOf('/chat/'))
  await O.get(cv)
  await O.upload(`${cv}/upload`, [{ name: 'studies.csv', data: Buffer.from(studiesCsv) }])
  { const d = projDb(); paperDoc = d.prepare("SELECT id FROM documents WHERE filename = 'studies.csv'").get().id; d.close() }
  await M.get(cv)
  const r = await M.submit(`${cv}/send`, { text: `Please find the papers in ${paperDoc}` })
  expect(has(r, 'I proposed it: 7 rows.') && has(r, 'Proposed finding the papers for a list of studies.'), 'not proposed')
  expect(has(r, 'For each of the 7 rows') && has(r, 'the title from “Title”') && has(r, 'the DOI from “DOI” where the row has one') && !has(r, 'Unpaywall'), 'the proposal does not say what it will look for')
  const id = [...r.html.matchAll(/\/sources\/(\d+)\/approve"/g)].map(m => m[1]).at(-1)
  const early = await M.submit(`${cv}/send`, { text: `Now start the paper search ${id}` })
  expect(has(early, 'I could not start it') && has(early, 'not approved yet'), 'started without approval')
  expect(!site.hits.some(h => h.startsWith('/lookup/')), 'a service was asked before approval')
  const col = await M.submit(`${cv}/send`, { text: `Now collect ${id}` })
  expect(has(col, 'is a paper search'), 'start_collection took a paper search')
  site.hold = true
  await M.submit(`${proj}/sources/${id}/approve`, {})
  await M.get(cv)
  const go = await M.submit(`${cv}/send`, { text: `Now start the paper search ${id}` })
  paperJob = Number(go.html.match(/The paper search has started: job (\d+)\./)?.[1])
  expect(paperJob && has(go, 'Started finding the papers.'), `not started: ${[...go.html.matchAll(/(The paper search[^<]*|I could not[^<]*|could not start[^<]*)/g)].map(m => m[1]).slice(-3).join(' | ')}`)
})
await step('finding papers: a DOI found by title, an open copy fetched and linked to its row, a wrong file refused, a row with no open copy reported', async () => {
  for (let i = 0; i < 200 && !site.held.length; i++) await new Promise(r => setTimeout(r, 100))
  expect(site.held.length, 'the search never reached the fifth row')
  const job = await M.get(`${proj}/jobs/${paperJob}`)
  expect(has(job, `Paper search ${paperJob}: Papers for studies`) && has(job, 'Running: 4 of 7 rows'), `job state: ${job.html.match(/<p[^>]*>(Running|In line)[^<]*/)?.[0]}`)
  const d = projDb()
  const f = Object.fromEntries(d.prepare('SELECT row, outcome, doi, doi_from, source, doc_id, reason FROM paper_finds WHERE job_id = (SELECT job_id FROM job_items WHERE row = 2 AND doc_id = ? ORDER BY id DESC LIMIT 1)').all(paperDoc).map(r => [r.row, r]))
  const link = d.prepare('SELECT * FROM study_papers WHERE sheet_doc_id = ? AND row = 2').get(paperDoc)
  const doc = link && d.prepare('SELECT title, source_url, job_id FROM documents WHERE id = ?').get(link.doc_id)
  d.close()
  expect(f[2]?.outcome === 'got' && f[2].doi === '10.5555/tide.1' && f[2].doi_from === 'crossref' && f[2].source === 'OpenAlex', `row 2: ${JSON.stringify(f[2])}`)
  expect(link && link.doc_id === f[2].doc_id && doc.title === 'Tidal rhythms of dock labour in harbour towns' && doc.source_url.endsWith('/oa/tide.pdf'), `row 2 not linked: ${JSON.stringify(link)} ${JSON.stringify(doc)}`)
  expect(f[3]?.outcome === 'wrong_file' && /title is not on its first pages/.test(f[3].reason) && !f[3].doc_id, `row 3: ${JSON.stringify(f[3])}`)
  expect(f[4]?.outcome === 'no_open_copy' && f[4].doi === '10.5555/night.3', `row 4: ${JSON.stringify(f[4])}`)
  expect(f[5]?.outcome === 'no_doi' && !f[5].doi, `row 5: ${JSON.stringify(f[5])}`)
  const lib = await M.get(`${proj}/library`)
  expect(has(lib, `paper search ${paperJob}`) && !has(lib, 'quay.pdf') && !has(lib, '10.5555_quay.2'), 'the wrong file was kept, or the library does not say where the paper came from')
  const reader = await M.get(`${proj}/library/${f[2].doc_id}`)
  expect(has(reader, `row 2 of studies`) && has(reader, `/library/${paperDoc}?page=2`), 'the reader does not link the paper to its row')
  expect(!site.hits.some(h => h.startsWith('/lookup/unpaywall')), 'Unpaywall was asked without a contact address')
})
await step('finding papers: the server restarts in the middle; rows done stay done and the job carries on to its report', async () => {
  const tideHits = site.hits.filter(h => h === '/oa/tide.pdf').length
  server.kill('SIGKILL')
  await new Promise(r => server.exitCode !== null || server.signalCode ? r() : server.once('exit', r))
  site.hold = false
  for (const res of site.held.splice(0)) res.destroy()
  await startServer()
  const job = await waitFor(M, `${proj}/jobs/${paperJob}`, /Finished/, 300)
  expect(has(job, 'Finished') && has(job, '7 of 7 rows'), `job: ${job.html.match(/<p[^>]*>[^<]*(Running|Finished|In line)[^<]*/)?.[0]}`)
  expect(site.hits.filter(h => h === '/oa/tide.pdf').length === tideHits && site.hits.filter(h => /^\/lookup\/crossref\/works\?query\.bibliographic=Tidal/.test(h)).length === 1, 'a row done before the restart was done again')
  const d = projDb()
  const f = Object.fromEntries(d.prepare('SELECT row, outcome, source, doc_id, reason FROM paper_finds WHERE item_id IN (SELECT id FROM job_items WHERE doc_id = ?)').all(paperDoc).map(r => [r.row, r]))
  const twice = d.prepare('SELECT count(*) AS n FROM paper_finds WHERE item_id IN (SELECT id FROM job_items WHERE doc_id = ?)').get(paperDoc).n
  d.close()
  expect(twice === 7, `${twice} outcomes for 7 rows`)
  expect(f[6]?.outcome === 'got' && f[6].source === 'Europe PMC', `row 6: ${JSON.stringify(f[6])}`)
  expect(f[7]?.outcome === 'in_library' && f[7].doc_id === f[2].doc_id, `row 7: ${JSON.stringify(f[7])}`)
  expect(f[8]?.outcome === 'refused' && /127\.0\.0\.1 refused us \(403\)/.test(f[8].reason), `row 8: ${JSON.stringify(f[8])}`)
  expect(/Of 7 rows, it got 2 papers \(1 from OpenAlex, 1 from Europe PMC\)\. The paper for 1 row was already in the library\. No DOI could be found for 1 row\. 1 row has a DOI but no open copy\. For 1 row the sites holding a copy refused us\. Sites that refused during the search: 127\.0\.0\.1\. For 1 row the file found was not the paper, so it was not kept\./.test(job.html), `report: ${job.html.match(/Of 7 rows[^<]*/)?.[0]}`)
  expect(has(job, 'No DOI found') && has(job, 'No open copy') && has(job, 'Wrong file, not kept') && has(job, 'Refused by the site') && has(job, 'Found in Crossref by its title'), 'the table of rows is missing outcomes')
  const csv = await M.get(`${proj}/jobs/${paperJob}/results.csv`)
  expect(csv.status === 200 && csv.html.includes('row,title,doi,doi_found_in,outcome') && csv.html.includes('10.5555/night.3') && csv.html.includes('No open copy'), 'csv')
  expect((await N.get(`${proj}/jobs/${paperJob}/results.csv`)).status === 404, 'outsider got the csv')
  // the same rows as a bibliography file: a reference per row, the two rows of one paper (one DOI) as one entry
  expect(has(job, `href="${proj}/jobs/${paperJob}/references.bib" download>Download as BibTeX</a>`), 'no link to the bibliography file')
  const bib = await M.get(`${proj}/jobs/${paperJob}/references.bib`)
  expect(bib.status === 200 && bib.html.startsWith('% 6 references: Papers for studies'), `bib: ${bib.status} ${bib.html.slice(0, 80)}`)
  expect(bib.html.includes('@article{quill2003tidal,') && bib.html.includes('author = {Quill, Ada and Marsh, Bo}') && bib.html.includes('doi = {10.5555/tide.1}') && bib.html.includes('@article{nobody1999made,'), `bib entries: ${bib.html.slice(0, 600)}`)
  // the full reference the search kept for a row (Crossref's for the DOI found by title, OpenAlex's for a DOI the sheet gave), in the file and in the CSV;
  // a row no service knew keeps the sheet's authors and year
  expect(bib.html.includes('journal = {Harbour Studies}') && bib.html.includes('volume = {12}') && bib.html.includes('number = {3}') && bib.html.includes('pages = {101--120}'), `no full reference from Crossref: ${bib.html.slice(0, 500)}`)
  expect(bib.html.includes('author = {Lamp, Dora}') && bib.html.includes('journal = {Night Work}') && bib.html.includes('pages = {55--70}'), 'no full reference from OpenAlex')
  expect(bib.html.includes('author = {Nobody, N.}') && bib.html.includes('author = {Rope, C.}'), 'a row without a kept reference lost the sheet\'s authors')
  expect(csv.html.includes(',reason,authors,year,journal,volume,issue,pages') && csv.html.includes('"Quill, Ada; Marsh, Bo",2003,Harbour Studies,12,3,101-120'), `the csv has no reference columns: ${csv.html.slice(0, 400)}`)
  { const d = projDb(); const kept = JSON.parse(d.prepare('SELECT ref FROM paper_finds WHERE job_id = (SELECT job_id FROM paper_finds WHERE row = 2 AND sheet_doc_id = ? LIMIT 1) AND row = 7').get(paperDoc).ref || '{}'); d.close()
    expect(kept.journal === 'Harbour Studies', `the second row of the same paper did not take the reference already kept: ${JSON.stringify(kept)}`) }
  expect((bib.html.match(/^@/gm) || []).length === 6, 'not one entry per paper')
  expect((await N.get(`${proj}/jobs/${paperJob}/references.bib`)).status === 404, 'outsider got the bibliography')
  expect((await M.get(`${proj}/jobs/1/references.bib`)).status === 404, 'a job that is not a paper search gave a bibliography')
  const cv = proj + conv.slice(conv.indexOf('/chat/'))
  const told = await waitFor(M, cv, new RegExp(`Paper search ${paperJob} \\(Papers for studies\\) has finished`))
  expect(has(told, `Paper search ${paperJob} (Papers for studies) has finished`), 'no report in the conversation')
})
await step("OpenAlex's key: sent in a header on every request to OpenAlex, never in an address, a log line or the project's file; a key not yet activated falls back to no key", async () => {
  const oa = site.visits.filter(v => v.url.startsWith('/lookup/openalex/'))
  expect(oa.length >= 3, `the paper search asked OpenAlex ${oa.length} times`)
  expect(oa.every(v => v.auth === `Bearer ${OA_KEY}`), `a request went without the key: ${oa.filter(v => v.auth !== `Bearer ${OA_KEY}`).map(v => v.url).join(', ')}`)
  expect(site.visits.filter(v => !v.url.startsWith('/lookup/openalex/')).every(v => !v.auth), 'the key went to another service')
  expect(site.visits.every(v => !v.url.includes(OA_KEY)) && !serverLog.includes(OA_KEY), 'the key is in an address or the log')
  const files = fs.readdirSync(path.join(DATA, 'projects'), { recursive: true }).map(f => path.join(DATA, 'projects', f)).filter(f => fs.statSync(f).isFile())
  expect(files.length && files.every(f => !fs.readFileSync(f).includes(OA_KEY)) && !fs.readFileSync(path.join(DATA, 'casbs-agents.db')).includes(OA_KEY), 'the key is stored in a database file')
  // a key not activated yet (403 key_not_activated): the same question once more without it, and the answer used
  const before = site.visits.length
  site.oaInactive = true
  const run = await new Promise((resolve, reject) => {
    const c = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e',
    "const { lookup } = await import('./lib/research/papers.mjs'); const r = await lookup('openalex', '/works?search=Ships%20and%20wages%20on%20the%20quay&per-page=5'); console.log(JSON.stringify(r))"],
    { cwd: ROOT, env: { ...env, CASBS_AGENTS_DATA: fs.mkdtempSync(path.join(os.tmpdir(), 'casbs-agents-oa-')) } })
    let stdout = '', stderr = ''
    c.stdout.on('data', d => { stdout += d }); c.stderr.on('data', d => { stderr += d })
    c.on('error', reject); c.on('close', () => resolve({ stdout, stderr }))
  })
  site.oaInactive = false
  const out = run.stdout
  const asked = site.visits.slice(before).filter(v => v.url.startsWith('/lookup/openalex/'))
  expect(asked.length === 2 && asked[0].auth === `Bearer ${OA_KEY}` && !asked[1].auth && asked[0].url === asked[1].url, `asked: ${JSON.stringify(asked.map(v => ({ url: v.url, auth: !!v.auth })))}`)
  expect(JSON.parse(out).results?.[0]?.display_name === 'Ships and wages on the quay', `no answer after the fallback: ${out}`)
  expect(!out.includes(OA_KEY) && !run.stderr.includes(OA_KEY) && /the key was refused \(403\)/.test(run.stderr), `the log: ${run.stderr.slice(0, 300)}`)
})
// ---- the institution's access (a browser on this machine, hidden) and a key the agent asks for
export let accessJob = 0
const studies2 = 'Title,Authors,Year,DOI\n' +
  'Pressing matters of the harbour board,"Press, P.",2012,10.5555/press.21\n' +
  'Walls around the reading room,"Wall, W.",2013,10.5555/walled.22\n' +
  'Guarded quays of the north,"Guard, G.",2014,10.5555/guarded.23\n' +
  'Guarded quays of the south,"Guard, G.",2015,10.5555/guarded.24\n' +
  'Ledgers kept by the company,"Clerk, C.",2011,10.1016/kept.25\n' +
  'A preview of the ledgers,"Clerk, C.",2016,10.1016/preview.26\n' +
  'Mooring lines of the estuary,"Moor, M.",2010,10.1111/moor.27\n' +
  'Silent tides,"Odd, O.",2009,10.1002/odd.28\n'
export const hasq = (r, t) => has(r, t) || has(r, t.replace(/'/g, '&#39;'))      // the page escapes apostrophes
export const finds = n => {
  const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true })
  const id = main.prepare('SELECT j.id FROM jobs j JOIN projects p ON p.id = j.project_id WHERE p.public_id = ? AND j.n = ?').get(pid, n)?.id
  main.close()
  const d = projDb(); const f = Object.fromEntries(d.prepare('SELECT row, outcome, source, doc_id, url, reason FROM paper_finds WHERE job_id = ?').all(id).map(r => [r.row, r])); d.close(); return f
}
await step(`the institution's access: the proposal says so; a browser gets an article's own PDF, reports no access and stops at a site's check${BROWSER ? '' : ' (skipped: no browser found)'}`, async () => {
  if (!BROWSER) console.log('      skipped: no browser found')
  else {
    env.CASBS_AGENTS_BROWSER = BROWSER
    env.CASBS_AGENTS_BROWSER_GAP_S = '0'
    server.kill()
    await new Promise(r => server.exitCode !== null || server.signalCode ? r() : server.once('exit', r))
    await startServer()
  }
  const cv = proj + conv.slice(conv.indexOf('/chat/'))
  await O.get(cv)
  await O.upload(`${cv}/upload`, [{ name: 'studies-two.csv', data: Buffer.from(studies2) }])
  let sheet
  { const d = projDb(); sheet = d.prepare("SELECT id FROM documents WHERE filename = 'studies-two.csv'").get().id; d.close() }
  await M.get(cv)
  const r = await M.submit(`${cv}/send`, { text: `Please find the papers in ${sheet}` })
  expect(has(r, 'I proposed it: 8 rows.'), 'not proposed')
  expect(BROWSER ? hasq(r, "fetched through the institution's access") && has(r, 'never signs in') : has(r, 'Only free copies will be fetched'), 'the proposal does not say how papers without a free copy are fetched')
  const id = [...r.html.matchAll(/\/sources\/(\d+)\/approve"/g)].map(m => m[1]).at(-1)
  await M.submit(`${proj}/sources/${id}/approve`, {})
  await M.get(cv)
  const go = await M.submit(`${cv}/send`, { text: `Now start the paper search ${id}` })
  accessJob = Number([...go.html.matchAll(/The paper search has started: job (\d+)\./g)].at(-1)?.[1])
  expect(accessJob, 'not started')
  const job = await waitFor(M, `${proj}/jobs/${accessJob}`, /Finished/, 600)
  expect(has(job, 'Finished') && has(job, '8 of 8 rows'), `job: ${job.html.match(/<p[^>]*>[^<]*(Running|Finished|In line)[^<]*/)?.[0]}`)
  const f = finds(accessJob)
  expect(f[6]?.outcome === 'needs_key' && f[7]?.outcome === 'needs_key', `Elsevier rows: ${JSON.stringify([f[6], f[7]])}`)
  expect(!site.visits.some(v => v.url.startsWith('/lookup/elsevier')), 'Elsevier was asked without a key')
  expect(f[8]?.outcome === 'needs_key' && f[8].source === 'Wiley' && f[9]?.outcome === 'needs_key' && !site.visits.some(v => v.url.startsWith('/lookup/wiley')), `Wiley rows: ${JSON.stringify([f[8], f[9]])}`)
  if (!BROWSER) {
    expect([2, 3, 4, 5].every(k => f[k]?.outcome === 'no_open_copy'), `rows without a browser: ${JSON.stringify(f)}`)
    return
  }
  const opened = v => /HeadlessChrome|Chrome\//.test(v.ua)
  expect(f[2]?.outcome === 'got_access' && f[2].source === "the institution's access" && f[2].url.endsWith('/pub/article/press.21/pdf') && f[2].doc_id, `row 2: ${JSON.stringify(f[2])}`)
  expect(!site.visits.some(v => v.url === '/pub/pdf/rec.77.pdf' && opened(v)), 'the recommended article\'s PDF was opened')
  expect(f[3]?.outcome === 'no_access' && /gave the article's page, not the file/.test(f[3].reason), `row 3: ${JSON.stringify(f[3])}`)
  expect(f[4]?.outcome === 'needs_person' && /check for robots/.test(f[4].reason) && /Validate User/.test(f[4].reason), `row 4: ${JSON.stringify(f[4])}`)
  expect(f[5]?.outcome === 'needs_person' && /stopped us earlier/.test(f[5].reason), `row 5: ${JSON.stringify(f[5])}`)
  expect(guard.visits.some(v => v.url === '/pub/article/guarded.23' && opened(v)) && !guard.visits.some(v => v.url === '/pub/article/guarded.24' && opened(v)), 'the browser opened the site again after its check')
  expect(!guard.visits.some(v => /answer=/.test(v.url)), 'a form was filled in')
  expect(site.visits.filter(opened).every(v => !/casbs-researcher/.test(v.ua)) && site.visits.filter(opened).length >= 3, 'the browser was not used')
  expect(hasq(job, "Got it through the institution's access") && hasq(job, "Stopped at the site's check: needs a person"), 'the job page does not show the new outcomes')
  expect(/it got 1 paper \(1 from the institution(&#39;|'|’)s access\)/.test(job.html) && /a site showed a check for robots or refused the browser/.test(job.html) && /gave the abstract, not the paper/.test(job.html) && /4 rows need a key the project does not have \(2 Elsevier, 2 Wiley\)/.test(job.html), `report: ${job.html.match(/Of 8 rows[^<]*/)?.[0]}`)
  expect(!fs.readdirSync(DATA).some(n => n.startsWith('browser-')), 'the browser\'s profile was left behind')
})
