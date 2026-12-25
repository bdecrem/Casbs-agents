// A throwaway Workshop on port 4811 (or PORT) with a stand-in assistant, Reporter projects at five points of the
// flow, and Researcher projects: one with every kind of output and an older ask still open, one with a source to collect,
// one with a second person in it, to give it to; and a Builder project with versions, downloads and its website on
// (for native/tools/flows-on-mini.sh, or to open an app or a browser on): owner@example.org / made-up-pass-4811.
//   node check/stage.mjs <new data folder>     prints JOIN and an invitation's link for that person, READY and the
//                                              projects, then stays up until it is stopped
import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import { DatabaseSync } from 'node:sqlite'
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), DATA = process.argv[2]
if (!DATA || fs.existsSync(DATA)) { console.error('give the path of a data folder that does not exist yet'); process.exit(2) }
const { startFakeClaude } = await import(path.join(ROOT, 'check/fake-claude.mjs')); const { reporterSite } = await import(path.join(ROOT, 'check/reporter-site.mjs')); const { startFakeSites } = await import(path.join(ROOT, 'check/fake-sites.mjs'))
fs.mkdirSync(DATA, { recursive: true })
const fake = await startFakeClaude(), sites = await startFakeSites(path.join(DATA, 'sites-host'))
const site = http.createServer((q, r) => { const send = (s, t, b) => { r.writeHead(s, { 'content-type': t }); r.end(b) }; if (q.url === '/robots.txt') return send(200, 'text/plain', 'User-agent: *\n'); if (q.url.startsWith('/lookup/pubmed/') || q.url.startsWith('/reporter/')) return reporterSite(q, r, send); if (q.url.startsWith('/slow/')) return setTimeout(() => send(200, 'text/html', '<title>Quay wages</title><p>Weekly pay on the quays, by season.</p>'), 9000); if (q.url.startsWith('/lookup/')) return send(200, 'application/json', '{"results":[],"message":{"items":[]}}'); send(404, 'text/plain', 'no') })
await new Promise(r => site.listen(0, '127.0.0.1', r)); const SITE = `http://127.0.0.1:${site.address().port}`
const letters = [], mail = http.createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; letters.push(b); r.writeHead(202); r.end() }); await new Promise(r => mail.listen(0, '127.0.0.1', r))
for (const [f, t] of [['claude-token', 'fake-token'], ['sendgrid-key', 'made-up'], ['openalex-key', 'made-up']]) fs.writeFileSync(path.join(DATA, f), t + '\n', { mode: 0o600 })
const PORT = Number(process.env.PORT || 4811), ORIGIN = `http://localhost:${PORT}`
const env = { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), CASBS_AGENTS_DATA: DATA, CASBS_AGENTS_ORIGIN: ORIGIN, CASBS_AGENTS_OWNERS: 'owner@example.org', CASBS_AGENTS_CLAUDE_URL: fake.url, CASBS_AGENTS_CLAUDE_TOKEN_FILE: path.join(DATA, 'claude-token'),
  CASBS_AGENTS_COLLECT_ALLOW_HOSTS: `${SITE.replace('http://', '')},${sites.host}`, CASBS_AGENTS_SITES_FILE: sites.file, CASBS_AGENTS_SITES_ORIGIN: sites.origin, CASBS_AGENTS_COLLECT_DELAY_MS: '50', CASBS_AGENTS_PAPER_LOOKUP_URL: `${SITE}/lookup`, CASBS_AGENTS_BOX: 'stand-in',
  CASBS_AGENTS_MAIL_URL: `http://127.0.0.1:${mail.address().port}/v3/mail/send`, CASBS_AGENTS_SENDGRID_KEY_FILE: path.join(DATA, 'sendgrid-key'), CASBS_AGENTS_OPENALEX_KEY_FILE: path.join(DATA, 'openalex-key') }
