// Reporter's schedule, on the check's own clock: due, restarted, paused, late, and failing.
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DATA, fake, setClock, server, startServer, step, has, expect } from './world.mjs'
import { site } from './web.mjs'
import { O, N } from './researcher.mjs'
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
await step('Reporter schedule: three failures in a row pause it, and the page says so; stop takes it away', async () => {
  const d = new DatabaseSync(path.join(DATA, 'projects', fpid, 'project.db'), { readOnly: true })
  const ids = d.prepare("SELECT id FROM proposals WHERE kind = 'search' AND status = 'approved' AND retired_at IS NULL").all().map(x => x.id)
  d.close()
  for (const id of ids) await fdo('retire_search', { id, why: 'asked' })
  for (const day of ['09', '10', '11']) { setClock(`2026-12-${day}T15:01:00.000Z`); const r = await finished(`2026-12-${day}`); expect(r?.status === 'failed', `${day}: ${JSON.stringify(r)}`) }
  expect(sched().status === 'paused' && sched().paused_why === 'failures', `the schedule: ${JSON.stringify(sched())}`)
  const e = await O.get(`${fproj}/editions`)
  expect(has(e, 'The newsletter is paused: the last 3 editions could not be made (no search is approved') && has(e, '>Resume<'), 'the page does not say it paused itself')
  setClock('2026-12-12T15:01:00.000Z')
  await pause(1500)
  expect(!runOn('2026-12-12'), 'it ran while paused')
  await O.get(`${fproj}/editions`)
  const s = await O.submit(`${fproj}/schedule/stop`, {})
  expect(has(s, 'The schedule is stopped.') && has(s, 'Editions come only when you ask for one'), 'not stopped')
  expect((await N.post(`${fproj}/schedule/resume`, {})).status === 404, 'an outsider reached the schedule')
})
await step('Reporter steps: a project that already had an edition is untouched: no steps shown, editions still written', async () => {
  const b = await O.get(`${rproj}/brief`)
  expect(!has(b, 'Before the first edition') && has(b, 'There is no schedule yet'), 'the older project shows the steps')
})
