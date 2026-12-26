// Builder's network switch: the site it opens, the door to its data, News Check as a project's own app, and editors.
import { spawn, spawnSync } from 'node:child_process'
import http from 'node:http'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ROOT, DATA, ORIGIN, fake, env, setClock, server, startServer, addTo, step, has, expect } from './world.mjs'
import { O, M, N, proj, lastCall } from './researcher.mjs'
import { waitFor } from './collecting.mjs'
import { mainDb } from './reporter-steps.mjs'
import { bpid } from './builder.mjs'
import { zip } from '../../lib/research/xlsx.mjs'
import { unzip } from '../../lib/research/ingest.mjs'

// ---- Builder's network switch (lib/builder/network.mjs) and the way in to a project's own server (forward.mjs);
// then News Check as a Builder project's own code (apps/newscheck): its website, the Chrome extension's contract with
// its key, the editor role, the morning briefs. With the stand-in, a project's server is a process of this machine on
// the project's site socket, reached through the same forward; the door is the real one.
let kproj = '', kpid = '', kkey = '', eproj = '', epid = ''
const kdb = () => new DatabaseSync(path.join(DATA, 'projects', kpid, 'project.db'), { readOnly: true })
const kapi = (method, sub, body, headers = {}) => fetch(`${ORIGIN}/site/${kpid}${sub}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
const kapiKeyed = (method, sub, body) => kapi(method, sub, body, { 'x-calm-key': kkey })
const pollClaim = async uid => { let j; for (let i = 0; i < 100; i++) { j = await (await kapiKeyed('GET', `/check/${uid}`)).json(); if (j.status !== 'checking') break; await new Promise(x => setTimeout(x, 100)) } return j }
const pidOf = slug => { const main = mainDb(); const r = main.prepare('SELECT public_id FROM projects WHERE slug = ?').get(slug).public_id; main.close(); return r }
const installApp = (where, app) => spawnSync(process.execPath, ['--no-warnings', 'server.mjs', 'install-app', where, app], { cwd: ROOT, env, encoding: 'utf8' })
const siteGet = (sub, init = {}) => fetch(`${ORIGIN}/site/${sub}`, { redirect: 'manual', ...init })
await step('Network switch: off by default, shown to owners of the site only, and nothing answers under /site/ while it is off', async () => {
  const r = await O.submit('/new', { type: 'builder', name: 'Echo desk' })
  eproj = r.at; epid = pidOf('echo-desk')
  const s = await O.get(`${eproj}/settings`)
  expect(has(s, 'Internet access') && !has(s, '>Website<') && has(s, 'Off. When on') && has(s, `${eproj}/settings/network`) && has(s, 'Turn on'), 'the owner of the site has no switch')
  { const main = mainDb(); const n = main.prepare('SELECT count(*) AS n FROM box_network').get().n; main.close(); expect(n === 0, 'a project has the network on by default') }
  expect((await siteGet(`${epid}/`)).status === 404 && (await O.get(`/site/${epid}/`)).status === 404, 'a site answers with the switch off')
  // the agent has no way to it: none of its tools is about the network
  const builder = await import('../../lib/builder/agent.mjs')
  const names = builder.AGENT.toolsFor({ step_analysis: 'claude', step_artifacts: 'claude' }).map(t => t.name)
  expect(names.length && !names.some(n => /network|site|internet/i.test(n)), `the agent has a tool for it: ${names.join(', ')}`)
})
await step('Network switch: a project member (not an owner of the site) cannot turn it on, by any address; the admin command refuses other projects', async () => {
  await addTo(O, eproj, M, 'mo@example.org')
  await M.get('/mo-member')
  expect((await M.post(`${eproj}/settings/network`, { on: '1' })).status === 404, 'a member turned it on')
  expect((await O.post(`${eproj}/settings/network`, { on: '1' }, { Origin: 'https://evil.example' })).status === 403, 'a form from another site turned it on')
  { const main = mainDb(); const n = main.prepare('SELECT count(*) AS n FROM box_network').get().n; main.close(); expect(n === 0, 'it is on') }
  const bad = installApp(proj.slice(1), 'echo')
  expect(bad.status === 1 && /not a Builder project/.test(bad.stderr), `the command installed into a Researcher project: ${bad.stderr}`)
  const none = installApp(eproj.slice(1), 'nosuchapp')
  expect(none.status === 1 && /no app nosuchapp/.test(none.stderr), 'the command took an app that does not exist')
})
await step('Network switch: an owner of the site turns it on; the site answers a plain error while nothing runs; off again closes it', async () => {
  const on = await O.submit(`${eproj}/settings/network`, { on: '1' })
  expect(has(on, 'On since') && has(on, 'turned on by Olga') && has(on, '>Website</h2>') && !has(on, 'Internet access') && has(on, `${ORIGIN}/site/echo-desk/`) && has(on, 'Turn off'), 'the settings do not show it on')
  expect(JSON.parse((await O.get(`/api/p${eproj}`)).html).website === '/site/echo-desk', 'the apps are not told of the website')
  expect((await siteGet('echo-desk/')).status === 502, 'its address with a name does not lead to it')
  const down = await siteGet(`${epid}/`)
  expect(down.status === 502 && (await down.text()).includes('This site is not running right now.'), `with nothing running: ${down.status}`)
  const off = await O.submit(`${eproj}/settings/network`, { on: '0' })
  expect(has(off, 'Off. When on') && (await siteGet(`${epid}/`)).status === 404 && (await siteGet('echo-desk/')).status === 404, 'it is not off')
})
await step('Forward: no cookie, no secret, the member only on our own forms, no script, no cookie back, no address elsewhere, limits', async () => {
  const out = installApp(eproj.slice(1), 'echo')
  expect(out.status === 0 && out.stdout.includes('/site/echo-desk/'), `install-app: ${out.stderr}`)
  let r
  for (let i = 0; i < 100; i++) { r = await siteGet(`${epid}/hello?x=1`); if (r.status === 200) break; await new Promise(x => setTimeout(x, 100)) }
  expect(r.status === 200, `the app did not start: ${r.status}`)
  const seen = await r.json()
  expect(seen.url === '/hello?x=1' && seen.headers['x-workshop-base'] === `/site/${epid}` && !seen.headers['x-workshop-user'], `a visitor: ${JSON.stringify(seen.headers)}`)
  // a signed-in owner of the project: the cookie stays here, the member's id and role go in
  const named = await (await siteGet('echo-desk/hello?x=1')).json()
  expect(named.url === '/hello?x=1' && named.headers['x-workshop-base'] === '/site/echo-desk' && named.headers['x-workshop-address'] === `${ORIGIN}/site/echo-desk`, `by its name: ${JSON.stringify(named.headers)}`)
  const own = JSON.parse((await O.get(`/site/${epid}/me`)).html)
  expect(!own.headers.cookie && own.headers['x-workshop-role'] === 'owner' && decodeURIComponent(own.headers['x-workshop-name']).startsWith('Olga'), `signed in: ${JSON.stringify(own.headers)}`)
  expect(!Object.keys(own.headers).some(k => /forwarded|x-real-ip|csrf/.test(k)), 'the visitor\'s address or a form token went in')
  const ownPost = JSON.parse((await O.post(`/site/${epid}/form`, { a: '1' })).html)
  expect(ownPost.headers['x-workshop-role'] === 'owner' && ownPost.body.includes('a=1'), 'a form from our own page lost the member')
  const evil = JSON.parse((await O.post(`/site/${epid}/form`, { a: '1' }, { Origin: 'https://evil.example' })).html)
  expect(!evil.headers['x-workshop-user'] && !evil.headers['x-workshop-role'], 'a form from another site went in as the member')
  const nia = JSON.parse((await N.get(`/site/${epid}/me`)).html)
  expect(!nia.headers['x-workshop-user'], 'someone outside the project went in as a member')
  const sneaky = await (await siteGet(`${epid}/me`, { headers: { 'x-workshop-user': '1', 'x-workshop-role': 'owner', cookie: 'a=b', 'x-forwarded-for': '1.2.3.4' } })).json()
  expect(!sneaky.headers['x-workshop-user'] && !sneaky.headers['x-workshop-role'] && !sneaky.headers.cookie && !sneaky.headers['x-forwarded-for'], `forged headers went in: ${JSON.stringify(sneaky.headers)}`)
  const js = await siteGet(`${epid}/js`)
  expect(js.headers.get('content-type').startsWith('text/plain') && !js.headers.get('set-cookie') && !js.headers.get('x-secret') && /script-src 'none'/.test(js.headers.get('content-security-policy')), 'a script, a cookie or another header came out')
  const away = await siteGet(`${epid}/away`), home = await siteGet(`${epid}/home`)
  expect(away.status === 303 && !away.headers.get('location') && home.headers.get('location') === `/site/${epid}/there`, 'an address elsewhere came out, or the site\'s own did not')
  const big = await siteGet(`${epid}/big`).then(x => x.arrayBuffer()).then(b => b.byteLength, () => -1)
  expect(big < 9 * 1024 ** 2, `9 MB came out: ${big}`)
  const huge = await siteGet(`${epid}/up`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x'.repeat(1024 ** 2 + 10) })
  expect(huge.status === 413, `more than 1 MB went in: ${huge.status}`)
  expect((await siteGet('nosuchproject/')).status === 404 && (await siteGet(`${bpid}/`)).status === 404, 'a project without the switch answers')
})
await step('News Check: installed into a Builder project by the admin command; signed out, its website shows the landing page and nothing else; the switch shows in the settings', async () => {
  const r = await O.submit('/new', { type: 'builder', name: 'Rumour desk' })
  kproj = r.at; kpid = pidOf('rumour-desk')
  const out = installApp(kproj.slice(1), 'newscheck')
  expect(out.status === 0 && !out.stdout.includes('owner@example.org'), `install-app: ${out.stderr}`)
  let page
  for (let i = 0; i < 100; i++) { page = await siteGet(`${kpid}/`); if (page.status === 200) break; await new Promise(x => setTimeout(x, 100)) }
  const html = await page.text()
  expect(page.status === 200 && html.includes('<h1>Rumour desk</h1>') && html.includes('What it does') && html.includes(`href="/signin?next=${encodeURIComponent(`/site/${kpid}/claims`)}"`) && !html.includes('/download'), `signed out: ${page.status} ${html.slice(0, 300)}`)
  expect(/script-src 'none'/.test(page.headers.get('content-security-policy')) && !html.includes('<script'), 'a script on the site')
  const css = await siteGet(`${kpid}/style.css`)
  expect(css.status === 200 && (await css.text()).includes('.r-contradicted'), 'no stylesheet')
  for (const [f, type] of [['og.png', 'image/png'], ['icon.png', 'image/png'], ['inter.woff2', 'font/woff2']]) { const x = await siteGet(`${kpid}/${f}`); expect(x.status === 200 && x.headers.get('content-type') === type, `${f}: ${x.status}`) }
  for (const sub of ['claims', 'stories', 'briefs', 'extension', 'download']) { const x = await siteGet(`${kpid}/${sub}`); expect(x.status === 403 && (await x.text()).includes('<h1>Sign in</h1>'), `a visitor at ${sub}: ${x.status}`) }
  expect((await N.get(`/site/${kpid}/claims`)).status === 403, 'someone outside the project reads the stories')
  expect(has(await O.get(`/site/${kpid}/claims`), 'Nothing checked yet.'), 'the owner does not see the stories')
  const rail = (await O.get(kproj)).html
  expect(rail.includes(`href="/site/rumour-desk" target="_blank" rel="noopener">Website</a>`), 'no Website link in the sidebar')
  const s = await O.get(`${kproj}/settings`)
  expect(has(s, 'On since') && has(s, '/site/rumour-desk/'), 'the settings do not show the site')
  const db = kdb(), t = db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'app_%' AND type = 'table'").all().map(x => x.name); db.close()
  for (const n of ['app_claims', 'app_reviews', 'app_rating_changes', 'app_briefs', 'app_keys', 'app_daily', 'app_trend']) expect(t.includes(n), `no table ${n} in the project's own file`)
})
await step('The door: the project\'s own app_ tables only; nothing else of the project, no PRAGMA, no other file', async () => {
  const sock = path.join(env.CASBS_AGENTS_BOXES_DIR, kpid, 'door.sock')
  const ask = body => new Promise((resolve, reject) => {
    const data = JSON.stringify(body)
    const req = http.request({ socketPath: sock, path: '/db', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, res => { let t = ''; res.on('data', c => t += c); res.on('end', () => resolve({ status: res.statusCode, ...JSON.parse(t) })) })
    req.on('error', reject); req.end(data)
  })
  expect((await ask({ sql: 'SELECT count(*) AS n FROM app_claims' })).status === 200, 'its own table was refused')
  for (const sql of ['SELECT * FROM messages', 'SELECT * FROM conversations', 'PRAGMA table_info(app_claims)', `ATTACH DATABASE '${path.join(DATA, 'casbs-agents.db')}' AS m`, 'CREATE TABLE notmine (x)', 'DROP TABLE messages', 'CREATE TEMP TABLE app_t (x)', 'CREATE TRIGGER app_tr AFTER INSERT ON app_claims BEGIN DELETE FROM messages; END', 'CREATE VIEW app_v AS SELECT * FROM messages', "UPDATE sqlite_master SET sql = 'x'"]) {
    const r = await ask({ sql })
    expect(r.status === 400, `the door ran: ${sql}`)
  }
  // an answer is held to a size, not to a number of rows: an app does not break the day its table passes 5,000
  await ask({ sql: 'CREATE TABLE app_many (x)' }); await ask({ sql: 'INSERT INTO app_many VALUES (1)' })
  await ask({ batch: Array.from({ length: 13 }, () => ({ sql: 'INSERT INTO app_many SELECT x FROM app_many' })) })
  const many = await ask({ sql: 'SELECT x FROM app_many' }), huge = await ask({ sql: "SELECT printf('%.*c', 10000000, 'x') AS t FROM app_many" })
  expect(many.status === 200 && many.results[0].rows.length === 8192, `a table of 8,192 rows: ${many.status} ${JSON.stringify(many).slice(0, 200)}`)
  expect(huge.status === 400 && huge.error.includes('LIMIT'), `an answer of 80 GB: ${huge.status}`)
  await ask({ sql: 'DROP TABLE app_many' })
  const claude = await new Promise((resolve, reject) => {
    const data = JSON.stringify({ user: 999999, check: true })
    const req = http.request({ socketPath: sock, path: '/claude', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': data.length } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)) })
    req.on('error', reject); req.end(data)
  })
  expect(claude === 403, `Claude for someone outside the project: ${claude}`)
})
await step('Room for computers: sites that always run take no place from people at work, and never wait for one', async () => {
  const { noPlace, netName, boxName } = await import('../../lib/builder/box.mjs')
  const c = (id, state = 'running') => ({ id, state })
  const sites = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(p => c(netName(p)))
  expect(noPlace(sites, false) === null && noPlace(sites, true) === null, 'seven sites leave no room for one computer')
  const work = [c(boxName('h')), c(boxName('i'))]
  expect(noPlace([...sites, c(boxName('h')), c(boxName('i'), 'stopped')], false) === null, 'a second person at work was refused')
  expect(/already running/.test(noPlace([...sites, ...work], false)) && noPlace([...sites, ...work], true) === null, 'a third person at work, or a site beside two')
})
await step('Room for computers: a third person gets the place of the computer unused the longest, never of one at work, a site or one of Ola\'s', async () => {
  const { resting, netName, boxName, LIMITS } = await import('../../lib/builder/box.mjs')
  const at = Date.now(), ago = s => at - s * 1000, [h, i, j] = ['h', 'i', 'j'].map(boxName)
  const all = [{ id: 'ola-studio', state: 'running' }, { id: netName('a'), state: 'running' }, { id: h, state: 'running' }, { id: i, state: 'running' }, { id: j, state: 'stopped' }]
  const pick = (used, busy = []) => resting(all, new Map(Object.entries(used)), n => busy.includes(n), at)
  expect(pick({ [h]: ago(60), [i]: ago(300) }) === i, 'not the one unused the longest')
  expect(pick({ [h]: ago(60), [i]: ago(300) }, [i]) === h && pick({ [h]: ago(60), [i]: ago(300) }, [h, i]) === null, 'one at work would be put to sleep')
  expect(pick({ [h]: ago(LIMITS.restSeconds - 1), [i]: ago(1) }) === null, 'one used a moment ago would be put to sleep')
  expect(pick({ [h]: ago(60) }) === i, 'one not used since the server started keeps its place')
})
await step('News Check: the extension key is made by the project owner, shown once, kept only as a hash; the address answers only with it', async () => {
  const before = await O.get(`/site/${kpid}/extension`)
  expect(has(before, 'The Chrome extension') && has(before, `${ORIGIN}/site/${kpid}`) && has(before, 'Make a key'), 'no extension page')
  expect((await siteGet(`${kpid}/extension`)).status === 403, 'a visitor sees the extension page')
  const made = await O.post(`/site/${kpid}/extension/key`, {})
  kkey = made.html.match(/<code class="key">(nc_[\w-]+)<\/code>/)?.[1] || ''
  expect(made.status === 200 && kkey.length > 20, 'the key was not shown')
  const again = await O.get(`/site/${kpid}/extension`)
  expect(!has(again, kkey) && has(again, `ends in ${kkey.slice(-4)}`), 'the key is shown twice')
  const db = kdb(), row = db.prepare('SELECT * FROM app_keys').get(); db.close()
  expect(row && !Object.values(row).some(v => String(v).includes(kkey.slice(3, -4))), 'the key itself is stored')
  expect((await kapi('POST', '/check', { claim: 'x' })).status === 401, 'no key was taken')
  expect((await kapi('POST', '/check', { claim: 'x' }, { 'x-calm-key': 'nc_wrong' })).status === 401, 'a wrong key was taken')
  const signedIn = await fetch(`${ORIGIN}/site/${kpid}/check`, { method: 'POST', headers: { 'content-type': 'application/json', Cookie: O.cookie(), Origin: ORIGIN }, body: '{"claim":"x"}' })
  expect(signedIn.status === 401, 'a sign-in stood in for the key')
  const other = await fetch(`${ORIGIN}/site/${epid}/check`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-calm-key': kkey }, body: '{"claim":"x"}' })
  expect(!(await other.text()).includes('"status"'), 'the key opened another project')
  const pre = await fetch(`${ORIGIN}/site/${kpid}/check`, { method: 'OPTIONS' })
  expect(pre.status === 204 && pre.headers.get('access-control-allow-origin') === '*' && /x-calm-key/.test(pre.headers.get('access-control-allow-headers')), 'no CORS answer')
  const health = await (await fetch(`${ORIGIN}/site/${kpid}/health`)).json()
  expect(health.ok === true, 'no health answer')
  expect((await M.post(`/site/${kpid}/extension/key`, {})).status === 404, 'someone not the owner made a key')
})
await step('News Check: the extension\'s contract: check on the web, the finished claim, repeats without a model, a reader\'s feedback; metered to the key\'s maker', async () => {
  const before = fake.calls.length
  const r1 = await kapiKeyed('POST', '/check', { claim: 'The moon rises over the harbour at noon', post: { url: 'https://social.example.org/p/2', author: 'someone', text: 'The moon rises over the harbour at noon!', quoted: '', time: '2026-12-01T10:00:00Z' } })
  const j1 = await r1.json()
  expect(r1.status === 200 && j1.status === 'checking' && /^[\w-]{36}$/.test(j1.id) && Object.keys(j1).length === 2, `first answer: ${JSON.stringify(j1)}`)
  const fin = await pollClaim(j1.id)
  expect(fin.status === 'done' && fin.verdict === 'contradicted' && fin.sources.length === 1 && fin.sources[0].url.startsWith('https://news.example.org/') && fin.checked_at && fin.claim === 'The moon rises over the harbour at noon', `finished: ${JSON.stringify(fin)}`)
  expect(!/\bfalse\b|\bfake\b/i.test(fin.summary), `the summary: ${fin.summary}`)
  const check = fake.calls.slice(before).map(c => c.body).find(b => /^You check one factual claim/.test(b.system[1].text))
  expect(check && check.model === 'claude-sonnet-5-6' && check.tools.some(t => t.type === 'web_search_20250305') && check.tools.some(t => t.type === 'web_fetch_20250910'), 'the check did not search the web')
  const n = fake.calls.length
  const rep = await (await kapiKeyed('POST', '/check', { claim: 'The moon rises over the harbour at noon.' })).json()
  expect(rep.id === j1.id && rep.status === 'done' && fake.calls.length === n, 'an exact repeat was checked again')
  const same = await (await kapiKeyed('POST', '/check', { claim: 'The moon really rises over the harbour at noon' })).json()
  expect(same.id === j1.id && fake.calls.length === n + 1, 'a repeat in other words was checked again')
  expect((await kapiKeyed('POST', '/check', { claim: '' })).status === 400 && (await kapiKeyed('POST', '/check', { claim: 'x'.repeat(1001) })).status === 400, 'a bad claim was taken')
  expect((await kapiKeyed('GET', '/check/no-such-id')).status === 404, 'an unknown id')
  const fb = await kapiKeyed('POST', '/feedback', { id: j1.id, note: 'The almanac says it rises at noon in June.' })
  expect(fb.status === 200 && (await fb.json()).ok === true, 'feedback was refused')
  const stats = await (await kapiKeyed('GET', '/stats')).json()
  expect(stats.claims.contradicted === 1, `stats: ${JSON.stringify(stats)}`)
  const main = mainDb()
  const use = main.prepare('SELECT u.step, u.model, u.user_id, x.email FROM usage u JOIN users x ON x.id = u.user_id WHERE u.project_id = (SELECT id FROM projects WHERE public_id = ?)').all(kpid); main.close()
  expect(use.length && use.every(u => u.email === 'owner@example.org' && u.step === 'sources') && use.some(u => u.model === 'claude-sonnet-5-6'), `the checks were not metered to the key's maker: ${JSON.stringify(use)}`)
  const db = kdb(), id = db.prepare('SELECT id FROM app_claims WHERE uid = ?').get(j1.id).id; db.close()
  const story = (await M.get(`/site/${kpid}/claims/${id}`)).status === 403 && (await O.get(`/site/${kpid}/stories/${j1.id}`)).html
  expect(story.includes('A reader, through the extension') && story.includes('The almanac says it rises at noon in June.') && story.includes('From the Chrome extension') && story.includes(`/site/${kpid}/claims/${id}/reviews`), 'the story, by the address it had at ola.cx')
})
await step('Editor role: a member is made an editor by the project owner; an editor adds stories and reviews, a member and a visitor cannot; only the owner rates', async () => {
  const uid = (() => { const main = mainDb(); const r = main.prepare("SELECT id FROM users WHERE handle = 'mo-member'").get().id; main.close(); return r })()
  const joined = await addTo(O, kproj, M, 'mo@example.org')
  expect(joined.at.startsWith(kproj) && joined.status === 200 && has(joined, 'href="/site/rumour-desk"'), `a new member did not land in the project, with its Website beside it: ${joined.at} ${joined.status}`)
  const s = await O.get(`${kproj}/settings`)
  expect(has(s, 'Make an editor') && has(s, 'only editors and the owner add to what it keeps'), 'no way to make an editor')
  // a member: reads, but adds nothing
  const mine = await M.get(`/site/${kpid}/claims`)
  expect(mine.status === 200 && !has(mine, 'Add a story') && has(mine, 'Mo Member'), 'a member is offered to add a story')
  expect((await M.post(`/site/${kpid}/claims`, { claim: 'Members cannot add this' })).status === 404, 'a member added a story')
  expect((await M.post(`${kproj}/members/role`, { user: String(uid), role: 'editor' })).status === 404, 'a member made themselves an editor')
  const made = await O.submit(`${kproj}/members/role`, { user: String(uid), role: 'editor' })
  expect(has(made, 'Mo Member is now an editor.') && has(made, '<span class="muted">Editor</span>') && has(made, 'Make a member'), 'not an editor')
  expect((await O.post(`${kproj}/members/role`, { user: String(uid), role: 'owner' })).status === 404, 'someone was made an owner')
  // the editor
  const page = await M.get(`/site/${kpid}/claims`)
  expect(has(page, 'Add a story'), 'the editor is not offered to add a story')
  const empty = await M.post(`/site/${kpid}/claims`, { claim: '  ' })
  expect(empty.status === 400 && has(empty, 'Write the claim.'), 'an empty claim was taken')
  const added = await M.submit(`/site/${kpid}/claims`, { claim: 'The quay clock runs five minutes fast', url: 'https://social.example.org/post/1' })
  expect(/\/site\/[\w-]+\/claims\/\d+\?m=checking$/.test(added.at), `ended at ${added.at}`)
  const done = await waitFor(M, added.at.replace(/\?.*/, ''), /r-supported">Supported<\/span><\/p>/)
  expect(has(done, 'Added by Mo Member') && !has(done, 'Change the rating'), 'the story the editor added')
  const at = done.at || added.at.replace(/\?.*/, '')
  const rv = await M.submit(`${at}/reviews`, { note: 'A clock maker confirms it.', link: 'https://clocks.example.org/quay', verdict: 'supported' })
  expect(has(rv, 'A clock maker confirms it.') && has(rv, 'thinks: <span class="r r-supported">Supported') && has(rv, 'Review added.'), 'the editor could not add a review')
  expect((await M.post(`${at}/rating`, { verdict: 'contradicted', reason: 'no' })).status === 404 && (await M.post(`/site/${kpid}/briefs/daily`, { on: '1' })).status === 404, 'an editor rated or turned on the morning briefs')
  expect((await M.post(`${at}/reviews`, { note: 'from elsewhere' }, { Origin: 'https://evil.example' })).status === 404, 'a form from another site went in as the editor')
  // a visitor and someone signed in outside the project
  expect((await siteGet(`${kpid}/claims`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'claim=x' })).status === 404, 'a visitor added a story')
  expect((await N.post(`${at}/reviews`, { note: 'x' })).status === 404, 'an outsider added a review')
  // the owner's rating stands over the AI's, on the page and in the extension's answer
  const db = kdb(), c = db.prepare("SELECT id, uid FROM app_claims WHERE claim = 'The moon rises over the harbour at noon'").get(); db.close()
  const cat = `/site/${kpid}/claims/${c.id}`
  expect((await O.post(`${cat}/rating`, { verdict: 'supported', reason: '' })).status === 400, 'a rating without a reason was taken')
  const r = await O.submit(`${cat}/rating`, { verdict: 'supported', reason: 'The harbour almanac lists moonrise at noon on 1 December.' })
  expect(has(r, 'class="r r-supported">Supported') && has(r, 'The AI said') && has(r, 'Contradicted') && has(r, 'The rating is set.') && has(r, 'Changes of the rating'), 'the page after the rating')
  const j = await pollClaim(c.uid)
  expect(j.verdict === 'supported' && j.summary === 'The harbour almanac lists moonrise at noon on 1 December.', `the extension still gets the AI's rating: ${JSON.stringify(j)}`)
  const back = await O.submit(`${kproj}/members/role`, { user: String(uid), role: 'member' })
  expect(has(back, 'Mo Member is now a member.') && !has(await M.get(`/site/${kpid}/claims`), 'Add a story'), 'back to member')
})
await step('News Check: the morning briefs run once a day; a claim about a briefed story is answered from the brief; an editor asks for a brief', async () => {
  const b = await O.get(`/site/${kpid}/briefs`)
  expect(has(b, 'Every morning') && has(b, 'Turn on') && has(b, 'No briefs yet.'), 'the Known knowledge page')
  setClock('2026-12-10T13:00:00Z')            // 5:00 in the morning, Pacific: before the hour
  await O.submit(`/site/${kpid}/briefs/daily`, { on: '1' })
  await new Promise(x => setTimeout(x, 900))
  { const db = kdb(); const n = db.prepare('SELECT count(*) AS n FROM app_trend').get().n; db.close(); expect(n === 0, 'it ran before 6:10') }
  setClock('2026-12-10T15:00:00Z')            // 7:00, Pacific
  const done = await waitFor(O, `/site/${kpid}/briefs`, /Quay market fire/, 150)
  expect(has(done, 'Harbour bridge') && has(done, 'Trending on 2026-12-10') && has(done, 'Turn off') && has(done, 'Last run for 2026-12-10'), 'the briefs did not come')
  await new Promise(x => setTimeout(x, 900))
  { const db = kdb(); const n = db.prepare('SELECT count(*) AS n FROM app_trend').get().n; db.close(); expect(n === 1, `${n} runs on one day`) }
  const db = kdb(), br = db.prepare("SELECT * FROM app_briefs WHERE topic = 'Harbour bridge'").get(); db.close()
  expect(br && JSON.parse(br.established).length === 1 && !br.established.includes('made-up.example.com'), 'a fact without a seen source was kept')
  const one = (await O.get(`/site/${kpid}/briefs/${br.id}`)).html
  expect(one.includes('Misleading versions going around') && one.includes('The bridge was closed for a week'), 'the brief page')
  const fixed = await O.submit(`/site/${kpid}/briefs/${br.id}`, { topic: br.topic, story: 'Corrected by hand.', names: 'Harbour bridge\nThe bridge', established: '2026-12-09 | The bridge reopened. | Harbour News | https://news.example.org/bridge', unknown: '', misleading: 'The bridge was closed for a week | It was closed for a day. | Harbour News | javascript:alert(1)' })
  expect(has(fixed, 'The brief is saved.') && has(fixed, 'Corrected by hand.') && has(fixed, 'corrected by Olga') && !has(fixed, 'href="javascript:'), 'the brief was not corrected')
  expect((await O.post(`/site/${kpid}/briefs/${br.id}`, { topic: 'x', established: '' })).status === 400 && (await M.post(`/site/${kpid}/briefs/${br.id}`, { topic: 'x' })).status === 404, 'an empty brief, or a member\'s, was taken')
  const n = fake.calls.length
  const j = await (await kapiKeyed('POST', '/check', { claim: 'The Harbour bridge was closed for a week' })).json()
  const sentNow = fake.calls.slice(n).map(c => c.body.system[1].text)
  expect(j.status === 'done' && j.verdict === 'contradicted' && j.sources[0]?.url.startsWith('https://news.example.org/') && sentNow.some(t => t.startsWith('You answer whether a claim holds up')) && !sentNow.some(t => t.startsWith('You check one factual claim')), `not answered from the brief: ${JSON.stringify(j)}`)
  await O.submit(`/site/${kpid}/briefs/daily`, { on: '0' })
  setClock(new Date().toISOString())
  const asked = await O.submit(`/site/${kpid}/briefs`, { topic: 'Ferry strike' })
  expect(has(asked, 'Writing the brief.'), 'no brief started')
  const listed = await waitFor(O, `/site/${kpid}/briefs`, /Ferry strike/)
  expect(has(listed, 'Asked for'), 'the asked-for brief is not listed')
})
await step('News Check: its data is in the project\'s own file, kept when its server restarts; off, the site is gone', async () => {
  server.kill('SIGKILL')
  await new Promise(r => server.once('exit', r))
  await startServer()
  let page
  for (let i = 0; i < 100; i++) { page = await siteGet(`${kpid}/`); if (page.status === 200) break; await new Promise(x => setTimeout(x, 100)) }
  const html = (await O.get(`/site/${kpid}/claims`)).html
  expect(html.includes('The quay clock runs five minutes fast') && html.includes('The moon rises over the harbour at noon'), 'the stories did not come back with the server')
  const off = await O.submit(`${eproj}/settings/network`, { on: '0' })
  expect(has(off, 'Off. When on') && (await siteGet(`${epid}/hello`)).status === 404, 'the echo site still answers')
})
await step("News Check: what Calm Filter's first server kept is copied in, twice without doubling; the assistant is told of the website", async () => {
  const door = path.join(env.CASBS_AGENTS_BOXES_DIR, kpid, 'door.sock')
  const put = (file, obj) => new Promise(done => { const c = spawn(process.execPath, [path.join(ROOT, 'apps/newscheck', file)], { env: { PATH: process.env.PATH, WORKSHOP_DOOR: door } }); let t = ''; c.stdout.on('data', x => t += x); c.stderr.on('data', x => t += x); c.on('exit', () => done(t)); c.stdin.end(JSON.stringify(obj)) })
  const at = Date.parse('2026-12-18T20:00:00Z'), uid = '0f0e0d0c-1111-4222-8333-444455556666', buid = '0f0e0d0c-9999-4222-8333-444455556666'
  const old = { users: { 1: 'Pat Old' }, owner: { id: 1, name: 'Olga O' }, claims: [{ id: uid, claim: 'The lighthouse was painted blue', norm: '', status: 'done', verdict: 'supported', summary: 'The harbour board says so.', sources: '[{"outlet":"Harbour News","title":"Blue","url":"https://news.example.org/blue","published":null}]', checked_at: at, seconds: 9, post: '{"url":"https://social.example.org/p/9","author":"Pat"}', created_at: at, added_by: 1, brief_id: buid }],
    reviews: [{ claim_id: uid, by_kind: 'ai', note: 'The harbour board says so.', at }, { claim_id: uid, by_kind: 'person', user_id: 1, verdict: 'supported', note: 'I saw it.', link: null, at: at + 1000 }], rating_changes: [],
    knowledge: [{ id: buid, topic: 'Lighthouse', story: 'It was painted.', names: '["lighthouse"]', established: '[{"fact":"Painted blue","date":"2026-12-17","outlet":"Harbour News","url":"https://news.example.org/blue"}]', unknown: '[]', misleading: '[]', trended_on: '2026-12-18', created_at: at, updated_at: at }] }
  const first = await put('import.mjs', old)
  expect(first.includes('added: 1 claims, 1 reviews by people, 0 rating changes, 1 briefs'), first)
  expect((await put('import.mjs', old)).includes('added: 0 claims, 0 reviews by people, 0 rating changes, 0 briefs'), 'copied twice')
  const page = (await O.get(`/site/${kpid}/stories/${uid}`)).html
  expect(page.includes('Added by Pat Old') && page.includes('I saw it.') && page.includes('Lighthouse</a>') && page.includes('Harbour News'), 'the copied story')
  await O.submit(`${kproj}/send`, { text: 'How does the project stand?' })
  const told = JSON.stringify(lastCall().messages)
  expect(told.includes('This project has a website of its own') && told.includes(`${ORIGIN}/site/rumour-desk`) && told.includes('app_') && !told.includes('its folder is empty'), 'the assistant is not told of the website')
})
await step('News Check: the extension\'s scorer: verdicts by post and topic, a batch the model will not judge is halved, only with the key, metered to its maker', async () => {
  const posts = [{ id: 'a', author: 'x', text: 'They are all fools, these harbour people' }, { id: 'b', text: 'Claim: The quay reopened on Monday' }, { id: 'c', text: 'unreadable' }, { id: 'd', text: '' }, { id: 'e', text: 'x'.repeat(9000) }]
  expect((await kapi('POST', '/score', { posts, topics: [] })).status === 401, 'answered without the key')
  const main = mainDb(), used = () => main.prepare('SELECT count(*) AS n FROM usage').get().n, before = used()
  const r = await kapiKeyed('POST', '/score', { posts, topics: ['harbour', 'harbour', ' '] })
  const { verdicts } = await r.json(), by = Object.fromEntries(verdicts.map(v => [v.id, v]))
  expect(r.status === 200 && Object.keys(by).sort().join('') === 'abe', `the verdicts: ${JSON.stringify(verdicts)}`)
  expect(by.a.inflammatory === true && by.a.affect === 'HAN' && by.a.about.join() === 'harbour' && by.a.claim === null && by.b.inflammatory === false && by.b.claim === 'The quay reopened on Monday' && !by.b.about.length, 'a verdict is wrong')
  expect(used() > before, 'the calls are not recorded'); main.close()
  expect((await kapiKeyed('POST', '/score', { posts: Array(26).fill(posts[0]) })).status === 400 && (await kapiKeyed('POST', '/score', { nothing: 1 })).status === 400, 'a wrong request was taken')
  const long = Array.from({ length: 25 }, (_, i) => ({ id: `l${i}`, text: `${i} ${'y'.repeat(5000)}`, quoted: 'z'.repeat(5000) }))
  const many = await Promise.all([1, 2, 3, 4, 5, 6].map(() => kapiKeyed('POST', '/score', { posts: long })))
  expect(many.every(x => x.status === 200), `six batches at once: ${many.map(x => x.status)}`)
})

// ---- the code of a Builder project from outside, its versions, and its downloads (lib/builder/{outside,history,downloads}.mjs)
const kslug = () => kproj.slice(1)
const outside = (args, input) => spawnSync(process.execPath, ['--no-warnings', 'server.mjs', ...args], { cwd: ROOT, env, input })
const outsideAsync = (args, input) => new Promise(done => { const c = spawn(process.execPath, ['--no-warnings', 'server.mjs', ...args], { cwd: ROOT, env }); let t = ''; c.stdout.on('data', d => { t += d }); c.stderr.on('data', d => { t += d }); c.on('close', code => done({ code, t })); c.stdin.end(input) })
const ext = (version, more = {}) => zip(Object.entries({ 'manifest.json': JSON.stringify({ name: 'Calm', version }), 'content.js': 'look()\n', 'key.local.js': 'var KEY = "sesame-not-in-history"\n', ...more }).map(([name, data]) => ({ name, data: Buffer.from(data) })))
const kdo = async (tool, input) => { await O.get(kproj); return O.submit(`${kproj}/send`, { text: `do ${tool} ${JSON.stringify(input)}` }) }
await step('Code from outside: a folder is put in and is a version with no key in it; the Workshop\'s own copy of an app and work done in the project are not written over', async () => {
  const one = await outsideAsync(['put-code', kslug(), 'extension', '--say', 'The extension moves in'], ext('4.0'))
  expect(one.code === 0 && /extension\/ is in, 3 files: version \d+/.test(one.t), `put: ${one.t}`)
  const page = await O.get(`${kproj}/versions`)
  expect(has(page, 'The extension moves in') && has(page, 'extension/content.js (added)') && !has(page, 'key.local.js'), 'the version is not on the page, or names the key')
  const repo = outside(['code-repo', kslug()]).stdout.toString().trim()
  const all = spawnSync('git', ['--git-dir', repo, 'log', '-p', '--all', '--format=%B'], { encoding: 'utf8' }).stdout
  expect(all.includes('look()') && !all.includes('sesame'), 'the key is in the history, or the code is not')
  const app = await outsideAsync(['put-code', kslug(), 'newscheck', '--say', 'x'], ext('1'))
  expect(app.code === 1 && app.t.includes("Workshop's own copy"), `the app's folder: ${app.t}`)
  await kdo('write_file', { path: 'extension/content.js', content: 'look(harder)\n' })
  const two = await outsideAsync(['put-code', kslug(), 'extension', '--say', 'x'], ext('4.1'))
  expect(two.code === 1 && /was changed in the project .*by Olga/.test(two.t), `written over: ${two.t}`)
  const over = await outsideAsync(['put-code', kslug(), 'extension', '--say', 'Version 4.1', '--over'], zip([{ name: 'manifest.json', data: Buffer.from('{"version":"4.1"}') }, { name: 'main.js', data: Buffer.from('go()') }]))
  expect(over.code === 0, over.t)
  const files = await O.get(`${kproj}/files`)
  expect(has(files, 'extension/main.js') && !has(files, 'extension/content.js') && has(files, 'extension/key.local.js'), 'the folder is not as it was sent, or its key went')
  const notes = kdb(); expect(notes.prepare("SELECT count(*) AS n FROM notes WHERE what = 'code'").get().n >= 2, 'the conversations are not told'); notes.close()
  expect(outside(['put-code', 'nobody/nothing', 'x', '--say', 'x'], ext('1')).status === 1 && outside(['put-code', kslug(), 'extension'], ext('1')).status === 1, 'a wrong command was taken')
})
await step('Downloads: the assistant makes one of a folder; the members get it, nobody else; one with a key can never be opened to everyone; the website is told', async () => {
  const made = await kdo('make_download', { path: 'extension', name: 'Calm Filter for Chrome' })
  expect(has(made, 'Made a download:') && has(made, 'Calm Filter for Chrome 4.1'), 'no step line')
  const at = `/download/${kpid}/calm-filter-for-chrome`
  const mine = await fetch(`${ORIGIN}${at}`, { headers: { Cookie: O.cookie() } }), z = unzip(Buffer.from(await mine.arrayBuffer()))
  expect(mine.status === 200 && mine.headers.get('content-type') === 'application/zip' && /calm-filter-for-chrome-4\.1\.zip/.test(mine.headers.get('content-disposition')) && mine.headers.get('x-content-type-options') === 'nosniff', `the download: ${mine.status}`)
  expect([...z.keys()].sort().join() === ['key.local.js', 'main.js', 'manifest.json'].map(f => `calm-filter-for-chrome-4.1/${f}`).join() && z.get('calm-filter-for-chrome-4.1/main.js')().toString() === 'go()', `in the zip: ${[...z.keys()]}`)
  for (const who of [N]) expect((await who.get(at)).status === 404, 'someone outside the project got it')
  expect((await fetch(`${ORIGIN}${at}`)).status === 404 && (await fetch(`${ORIGIN}/download/${kpid}/nothing`)).status === 404, 'a visitor got it')
  await O.get(`${kproj}/downloads`)
  const opened = await O.submit(`${kproj}/downloads/calm-filter-for-chrome/open`, { version: '4.1' })
  expect(has(opened, 'holds a private file') && (await fetch(`${ORIGIN}${at}`)).status === 404, 'a download with a key was opened')
  expect(has(await O.get(`/site/${kpid}/extension`), `href="${at}"`) && has(await O.get(`/site/${kpid}/extension`), 'version 4.1') && !(await (await siteGet(`${kpid}/`)).text()).includes(at), 'the website does not show it, or shows a visitor')
  expect(has(await kdo('make_download', { path: 'extension', name: 'calm filter for chrome' }), 'is out already'), 'the same version twice')
  const cli = await outsideAsync(['make-download', kslug(), 'extension', '--name', 'Calm Filter for Chrome', '--version', '4.2'])
  expect(cli.code === 0 && cli.t.includes('4.2 is on the Downloads page'), cli.t)
})
await step('Downloads: the project\'s owner opens one to everyone; the next version waits for the owner again; closed and removed, it is gone', async () => {
  await kdo('write_file', { path: 'out/quays.csv', content: 'quay\nnorth\n' })
  await kdo('make_download', { path: 'out/quays.csv', name: 'Quays' })
  const at = `${ORIGIN}/download/${kpid}/quays`
  expect((await fetch(at)).status === 404, 'open from the start')
  const page = await O.get(`${kproj}/downloads`)
  expect(has(page, 'Let anyone download version 1') && has(page, 'members can download it.'), 'the page')
  await O.submit(`${kproj}/downloads/quays/open`, { version: '1' })
  const got = await fetch(at)
  expect(got.status === 200 && (await got.text()) === 'quay\nnorth\n' && /^attachment/.test(got.headers.get('content-disposition')), 'not open')
  await kdo('write_file', { path: 'out/quays.csv', content: 'quay\nsouth\n' })
  await kdo('make_download', { path: 'out/quays.csv', name: 'Quays' })
  expect((await (await fetch(at)).text()).includes('north') && (await O.get(`/download/${kpid}/quays`)).html.includes('south'), 'a visitor got the version nobody opened')
  await O.get(`${kproj}/downloads`)
  await O.submit(`${kproj}/downloads/quays/close`)
  expect((await fetch(at)).status === 404 && (await O.get(`/download/${kpid}/quays`)).status === 200, 'not closed')
  expect((await N.post(`${kproj}/downloads/quays/open`, { version: '1' })).status === 404, 'someone outside opened one')
  await O.get(`${kproj}/downloads`)
  await O.submit(`${kproj}/downloads/quays/remove`)
  expect((await O.get(`/download/${kpid}/quays`)).status === 404, 'not removed')
})
