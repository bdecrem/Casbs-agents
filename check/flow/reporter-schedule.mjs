// Reporter's schedule, on the check's own clock: due, restarted, paused, late, and failing.
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DATA, fake, setClock, mailbox, server, startServer, addTo, step, has, expect } from './world.mjs'
import { site } from './web.mjs'
import { O, M, N, proj } from './researcher.mjs'
import { rproj } from './reporter.mjs'
import { fproj, fconv, fpid, pause, fdo, sruns, sched, runOn, until, finished, toMe } from './reporter-steps.mjs'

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
await step('Reporter schedule: started more than three hours late, the day is skipped and shown; a day with nothing new sends nothing and says why', async () => {
  const before = toMe().length
  server.kill()
  await new Promise(r => server.exitCode !== null || server.signalCode ? r() : server.once('exit', r))
  setClock('2026-12-05T18:30:00.000Z')
  await startServer()
  const late = await finished('2026-12-05')
  expect(late?.status === 'missed' && toMe().length === before, `late: ${JSON.stringify(late)}`)
  const e = await O.get(`${fproj}/editions`)
  expect(has(e, 'No edition came on Saturday, December 5: it was more than three hours past its time'), 'the skipped day is not shown')
  setClock('2026-12-07T15:01:00.000Z')
  const empty = await finished('2026-12-07')
  expect(empty?.status === 'empty' && toMe().length === before && /nothing new came in from December 6 to 7/.test(empty.reason), `empty: ${JSON.stringify(empty)}`)
  const e2 = await O.get(`${fproj}/editions`)
  expect(has(e2, 'No edition came on Monday, December 7: nothing new came in from December 6 to 7.'), 'the empty day is not shown')
})
await step('Reporter schedule: a draft people already have for the day is what goes out, as they left it, with no search and no writing', async () => {
  const before = toMe().length, calls = fake.calls.length
  const file = new DatabaseSync(path.join(DATA, 'projects', fpid, 'project.db'))
  file.exec("UPDATE editions SET status = 'draft', date = '2026-12-08' WHERE n = 2"); file.close()
  const said = await O.get(`${fproj}/editions/2`)
  expect(said.status === 200, 'the draft is not there')
  setClock('2026-12-08T15:01:00.000Z')
  const r = await finished('2026-12-08')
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
  await goesOutOn('2026-12-09')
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
  await goesOutOn('2026-12-10')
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
await step('Reporter schedule: three failures in a row pause it, and the page says so; stop takes it away', async () => {
  const d = new DatabaseSync(path.join(DATA, 'projects', fpid, 'project.db'), { readOnly: true })
  const ids = d.prepare("SELECT id FROM proposals WHERE kind = 'search' AND status = 'approved' AND retired_at IS NULL").all().map(x => x.id)
  d.close()
  for (const id of ids) await fdo('retire_search', { id, why: 'asked' })
  for (const day of ['11', '12', '13']) { setClock(`2026-12-${day}T15:01:00.000Z`); const r = await finished(`2026-12-${day}`); expect(r?.status === 'failed', `${day}: ${JSON.stringify(r)}`) }
  expect(sched().status === 'paused' && sched().paused_why === 'failures', `the schedule: ${JSON.stringify(sched())}`)
  const e = await O.get(`${fproj}/editions`)
  expect(has(e, 'The newsletter is paused: the last 3 editions could not be made (no search is approved') && has(e, '>Resume<'), 'the page does not say it paused itself')
  setClock('2026-12-14T15:01:00.000Z')
  await pause(1500)
  expect(!runOn('2026-12-14'), 'it ran while paused')
  await O.get(`${fproj}/editions`)
  const s = await O.submit(`${fproj}/schedule/stop`, {})
  expect(has(s, 'The schedule is stopped.') && has(s, 'Editions come only when you ask for one'), 'not stopped')
  expect((await N.post(`${fproj}/schedule/resume`, {})).status === 404, 'an outsider reached the schedule')
})
await step('Reporter steps: a project that already had an edition is untouched: no steps shown, editions still written', async () => {
  const b = await O.get(`${rproj}/brief`)
  expect(!has(b, 'Before the first edition') && has(b, 'There is no schedule yet'), 'the older project shows the steps')
})
