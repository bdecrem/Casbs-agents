// The plan and its progress, the Lab Notebook, the history sent to Claude, and two people at the same time.
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DATA, fake, step, has, expect } from './world.mjs'
import { O, M, N, pid, proj, conv } from './researcher.mjs'

await step('the plan: written by the agent, shown in the conversation, approved by a member', async () => {
  await M.get(conv)
  const r = await M.submit(`${conv}/send`, { text: 'Write a plan.' })
  expect(has(r, 'Collect the quay wage books') && has(r, 'Proposed plan') && has(r, 'Approve'), 'plan not shown')
  const s = await M.submit(`${proj}/plan/sign`, { back: conv })
  expect(has(s, 'Approved by Mo Member') && !has(s, 'Proposed plan'), 'not approved')
})
await step('the decision log: the agent logs what a person decided, plan changes and sign-offs keep the earlier text, newest first, never changed', async () => {
  await O.get(conv)
  const said = await O.submit(`${conv}/send`, { text: 'For any field a record leaves out, write not stated rather than infer it.' })
  const earlier = [...said.html.matchAll(/class="msg msg-person" id="m-(\d+)"/g)].pop()?.[1]
  expect(earlier, 'a person\'s message has no anchor')
  let r = await O.submit(`${conv}/send`, { text: 'Please log the decision about the duplicate file.' })
  expect(has(r, 'I logged that decision.') && has(r, 'Logged a decision:') && has(r, `${proj}/decisions#d-`), 'the duplicate decision was not logged with a link')
  const dup = [...r.html.matchAll(/class="msg msg-person" id="m-(\d+)"/g)].pop()[1]
  r = await O.submit(`${conv}/send`, { text: 'Log the earlier decision too.' })
  expect(has(r, 'I logged that decision.'), 'the earlier decision was not logged')
  r = await O.submit(`${conv}/send`, { text: 'Log a decision nobody made.' })
  expect(has(r, 'I could not log it') && has(r, 'not in a message of this conversation'), 'a decision with words nobody wrote was logged')
  await M.get(conv)
  await M.submit(`${conv}/send`, { text: 'Write a new plan.' })
  await M.submit(`${proj}/plan/sign`, { back: conv })
  const page = await M.get(`${proj}/decisions`)
  expect(page.status === 200 && has(page, `aria-current="page" href="${proj}/decisions">Lab Notebook</a>`), `decisions page ${page.status}, or not in the navigation`)
  const order = ['Approved the plan.', 'Replaced the plan.', 'Fields a record does not give', 'A file that comes in twice', 'Approved the plan.']
  let at = 0
  for (const t of order) { const i = page.html.indexOf(t, at); expect(i >= 0, `not newest first: "${t}" missing after ${at}`); at = i + 1 }
  expect(has(page, 'The plan before') && has(page, 'The plan as approved') && (page.html.match(/Collect the quay wage books/g) || []).length >= 3, 'earlier plan text not kept')
  expect(has(page, 'Mo Member, ') && has(page, 'Olga Owner, '), 'who decided is missing')
  expect(has(page, `${conv}#m-${earlier}`) && has(page, `${conv}#m-${dup}`), 'the links to where it was decided are wrong')
  const plan = await M.get(conv)
  expect((plan.html.match(/Collect the quay wage books/g) || []).length === 1, 'the plan beside the conversation shows more than its current version')
  const n = await N.get(`${proj}/decisions`)
  expect(n.status === 404, `an outsider got ${n.status}`)
  const db = new DatabaseSync(path.join(DATA, 'projects', pid, 'project.db'))
  const id = db.prepare('SELECT min(id) AS id FROM decisions').get().id
  for (const u of [`${proj}/decisions`, `${proj}/decisions/${id}`, `${proj}/decisions/${id}/delete`, `${proj}/decisions/${id}/edit`]) {
    const x = await O.post(u, { decision: 'changed' })
    expect(x.status === 404 || x.status === 405, `POST ${u} answered ${x.status}`)
  }
  // (decisions about sources are entries too, so the number is the one before, not a fixed one)
  const had = db.prepare('SELECT count(*) AS n FROM decisions').get().n
  expect(had >= 5 && db.prepare("SELECT count(*) AS n FROM decisions WHERE decision NOT LIKE 'Took in %' AND decision NOT LIKE 'Left out %'").get().n === 5, `entries that are not about sources: not 5 of ${had}`)
  for (const sql of ["UPDATE decisions SET decision = 'changed'", 'DELETE FROM decisions'])
    expect((() => { try { db.exec(sql); return false } catch { return true } })(), `the table allowed: ${sql}`)
  expect(db.prepare('SELECT count(*) AS n FROM decisions').get().n === had, 'entries changed')
  db.close()
})
await step('the plan beside the conversation: folds; only the lines the agent names as steps get a box; "Now" on its line', async () => {
  let r = await M.get(conv)
  expect((r.html.match(/<details class="fold" open>/g) || []).length === 2, 'the question and the plan do not fold')
  expect(!has(r, 'class="box"'), 'a plan with no progress shows boxes')
  r = await M.submit(`${conv}/send`, { text: 'Write the coding plan.' })
  expect(!has(r, 'class="box"'), 'a new plan shows boxes before any progress')
  r = await M.submit(`${conv}/send`, { text: 'Mark progress.' })
  expect(has(r, 'I marked where we are.') && has(r, 'Marked where the work is on the plan.'), 'progress not marked')
  const plan = r.html.slice(r.html.indexOf('class="answer plan'), r.html.indexOf('</details>', r.html.indexOf('class="answer plan')))
  expect(/<p class="step step-here"><span class="box"[^]*?Now<\/span><strong>1\. Collect<\/strong>/.test(plan), 'section 1 is not marked here')
  expect(/<li class="step done"><span class="box"[^]*?Done: <\/span>(<strong>)?Wage books/.test(plan), 'its first line is not checked')
  expect(/<li class="step"><span class="box"[^]*?Not done: <\/span>Ada uploads/.test(plan), 'its second line has no empty box')
  expect(/<li><strong>Payer<\/strong>/.test(plan) && /<li><strong>Season<\/strong>/.test(plan) && /<p class="step"><span class="box"[^]*?2\. Coding sheet/.test(plan), 'the coding sheet\'s fields got boxes')
  expect((plan.match(/class="box"/g) || []).length === 7 && (plan.match(/class="here">Now</g) || []).length === 1, 'wrong number of boxes')
  r = await M.submit(`${conv}/send`, { text: 'Mark a wrong step.' })
  expect(has(r, 'I could not mark it') && has(r, 'is not the start of any line of the plan') && (r.html.match(/class="here">Now</g) || []).length === 1, 'an unmatched line was taken')
  // a value stored by the first version of this feature is treated as no progress
  const db = new DatabaseSync(path.join(DATA, 'projects', pid, 'project.db'))
  db.prepare("INSERT OR REPLACE INTO meta (key, value, updated_at, updated_by) VALUES ('plan_progress', '2', '2026-12-15T00:00:00Z', 'Mo Member'), ('plan_step', '2', '2026-12-15T00:00:00Z', 'Mo Member'), ('plan_done', '1', '2026-12-15T00:00:00Z', 'Mo Member')").run()
  db.close()
  r = await M.get(conv)
  expect(r.status === 200 && has(r, '1. Collect') && !has(r, 'class="box"'), 'an old stored value broke the page or drew boxes')
  await M.submit(`${conv}/send`, { text: 'Mark progress.' })
  await M.submit(`${conv}/send`, { text: 'Write a new plan.' })
  r = await M.get(conv)
  expect(!has(r, 'class="here"') && !has(r, 'class="box"'), 'the marks stayed after the plan was replaced')
})
await step('"Talk about this": a link that opens the conversation with the message box filled in, not sent', async () => {
  const r = await M.get(conv)
  expect(has(r, `href="${conv}?say=question#f-text" data-say="I want to talk about the question"`) && has(r, `href="${conv}?say=plan#f-text" data-say="I want to talk about the plan"`), 'no talk links')
  const q = await M.get(`${conv}?say=plan`)
  expect(/<textarea id="f-text"[^>]*autofocus>I want to talk about the plan<\/textarea>/.test(q.html), 'the box is not filled in')
  const before = (r.html.match(/class="msg msg-person"/g) || []).length
  expect((q.html.match(/class="msg msg-person"/g) || []).length === before, 'it was sent')
  const odd = await M.get(`${conv}?say=constructor`)
  expect(/<textarea id="f-text"[^>]*><\/textarea>/.test(odd.html), 'an unknown say filled the box')
})
await step('the history for Claude: thinking written under another model, instructions or tools is left out; words and later thinking stay', async () => {
  const { storeFor, closeStore } = await import('../../lib/research/store.mjs')
  const s = storeFor('historytest1')
  s.db.prepare("INSERT INTO conversations (started_by, created_at) VALUES ('Ann Old', '2026-12-01T00:00:00Z')").run()
  const said = t => s.addMessage(1, { role: 'user', kind: 'said', content: [{ type: 'text', text: t }] })
  const answer = (t, setup) => s.addMessage(1, { role: 'assistant', kind: 'reply', setup, content: [{ type: 'thinking', thinking: '', signature: t }, { type: 'text', text: t }] })
  said('a'); answer('one'); said('b'); answer('two', 'old'); said('c'); answer('three', 'new'); said('d')
  const shape = setup => s.history(1, setup).map(m => m.content.map(b => b.type[1] === 'h' ? '*' : b.text).join('')).join(' ')
  expect(shape('new') === 'a one b two c *three d', `after a change: ${shape('new')}`)
  expect(shape('newer') === 'a one b two c three d', `all from before: ${shape('newer')}`)
  closeStore('historytest1')
})
await step('two people at the same time: a change in one conversation reaches the other with who, what and when; the version before is kept and can come back', async () => {
  const notesOf = b => b.messages.filter(m => m.role === 'user').flatMap(m => Array.isArray(m.content) ? m.content : []).filter(c => c.type === 'text' && c.text.startsWith('Since your last message:')).map(c => c.text).at(-1) || ''
  const sent = async (who, at, text) => { const n = fake.calls.length; await who.get(at); const r = await who.submit(`${at}/send`, { text }); return { r, first: fake.calls.slice(n).map(c => c.body).find(b => b.messages) } }
  await O.get(proj)
  const c1 = (await O.submit(`${proj}/chat`, {})).at.replace('#end', '')
  await sent(O, c1, 'Hello from Olga.')
  await M.get(proj)
  const c2 = (await M.submit(`${proj}/chat`, {})).at.replace('#end', '')
  await sent(M, c2, 'Hello from Mo.')
  expect(c1 !== c2 && /\/chat\/\d+$/.test(c1) && /\/chat\/\d+$/.test(c2), `two conversations: ${c1}, ${c2}`)
  const db = () => new DatabaseSync(path.join(DATA, 'projects', pid, 'project.db'), { readOnly: true })
  let d = db()
  const o = d.prepare("SELECT id, title, revision, spec FROM outputs WHERE kind = 'chart' ORDER BY id LIMIT 1").get(); d.close()
  const kind = JSON.parse(o.spec).kind, other = kind === 'bar' ? 'stacked_bar' : 'bar'
  // Olga changes the chart and the plan in hers
  await sent(O, c1, `do revise_output ${JSON.stringify({ id: o.id, chart_kind: other })}`)
  await sent(O, c1, `do save_plan ${JSON.stringify({ plan: '- The plan as Olga has it.' })}`)
  const own = await sent(O, c1, 'Anything new?')
  expect(!/changed the chart|replaced the plan/.test(notesOf(own.first)), `Olga's conversation was told of her own change: ${notesOf(own.first)}`)
  // Mo's hears of both, once, and a change of colour or title there keeps hers
  const mo = await sent(M, c2, `do revise_output ${JSON.stringify({ id: o.id, title: 'Mo\'s title' })}`)
  const told = notesOf(mo.first)
  expect(told.includes(`Olga Owner changed the chart "${o.title}" (output ${o.id}): the kind of chart from "${kind}" to "${other}". The one before is kept as version ${o.revision}. (just now)`), `Mo was told: ${told}`)
  expect(told.includes('Olga Owner replaced the plan. (just now)') && told.includes('The plan as it is now:\n- The plan as Olga has it.') && told.includes('say in one sentence who changed what, and when'), `the plan's change: ${told}`)
  d = db()
  let now_ = d.prepare('SELECT title, spec, revision FROM outputs WHERE id = ?').get(o.id)
  expect(now_.title === "Mo's title" && JSON.parse(now_.spec).kind === other && now_.revision === o.revision + 2, `Mo's change undid Olga's: ${JSON.stringify(now_)}`)
  expect(d.prepare('SELECT count(*) AS n FROM output_versions WHERE output_id = ? AND version >= ?').get(o.id, o.revision).n === 2, 'the versions before were not kept'); d.close()
  // the versions can be read, and one comes back
  const list = await sent(M, c2, `do read_version ${JSON.stringify({ what: 'output', id: o.id })}`)
  expect(has(list.r, 'Done (read_version)') && has(list.r, 'Looked at the versions of an output.'), 'the versions cannot be read')
  const plan = await sent(M, c2, `do read_version ${JSON.stringify({ what: 'plan', version: 1 })}`)
  expect(has(plan.r, 'Collect the quay wage books'), 'the first plan cannot be read')
  const none = await sent(M, c2, `do revise_output ${JSON.stringify({ id: o.id, version: 99 })}`)
  expect(has(none.r, 'has no version 99'), 'a version that does not exist was not refused')
  await sent(M, c2, `do revise_output ${JSON.stringify({ id: o.id, version: o.revision })}`)
  d = db(); now_ = d.prepare('SELECT title, spec FROM outputs WHERE id = ?').get(o.id); d.close()
  expect(now_.title === o.title && now_.spec === o.spec, `the earlier version did not come back: ${JSON.stringify(now_)}`)
  // running it again with nothing changed tells nobody and keeps nothing
  const { storeFor, closeStore } = await import('../../lib/research/store.mjs')
  const s = storeFor('versions0001')
  const id = s.addOutput({ kind: 'document', title: 'A', spec: { markdown: 'x' }, created_by: 'Ann' })
  s.reviseOutput(id, { title: 'A', spec: { markdown: 'x' } }, 'Ann')
  expect(s.outputVersions(id).length === 0 && s.db.prepare('SELECT count(*) AS n FROM notes').get().n === 0, 'a run with nothing changed was kept or told')
  s.setQuestion('One?', 'Ann', null); s.setQuestion('Two?', 'Bea', null)
  expect(s.db.prepare('SELECT text FROM notes ORDER BY id DESC LIMIT 1').get().text === "Bea changed the project's question. Before, it was: One?", 'the question before was not told')
  closeStore('versions0001')
})
await step('an older project file without the decision log opens, keeps everything, and gains the log', async () => {
  const { MIGRATIONS, storeFor, closeStore } = await import('../../lib/research/store.mjs')
  const old = 'oldproject01'
  fs.mkdirSync(path.join(DATA, 'projects', old), { recursive: true })
  const db = new DatabaseSync(path.join(DATA, 'projects', old, 'project.db'))
  for (const m of MIGRATIONS.slice(0, 4)) db.exec(m)
  db.exec('PRAGMA user_version = 4')
  db.prepare("INSERT INTO meta (key, value, updated_at, updated_by) VALUES ('plan', '- An old plan.', '2026-12-01T00:00:00Z', 'Ann Old')").run()
  db.prepare("INSERT INTO conversations (started_by, created_at) VALUES ('Ann Old', '2026-12-01T00:00:00Z')").run()
  db.prepare("INSERT INTO messages (conversation_id, role, kind, author, shown, content, created_at) VALUES (1, 'user', 'said', 'Ann Old', 'Hello', '[]', '2026-12-01T00:00:00Z')").run()
  const before = JSON.stringify([db.prepare('SELECT * FROM meta').all(), db.prepare('SELECT * FROM conversations').all(), db.prepare('SELECT * FROM messages').all()])
  db.close()
  const s = storeFor(old)
  const after = JSON.stringify([s.db.prepare('SELECT * FROM meta').all(), s.db.prepare('SELECT * FROM conversations').all().map(({ cut_to, drop_to, cut_at, ...c }) => c), s.db.prepare('SELECT * FROM messages').all().map(({ setup, ...m }) => m)])   // columns added since
  expect(before === after, 'the upgrade changed what was there')
  expect(s.db.prepare('PRAGMA user_version').get().user_version === MIGRATIONS.length && s.decisions().length === 0, 'the decision log was not added')
  s.replacePlan('- A new plan.', 'Ann Old')
  expect(s.decisions()[0]?.plan_before === '- An old plan.', 'the replaced plan was not kept')
  closeStore(old)
})