const server = spawn(process.execPath, ['--no-warnings', 'server.mjs'], { cwd: ROOT, env, stdio: ['ignore', fs.openSync(path.join(DATA, 'server.log'), 'a'), fs.openSync(path.join(DATA, 'server.log'), 'a')] })
process.on('exit', () => server.kill()) // also when a step below fails, or the port stays taken
process.on('SIGTERM', () => process.exit(0))
const pause = ms => new Promise(r => setTimeout(r, ms))
for (let i = 0; i < 60; i++) { try { if ((await fetch(ORIGIN + '/health')).ok) break } catch {} await pause(200) }
const jar = new Map(); let csrf = ''
async function go(m, u, f) { const h = { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }; let body; if (m === 'POST') { h.Origin = ORIGIN; h['Content-Type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams({ csrf, ...f }).toString() }
  const r = await fetch(ORIGIN + u, { method: m, headers: h, body, redirect: 'manual' }); for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'), i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)) }
  const html = await r.text(), x = /name="csrf" value="([^"]+)"/.exec(html); if (x) csrf = x[1]; return { status: r.status, to: r.headers.get('location') || '', html } }
async function open(u) { let p, at = u.replace(/#.*/, ''); for (let i = 0; i < 5; i++) { p = await go('GET', at); if (p.status < 300 || p.status > 399) break; at = p.to.replace(/#.*/, '') }
  const l = /data-live="([^"]+)"/.exec(p.html); if (l) { for (let i = 0; i < 400; i++) { if (!JSON.parse((await go('GET', l[1])).html).answering) break; await pause(50) } p = await go('GET', at) } p.at = at; return p }
const submit = async (u, f) => { const r = await go('POST', u, f); return r.status === 303 ? open(r.to) : { ...r, at: u } }
await go('GET', '/signup'); await submit('/signup', { name: 'Bea Dale', email: 'owner@example.org', password: 'made-up-pass-4811', fellowship_year: '2026-27', affiliation: 'Somewhere' })
async function project(name, first, type = 'reporter') { await go('GET', '/new'); const p = (await submit('/new', { type, name })).at, c = (await submit(`${p}/send`, { text: first })).at
  const say = async t => { await go('GET', c); return submit(`${c}/send`, { text: t }) }, run = (t, i) => say(`do ${t} ${JSON.stringify(i)}`)
  const ticks = h => Object.fromEntries([...h.matchAll(/type="checkbox" name="(s\d+)" value="1" aria-label/g)].map(m => [m[1], '1']))
  return { p, c, say, run, approve: async () => submit(`${c}/searches`, ticks((await open(c)).html)), press: async re => { const u = re.exec((await open(c)).html)?.[1]; if (!u) throw new Error(`${name}: no ${re}`); return submit(u, { tz: 'America/Los_Angeles' }) } } }
const FIRST = "a daily newsletter with 3-5 stories on the loose theme of AI and human flourishing. SOME news stories, but MOSTLY how ai is impacting our cognition."
await project('Tide pools', 'Find papers about tide pools and warming water.', 'researcher')
// a collection that takes nine seconds, for a conversation left open while it runs: say "collect 1"
const slow = await project('Quay records', `Please find online ${SITE}/slow/index.html`, 'researcher'); await submit(`${slow.c}/sources`, { s1: '1' })
const wages = await project('Harbour wages', 'Please propose sources for harbour wages.', 'researcher')
const PAY = [['1891', 21, 14], ['1896', 24, 15], ['1902', 27, 17], ['1908', 31, 18]].map(([y, s, w]) => `SELECT '${y}' AS "Year", ${s} AS "Summer", ${w} AS "Winter"`).join(' UNION ALL ')
await wages.run('make_table', { title: 'Weekly pay by year', query: PAY, note: 'Shillings a week.' })
await wages.run('make_chart', { title: 'Summer and winter pay', chart_kind: 'line', query: PAY, x: 'Year', y: ['Summer', 'Winter'], x_label: 'Year', y_label: 'Shillings a week', note: 'Made-up numbers.' })
await wages.run('make_document', { kind: 'document', title: 'What the wage books show', markdown: 'Summer work paid about half as much again as winter work.\n\n{{chart 2}}\n\nThe years one by one:\n\n{{table 1}}\n\nThe books stop in 1908.' })
await wages.run('make_workbook', { title: 'Pay by season', tabs: [{ name: 'Pay', query: PAY }, { name: 'Years', query: "SELECT '1891' AS \"First\", '1908' AS \"Last\"" }], about: 'Made up.' })
const POINTS = ['Statute 1|agree|yes|yes', 'Statute 1|differ|labour|tax', 'Statute 2|agree|20|20', 'Statute 2|machine could not answer|trade|', 'Statute 3|no human code||yes', 'Statute 3|to read|Fines go to the court|The court keeps the fines'].map((x, i) => { const [d, w, h, m] = x.split('|'); return `SELECT '${d}' AS "Document", '${['Names a court', 'Area of law'][i % 2]}' AS "Question", ${h ? `'${h}'` : 'NULL'} AS "Human code", ${m ? `'${m}'` : 'NULL'} AS "Machine code", '' AS "Quote", '' AS "Page", '${w}' AS "What happened"` }).join(' UNION ALL ')
await wages.run('make_table', { title: 'Coding beside the codes people made', query: POINTS, note: '' })
{ const id = JSON.parse((await go('GET', '/api/me')).html).projects.find(x => x.path === wages.p).id, db = new DatabaseSync(path.join(DATA, 'projects', id, 'project.db')); db.exec("UPDATE outputs SET spec = json_set(spec, '$.comparison', 1) WHERE title LIKE 'Coding beside%'"); db.close() }
await project('Just starting', 'A weekly letter about life on the quays, for the harbour board.')
await project('Schedule and sources waiting', FIRST)
// the draft is for the next time it goes out: at 7:00 today or, once that is past, tomorrow
const inLA = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles', dateStyle: 'short', timeStyle: 'short' }).format(d), NEXT = inLA(inLA(new Date()).slice(11) < '06:50' ? new Date() : new Date(Date.now() + 864e5)).slice(0, 10)
for (const [name, stop] of [['Format waiting', 1], ['Designs waiting', 2], ['Draft ready', 3]]) {
  const x = await project(name, FIRST)
  await x.press(/action="([^"]*\/schedules\/\d+\/approve)"/); await x.approve(); await open(x.c)
  await x.run('propose_search', { label: 'The Gazette', service: 'feed', url: `${SITE}/reporter/feed.xml`, why: 'Local news from the harbour.' }); await x.approve(); await open(x.c)
  await x.run('find_stories', { since: '2026-12-01', until: '2026-12-07', trial: true })
  for (let i = 0; i < 150; i++) { if (/The search ended/.test((await open(x.c)).html)) break; await pause(100) }
  await x.run('propose_format', { mix: 'Three to five stories: one featured with a long summary, the rest as short links.', writing: 'Each summary four sentences at most, warm and plain.' })
  if (stop === 1) continue
  await x.press(/action="([^"]*\/formats\/\d+\/approve)"/); await open(x.c)
  await x.run('save_brief', { part: 'name', text: stop === 2 ? 'The Harbour Letter' : 'First Light' }); await x.run('propose_designs', {})
  if (stop === 2) continue
  await x.press(/formaction="([^"]*\/designs\/\d+\/choose)"/); await open(x.c)
  await x.run('write_edition', { date: NEXT, subject: 'Night shifts and sleep', opening: 'One study this week.', account: 'Two stories came in; both fit the brief.', sections: [{ title: 'Today', items: [{ story: 1, headline: 'Night shifts cost dock workers an hour of sleep', summary: 'Forty dock workers were followed for six weeks. Those on nights slept an hour less.' }, { story: 2, headline: 'The fish market opens a night hall', summary: 'A night hall opens so the late boats can sell their catch.' }] }] })
}
const scores = await project('Score reader', 'A small tool that reads the score sheets.', 'builder')
await scores.run('write_file', { path: 'scripts/scores.py', content: 'print("scores")\n' }); await scores.run('write_file', { path: 'out/scores.csv', content: 'country,score\nNorway,4\n' })
await scores.run('make_download', { path: 'out/scores.csv', name: 'Score table' }); await go('GET', `${scores.p}/settings`); await submit(`${scores.p}/settings/network`, { on: '1' })
// a Builder project with a page on the web
const tide = await project('Tide clock', 'A page with a clock that shows the tide.', 'builder')
await tide.run('write_file', { path: 'site/index.html', content: '<!doctype html><title>Tide clock</title><h1>High water at noon</h1>' }); await tide.run('publish_page', { path: 'site' })
// someone else: Ada Cole, a member of Harbour ledger, whose own Night ferry the owner is invited to and has not joined
const invite = async (p, email) => { await go('GET', `${p}/settings`); await go('POST', `${p}/members/invite`, { email, role: 'member' }); return /\/join\/[\w-]+/.exec(letters.at(-1))[0] }
const ledger = await project('Harbour ledger', 'What did the harbour pay, year by year?', 'researcher'), link = await invite(ledger.p, 'ada@example.org')
const bea = [...jar]; jar.clear()
await go('GET', `/signup?invite=${link.split('/').pop()}`); await submit('/signup', { invite: link.split('/').pop(), name: 'Ada Cole', email: 'ada@example.org', password: 'made-up-pass-4811' })
console.log('JOIN', ORIGIN + await invite((await project('Night ferry', 'Who took the night ferry?', 'researcher')).p, 'owner@example.org'))
jar.clear(); for (const [k, v] of bea) jar.set(k, v)
const me = JSON.parse((await go('GET', '/api/me')).html); console.log('READY', JSON.stringify((me.projects || []).map(p => p.path)))
