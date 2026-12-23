// Who may open what (owner, member, outsider), then the first conversations of a Researcher project and its uploads.
// O, M, N and the project here are used by most of the parts after it.
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { tinyPdf } from '../fake-claude.mjs'
import { DATA, fake, browser, step, has, expect } from './world.mjs'

// ---- Researcher: owners, projects, the conversation, uploads, limits, approvals
export const O = browser('owner'), M = browser('member'), N = browser('outsider')
export let pid = '', proj = '', conv = ''
export const moveProject = to => { proj = to }      // its address changed (check/flow/pages.mjs)
export const lastCall = () => fake.calls[fake.calls.length - 1]?.body
await step('owner, member and outsider sign up; the member joins the owner\'s team', async () => {
  for (const [x, n, e, h] of [[O, 'Olga Owner', 'owner@example.org', 'olga'], [M, 'Mo Member', 'mo@example.org', 'mo-member'], [N, 'Nia Outsider', 'nia@example.org', 'nia']]) {
    await x.get('/signup'); const r = await x.submit('/signup', { name: n, email: e, password: 'long enough password' })
    expect(r.at === `/${h}`, `${n} ended at ${r.at}`)
  }
  await O.get('/teams'); const t = await O.submit('/teams', { name: 'Harbour group' })
  const inv = await O.submit(`${t.at}/invitations`, { email: '' })
  const link = new URL(inv.html.match(/value="(http:\/\/localhost:\d+\/join\/[\w-]+)"/)[1]).pathname
  await M.get(link); const j = await M.submit(link, {})
  expect(has(j, 'You joined Harbour group'), 'member did not join')
})
await step('owner pages: owners see them, everyone else gets 404', async () => {
  const home = await O.get('/olga')
  expect(has(home, 'href="/owners"'), 'owner has no Owners link')
  const m = await M.get('/mo-member')
  expect(!has(m, 'href="/owners"'), 'member has an Owners link')
  for (const u of ['/owners', '/owners/projects', '/owners/approvals', '/owners/docs', '/owners/docs/v1']) {
    const r = await M.get(u); expect(r.status === 404, `${u} answered ${r.status} to a member`)
    const o = await O.get(u); expect(o.status === 200, `${u} answered ${o.status} to the owner`)
  }
  const people = await O.get('/owners')
  expect(has(people, 'Mo Member') && has(people, 'value="100"'), 'people or default limit missing')
  await M.get('/account')
  const lim = await M.post('/owners/limit', { user: '1', millions: '999' })
  expect(lim.status === 404, `member set a limit: ${lim.status}`)
})
await step('create a project; an outsider gets 404 everywhere in it', async () => {
  await O.get('/new')
  const r = await O.submit('/new', { type: 'researcher', name: 'Harbour wages' })
  expect(r.at === '/olga/harbour-wages' && has(r, 'Harbour wages') && has(r, 'Describe your project'), `ended at ${r.at}`)
  proj = r.at
  { const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true }); pid = main.prepare("SELECT public_id FROM projects WHERE slug = 'harbour-wages'").get().public_id; main.close() }
  expect(fs.existsSync(path.join(DATA, 'projects', pid, 'project.db')), 'no project database file')
  await N.get('/account')
  for (const u of ['', '/settings', '/library', '/settings/download', '/chat/1', '/library/1', '/outputs', '/decisions']) {
    const x = await N.get(proj + u); expect(x.status === 404, `${u || '/'} answered ${x.status} to an outsider`)
  }
  const send = await N.post(`${proj}/send`, { text: 'let me in' })
  expect(send.status === 404, `outsider could send: ${send.status}`)
})
await step('the project owner adds a team member; the member cannot change settings or download', async () => {
  const s = await O.get(`${proj}/settings`)
  expect(has(s, 'Mo Member (mo@example.org)') && !has(s, 'Nia Outsider'), 'candidates wrong')
  const id = s.html.match(/<option value="(\d+)">Mo Member/)[1]
  const outsiderId = String(Number(id) + 1)
  const bad = await O.post(`${proj}/members`, { user: outsiderId })
  expect(bad.status === 404, `added someone outside the teams: ${bad.status}`)
  const r = await O.submit(`${proj}/members`, { user: id })
  expect(has(r, 'Mo Member is now in the project.'), 'not added')
  const list = await M.get('/mo-member')
  expect(has(list, 'Harbour wages'), 'member does not see the project')
  const ms = await M.get(`${proj}/settings`)
  expect(ms.status === 200 && has(ms, 'Claude Opus 5.6') && has(ms, 'Medium') && !has(ms, 'name="model"') && !has(ms, 'Download the database'), 'member settings view wrong')
  for (const [u, f] of [['/settings/steps', { step_conversation: 'inkling', step_sources: 'claude', step_reading: 'inkling', step_analysis: 'claude', step_artifacts: 'claude' }],
    ['/settings/claude', { model: 'claude-fable-5-2', effort: 'high' }], ['/rename', { name: 'Mine now' }], ['/delete', { confirm: 'Harbour wages' }]]) {
    const x = await M.post(proj + u, f); expect(x.status === 404, `member ${u}: ${x.status}`)
  }
  const d = await M.get(`${proj}/settings/download`)
  expect(d.status === 404, `member downloaded: ${d.status}`)
})
await step('only owners set the Claude model; a project owner who is not one cannot', async () => {
  await M.get('/new')
  const own = await M.submit('/new', { type: 'researcher', name: 'Mo alone' })
  const mine = own.at
  const x = await M.post(`${mine}/settings/claude`, { model: 'claude-fable-5-2', effort: 'max' })
  expect(x.status === 404, `member set the model on their own project: ${x.status}`)
  // a forged form: Inkling for the conversation and for finding sources is ignored; the three that can switch, switch
  const steps = await M.submit(`${mine}/settings/steps`, { step_conversation: 'inkling', step_sources: 'inkling', step_reading: 'claude', step_analysis: 'inkling', step_artifacts: 'inkling' })
  expect(has(steps, 'Saved.'), 'project owner could not set the steps')
  expect(/name="fixed_conversation" value="claude" checked disabled/.test(steps.html) && /name="fixed_sources" value="claude" checked disabled/.test(steps.html)
    && has(steps, 'the conversation is the Opus loop') && has(steps, 'Claude’s own web search')
    && /name="step_analysis" value="inkling" checked/.test(steps.html) && /name="step_artifacts" value="inkling" checked/.test(steps.html), 'steps page does not say what runs where')
  { const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true }); const row = main.prepare("SELECT step_conversation, step_sources, step_reading, step_analysis, step_artifacts FROM projects WHERE name = 'Mo alone'").get(); main.close()
    expect(row.step_conversation === 'claude' && row.step_sources === 'claude' && row.step_reading === 'claude' && row.step_analysis === 'inkling' && row.step_artifacts === 'inkling', `stored ${JSON.stringify(row)}`) }
  const bad = await M.submit(`${mine}/settings/steps`, { step_reading: 'claude', step_analysis: 'gpt', step_artifacts: 'claude' })
  { const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true }); const row = main.prepare("SELECT step_analysis FROM projects WHERE name = 'Mo alone'").get(); main.close()
    expect(row.step_analysis === 'inkling' && !has(bad, 'Saved.'), 'an unknown model was stored') }
  await M.get(`${mine}/settings`)
  const del = await M.submit(`${mine}/delete`, { confirm: 'Mo alone' })
  expect(has(del, 'Mo alone is deleted.'), 'not deleted')
  await O.get(`${proj}/settings`)
  const r = await O.submit(`${proj}/settings/claude`, { model: 'claude-fable-5-2', effort: 'high' })
  expect(has(r, 'Saved.') && has(r, 'Last changed by Olga Owner'), 'owner could not set the model')
  const ms = await M.get(`${proj}/settings`)
  expect(has(ms, 'Claude Fable 5.2') && has(ms, 'High') && has(ms, 'by Olga Owner'), 'member does not see the change')
})
await step('a message to the assistant: answered, sent the way the plan token needs, metered', async () => {
  await O.get(proj)
  const r = await O.submit(`${proj}/send`, { text: 'Hello, I study harbour towns.' })
  expect(/^\/olga\/harbour-wages\/chat\/\d+#end$/.test(r.at) && has(r, 'Tell me more') && has(r, 'Hello, I study harbour towns.'), `ended at ${r.at}: ${(r.html.match(/<section class="chat"[\s\S]{0,1500}/) || [''])[0]}`)
  conv = r.at.replace('#end', '')
  const b = lastCall()
  expect(b.model === 'claude-fable-5-2' && b.output_config?.effort === 'high' && b.system.length === 2 && b.stream === true && b.max_tokens === 128000, 'request shape wrong')
  expect(b.messages[0].content.some(c => /Project: Harbour wages/.test(c.text)), 'opening context missing')
  const acc = await O.get('/account')
  expect(has(acc, '1,200</strong> of 100 million'), 'use not on the account page')
})
await step('a turn with a tool, by the page\'s script: the send returns at once, the answer is read as it is written', async () => {
  await O.get(conv)
  const r = await O.post(`${conv}/send`, { text: 'Please write the question down.' }, { Accept: 'application/json' })
  expect(r.status === 200 && r.headers.get('content-type').includes('application/json') && JSON.parse(r.html).url === `${conv}#end`, `send answered ${r.status} ${r.html.slice(0, 200)}`)
  const seen = []
  for (let i = 0; i < 300; i++) { const a = JSON.parse((await O.get(`${conv}/live`)).html); if (!a.answering) break; seen.push(a); await new Promise(x => setTimeout(x, 20)) }
  expect(seen.length && seen.every(a => a.by === 'Olga Owner'), 'the answer was not there to read while it was written')
  const b = lastCall()
  const thinking = b.messages.flatMap(m => Array.isArray(m.content) ? m.content : []).filter(c => c.type === 'thinking')
  expect(thinking.length >= 2 && thinking.every(t => t.signature?.startsWith('sig-')), 'thinking blocks not passed back')
  expect(!b.messages.some(m => Array.isArray(m.content) && m.content.some(c => '_json' in c || '_bad' in c)), 'internal fields sent')
  const page = await M.get(conv)
  expect(has(page, 'How did dockers in harbour towns earn') && has(page, 'Olga Owner'), 'member does not see the question or the conversation')
})
await step('upload from the conversation: PDF and CSV in, the assistant reports, problems named', async () => {
  await O.get(conv)
  const csv = 'id,title,year\n1,Harbour wages,1901\n2,Farm hands,1902\n2,Farm hands,1902\n3,Short row\n\n4,Quays,1905\n'
  const r = await O.upload(`${conv}/upload`, [
    { name: 'wages.pdf', data: tinyPdf(['In the busy months the dockers earned twice as much in the season as farm hands,', 'while in January many stood idle for weeks.', 'Wage books survive for eleven years between 1891 and 1908 at the quays.']) },
    { name: 'list.csv', data: Buffer.from(csv) }])
  expect(has(r, 'Here is what came in.') && has(r, 'Added 1 PDF (1 page) and 1 spreadsheet (5 rows)'), `report: ${(r.html.match(/Here is what came in[^<]*/) || [''])[0]}`)
  expect(has(r, '1 row repeats another row exactly') && has(r, 'different number of cells') && !has(r, 'the same id as'), 'csv problems not reported as expected')
  expect(has(r, 'Read the upload report.'), 'step line missing')
})
await step('the same file again is skipped as a duplicate', async () => {
  await O.get(`${proj}/library`)
  const r = await O.upload(`${proj}/library/upload`, [{ name: 'copy.pdf', data: tinyPdf(['In the busy months the dockers earned twice as much in the season as farm hands,', 'while in January many stood idle for weeks.', 'Wage books survive for eleven years between 1891 and 1908 at the quays.']) }])
  expect(has(r, 'already in the library and was skipped: copy.pdf'), 'duplicate not reported')
})
await step('an answer can be read while it is being written, by the sender, on a reload and by another member', async () => {
  await O.get(conv)
  const r = await O.post(`${conv}/send`, { text: 'Please write slowly.' }, { Accept: 'application/json' })
  expect(r.status === 200, `send ${r.status}`)
  const lengths = []
  let mid = null, other = null
  for (let i = 0; i < 200; i++) {
    const a = JSON.parse((await O.get(`${conv}/live`)).html)
    if (!a.answering) break
    const t = a.parts.filter(p => p.t === 'text').map(p => p.d).join('')
    if (t && !lengths.includes(t.length)) lengths.push(t.length)
    if (lengths.length === 2 && !mid) { O.noWait = true; mid = await O.get(conv); O.noWait = false; other = JSON.parse((await M.get(`${conv}/live`)).html) }
    await new Promise(x => setTimeout(x, 150))
  }
  expect(lengths.length >= 3, `the text did not grow while it was written: ${lengths}`)
  expect(mid && /data-live="[^"]+\/live"/.test(mid.html) && has(mid, 'Sentence 1 of a long answer') && !has(mid, 'Sentence 8 of a long answer'), 'a reload mid-answer does not show the text so far')
  expect(other?.answering && other.by === 'Olga Owner', 'another member cannot watch the answer')
  const after = await M.get(conv)
  expect(has(after, 'Sentence 8 of a long answer') && !/data-live=/.test(after.html), 'the finished answer is not on the page')
  // a second message while one is being written is refused in plain words
  await O.post(`${conv}/send`, { text: 'Please write slowly.' }, { Accept: 'application/json' })
  M.noWait = true; const twice = await M.submit(`${conv}/send`, { text: 'Me too.' }); M.noWait = false
  await O.open(conv)
  expect(has(twice, 'I am still answering Olga Owner.'), 'a second message was not refused')
  const x = await N.get(`${conv}/live`); expect(x.status === 404, `outsider live: ${x.status}`)
})
await step('search through the assistant: quotes link to the page; a quote not on it is marked', async () => {
  await M.get(conv)
  const r = await M.submit(`${conv}/send`, { text: 'Please search the library.' })
  expect(has(r, 'Searched the library for “dockers”'), 'no search step')
  const link = r.html.match(/<a class="cite" href="([^"]+)"[^>]*>p\. 1<\/a>/)
  expect(link, 'no citation link')
  expect(has(r, 'not found in this document'), 'invented quote not marked')
  const reader = await M.get(link[1].replace(/&amp;/g, '&'))
  expect(reader.status === 200 && /<mark id="quote">[^<]*dockers/.test(reader.html), 'reader does not mark the quote')
  const lib = await M.get(`${proj}/library?q=dockers`)
  expect(has(lib, '<mark>dockers</mark>') || has(lib, '<mark>Dockers</mark>'), 'library search has no hit')
})
await step('a query the agent writes runs read-only', async () => {
  await O.get(conv)
  const r = await O.submit(`${conv}/send`, { text: 'Run a query please.' })
  expect(has(r, 'Looked something up'), 'no sql step')
  const res = lastCall().messages.at(-1).content.find(c => c.type === 'tool_result')
  expect(!res.is_error && /"rows":\[\[2\]\]/.test(res.content), `query result: ${res.content}`)
})
// until no answer is being written in a conversation (approving starts one)
export const quiet = async (b, url) => { for (let i = 0; i < 100; i++) { const r = await b.get(`${url}/live`); if (!JSON.parse(r.html).answering) return; await new Promise(x => setTimeout(x, 100)) } }
