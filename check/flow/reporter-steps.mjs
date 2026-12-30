// Reporter: the steps before the first edition, from the first message to the design.
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DATA, fake, mailbox, setClock, step, has, expect } from './world.mjs'
import { SITE } from './web.mjs'
import { O, lastCall, quiet } from './researcher.mjs'

// ---- Reporter: the steps before the first edition, and the schedule (lib/reporter/steps.mjs, schedule.mjs). The
// clock is the file CLOCK; the timer looks every 300 ms. Bart's own first message, word for word.
const BART_FIRST = "a daily newsletter with 3-5 stories on the loose theme of AI and human flourishing. SOME news stories, but MOSTLY how ai is impacting our cognition, efforts to have humans stay in control of ai, various ways to think of constitutional AI etc. so a humanistic lens on what's happening in AI that day."
export let fproj = '', fconv = '', fpid = ''
export const pause = ms => new Promise(r => setTimeout(r, ms))
const fsay = async text => { await O.get(fconv); return O.submit(`${fconv}/send`, { text }) }
export const fdo = (tool, input) => fsay(`do ${tool} ${JSON.stringify(input)}`)
export const mainDb = () => new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true })
export const sruns = () => { const d = mainDb(); const r = d.prepare('SELECT r.* FROM schedule_runs r JOIN projects p ON p.id = r.project_id WHERE p.public_id = ? ORDER BY r.date').all(fpid); d.close(); return r }
export const sched = () => { const d = mainDb(); const r = d.prepare('SELECT s.* FROM schedules s JOIN projects p ON p.id = s.project_id WHERE p.public_id = ?').get(fpid); d.close(); return r }
export const runOn = date => sruns().find(r => r.date === date)
export const until = async (cond, tries = 300) => { for (let i = 0; i < tries; i++) { const v = await cond(); if (v) return v; await pause(100) } return null }
export const finished = date => until(() => { const r = runOn(date); return r && r.status !== 'running' ? r : null })
export const toMe = () => mailbox.got.filter(g => g.body.personalizations[0].to[0].email === 'owner@example.org')
await step('Reporter steps: Bart\'s first message leads to the brief, a proposed schedule and a proposed list of sources, and no edition', async () => {
  setClock('2026-12-01T20:00:00.000Z')            // noon on 1 December in California
  await O.get('/new')
  const r = await O.submit('/new', { type: 'reporter', name: 'AI and Flourishing' })
  fproj = r.at
  { const d = mainDb(); fpid = d.prepare("SELECT public_id FROM projects WHERE slug = 'ai-and-flourishing'").get().public_id; d.close() }
  const first = await O.submit(`${fproj}/send`, { text: BART_FIRST })
  fconv = first.at.replace('#end', '')
  expect(has(first, 'Every day at 7:00 AM<span data-tz-name>, in your time zone</span>') && has(first, 'Each edition is emailed to you at owner@example.org.') && has(first, 'data-tz') && has(first, 'PubMed: AI and cognition') && has(first, 'OpenAlex: human control of AI'), 'no proposed schedule or sources after the first message')
  expect(!has(first, 'Wrote edition') && !has(first, 'designs to choose from'), 'it went ahead to an edition or designs')
  const e = await O.get(`${fproj}/editions`)
  expect(has(e, 'No editions yet') && has(e, 'Editions come only when you ask for one'), 'the editions page is wrong')
  const b = await O.get(`${fproj}/brief`)
  expect(has(b, 'Before the first edition') && has(b, 'A daily newsletter of 3 to 5 stories') && has(b, 'Next, in the'), 'the brief page does not show where it stands')
})
await step('Reporter steps: an edition asked for early is refused with the step that is missing', async () => {
  const r = await fdo('write_edition', { date: '2026-12-01', subject: 'Too early', account: 'none', sections: [{ title: 'A', items: [{ story: 1, headline: 'h', summary: 's' }] }] })
  expect(has(r, 'Could not write the edition.') && /When it comes out\\?(&quot;|&#34;|")? is not settled/.test(r.html) && has(r, 'propose the schedule'), 'not refused with the step named')
})
await step('Reporter steps: the schedule is approved in the browser\'s time zone, then the sources; the line says when and to whom', async () => {
  let page = await O.open(fconv)
  const sid = page.html.match(new RegExp(`action="${fproj}/schedules/(\\d+)/approve"`))?.[1]
  expect(sid, 'no Approve on the schedule')
  const noZone = await O.submit(`${fproj}/schedules/${sid}/approve`, {})
  expect(has(noZone, 'could not tell your time zone'), 'approved without a time zone')
  await O.get(fconv)
  const ok = await O.submit(`${fproj}/schedules/${sid}/approve`, { tz: 'America/Los_Angeles' })
  expect(/<summary>(<svg class="kind[^>]*>[\s\S]*?<\/svg>)?Every day at 7:00 AM Pacific Time\. Approved\.<\/summary>/.test(ok.html) && !JSON.parse((await O.get(`${fconv}/live`)).html).answering, 'approving does not shrink the schedule to its line, or it went on while the searches still wait')
  expect(sched()?.tz === 'America/Los_Angeles' && sched().status === 'active', 'the schedule is not kept')
  // every open search ticked in the tables and approved, each press telling the agent to go on
  const ticks = h => Object.fromEntries([...h.matchAll(/type="checkbox" name="(s\d+)" value="1" aria-label/g)].map(m => [m[1], '1']))
  page = await O.open(fconv)
  if (Object.keys(ticks(page.html)).length) { await O.submit(`${fconv}/searches`, ticks(page.html)); await quiet(O, fconv) }
  await fdo('propose_search', { label: 'The Gazette', service: 'feed', url: `${SITE}/reporter/feed.xml`, why: 'News.' })
  page = await O.open(fconv)
  await O.submit(`${fconv}/searches`, ticks(page.html))
  await quiet(O, fconv)
  const callsBefore = fake.calls.length
  await fsay('Thanks.')
  expect(fake.calls.some(c => c.body.messages?.at(-1)?.content?.some?.(b => b.type === 'text' && /approved the schedule: every day at 7:00 AM Pacific Time/.test(b.text))), 'the agent did not hear the schedule was set')
  expect(callsBefore < fake.calls.length, 'no answer')
  expect(lastCall().messages.at(-1).content.some(c => c.type === 'text' && /Next: run the approved searches once as a test/.test(c.text)), 'the agent was not told the next step is the test')
})
await step('Reporter steps: the test runs, its count reaches the person and shows on the Brief page', async () => {
  await fdo('find_stories', { since: '2026-12-01', until: '2026-12-07', trial: true })
  let page
  for (let i = 0; i < 100; i++) { page = await O.open(fconv); if (has(page, 'The search ended.')) break; await pause(100) }
  expect(has(page, 'The search ended.') && /\d+ stories/.test(page.html.slice(page.html.lastIndexOf('The search ended.'))), 'the test\'s count did not reach the person')
  const b = await O.get(`${fproj}/brief`)
  expect(has(b, '4 stories from December 1 to 7'), `the brief page: ${(b.html.match(/A test of how many[\s\S]{0,200}/) || [''])[0]}`)
})
await step('Reporter steps: the format is proposed and approved into the brief; the name; the design passed over in the person\'s words; then the line says when the first comes', async () => {
  await fdo('propose_format', { mix: 'Three to five stories: one featured with a long summary, the rest as short links.', writing: 'Each summary four sentences at most, warm and plain.' })
  const page = await O.open(fconv)
  const f = page.html.match(new RegExp(`action="${fproj}/formats/(\\d+)/approve"`))?.[1]
  expect(f && has(page, 'one featured with a long summary'), 'the format is not shown with its button')
  const inApp = JSON.parse((await O.get(`/api/p${fconv}`)).html).items.filter(i => i.t === 'proposals').flatMap(i => i.list).find(x => x.kind === 'format')
  expect(/one featured with a long summary/.test(inApp?.detail) && /warm and plain/.test(inApp?.detail), 'the apps get the format without its text')
  await O.submit(`${fproj}/formats/${f}/approve`, {})
  await quiet(O, fconv)
  expect(lastCall().messages.at(-1).content.some(c => /I approved the format\. Go ahead\./.test(c.text || '')), 'approving the format did not tell the agent to go on')
  await O.get(fconv)
  await fdo('save_brief', { part: 'name', text: 'The Flourishing Letter' })
  const at = await O.get(fconv)
  expect(has(at, '<h1>The Flourishing Letter</h1>') && has(at, 'Step 7 of 7: the design'), 'the conversation does not go by the newsletter\'s name, or does not say which step it is at')
  await fdo('skip_step', { steps: ['design'], words: 'skip the design' })
  const b = await O.get(`${fproj}/brief`)
  expect(has(b, 'one featured with a long summary') && has(b, 'The Flourishing Letter') && !has(b, 'Before the first edition'), 'the brief page still lists the steps once they are settled')
  expect(has(await O.get(fconv), 'Next edition: Wed, Dec 2, 7:00 AM'), 'the conversation does not say when the next edition comes')
  const e = await O.get(`${fproj}/editions`)
  expect(has(e, 'The next edition comes Wednesday, December 2 at 7:00 AM Pacific Time, by email to owner@example.org.') && has(e, '>Pause<') && has(e, '>Stop for good<'), 'the editions page has no schedule line or controls')
})
await step('Reporter steps: a design chosen before the first edition is followed by a question about tweaks; the first draft waits for the answer', async () => {
  const tryEdition = () => fdo('write_edition', { date: '2026-12-02', subject: 'x', account: 'x', sections: [{ title: 'A', items: [{ story: 999999, headline: 'h', summary: 's' }] }] })
  const r = await fdo('propose_designs', {})
  const ids = [...r.html.matchAll(new RegExp(`formaction="${fproj}/designs/(\\d+)/choose"`, 'g'))].map(m => m[1])
  expect(ids.length === 5, `${ids.length} designs to choose from`)
  const chose = await O.submit(`${fproj}/designs/${ids[3]}/choose`, {})
  await quiet(O, fconv)
  expect(has(await O.get(fconv), 'Would you like any tweaks') && has(chose, 'Your design: Catalog.'), 'the assistant did not ask after the choice')
  expect(lastCall().messages.at(-1).content.some(c => /ask whether they want any tweaks to this design/.test(c.text || '')), 'the assistant was not told to ask')
  // the choice by name, in a message: the same answer cannot write
  const file = path.join(DATA, 'projects', fpid, 'project.db')
  const held = () => { const d = new DatabaseSync(file, { readOnly: true }); const m = d.prepare("SELECT content FROM messages WHERE kind = 'results' ORDER BY id DESC LIMIT 1").get(); const n = d.prepare('SELECT count(*) AS n FROM editions').get().n; d.close(); expect(n === 0, 'an edition was written'); return /they have just chosen the design/.test(m.content) }
  { const { needTweaks } = await import('../../lib/reporter/steps.mjs'); const { storeFor } = await import('../../lib/research/store.mjs')
    const cid = Number(fconv.match(/\/chat\/(\d+)/)[1]); let why = ''; try { needTweaks(storeFor(fpid), cid) } catch (e) { why = e.message }
    expect(/they have just chosen the design/.test(why), 'the first draft was not held right after the choice') }
  await tryEdition()
  expect(!held(), 'the first draft is still held after they have answered')
})
await step('Reporter: columns that Gmail breaks are refused in a template, and the five designs have none', async () => {
  const { templateProblem } = await import('../../lib/reporter/email.mjs')
  const { TEMPLATES } = await import('../../lib/reporter/templates.mjs')
  for (const s of ['display:flex;', 'display: inline-flex', 'padding:0;gap:12px', 'flex:1 1 200px', 'display:grid', 'align-items:center', 'margin:0 -12px 0 0', 'margin-left:-4px'])
    expect(/Gmail/.test(templateProblem(`<div style="${s}">{{newsletter}}</div>`, []) || ''), `"${s}" was allowed`)
  for (const s of ['margin:0 12px 4px 0;', 'display:inline-block;width:100%;max-width:358px']) expect(!templateProblem(`<div style="${s}">{{newsletter}}</div>`, []), `"${s}" was refused`)
  // two columns: a story with no neighbour takes the full width
  const { valuesOf, renderChecked } = await import('../../lib/reporter/email.mjs')
  const picked = TEMPLATES.find(t => t.key === 'picked'), press = TEMPLATES.find(t => t.key === 'press')
  const full = (t, sizes) => { let k = 0; const sections = sizes.map((n, i) => ({ title: `S${i}`, items: Array.from({ length: n }, () => ({ story: ++k, headline: `Story ${k}`, summary: 'x', link: `https://example.org/${k}` })) }))
    return [...renderChecked(t.template, valuesOf({ newsletter: 'N', n: 1, date: '2026-12-02', subject: 's', content: { opening: '', closing: '', sections } }, t.palette)).matchAll(/min-width:(100|50)%/g)].map(m => m[1]).join(' ') }
  expect(full(picked, [2, 1, 3]) === '100 50 50 100', `Picked: ${full(picked, [2, 1, 3])}`)
  expect(full(press, [3, 2]) === '100 50 50' && full(press, [1, 3, 1]) === '50 50 100' && full(press, [4]) === '50 50', `Press: ${full(press, [3, 2])} | ${full(press, [1, 3, 1])} | ${full(press, [4])}`)
  for (const t of TEMPLATES) expect(!templateProblem(t.template, [...t.template.matchAll(/src="([^"]+)"/g)].map(m => m[1])), `${t.name}: ${templateProblem(t.template, [...t.template.matchAll(/src="([^"]+)"/g)].map(m => m[1]))}`)
})
await step('a project deleted while it is being answered: the server goes on, and its folder does not come back', async () => {
  await O.get('/new')
  const r = await O.submit('/new', { type: 'researcher', name: 'Short lived' })
  const d = mainDb(); const pid = d.prepare("SELECT public_id FROM projects WHERE slug = 'short-lived'").get().public_id; d.close()
  O.noWait = true
  try {
    await O.submit(`${r.at}/send`, { text: 'Please write slowly.' })
    await O.get(`${r.at}/settings`)
    const gone = await O.submit(`${r.at}/delete`, { confirm: 'Short lived' })
    expect(has(gone, 'Short lived is deleted.'), `not deleted: ${gone.at}`)
  } finally { O.noWait = false }
  await pause(6000)
  expect((await O.get('/projects')).status < 500 && !fs.existsSync(path.join(DATA, 'projects', pid)), 'the folder came back, or the server is gone')
})
