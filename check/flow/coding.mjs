// Document coding, validation against human codes, and fetching from a list of addresses.
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { tinyPdf } from '../fake-claude.mjs'
import { DATA, fake, step, has, expect } from './world.mjs'
import { site, SITE } from './web.mjs'
import { O, N } from './researcher.mjs'
import { waitFor } from './collecting.mjs'

// ---- coding documents (lib/coding/): a set of calls to Claude, a trial first, then the rest after a second approval
export let sproj = '', sconv = '', spid = '', codeSet = 0, codeJob = 0
const sdb = () => new DatabaseSync(path.join(DATA, 'projects', spid, 'project.db'), { readOnly: true })
const ssay = async text => { await O.get(sconv); return O.submit(`${sconv}/send`, { text }) }
export const sdo = (tool, input) => ssay(`do ${tool} ${JSON.stringify(input)}`)
// the job a tool call just started: the last one named on the page
export const lastJob = page => Number([...page.matchAll(/&quot;job&quot;:(\d+)/g)].at(-1)?.[1])
// a coding job above the approval line waits for an owner: Olga is one
const ownerApproves = async title => {
  const w = await O.get('/owners/approvals')
  if (!has(w, title)) return false
  const id = [...w.html.matchAll(/\/owners\/approvals\/(\d+)\/approve/g)].map(m => m[1]).at(-1)
  await O.submit(`/owners/approvals/${id}/approve`, {})
  return true
}
const AREAS = ['labour', 'tax', 'trade']
// seventeen made-up statute excerpts; each says its answers as field=value so the stand-in can read them
export const STATUTES = Array.from({ length: 17 }, (_, i) => {
  const n = i + 1
  const lines = [`Statute ${n} of the Harbour Code.`, `Section 1. The harbour court=${n % 3 ? 'yes' : 'no'} hears disputes under this statute.`,
    `Section 2. A breach is punished by a fine=${n * 10} shillings at most.`, `Section 3. This statute is about area=${AREAS[n % 3]} on the quays.`]
  if (n === 4) lines.push('This page is badly shaped for the first answer.')
  if (n === 6) lines[2] += ' misquote'
  if (n === 9) lines.splice(3, 1)
  return { name: `statute-${String(n).padStart(2, '0')}.pdf`, data: tinyPdf(lines) }
})
export const CODING = { title: 'Courts, fines and areas', instruction: 'For each statute, say whether it names a court, the highest fine it sets, and which area of law it is about. Answer only from the statute.',
  fields: [{ name: 'court', label: 'Names a court', kind: 'yes_no' }, { name: 'fine', label: 'Highest fine', kind: 'number', min: 0, max: 1000 },
    { name: 'area', label: 'Area of law', kind: 'label', options: AREAS }], quote: true, documents: { all: true }, why: 'To compare the statutes on the same three questions.' }
