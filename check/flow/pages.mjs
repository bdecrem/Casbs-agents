// Allowances and approvals, uploads in parts, the owner pages, addresses, the sidebar, the types and the looks.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { tinyPdf } from '../fake-claude.mjs'
import { DATA, ORIGIN, VOLUMES, fake, browser, step, has, expect } from './world.mjs'
import { runStarted, runFinished, backupState } from '../../lib/backups.mjs'
import { O, M, N, pid, proj, conv, moveProject } from './researcher.mjs'

await step('over the monthly limit: refused in plain words, no call to Claude', async () => {
  const people = await O.get('/owners')
  const mid = people.html.match(/name="user" value="(\d+)">\s*<label class="visually-hidden" for="limit-\d+">Monthly allowance for Mo Member/)?.[1]
  expect(mid, 'no limit form for the member')
  const set = await O.submit('/owners/limit', { user: mid, millions: '0.001' })
  expect(has(set, 'Mo Member now has 0.001 million tokens a month.'), 'limit not set')
  const before = fake.calls.length
  await M.get(conv)
  const r = await M.submit(`${conv}/send`, { text: 'One more question.' })
  expect(has(r, 'You have used your Claude allowance for this month') && fake.calls.length === before, 'not refused')
  const acc = await M.get('/account')
  expect(has(acc, 'of 1,000 tokens'), 'limit not shown to the member')
  await O.submit('/owners/limit', { user: mid, millions: '100' })
})
await step('Site admin says when the last backup was and how it went, when the drives were swapped, and who was here', async () => {
  const HOUR = 3600e3, t0 = Date.now() - 12 * 24 * HOUR, bk = () => backupState(DATA, VOLUMES)
  const stamp = t => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z').replace(/:/g, '')
  const plug = (volume, name) => { fs.mkdirSync(path.join(VOLUMES, volume, 'ola-backups'), { recursive: true }); fs.writeFileSync(path.join(VOLUMES, volume, 'ola-backups', 'drive.json'), JSON.stringify({ name })); fs.mkdirSync(path.join(VOLUMES, volume, 'casbs-agents-backups'), { recursive: true }) }
  const unplug = volume => fs.rmSync(path.join(VOLUMES, volume), { recursive: true })
  const run = (t, { volumes = [], code = 0, output = '' }) => {
    runStarted(DATA, t)
    for (const v of volumes) fs.writeFileSync(path.join(VOLUMES, v, 'casbs-agents-backups', `casbs-agents-${stamp(t)}.tar.age`), 'x'.repeat(2_000_000))
    return runFinished(DATA, VOLUMES, { code, output }, t + 60e3)
  }
  let r = await O.get('/owners')
  expect(has(r, 'No backup has run yet.') && has(r, 'None yet'), 'nothing said before the first backup')
  plug('One', 'sandisk'); plug('Two', 'ssk')
  expect(run(t0, { volumes: ['One', 'Two'] }).ok && bk().in.length === 2 && bk().swapped === null, 'the first backup')
  unplug('Two')
  expect(bk().in[0].name === 'sandisk' && bk().away[0].name === 'ssk' && Date.now() - Date.parse(bk().swapped) < 60e3, 'a drive taken away does not show at once')
  const t1 = Date.now() - 2 * HOUR
  expect(run(t1, { volumes: ['One'] }).ok && bk().trouble === null && bk().due, 'a drive away for 12 days is not due')
  r = await O.get('/owners')
  expect(has(r, 'Complete, 2 MB on SanDisk.') && has(r, 'SanDisk is plugged in. SSK is away, with a copy from') && has(r, 'Time to swap them.'), 'the backup and the drives are not on the page')
  // the script says it is done and no drive has the copy; one with a part left out; one that waits for a click; a missed night
  const lost = run(t1 + 10e3, { output: `${stamp(t1)} no backup drive is attached: nothing written\n`, code: 1 })
  expect(!lost.ok && bk().trouble.kind === 'failed' && bk().last.started === new Date(t1).toISOString(), 'a failed backup hides the last good one')
  expect(has(await O.get('/owners'), 'failed: no backup drive is attached: nothing written.'), 'the failure is not on the page')
  expect(!run(t1 + 20e3, { code: 0 }).ok, 'a backup with no copy on a drive counts as done')
  expect(run(t1 + 30e3, { volumes: ['One'], output: `${stamp(t1)} could not copy the computer of ab12\n` }).left.length === 1 && has(await O.get('/owners'), 'It could not copy the computer of ab12.'), 'what was left out is not said')
  runStarted(DATA, t1 + 40e3)
  expect(bk().trouble.kind === 'stuck' && has(await O.get('/owners'), 'started and did not finish'), 'a backup that hangs is not said')
  runFinished(DATA, VOLUMES, { code: 1, output: '' }, t1 + 50e3)
  expect(backupState(DATA, VOLUMES, Date.now() + 30 * HOUR).trouble.kind === 'failed', 'a failure is forgotten the next day')
  run(t1 + 60e3, { volumes: ['One'] })
  expect(backupState(DATA, VOLUMES, Date.now() + 30 * HOUR).trouble.kind === 'missed' && bk().trouble === null, 'a missed night is not said')
  unplug('One'); plug('Two', 'ssk')
  expect(bk().in[0].name === 'ssk' && bk().away[0].name === 'sandisk' && !bk().due, 'a swap does not show at once')
  unplug('Two')
  expect(has(await O.get('/owners'), 'No backup drive is plugged in.'), 'no drive plugged in is not said')
  expect((await M.get('/owners')).status === 404, 'a member sees Site admin')
})
await step('active users: who did something in the last 24 hours, not a page left open that asks for news', async () => {
  const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'))
  const seen = () => main.prepare("SELECT seen_at FROM users WHERE name = 'Mo Member'").get().seen_at
  const old = new Date(Date.now() - 25 * 3600e3).toISOString(), listed = async () => /Active users<\/dt>[\s\S]*?Mo Member,[\s\S]*?<\/dl>/.test((await O.get('/owners')).html)
  try {
    await M.get('/account')
    expect(await listed(), 'someone who opened a page is not active')
    main.prepare("UPDATE users SET seen_at = ? WHERE name = 'Mo Member'").run(old)
    expect(!(await listed()), 'someone who was here 25 hours ago is active')
    expect((await M.get(`${conv}/live`)).status === 200 && (await M.get(`/api/p${conv}`)).status === 200 && seen() === old, 'a page left open counts')
    await M.get(conv)
    expect(seen() > old && await listed(), 'coming back does not count')
  } finally { main.close() }
})
await step('approvals: nothing waiting is said plainly; a waiting job is approved by an owner only', async () => {
  const empty = await O.get('/owners/approvals')
  expect(has(empty, 'Nothing is waiting.'), 'empty state missing')
  const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'))
  const p = main.prepare('SELECT id FROM projects WHERE public_id = ?').get(pid)
  main.prepare("INSERT INTO jobs (project_id, n, user_id, kind, lane, title, spec, estimate_tokens, status, created_at) VALUES (?, 99, 1, 'read', 'claude', 'Read 2,000 papers', '{\"brief\":\"Read each for pay.\"}', 60000000, 'waiting', ?)").run(p.id, new Date().toISOString())
  main.close()
  const w = await O.get('/owners/approvals')
  expect(has(w, 'Read 2,000 papers') && has(w, '60 million'), 'job not listed')
  const id = w.html.match(/\/owners\/approvals\/(\d+)\/approve/)[1]
  await M.get('/account')
  const m = await M.post(`/owners/approvals/${id}/approve`, {})
  expect(m.status === 404, `member approved: ${m.status}`)
  await O.get('/owners/approvals')
  const a = await O.submit(`/owners/approvals/${id}/approve`, {})
  expect(has(a, 'Approved.') && has(a, 'Approved by Olga Owner') && has(a, 'Nothing is waiting.'), 'not approved')
})
await step('a file sent in parts arrives whole; parts out of order, too large, or for someone else are refused', async () => {
  const lib = await O.get(`${proj}/library`)
  expect(has(lib, 'up to 900 KB at once') && has(lib, 'up to 200 MB in all') && !has(lib, 'MB at once'), 'the library does not say the true limits')
  const lines = Array.from({ length: 40 }, (_, k) => `Line ${k + 1}: the harbour ledger for a made-up year, sent in parts.`)
  const pdf = Buffer.concat([tinyPdf(lines), Buffer.from('%' + 'x'.repeat(2_500_000) + '\n')])
  const start = await O.post(`${proj}/uploads`, { name: 'ledger-in-parts.pdf', size: String(pdf.length) })
  const { id } = JSON.parse(start.html)
  expect(start.status === 200 && /^[\w-]{22}$/.test(id), `begin: ${start.status} ${start.html}`)
  const part = (b, off, data, token = b.csrf) => fetch(`${ORIGIN}${proj}/uploads/${id}/part?offset=${off}`, { method: 'POST', body: data,
    headers: { 'Content-Type': 'application/octet-stream', 'X-CSRF-Token': token, Origin: ORIGIN, Cookie: b.cookie() } })
  const P = 700 * 1024
  let r = await part(O, P, pdf.subarray(P, 2 * P))
  expect(r.status === 409 && (await r.json()).received === 0, `out of order: ${r.status}`)
  r = await part(O, 0, Buffer.alloc(1024 * 1024))
  expect(r.status === 413, `too large: ${r.status}`)
  r = await part(M, 0, pdf.subarray(0, P))
  expect(r.status === 404, `someone else's upload: ${r.status}`)
  r = await part(O, 0, pdf.subarray(0, P), 'x'.repeat(43))
  expect(r.status === 403, `without the form token: ${r.status}`)
  const early = await O.post(`${proj}/uploads/done`, { ids: id }, { Accept: 'application/json' })
  expect(early.status === 409, `taken in before it was whole: ${early.status}`)
  for (let off = 0; off < pdf.length; off += P) { r = await part(O, off, pdf.subarray(off, off + P)); expect(r.ok, `part at ${off}: ${r.status}`) }
  expect((await M.post(`${proj}/uploads/done`, { ids: id }, { Accept: 'application/json' })).status === 404, 'another member took the upload in')
  const big = await O.post(`${proj}/uploads`, { name: 'huge.pdf', size: String(201 * 1048576) })
  expect(big.status === 413 && /larger than 200 MB/.test(big.html), `over the total: ${big.status}`)
  const fin = await O.post(`${proj}/uploads/done`, { ids: id }, { Accept: 'application/json' })
  expect(fin.status === 200 && JSON.parse(fin.html).url === `${proj}/library`, `done: ${fin.status} ${fin.html.slice(0, 200)}`)
  const after = await O.get(`${proj}/library`)
  const doc = after.html.match(/href="[^"]+\/library\/(\d+)">ledger-in-parts<\/a>/)
  expect(doc, 'the file is not in the library')
  const file = await fetch(`${ORIGIN}${proj}/library/${doc[1]}/file`, { headers: { Cookie: O.cookie() } })
  expect(Buffer.from(await file.arrayBuffer()).equals(pdf), 'the file that arrived differs from the one sent')
  expect(!fs.existsSync(path.join(DATA, 'projects', pid, 'uploads', `${id}.part`)), 'the parts were left behind')
})
await step('the owner downloads the project database: one consistent SQLite file', async () => {
  const r = await O.get(`${proj}/settings/download`)
  expect(r.status === 200 && r.html.startsWith('SQLite format 3') && /attachment; filename="harbour-wages-/.test(r.headers.get('content-disposition')), `status ${r.status}`)
  const leftovers = fs.readdirSync(os.tmpdir()).filter(f => f.startsWith(`casbs-project-${pid}`))
  expect(!leftovers.length, 'the copy was not removed')
})
await step('owner pages list the project with its model', async () => {
  const r = await O.get('/owners/projects')
  expect(has(r, 'Harbour wages') && /<option value="claude-fable-5-2" selected>/.test(r.html), 'project not listed')
})
await step('Docs: an owner sees the list newest first and a document; the old address moves; nobody else sees it', async () => {
  const p = await O.get('/owners/docs')
  const order = ['href="/owners/docs/addresses"', 'href="/owners/docs/v3"', 'href="/owners/docs/v2"', 'href="/owners/docs/v1"'].map(x => p.html.indexOf(x))
  expect(p.status === 200 && order.every((x, i) => x > 0 && (!i || x > order[i - 1])) && !has(p, 'Part 1: Researcher') && has(p, 'href="/owners/docs/researcher"'), `docs page ${p.status} ${order}`)
  const d = await O.get('/owners/docs/v2')
  expect(d.status === 200 && has(d, 'Build plan') && has(d, '<h2') && !has(d, '<script>'), `v2 ${d.status}`)
  const old = await O.get('/owners/plan/v2')
  expect(old.status === 301 && old.location === '/owners/docs/v2', `old address ${old.status} ${old.location}`)
  const none = await O.get('/owners/docs/nope'), up = await O.get('/owners/docs/..%2F..%2FREADME')
  expect(none.status === 404 && up.status === 404, 'unknown documents answer 404')
  for (const u of ['/owners/docs', '/owners/docs/v3', '/owners/plan']) { const r = await M.get(u); expect(r.status === 404, `${u} answered ${r.status} to a member`) }
})
await step('addresses: words the site uses are refused, old addresses move, nobody learns of a project they are not in', async () => {
  for (const h of ['owners', 'takt', 'signin', 'og.png', 'olga', 'x', 'Bad Name']) {
    const D = browser(`h-${h}`); await D.get('/signup')
    const r = await D.post('/signup', { name: 'Hal Handle', email: `hal.${Math.random().toString(36).slice(2, 8)}@example.org`, password: 'long enough password', handle: h })
    expect(r.status === 422 && /id="f-handle-error"/.test(r.html), `handle ${h} answered ${r.status}`)
  }
  const old = await O.get(`/p/${pid}/settings`)
  expect(old.status === 301 && old.location === `${proj}/settings`, `old project address: ${old.status} ${old.location}`)
  const oldDoc = await O.get(`/p/${pid}/docs/1?page=1`)
  expect(oldDoc.status === 301 && oldDoc.location === `${proj}/library/1?page=1`, `old reader address: ${oldDoc.location}`)
  const oldOwner = await O.get('/owner/approvals')
  expect(oldOwner.status === 301 && oldOwner.location === '/owners/approvals', 'old owner address')
  for (const [x, u] of [[M, '/owner'], [N, `/p/${pid}`], [N, `/p/${pid}/settings`]]) { const r = await x.get(u); expect(r.status === 404, `${u}: ${r.status}`) }
  // to an outsider, a person whose projects they are not in and a project they are not in look like nothing at all
  const a = await N.get('/olga'), b = await N.get('/nobody-at-all'), c = await N.get(proj), d = await N.get('/olga/no-such-project')
  expect([a, b, c, d].every(r => r.status === 404) && a.html === b.html && c.html === d.html, 'an outsider can tell the person or the project exists')
  const seen = await M.get('/olga')
  expect(seen.status === 200 && has(seen, 'Harbour wages') && !has(seen, 'id="new-h"'), 'a member does not see the shared project on the owner\'s page')
  // a new project address: the old one moves for members, stays 404 for others
  await O.get(`${proj}/settings`)
  const taken = await O.post(`${proj}/rename`, { name: 'Harbour wages', slug: 'Not A Slug' })
  expect(taken.status === 422, 'a bad project address was accepted')
  const r = await O.submit(`${proj}/rename`, { name: 'Harbour wages', slug: 'harbour-pay' })
  expect(r.at === '/olga/harbour-pay/settings' && has(r, 'Saved.'), `ended at ${r.at}`)
  const moved = await M.get(`${proj}/library?q=dock`)
  expect(moved.status === 301 && moved.location === '/olga/harbour-pay/library?q=dock', `old slug: ${moved.status} ${moved.location}`)
  expect((await N.get(proj)).status === 404, 'old slug redirects an outsider')
  // a new handle: the old one moves for those who may see it and stays reserved for its owner
  await O.get('/account')
  const h = await O.submit('/account/profile', { name: 'Olga Owner', handle: 'olga-o' })
  expect(has(h, 'Profile saved.'), 'handle not saved')
  moveProject('/olga-o/harbour-pay')
  const m1 = await M.get('/olga'), m2 = await M.get('/olga/harbour-wages/settings'), n1 = await N.get('/olga')
  expect(m1.status === 301 && m1.location === '/olga-o' && m2.status === 301 && m2.location === `${proj}/settings` && n1.status === 404, `old handle: ${m1.location} ${m2.location} ${n1.status}`)
  const E = browser('e'); await E.get('/signup')
  const grab = await E.post('/signup', { name: 'Olga Other', email: 'other.olga@example.org', password: 'long enough password', handle: 'olga' })
  expect(grab.status === 422, 'someone else took a former handle')
  const mine = await O.get('/olga')
  expect(mine.status === 301 && mine.location === '/olga-o', 'owner is not sent to the new handle')
})
await step('the sidebar: every project listed, no switcher; the open one with its archive pages under it, each opening in the pane; account and the look in the menu behind the name; no small labels, no edge bars', async () => {
  const r = await O.get(proj + '/library')
  const rail = r.html.match(/<aside class="rail[\s\S]*?<\/aside>/)[0]
  expect(!rail.includes('class="menu switch"') && rail.includes(`<a class="p open" href="${proj}"`), 'a switcher, or the open project is not marked')
  const parts = [...rail.match(/<div class="archives"[\s\S]*?<\/div>/)[0].matchAll(/href="([^"]+)"/g)].map(m => m[1])
  expect(parts.join() === ['?open=info', '/library', '/sources', '/outputs', '/decisions', '/settings'].map(x => proj + x).join() && rail.includes(`<a class="a" href="${proj}?open=info" data-panel data-overview aria-controls="overview">Overview</a>`) && rail.includes(`data-pane="${proj}/library?pane=1" aria-current="page" href="${proj}/library">Library</a>`), `not this project's archives: ${parts}`)
  // an archive page asked for as the pane is only the pane
  const pane = await O.get(`${proj}/outputs?pane=1`)
  expect(pane.status === 200 && /<div class="desk"><aside class="side archive"/.test(pane.html) && !pane.html.includes('class="rail') && has(pane, `href="${proj}/outputs">Open as a page</a>`), 'the pane of an archive page')
  const you = rail.slice(rail.indexOf('class="menu you"'))
  expect(['href="/account"', 'href="/account#look"', 'action="/signout"'].every(x => you.includes(x) && rail.split(x).length === 2), 'something of the person is outside their menu')
  expect(!/<h\d/.test(rail), 'a heading label is back in the sidebar')
  const css = fs.readFileSync(new URL('../../public/site.css', import.meta.url), 'utf8')
  expect(!/inset -?[1-9]px 0 0|border-left: [2-9]px solid var\(--accent/.test(css), 'a coloured edge bar is back')
})
await step('the types of project: the one picked is kept and has its icon; a type whose agent is not built has only its page and settings; another word is refused', async () => {
  const f = await M.get('/new')
  expect((f.html.match(/type="radio" name="type"/g) || []).length === 5 && ['Researcher', 'Reviewer', 'Fact Checker', 'Reporter', 'Builder'].every(x => has(f, x)), 'not the five types')
  const nameless = await M.post('/new', { type: 'reporter', name: ' ' })
  expect(nameless.status === 422 && /value="reporter" checked/.test(nameless.html), 'the picked type is lost when the name is missing')
  expect((await M.post('/new', { type: 'spy', name: 'No such type' })).status === 422, 'an unknown type was taken')
  const r = await M.submit('/new', { type: 'factchecker', name: 'Quay chapter' })
  expect(r.at === '/mo-member/quay-chapter' && has(r, 'The Fact Checker agent is not ready yet.') && !has(r, 'name="text"'), `fact checker page: ${r.at}`)
  expect((await M.post(`${r.at}/send`, { text: 'hello' })).status === 404 && (await M.get(`${r.at}/library`)).status === 404, 'a project without an agent has a conversation or a library')
  const s = await M.get(`${r.at}/settings`)
  expect(s.status === 200 && has(s, 'Delete project') && !has(s, 'Which model does each step'), 'settings of a project without an agent')
  const home = await M.get('/mo-member'), side = home.html.match(/<aside class="rail[\s\S]*?<\/aside>/)[0]
  expect((side.match(/class="type-icon"/g) || []).length === (side.match(/<span class="name">[^<]*<span class="visually-hidden">, /g) || []).length && side.includes(', Fact Checker'), 'a project in the sidebar has no icon')
  const sheet = fs.readFileSync(new URL('../../public/site.css', import.meta.url), 'utf8')
  expect(/<a class="all" href="[^"]+"[^>]*>Projects<\/a>/.test(side) && !side.includes('class="under"') && !/\.rail \.(?:under|projects)[^{]*\{[^}]*padding-left/.test(sheet), 'the projects in the sidebar are indented, or Projects is a row again')
  await M.get(`${r.at}/settings`); await M.submit(`${r.at}/delete`, { confirm: 'Quay chapter' })
})
await step('the look: House by default, kept on the account across browsers, in a cookie when signed out; a source opens beside the conversation', async () => {
  const cv = proj + conv.slice(conv.indexOf('/chat/'))
  const first = await M.get(cv)
  expect(has(first, '<html lang="en" data-theme="house">') && has(await M.get('/account'), 'value="house" aria-pressed="true"'), `House is not the default: ${first.status} ${first.html.slice(0, 120)}`)
  const r = await M.submit('/look', { look: 'light' })
  expect(has(r, 'data-theme="light"'), 'the look was not changed')
  const other = browser('member-elsewhere')
  await other.get('/signin'); await other.submit('/signin', { email: 'mo@example.org', password: 'long enough password' })
  expect(has(await other.get(cv), 'data-theme="light"'), 'the look did not follow the person')
  const j = await M.post('/look', { look: 'dark' }, { Accept: 'application/json' })
  expect(j.status === 200 && JSON.parse(j.html).look === 'dark' && has(await M.get(cv), 'data-theme="dark"'), 'the script\'s switch did not save')
  const bad = await M.post('/look', { look: 'purple' })
  expect(bad.status === 400 && has(await M.get(cv), 'data-theme="dark"'), 'an unknown look was taken')
  const anon = browser('anonymous')
  await anon.get('/signin')
  await anon.submit('/look', { look: 'dark' })
  expect(has(await anon.get('/landing/sources'), 'data-theme="dark"') && has(await anon.get('/signin'), 'data-theme="house"'), 'a signed-out look is not kept, or the sign-in page is not in the House look')
  // a quote's page in the pane beside the conversation; something not in the project shows nothing
  const c = await M.get(cv)
  const pane = c.html.match(/class="cite" href="[^"]+" data-pane="([^"]+)"/)
  expect(pane, 'no link to open a quote beside the conversation')
  const open = await M.get(pane[1].replace(/&amp;/g, '&'))
  expect(has(open, 'class="side paper" aria-label="Source"') && has(open, '<mark id="quote">') && has(open, '<section class="chat"'), 'the source did not open beside the conversation')
  const none = await M.get(`${cv}?open=doc:999:1`)
  expect(has(none, 'class="side info"'), 'a document that is not there opened')
  await M.submit('/look', { look: 'house' })
})
await step('the look chooser: a tile per look in the list on the Account page and nowhere else, saved to the account and kept across signing out and in, an unknown look refused, the sky for signed-out pages, /api/me with the looks', async () => {
  const L = await import('../../lib/look.mjs')
  const acc = await M.get('/account')
  const section = acc.html.slice(acc.html.indexOf('id="look"'), acc.html.indexOf('</section>', acc.html.indexOf('id="look"')))
  const tiles = [...section.matchAll(/<button class="look-tile" type="submit" name="look" value="([^"]+)" aria-pressed="(true|false)"/g)]
  expect(tiles.length === L.LOOK_LIST.length && L.LOOK_LIST.every((l, i) => tiles[i][1] === l.key && section.includes(`data-theme="${l.key}"`) && section.includes(`>${l.name}<svg`)),
    `the tiles are not the list: ${tiles.map(t => t[1])}`)
  expect(tiles.filter(t => t[2] === 'true').length === 1 && section.includes('role="group" aria-labelledby="look-h"') && section.includes('<h2 id="look-h">Look</h2>'), 'not one look marked, or the group has no name')
  expect(!/class="muted"|<p\b/.test(section), 'words besides the heading and the names in the chooser')
  for (const page of [acc, await M.get(proj), await M.get('/mo-member')]) expect(!/<form class="look"/.test(page.html) && (page.html.match(/data-look\b/g) || []).length === (page === acc ? 1 : 0), 'the old row of look buttons is still on a page')
  const r = await M.submit('/look', { look: 'dark' })
  expect(has(r, 'data-theme="dark"'), 'choosing a look without the script did not change it')
  await M.submit('/signout', {})
  await M.get('/signin'); await M.submit('/signin', { email: 'mo@example.org', password: 'long enough password' })
  const back = await M.get('/account')
  expect(has(back, '<html lang="en" data-theme="dark">') && has(back, 'value="dark" aria-pressed="true"') && has(back, '<meta name="theme-color" content="#1b1c1e">'), 'the look was not kept across signing out and in')
  const bad = await M.post('/look', { look: 'test' })
  expect(bad.status === 400 && has(await M.get('/account'), 'value="dark" aria-pressed="true"'), 'a look not in the list was taken')
  const me = JSON.parse((await M.get('/api/me')).html)
  expect(me.user.look === 'dark' && JSON.stringify(me.lookList) === JSON.stringify(L.lookOptions()) && me.lookList.every(l => l.key && l.name && /^#[0-9a-f]{6}$/.test(l.themeColor)
    && ['rail', 'main', 'line', 'ink', 'soft', 'accent', 'onAccent'].every(k => /^#[0-9a-f]{6}$/.test(l.colors[k]))) && me.looks.house === 'House', `/api/me has no looks: ${JSON.stringify(me.lookList)}`)
  const anon = browser('sky')
  // signed out, the sign-in page is in the House look whatever look the browser chose, with no sky; the old landing
  // page keeps its sky
  await anon.get('/landing/sources')
  await anon.post('/look', { look: 'light' })
  const out = await anon.get('/signin')
  expect(has(out, 'data-theme="house"') && !has(out, 'data-sky'), 'the sign-in page is not in the House look, or has a sky')
  const old = await anon.get('/landing/sources')
  expect(has(old, 'data-sky') && has(old, 'aria-label="Day. Switch to dusk."'), `the old landing page has no sky: ${old.status} ${(old.html.match(/data-theme="\w+"|aria-label="[^"]*Switch[^"]*"/g) || []).join(' ')}`)
  await M.submit('/look', { look: 'house' })
})
await step('a look is one entry: its tile, its tokens in site.css, and its own icons, with the other looks keeping theirs (a made-up look, only in this check)', async () => {
  // every look's colours for the apps are its tokens in public/site.css (see-through ones as they show over the rail)
  const css = fs.readFileSync(new URL('../../public/site.css', import.meta.url), 'utf8')
  const L = await import('../../lib/look.mjs'), I = await import('../../lib/icons.mjs'), V = await import('../../lib/views/look.mjs')
  const hex = v => '#' + v.map(n => Math.round(n).toString(16).padStart(2, '0')).join('')
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
  for (const l of L.LOOK_LIST) {
    const tok = {}
    for (const m of css.matchAll(new RegExp(`\\[data-theme="${l.key}"\\]\\s*\\{([^}]*)\\}`, 'g'))) for (const t of m[1].matchAll(/--([\w-]+):\s*([^;]+);/g)) tok[t[1]] = t[2].trim()
    const rail = tok.bg === 'transparent' ? tok.body.match(/#[0-9a-f]{6}/)[0] : tok.bg
    const over = v => { const m = v.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/); return m ? hex(rgb(rail).map((c, i) => c + (Number(m[i + 1]) - c) * Number(m[4]))) : v }
    const want = { rail, main: over(tok.pane), line: over(tok.rule), ink: tok.ink, soft: tok.soft, accent: tok.accent, onAccent: tok['on-accent'] }
    const off = Object.keys(want).filter(k => want[k] !== l.colors[k])
    expect(!off.length, `${l.key}: colors ${off.map(k => `${k} is ${l.colors[k]}, site.css says ${want[k]}`).join('; ')}`)
    expect(l.themeColor === rail, `${l.key}: themeColor ${l.themeColor}, the top of the page is ${rail}`)
  }
  // a look with its own icons shows them by CSS: the two lines at the end of its block
  for (const l of L.LOOK_LIST.filter(l => l.icons)) expect(css.includes(`[data-theme="${l.key}"] svg > [data-set="${l.key}"] { display: inline; }`) && css.includes(`[data-theme="${l.key}"] svg:has(> [data-set="${l.key}"]) > .std { display: none; }`), `${l.key} has icons and not the two lines that show them`)
  const plus = '<svg class="i" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>'
  const shared = String(I.ICONS.researcher.draw)
  const circle = '<circle cx="8" cy="8" r="5.5"/>', line = '<path d="M10 18V2"/>'
  L.LOOK_LIST.push({ key: 'test', name: 'Test', themeColor: '#102030', colors: { ...L.LOOK_LIST[0].colors }, icons: { researcher: circle, send: line } })
  try {
    expect(L.isLook('test') && L.lookOptions().some(l => l.key === 'test'), 'the made-up look is not a look')
    const c = String(V.lookChooser({ csrf: 't', look: 'test', labelledBy: 'look-h' }))
    const tile = c.slice(c.indexOf('value="test"')), others = c.slice(0, c.indexOf('value="test"'))
    expect((c.match(/class="look-tile"/g) || []).length === L.LOOK_LIST.length && /value="test" aria-pressed="true" data-theme-color="#102030">/.test(c) && tile.includes('data-theme="test"') && tile.includes('>Test<svg'), 'the made-up look has no tile')
    expect(tile.includes(`<svg class="type-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">${circle}</svg>`), 'the made-up look\'s tile does not show its own icon')
    expect(!others.includes(circle) && ['house', 'light', 'dark'].every(k => others.slice(others.indexOf(`value="${k}"`)).includes(`<svg class="type-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">${shared}</svg>`)), 'another look\'s tile shows the made-up icon, or lost its own')
    const send = String(I.icon('send'))
    expect(send.startsWith('<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><g class="std"><path d="M10 16V4.5') && send.includes(`<g data-set="test">${line}</g>`) && !send.includes('data-set="blueprint"'), `the page does not carry the look's icon beside the shared one: ${send}`)
    expect(!String(I.icon('reporter')).includes('data-set="test"') && String(I.icon('plus', { cls: 'i' })) === plus, 'an icon the made-up look leaves out changed')
  } finally { L.LOOK_LIST.pop() }
  expect(['house', 'light', 'dark'].every(k => String(I.icon('researcher', { cls: 'type-icon', look: k })) === `<svg class="type-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">${shared}</svg>`) && String(I.icon('send')) === '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M10 16V4.5M4.75 9.5 10 4.25l5.25 5.25"/></svg>', 'a look of the three lost its icons')
})
