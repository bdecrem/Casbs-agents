// Reporter's schedule, on the check's own clock: due, restarted, paused, late, and failing.
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DATA, fake, setClock, mailbox, server, startServer, addTo, step, has, expect } from './world.mjs'
import { site, SITE } from './web.mjs'
import { O, M, N, proj } from './researcher.mjs'
import { rproj } from './reporter.mjs'
import { fproj, fconv, fpid, pause, fdo, sruns, sched, runOn, until, finished, toMe } from './reporter-steps.mjs'

const projectDb = fn => { const d = new DatabaseSync(path.join(DATA, 'projects', fpid, 'project.db')); d.exec('PRAGMA busy_timeout = 3000'); try { return fn(d) } finally { d.close() } }
// approved searches as they stand once a member approved them, each a feed with one story of its day; and none approved
let made = 0
const approve = (days, at = (n, day) => `${SITE}/reporter/feed.xml?day=${day}&n=${n}`) => projectDb(d => {
  const like = d.prepare("SELECT * FROM proposals WHERE kind = 'search' AND status = 'approved' ORDER BY id LIMIT 1").get()
  const cols = Object.keys(like).filter(k => k !== 'id')
  const add = d.prepare(`INSERT INTO proposals (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
  for (const day of days) { const n = ++made, label = `Paper ${n} of ${day}`; add.run(...cols.map(k => k === 'title' ? label : k === 'spec' ? JSON.stringify({ service: 'feed', label, url: at(n, day) }) : k === 'retired_at' || k === 'retired_by' ? null : like[k])) }
})
const retireAll = () => projectDb(d => d.exec("UPDATE proposals SET retired_by = 'Olga', retired_at = '2026-12-01T00:00:00.000Z' WHERE kind = 'search' AND status = 'approved' AND retired_at IS NULL"))

await step('Reporter schedule: at its time exactly one edition is made from the period\'s stories and one email sent; a later look sends nothing', async () => {
  const before = toMe().length
  setClock('2026-12-02T15:01:00.000Z')
  const r = await finished('2026-12-02')
  expect(r?.status === 'sent' && r.since === '2026-12-01' && r.until === '2026-12-02' && r.edition_n === 1, `the run: ${JSON.stringify(r)}`)
  expect(toMe().length === before + 1 && toMe().at(-1).body.subject === 'What came in, 2026-12-02' && toMe().at(-1).body.from.name === 'The Flourishing Letter', `${toMe().length - before} emails`)
  const call = fake.calls.map(c => c.body).reverse().find(b => b.messages.at(-1)?.content?.some?.(c => /It is time for the edition of/.test(c.text || '')))
  expect(call && call.messages.at(-1).content.some(c => /between 2026-12-01 and 2026-12-02/.test(c.text || '')), 'the period did not reach the agent')
  const ed = await O.get(`${fproj}/editions/1`)
  expect(/· Sent Dec \d+, 2026/.test(ed.html), 'the sent edition does not say it was sent')
  const conv = await O.open(fconv)
  expect(has(conv, 'Edition 1 went out by email to owner@example.org.'), 'the conversation does not say it went out')
  await pause(1500)
  expect(toMe().length === before + 1 && sruns().length === 1, 'a second look made or sent another')
})
await step('Reporter schedule: the server restarts in the middle of an edition; it carries on, one edition, one email', async () => {
  const before = toMe().length
  site.holdFeed = true
  setClock('2026-12-03T15:01:00.000Z')
  expect(await until(() => site.held.length > 0), 'the run did not start')
  server.kill('SIGKILL')
  await new Promise(r => server.exitCode !== null || server.signalCode ? r() : server.once('exit', r))
  site.holdFeed = false
  for (const res of site.held.splice(0)) res.destroy()
  await startServer()
  const r = await finished('2026-12-03')
  expect(r?.status === 'sent' && r.edition_n === 2, `the run: ${JSON.stringify(r)}`)
  expect(toMe().length === before + 1 && sruns().filter(x => x.date === '2026-12-03').length === 1, `${toMe().length - before} emails after the restart`)
})
await step('Reporter schedule: paused, nothing comes; resumed, the line says the next', async () => {
  await O.get(`${fproj}/editions`)
  const p = await O.submit(`${fproj}/schedule/pause`, {})
  expect(has(p, 'The newsletter is paused. No edition comes until you resume it.') && has(p, '>Resume<'), 'not paused')
  setClock('2026-12-04T15:01:00.000Z')
  await pause(1500)
  expect(!runOn('2026-12-04'), 'an edition came while paused')
  await O.get(`${fproj}/editions`)
  const r = await O.submit(`${fproj}/schedule/resume`, {})
  expect(has(r, 'The next edition comes Saturday, December 5 at 7:00 AM Pacific Time'), `after resuming: ${(r.html.match(/class="notice"[^>]*>([^<]*)/) || [])[1]}`)
})
await step('Reporter schedule: the server was away the whole day, which is shown and told by email; the next edition has what came in that day; a day with nothing new sends nothing and says why', async () => {
  const before = toMe().length, told = mailbox.notices.length
  server.kill()
  await new Promise(r => server.exitCode !== null || server.signalCode ? r() : server.once('exit', r))
  setClock('2026-12-06T08:30:00.000Z')                    // half past midnight in California
  await startServer()
  const late = await finished('2026-12-05')
  expect(late?.status === 'missed' && toMe().length === before, `late: ${JSON.stringify(late)}`)
  const e = await O.get(`${fproj}/editions`)
  expect(has(e, 'No edition came on Saturday, December 5: The Workshop was not running from 7:00 AM until the day was over. What came in goes into the next one.'), 'the missed day is not shown')
  expect(await until(() => mailbox.notices.length === told + 1), `${mailbox.notices.length - told} emails about it`)
  const n = mailbox.notices.at(-1).body
  expect(n.personalizations[0].to[0].email === 'owner@example.org' && n.subject === 'The Flourishing Letter: no edition on December 5' && /goes into the next one, on Sunday, December 6 at 7:00 AM/.test(n.content[0].value) && n.content[0].value.includes(`${fproj}/editions`), `the email: ${JSON.stringify(n.subject)} ${n.content[0].value}`)
  setClock('2026-12-06T15:01:00.000Z')
  const next = await finished('2026-12-06')
  expect(next?.status === 'sent' && next.since === '2026-12-04', `the next: ${JSON.stringify(next)}`)
  const has5 = new DatabaseSync(path.join(DATA, 'projects', fpid, 'project.db'), { readOnly: true })
  const dates = has5.prepare('SELECT s.date FROM edition_stories es JOIN editions e ON e.id = es.edition_id JOIN stories s ON s.id = es.story_id WHERE e.n = ?').all(next.edition_n).map(r => r.date); has5.close()
  expect(dates.includes('2026-12-05'), `the missed day's story is not in it: ${dates}`)
  setClock('2026-12-07T15:01:00.000Z')
  const empty = await finished('2026-12-07')
  expect(empty?.status === 'empty' && toMe().length === before + 1 && /nothing new came in from December 6 to 7/.test(empty.reason), `empty: ${JSON.stringify(empty)}`)
  const e2 = await O.get(`${fproj}/editions`)
  expect(has(e2, 'No edition came on Monday, December 7: nothing new came in from December 6 to 7.') && mailbox.notices.length === told + 1, 'the empty day is not shown, or was told by email')
})
await step('Reporter schedule: started hours late on the same day, the edition still comes', async () => {
  const before = toMe().length
  server.kill()
  await new Promise(r => server.exitCode !== null || server.signalCode ? r() : server.once('exit', r))
  approve(['2026-12-08'])
  setClock('2026-12-08T23:30:00.000Z')                    // half past three in the afternoon there, due at seven
  await startServer()
  const r = await finished('2026-12-08')
  expect(r?.status === 'sent' && toMe().length === before + 1, `the run: ${JSON.stringify(r)}`)
  retireAll()
})
await step('Reporter schedule: a draft people already have for the day is what goes out, as they left it, with no search and no writing', async () => {
  const before = toMe().length, calls = fake.calls.length
  const file = new DatabaseSync(path.join(DATA, 'projects', fpid, 'project.db'))
  file.exec("UPDATE editions SET status = 'draft', date = '2026-12-09' WHERE n = 2"); file.close()
  const said = await O.get(`${fproj}/editions/2`)
  expect(said.status === 200, 'the draft is not there')
  setClock('2026-12-09T15:01:00.000Z')
  const r = await finished('2026-12-09')
  expect(r?.status === 'sent' && r.edition_n === 2 && !r.stories_job_id, `the run: ${JSON.stringify(r)}`)
  expect(toMe().length === before + 1 && fake.calls.length === calls, `${toMe().length - before} emails, ${fake.calls.length - calls} calls to the assistant`)
})
const mailedTo = who => mailbox.got.filter(g => g.body.personalizations[0].to[0].email === who).map(g => g.body)
const goesOutOn = async date => {       // the edition people have already, dated for that day
  const file = new DatabaseSync(path.join(DATA, 'projects', fpid, 'project.db'))
  file.exec(`UPDATE editions SET status = 'draft', date = '${date}' WHERE n = 2`); file.close()
  setClock(`${date}T15:01:00.000Z`)
  const r = await finished(date)
  expect(r?.status === 'sent', `the run: ${JSON.stringify(r)}`)
}
await step('Reporter: a member turns on "Email me a copy" in the newsletter\'s Settings and gets each edition too; other projects have no such setting', async () => {
  const joined = await addTo(O, fproj, M, 'mo@example.org')
  expect(/\/chat\/\d+$/.test(joined.at) && has(joined, 'You joined '), `joining does not lead into the conversation with its message: ${joined.at} ${joined.html.match(/class="notice"[^>]*>[^<]*/g)}`)
  const mine = await O.get(`${fproj}/settings`)
  expect(has(mine, 'Email me a copy') && has(mine, 'emailed to you at owner@example.org') && !has(mine, 'action="' + fproj + '/settings/copy"'), 'the one who gets the editions is offered a copy')
  const s = await M.get(`${fproj}/settings`)
  expect(has(s, 'Email me a copy') && has(s, 'Get each edition of the newsletter at mo@example.org') && has(s, '>Turn on<'), 'a member is not offered a copy')
  expect(!has(await M.get(`${proj}/settings`), 'Email me a copy') && (await M.post(`${proj}/settings/copy`, { on: '1' })).status === 404, 'a project that is no newsletter has it')
  expect((await N.post(`${fproj}/settings/copy`, { on: '1' })).status === 404, 'an outsider asked for a copy')
  const on = await M.submit(`${fproj}/settings/copy`, { on: '1' })
  expect(has(on, 'Each edition will be emailed to you at mo@example.org.') && has(on, '>Turn off<'), 'not turned on')
  expect(has(await M.get(`${fproj}/editions`), 'by email to owner@example.org and mo@example.org'), 'the Editions page does not say who gets it')
  const o = mailedTo('owner@example.org').length, m = mailedTo('mo@example.org').length
  await goesOutOn('2026-12-10')
  expect(mailedTo('owner@example.org').length === o + 1 && mailedTo('mo@example.org').length === m + 1 && mailedTo('mo@example.org').at(-1).subject === mailedTo('owner@example.org').at(-1).subject, 'not one email each')
  expect(has(await O.open(fconv), 'Edition 2 went out by email to owner@example.org and mo@example.org.'), 'the conversation does not say who got it')
})
await step('Reporter: a newsletter transferred to a member is emailed to them, and its old owner, who stays, keeps getting a copy', async () => {
  const s = await O.get(`${fproj}/settings`)
  const id = s.html.match(/<option value="(\d+)">Mo Member/)[1]
  expect(has(s, 'The newsletter will be emailed to them and use their Claude allowance.'), 'the page does not say what happens to the newsletter')
  const t = await O.submit(`${fproj}/transfer`, { user: id, stay: '1' })
  const there = t.at.replace('/settings', '')
  expect(there === fproj.replace(/^\/[^/]+/, '/mo-member') && has(t, 'Mo Member owns the project now. You are a member and still get each edition by email.') && has(t, '>Turn off<'), `ended at ${t.at}`)
  expect(String(sched().user_id) === id && has(await O.get(`${there}/editions`), 'by email to mo@example.org and owner@example.org'), 'the newsletter did not move')
  const o = mailedTo('owner@example.org').length, m = mailedTo('mo@example.org').length
  await goesOutOn('2026-12-11')
  expect(mailedTo('owner@example.org').length === o + 1 && mailedTo('mo@example.org').length === m + 1, 'not one email each')
  // a copy that cannot be sent does not stop the edition, and turning it off ends it
  await O.get(`${there}/settings`)
  expect(has(await O.submit(`${there}/settings/copy`, { on: '0' }), 'You will no longer get the editions by email.') && !has(await O.get(`${there}/editions`), 'owner@example.org'), 'not turned off')
  // back to its first owner, and out: the editions go to the owner
  const back = await M.get(`${there}/settings`)
  const b = await M.submit(`${there}/transfer`, { user: back.html.match(/<option value="(\d+)">Olga Owner/)[1], stay: '1' })
  expect(b.at === `${fproj}/settings`, `back at ${b.at}`)
  await M.submit(`${fproj}/leave`, {})
  expect(has(await O.get(`${fproj}/editions`), 'by email to owner@example.org.'), 'someone who left still gets it')
})
await step('Reporter: when the person the editions go to leaves, they go to the owner', async () => {
  await addTo(O, fproj, M, 'mo@example.org')
  const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'))
  const id = main.prepare("SELECT id FROM users WHERE handle = 'mo-member'").get().id, pid = main.prepare('SELECT id FROM projects WHERE public_id = ?').get(fpid).id
  main.exec('PRAGMA busy_timeout = 3000'); main.prepare('UPDATE schedules SET user_id = ? WHERE project_id = ?').run(id, pid); main.close()
  await O.get(`${fproj}/settings`)
  await O.submit(`${fproj}/members/remove`, { user: String(id) })
  expect(sched().user_id !== id && has(await O.get(`${fproj}/editions`), 'by email to owner@example.org.'), 'the newsletter still goes to someone who is not in the project')
})
await step('Reporter schedule: a day that cannot be made is tried again until it is over, is told by email, and the newsletter goes on', async () => {
  const told = mailbox.notices.length, before = toMe().length
  retireAll()
  setClock('2026-12-12T15:01:00.000Z')
  const tried = n => until(() => { const r = runOn('2026-12-12'); return r?.fails === n && r.try_at ? r : null })
  const one = await tried(1)
  expect(one?.status === 'running' && one.try_at === '2026-12-12T15:06:00.000Z', `the first try: ${JSON.stringify(runOn('2026-12-12'))}`)
  expect(has(await O.get(`${fproj}/editions`), 'The edition of Saturday, December 12 is late: no search is approved, so there was nowhere to look for stories. It is tried again at 7:06 AM.'), 'the page does not say it is late')
  expect(has(await O.open(fconv), 'I will try again at 7:06 AM.'), 'the conversation does not say so')
  setClock('2026-12-12T15:06:30.000Z'); expect(await tried(2), 'no second try')
  setClock('2026-12-12T15:22:00.000Z'); expect(await tried(3), 'no third try')
  expect(mailbox.notices.length === told, 'told before it was an hour late')
  setClock('2026-12-12T16:30:00.000Z'); expect(await tried(4), 'no fourth try')
  expect(await until(() => mailbox.notices.length === told + 1), 'an hour late, nobody was told')
  const n = mailbox.notices.at(-1).body
  expect(n.subject === 'The Flourishing Letter: the edition of December 12 is late' && /was due at 7:00 AM and is not out yet: no search is approved/.test(n.content[0].value), `the email: ${n.subject} ${n.content[0].value}`)
  setClock('2026-12-13T08:01:00.000Z')
  const r = await finished('2026-12-12')
  expect(r?.status === 'failed' && await until(() => mailbox.notices.length === told + 2) && mailbox.notices.at(-1).body.subject === 'The Flourishing Letter: no edition on December 12', `the end of the day: ${JSON.stringify(r)}`)
  await pause(1000)
  expect(sched().status === 'active' && mailbox.notices.length === told + 2 && toMe().length === before, 'the newsletter stopped, or more was sent')
})
await step('Reporter schedule: any number of searches makes an edition, someone else\'s long job does not hold it up, and one search that cannot be read is named', async () => {
  const before = toMe().length
  approve(Array.from({ length: 60 }, () => '2026-12-13'))
  approve(['not-there'], n => `${SITE}/reporter/gone.xml?n=${n}`)
  // another project's search, held in the middle, fills the lane for the web
  site.holdFeed = true
  await O.get(rproj)
  const long = await O.submit(`${rproj}/send`, { text: `do find_stories ${JSON.stringify({ since: '2026-12-01', until: '2026-12-07' })}` })
  expect(await until(() => site.held.length > 0), `the other search did not start: ${long.at}`)
  setClock('2026-12-13T15:01:00.000Z')
  const r = await finished('2026-12-13')
  expect(site.held.length > 0, 'the other search was over before the edition')
  site.holdFeed = false
  for (const res of site.held.splice(0)) res.destroy()
  const d = new DatabaseSync(path.join(DATA, 'projects', fpid, 'project.db'), { readOnly: true })
  const ran = d.prepare('SELECT status, count(*) AS n FROM story_runs WHERE job_id = ? GROUP BY status ORDER BY status').all(r.stories_job_id); d.close()
  expect(r?.status === 'sent' && r.fails === 0 && toMe().length === before + 1, `the run: ${JSON.stringify(r)}`)
  expect(ran.find(x => x.status === 'done')?.n === 60 && ran.find(x => x.status === 'failed')?.n === 1, `the searches: ${JSON.stringify(ran)}`)
  expect(/Could not read Paper \d+ of not-there this time\./.test((await O.open(fconv)).html), 'the search that failed is not named')
  retireAll()
})
await step('Reporter schedule: the mail service or Claude fails at its time; the edition comes later that day, written once and sent once', async () => {
  approve(['2026-12-14', '2026-12-14', '2026-12-14', '2026-12-14', '2026-12-15', '2026-12-15', '2026-12-15', '2026-12-15'])
  const tried = (date, n) => until(() => { const r = runOn(date); return r?.fails === n && r.try_at ? r : null })
  const wrote = date => fake.calls.filter(c => c.body.messages?.at(-1)?.content?.some?.(b => (b.text || '').includes(`write_edition for the date ${date}`))).length
  let before = toMe().length
  mailbox.refuse = true
  setClock('2026-12-14T15:01:00.000Z')
  const m = await tried('2026-12-14', 1).finally(() => { mailbox.refuse = false })
  expect(m && m.edition_n && toMe().length === before, `the mail service away: ${JSON.stringify(runOn('2026-12-14'))}`)
  setClock('2026-12-14T15:07:00.000Z')
  const sent = await finished('2026-12-14')
  expect(sent?.status === 'sent' && !sent.reason && toMe().length === before + 1 && wrote('2026-12-14') === 1, `later: ${JSON.stringify(sent)}, written ${wrote('2026-12-14')} times`)
  before = toMe().length
  fake.refuse = 'a made-up fault'
  setClock('2026-12-15T15:01:00.000Z')
  const c = await tried('2026-12-15', 1).finally(() => { fake.refuse = '' })
  expect(c && toMe().length === before, `Claude away: ${JSON.stringify(runOn('2026-12-15'))}`)
  setClock('2026-12-15T15:07:00.000Z')
  const again = await finished('2026-12-15')
  expect(again?.status === 'sent' && toMe().length === before + 1, `later: ${JSON.stringify(again)}`)
})
await step('a conversation that grew too long for Claude is still answered, and the page keeps all of it', async () => {
  const { storeFor } = await import('../../lib/research/store.mjs')
  const store = storeFor(fpid), cid = Number(fconv.match(/\/chat\/(\d+)/)[1])
  const sizeOf = () => JSON.stringify(fake.calls.at(-1).body.messages).length
  await fdo('list_stories', { used: 'any' })
  const full = sizeOf()
  const window = fake.window = Math.round(full * 0.8)
  let r
  try { r = await fdo('list_stories', { used: 'any' }) } finally { fake.window = 0 }
  expect(has(r, 'Done (list_stories)') && sizeOf() < window, `not answered: ${sizeOf()} of ${full}`)
  const c = store.conversation(cid)
  expect(c.cut_to > 0 && has(await O.open(fconv), 'a daily newsletter with 3-5 stories'), 'the page lost its beginning')
  // the same before Claude has to say so, on a conversation of its own: under the most, whole turns, tool calls with their results
  const id = store.newConversation('A check')
  for (let k = 0; k < 40; k++) {
    store.addMessage(id, { role: 'user', kind: 'said', shown: `m${k}`, content: [{ type: 'text', text: `Olga: message ${k}` }] })
    store.addMessage(id, { role: 'assistant', kind: 'reply', content: [{ type: 'thinking', thinking: 'x', signature: 's' }, { type: 'tool_use', id: `t${k}`, name: 'list_stories', input: {} }] })
    store.addMessage(id, { role: 'user', kind: 'results', content: [{ type: 'tool_result', tool_use_id: `t${k}`, content: 'y'.repeat(5000) }] })
    store.addMessage(id, { role: 'assistant', kind: 'reply', content: [{ type: 'text', text: `answer ${k}` }] })
  }
  expect(!store.makeRoom(id, { most: 1e6, after: 5e5 }) && JSON.stringify(store.history(id, '')).length > 200_000, 'cut while there was room')
  expect(store.makeRoom(id, { most: 100_000, after: 50_000 }) && !store.makeRoom(id, { most: 100_000, after: 50_000 }), 'not cut once')
  const h = store.history(id, ''), text = JSON.stringify(h)
  expect(text.length <= 60_000 && h[0].role === 'user' && text.includes('message 0') && text.includes('answer 39') && text.includes('y'.repeat(5000)), `${text.length} characters`)
  const calls = [...text.matchAll(/"id":"(t\d+)"/g)].map(m => m[1]), results = [...text.matchAll(/"tool_use_id":"(t\d+)"/g)].map(m => m[1])
  expect(calls.join() === results.join() && calls.length > 0, 'a tool call without its result')
  expect(store.makeRoom(id, { hard: true, most: 100_000, after: 3000 }) && JSON.stringify(store.history(id, '')).length < 12_000, 'not cut to the newest turn')
  store.db.prepare('DELETE FROM conversations WHERE id = ?').run(id)
})
await step('Reporter sources: one that stopped working is replaced without anyone noticing first: the assistant proposes another, one email says so, and it is used once approved', async () => {
  const told = mailbox.notices.length
  approve(['2026-12-16', '2026-12-17'])
  approve(['not-there'], n => `${SITE}/reporter/gone.xml?n=${n}`)
  const label = `Paper ${made} of not-there`, now = () => projectDb(d => d.prepare("SELECT * FROM proposals WHERE kind = 'search' AND title LIKE ? ORDER BY id").all(`${label}%`))
  setClock('2026-12-16T15:01:00.000Z')
  expect((await finished('2026-12-16'))?.status === 'sent', 'no edition on the first day')
  await pause(1500)
  expect(now().length === 1 && !now()[0].broken_at && mailbox.notices.length === told, 'one failure was taken for the end of it')
  setClock('2026-12-17T15:01:00.000Z')
  expect((await finished('2026-12-17'))?.status === 'sent', 'no edition on the second day')
  expect(await until(() => mailbox.notices.length === told + 1), 'nobody was told')
  const n = mailbox.notices.at(-1).body, words = n.content[0].value
  expect(n.personalizations[0].to[0].email === 'owner@example.org' && n.subject === 'The Flourishing Letter: a new source needs your OK' && words.includes(`${label} can no longer be read: the site says it is not there (404).`) && words.includes(`${label}, new address can take its place`) && words.includes(fconv), `the email: ${n.subject} ${words}`)
  const [old, fresh] = now()
  expect(old.broken_at && fresh?.status === 'proposed' && JSON.parse(fresh.spec).replaces === old.id, `the proposal: ${JSON.stringify(fresh)}`)
  await pause(1500)
  expect(mailbox.notices.length === told + 1 && now().length === 2, 'it was told or proposed twice')
  const conv = await O.open(fconv)
  expect(has(conv, `${label} can no longer be read: the site says it is not there (404).`), 'the conversation does not say it')
  await O.submit(`${fproj}/searches/${fresh.id}/approve`, {})
  expect(await until(() => now()[0].retired_at), 'the old one was not retired')
  expect(await until(async () => has(await O.open(fconv), 'from the next edition.')), 'the approval does not say when it is used')
  setClock('2026-12-18T15:01:00.000Z')
  const r = await finished('2026-12-18')
  expect(r?.status === 'sent' && mailbox.notices.length === told + 1, `the next edition: ${JSON.stringify(r)}`)
  const runs = projectDb(d => d.prepare('SELECT label, status FROM story_runs WHERE job_id = ?').all(r.stories_job_id))
  expect(runs.some(x => x.label === `${label}, new address` && x.status === 'done') && !runs.some(x => x.label === label), `what it searched: ${JSON.stringify(runs)}`)
})
await step('Reporter schedule: stopped for good, nothing more comes, and an outsider cannot reach it', async () => {
  await O.get(`${fproj}/editions`)
  const s = await O.submit(`${fproj}/schedule/stop`, {})
  expect(has(s, 'The schedule is stopped.') && has(s, 'Editions come only when you ask for one'), 'not stopped')
  setClock('2026-12-19T15:01:00.000Z')
  await pause(1500)
  expect(!runOn('2026-12-19'), 'it ran while stopped')
  expect((await N.post(`${fproj}/schedule/resume`, {})).status === 404, 'an outsider reached the schedule')
})
await step('Reporter steps: a project that already had an edition is untouched: no steps shown, editions still written', async () => {
  const b = await O.get(`${rproj}/brief`)
  expect(!has(b, 'Before the first edition') && has(b, 'There is no schedule yet'), 'the older project shows the steps')
})
