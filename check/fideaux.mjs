// Fideaux (lib/fideaux.mjs) from a project that is not Researcher's: a Reporter project gets a paper through the door.
//   node --no-warnings check/fideaux.mjs      exit code 0 only when every step passed
// Its own temporary data folder and its own stand-in for the lookup services and one open copy; no real network, no
// model call. Made-up people, studies and DOIs.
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
const site = http.createServer((req, res) => {
  const send = (status, type, body) => { res.writeHead(status, { 'content-type': type }); res.end(body) }
  const json = o => send(200, 'application/json', JSON.stringify(o))
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  hits.push(p)
  if (p === '/robots.txt') return send(200, 'text/plain', 'User-agent: *\nAllow: /\n')
  if (p === `/lookup/openalex/works/doi:${DOI}`) return json({ doi: `https://doi.org/${DOI}`, locations: [{ is_oa: true, pdf_url: `${SITE}/oa/lantern.pdf` }] })
  if (p === '/oa/lantern.pdf') return send(200, 'application/pdf', tinyPdf(['Lanterns of the harbour', 'market', 'R. Wick, 2004']))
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

site.close()
fs.rmSync(DATA, { recursive: true, force: true })
if (failed) { console.log(`${failed} step(s) failed`); process.exit(1) }
console.log('fideaux: all steps passed (a Reporter project got its paper through lib/fideaux.mjs)')
process.exit(0)