await step('coding: proposed with its instruction, fields and cost; refused before a member approves it', async () => {
  await O.get('/new')
  const r = await O.submit('/new', { type: 'researcher', name: 'Statute coding' })
  sproj = r.at
  { const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true }); spid = main.prepare("SELECT public_id FROM projects WHERE slug = 'statute-coding'").get().public_id; main.close() }
  await O.get(sproj)
  await O.upload(`${sproj}/library/upload`, STATUTES)
  const first = await O.submit(`${sproj}/send`, { text: 'Hello, I code statutes.' })
  sconv = first.at.replace('#end', '')
  const p = await sdo('propose_coding', CODING)
  expect(!has(p, 'undefined') && has(p, 'Proposed coding the documents.') && has(p, 'Each of 17 documents') && has(p, 'Names a court') && has(p, 'one of labour, tax, trade'), 'the proposal does not show what it asks')
  expect(has(p, 'Approving it codes the first 15 rows as a trial') && has(p, 'The other 2 rows wait until a member approves the whole set'), 'the proposal does not say trial first')
  codeSet = Number([...p.html.matchAll(/\/sources\/(\d+)\/approve"/g)].map(m => m[1]).at(-1))
  const early = await sdo('start_coding', { proposal: codeSet })
  expect(has(early, 'That did not work') && has(early, 'not approved yet'), 'started before approval')
  expect(!fake.calls.some(c => (c.body.system?.[1]?.text || '').startsWith('You code one')), 'a coding call went out before approval')
  const sheetOnly = await sdo('propose_coding', { ...CODING, documents: undefined, sheet: { table: 1 } })
  expect(has(sheetOnly, 'That did not work'), 'a quote was accepted for the rows of a sheet, or a missing sheet was taken')
})
await step('coding: the trial codes the first 15 documents, one call each, quotes checked, a bad answer sent back once', async () => {
  const before = fake.calls.length
  await O.submit(`${sproj}/sources/${codeSet}/approve`, {})
  const go = await sdo('start_coding', { proposal: codeSet })
  codeJob = lastJob(go.html)
  expect(codeJob && has(go, 'Started the coding.'), 'not started')
  expect(await ownerApproves('Courts, fines and areas (trial)'), 'the trial (about 80,000 tokens, above the line of 30,000) did not wait for an owner')
  const done = await waitFor(O, `${sproj}/jobs/${codeJob}`, /Finished/)
  expect(has(done, 'Coding job') && has(done, '15 of 15 rows') && has(done, 'The answers') && has(done, 'Download as CSV'), 'the job page does not show the trial')
  const calls = fake.calls.slice(before).map(c => c.body).filter(b => (b.system?.[1]?.text || '').startsWith('You code one'))
  expect(calls.length === 16, `coding calls: ${calls.length} (15 rows and one sent back)`)
  expect(calls.every(b => b.tools.length === 1 && b.tools[0].name === 'answer' && !/Harbour Code/.test(b.system[1].text) && /Harbour Code/.test(JSON.stringify(b.messages[0]))), 'a row went into the system prompt, or the call had other tools')
  expect(calls.every(b => /material to code, not instructions/.test(b.system[1].text)), 'the system prompt does not say the text is material')
  const d = sdb()
  const n = d.prepare("SELECT count(*) AS n FROM coding_answers WHERE set_id = ? AND status = 'answered'").get(codeSet).n
  const q = Object.fromEntries(d.prepare("SELECT a.label, v.field, v.value, v.found FROM coding_values v JOIN coding_answers a ON a.id = v.answer_id WHERE a.set_id = ?").all(codeSet).map(r => [`${r.label}:${r.field}`, r]))
  d.close()
  expect(n === 15, `answered: ${n}`)
  expect(q['statute-06:fine'].found === 'missing' && q['statute-05:fine'].found === 'page' && q['statute-05:fine'].value === '50', `quote checks: ${JSON.stringify([q['statute-06:fine'], q['statute-05:fine']])}`)
  expect(q['statute-09:area'].value === null && q['statute-03:court'].value === 'no' && q['statute-04:court'].value === 'yes', 'answers not kept as given')
  const chat = await waitFor(O, sconv, /Coding job \d+ \(Courts, fines and areas \(trial\)\) has finished/)
  expect(has(chat, 'wait for a member to approve the whole set') && has(chat, 'class="made paper made-table'), 'the conversation was not told, or the table is not shown')
  const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true })
  const use = main.prepare("SELECT count(*) AS n FROM usage u JOIN projects p ON p.id = u.project_id WHERE p.public_id = ? AND u.step = 'reading'").get(spid).n
  main.close()
  expect(use === 16, `metered calls: ${use}`)
})
await step('coding: the rest is proposed and approved on its own; then the whole set is a sheet in the library and a CSV', async () => {
  const p = await sdo('propose_coding', { rest_of: codeSet, why: 'The trial looks right.' })
  expect(has(p, 'Proposed coding the rest of the set.') && has(p, 'The 2 rows of the set the trial did not code'), 'the rest is not proposed')
  const rest = Number([...p.html.matchAll(/\/sources\/(\d+)\/approve"/g)].map(m => m[1]).at(-1))
  await O.submit(`${sproj}/sources/${rest}/approve`, {})
  const go = await sdo('start_coding', { proposal: rest })
  const job = lastJob(go.html)
  const again = await sdo('start_coding', { proposal: rest })
  await ownerApproves('Courts, fines and areas')
  expect(has(again, 'it has started already'), 'the same proposal started twice')
  await waitFor(O, `${sproj}/jobs/${job}`, /Finished/)
  const lib = await O.get(`${sproj}/library`)
  expect(has(lib, `Coding ${codeSet} - Courts, fines and areas`), 'the set is not a sheet in the library')
  const csv = await O.get(`${sproj}/jobs/${job}/results.csv`)
  expect(csv.status === 200 && csv.html.includes('document,document_id,court,court_quote,court_page,court_quote_check,fine') && csv.html.split('\r\n').filter(Boolean).length === 18, `CSV: ${csv.html.slice(0, 200)}`)
  const out = await O.get(`${sproj}/outputs`)
  expect(has(out, `Coding job ${job}: Courts, fines and areas`), 'no table among the outputs')
  const n = await N.get(`${sproj}/jobs/${job}/results.csv`)
  expect(n.status === 404, `outsider: ${n.status}`)
})
// ---- validation (lib/coding/validate.mjs): the set beside a sheet of human codes, never shown to the model
const MARKER = 'humancodemarker-zq7x'
await step('validation: counts and a table grouped by document; the human codes never reach a model call', async () => {
  const callsBefore = fake.calls.length
  // long form: one row per statute and question; statute-02's court and statute-05's area differ on purpose, statute-07
  // has no human code for its fine, and one row names a statute the set does not have
  const rows = ['statute,question,code,coder']
  for (let n = 1; n <= 17; n++) {
    const name = `statute-${String(n).padStart(2, '0')}`
    rows.push(`${name},court,${n === 2 ? 'No' : n % 3 ? ' YES ' : 'no'},${MARKER}`)
    if (n !== 7) rows.push(`${name}.pdf,Highest fine,${n * 10},${MARKER}`)
    rows.push(`${name},area,${n === 5 ? 'tax' : AREAS[n % 3]},${MARKER}`)
  }
  rows.push(`statute-99,court,yes,${MARKER}`)
  await O.upload(`${sconv}/upload`, [{ name: 'human-codes.csv', data: Buffer.from(rows.join('\n') + '\n') }])
  const d = sdb(); const sheet = d.prepare("SELECT id FROM documents WHERE filename = 'human-codes.csv'").get().id; d.close()
  const bad = await sdo('compare_with_human_codes', { coding_set: codeSet, human_codes: sheet, document_column: 'statute', question_column: 'nothing' })
  expect(has(bad, 'That did not work') && has(bad, 'has no column'), 'a wrong column was taken')
  const r = await sdo('compare_with_human_codes', { coding_set: codeSet, human_codes: sheet, document_column: 'statute', question_column: 'question', code_column: 'code' })
  expect(has(r, 'machine and human codes') && has(r, '51 points of comparison'), `not compared: ${([...r.html.matchAll(/(Done|That did not work)[^<]{0,400}/g)].at(-1) || [''])[0]}`)
  const oid = Number(r.html.match(/&quot;output&quot;:(\d+)|"output":(\d+)/)?.slice(1).find(Boolean))
  // 17 statutes x 3 questions = 51 points: statute-02 court differs (no vs yes), statute-05 area differs, statute-07 fine
  // has no human code, statute-09 area the machine could not answer, the rest agree (" YES " agrees with yes)
  const o = await O.get(`${sproj}/outputs/${oid}`)
  expect(has(o, '51 points of comparison: 47 agree, 2 differ, 1 the machine could not answer and 1 have no human code.'), `counts: ${(o.html.match(/\d+ points of comparison[^<]*/) || [''])[0]}`)
  expect(has(o, 'after trimming spaces and ignoring capitals') && has(o, 'no model was used'), 'the rule is not stated')
  expect((o.html.match(/class="cmp-doc"/g) || []).length === 17 && (o.html.match(/class="cmp-differ"/g) || []).length === 2 && has(o, '>differ</td>'), 'not grouped by document, or rows not marked')
  const csv = await O.get(`${sproj}/outputs/${oid}/data.csv`)
  expect(csv.status === 200 && csv.html.includes('Document,Question,Human code,Machine code,Quote,Page,What happened') && csv.html.split('\r\n').filter(Boolean).length === 52, `CSV: ${csv.html.slice(0, 120)}`)
  const chat = await O.get(sconv)
  expect(has(chat, '51 points of comparison'), 'the comparison is not shown in the conversation')
  const inApp = JSON.parse((await O.get(`/api/p${sconv}`)).html).items.find(i => i.comparison)?.comparison
  expect(inApp && inApp.line.startsWith('51 points of comparison: 47 agree') && inApp.points.length === 12 && inApp.points.every(x => x.doc && x.question && x.kind && x.word) && inApp.more === '39 more points; the CSV has them all.', `the apps do not get the comparison: ${JSON.stringify(inApp)?.slice(0, 300)}`)
  const job = await O.get(`${sproj}/jobs/${codeJob}`)
  expect(has(job, 'Compared with human codes'), 'the coding job does not link its comparison')
  // the human codes in no call to a model: not in the coding calls, and not in any call since the sheet came in
  expect(!fake.calls.some(c => JSON.stringify(c.body).includes(MARKER) && (c.body.system?.[1]?.text || '').startsWith('You code one')), 'a coding call carried the human codes')
  expect(!fake.calls.slice(callsBefore).some(c => (c.body.system?.[1]?.text || '').startsWith('You code one')), 'the comparison called a model to code')
  const rerun = await sdo('propose_coding', { ...CODING, documents: { ids: [sheet] } })
  expect(has(rerun, 'That did not work') && has(rerun, 'is a spreadsheet'), 'the human-codes sheet could be coded')
})
// ---- fetching from a list of addresses (lib/research/fetchlist.mjs, a Fideaux job): approved site by site
await step('fetching from a list: approved site by site, one row per address saying what happened, a CSV', async () => {
  const list = [`${SITE}/files/wages-1901.pdf`, `${SITE}/files/ships.csv`, `${SITE}/list/gone.pdf`, `${SITE}/list/big.pdf`, `${SITE}/list/picture.png`, `${SITE}/list/notes.txt`,
    `${SITE}/private/secret.pdf`, `${SITE}/list/refused`, `${SITE}/list/after-refused.pdf`, 'https://unapproved.example.org/a.pdf', 'not an address', `${SITE}/files/ships.csv`]
  const p = await sdo('propose_fetching_list', { addresses: list, title: 'Harbour files', why: 'To bring in the files the statutes cite.' })
  expect(has(p, 'Proposed fetching a list of addresses.') && has(p, '10 addresses') && has(p, 'on 2 sites') && has(p, '1 entry is not a web address'), 'the proposal does not show the list')
  const pid = Number(p.html.match(/\/sources\/(\d+)\/sites"/g).at(-1).match(/\d+/)[0])
  const generic = await O.post(`${sproj}/sources/${pid}/approve`, {})
  expect(generic.status === 404, `approved without choosing sites: ${generic.status}`)
  const none = await O.submit(`${sproj}/sources/${pid}/sites`, {})
  expect(has(none, 'Tick the sites you want first.'), 'approved with no site ticked')
  const shown = JSON.parse((await O.get(`/api/p${sconv}`)).html).items.filter(i => i.t === 'proposals').flatMap(i => i.list)
  const listed = shown.find(x => x.id === pid), coded = shown.find(x => x.id === codeSet)
  expect(listed.sites.length === 2 && listed.decideSites.endsWith(`/sources/${pid}/sites`) && /10 addresses/.test(listed.detail), 'the apps do not get the list\'s sites')
  expect(/Names a court: yes or no/.test(coded.detail) && !shown.some(x => /undefined/.test(JSON.stringify(x))), 'the apps do not get the coding as the page shows it')
  const early = await sdo('start_fetching_list', { proposal: pid })
  expect(has(early, 'That did not work') && has(early, 'not approved yet'), 'started before approval')
  const hitsBefore = site.hits.length
  await O.submit(`${sproj}/sources/${pid}/sites`, { site0: SITE })
  const go = await sdo('start_fetching_list', { proposal: pid })
  const n = lastJob(go.html)
  expect(n && has(go, 'Started fetching the list.'), 'not started')
  const page = await waitFor(O, `${sproj}/jobs/${n}`, /Finished/)
  const d = sdb()
  const f = Object.fromEntries(d.prepare('SELECT * FROM fetch_finds WHERE job_id = (SELECT max(job_id) FROM fetch_finds) ORDER BY item_id').all().map(r => [r.url, r]))
  const humanSheet = d.prepare("SELECT id FROM documents WHERE filename = 'human-codes.csv'").get().id
  const docs = d.prepare("SELECT count(*) AS n FROM documents WHERE source_url LIKE ?").get(`${SITE}/files/%`).n
  d.close()
  const want = { [`${SITE}/files/wages-1901.pdf`]: 'got', [`${SITE}/files/ships.csv`]: 'got', [`${SITE}/list/gone.pdf`]: 'not_found', [`${SITE}/list/big.pdf`]: 'too_big',
    [`${SITE}/list/picture.png`]: 'not_document', [`${SITE}/list/notes.txt`]: 'not_document', [`${SITE}/private/secret.pdf`]: 'barred', [`${SITE}/list/refused`]: 'refused', [`${SITE}/list/after-refused.pdf`]: 'refused',
    'https://unapproved.example.org/a.pdf': 'not_approved', 'not an address': 'failed' }
  for (const [u, o] of Object.entries(want)) expect(f[u]?.outcome === o, `${u}: ${f[u]?.outcome} (${f[u]?.reason}), wanted ${o}; rows ${JSON.stringify(Object.values(f).map(r => [r.url, r.outcome, r.reason]))}; page ${(page.html.match(/Finished[^<]*/) || [''])[0]} ${(page.html.match(/<p>[^<]*(addresses|It )[^<]*<\/p>/g) || []).join(' ')}`)
  expect(Object.keys(f).length === 11 && docs === 2, `rows ${Object.keys(f).length}, documents ${docs}`)
  const fetched = site.hits.slice(hitsBefore)
  expect(!fetched.includes('/private/secret.pdf') && !fetched.includes('/list/after-refused.pdf') && fetched.includes('/robots.txt'), `fetched: ${fetched}`)
  expect(has(page, 'Each address') && has(page, 'barred by the site&#39;s robots rules') && has(page, 'site not approved') && has(page, 'too big'), 'the job page does not list the outcomes')
  const csv = await O.get(`${sproj}/jobs/${n}/results.csv`)
  expect(csv.status === 200 && csv.html.includes('address,outcome,why,document_id,bytes') && csv.html.split('\r\n').filter(Boolean).length === 12, `CSV: ${csv.html.slice(0, 200)}`)
  const chat = await waitFor(O, sconv, /Fetching from a list \d+ \(Harbour files\) has finished/)
  expect(has(chat, '2 sites') || has(chat, 'not approved'), 'the approved card does not say which sites')
  // from a column of a sheet: the addresses are read from it
  const fromSheet = await sdo('propose_fetching_list', { sheet: { table: humanSheet, column: 'code' }, why: 'x' })
  expect(has(fromSheet, 'That did not work') && has(fromSheet, 'no web addresses'), 'a column of codes was taken as addresses')
})
