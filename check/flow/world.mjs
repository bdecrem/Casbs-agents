// The world the checks run in (check/flow.mjs): a fresh server on a temporary data folder and a free port, its settings, the
// stand-ins for Claude, Inkling and the mail service, a stand-in for a browser, and step() / has() / expect().
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startFakeClaude, startFakeInkling } from '../fake-claude.mjs'
import { startFakeSites } from '../fake-sites.mjs'
import { GUARD, OA_KEY, SITE } from './web.mjs'

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'casbs-agents-check-'))
const port = await new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)) }) })
export const ORIGIN = `http://localhost:${port}`
export const fake = await startFakeClaude()
// a browser on this machine for the institution's access, or none (that step then says it was skipped);
// CASBS_AGENTS_BROWSER=none runs the check as on a machine without one
export const BROWSER = process.env.CASBS_AGENTS_BROWSER === 'none' ? null : [process.env.CASBS_AGENTS_BROWSER,
  ...['chromium_headless_shell'].flatMap(k => { const d = path.join(os.homedir(), 'Library/Caches/ms-playwright'); try { return fs.readdirSync(d).filter(n => n.startsWith(k)).sort().reverse().map(n => path.join(d, n, 'chrome-headless-shell-mac-arm64/chrome-headless-shell')) } catch { return [] } }),
  '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(b => b && fs.existsSync(b)) || null
export const inkling = await startFakeInkling()
fs.writeFileSync(path.join(DATA, 'inkling-key'), 'fake-inkling-key\n', { mode: 0o600 })
const TOKEN_FILE = path.join(DATA, 'claude-token')
fs.writeFileSync(TOKEN_FILE, 'fake-token\n', { mode: 0o600 })
delete process.env.CASBS_AGENTS_BROWSER        // the check's own process imports the settings too
export const env = { ...process.env, PORT: String(port), CASBS_AGENTS_DATA: DATA, CASBS_AGENTS_ORIGIN: ORIGIN, CASBS_AGENTS_TRUST_PROXY: '1',
  CASBS_AGENTS_OWNERS: 'owner@example.org', CASBS_AGENTS_CLAUDE_URL: fake.url, CASBS_AGENTS_CLAUDE_TOKEN_FILE: TOKEN_FILE,
  CASBS_AGENTS_COLLECT_ALLOW_HOSTS: `${SITE.replace('http://', '')},${GUARD.replace('http://', '')}`, CASBS_AGENTS_COLLECT_DELAY_MS: '50',
  CASBS_AGENTS_INKLING_URL: inkling.url, CASBS_AGENTS_INKLING_KEY_FILE: path.join(DATA, 'inkling-key'), CASBS_AGENTS_APPROVAL_TOKENS: '30000', CASBS_AGENTS_FETCH_FILE_MB: '1',
  CASBS_AGENTS_PAPER_LOOKUP_URL: `${SITE}/lookup`, CASBS_AGENTS_BOX: 'stand-in', CASBS_AGENTS_NETWORK_TICK_MS: '300' }
// Builder's network switch: the sockets in a short folder of their own (a socket's path is limited), and the apps an
// owner may install: News Check from the repo and the check's own echo app (check/echo-app)
export const BOXES = fs.mkdtempSync('/tmp/cab-'), APPS = path.join(DATA, 'apps')
fs.mkdirSync(APPS)
fs.symlinkSync(path.join(ROOT, 'apps', 'newscheck'), path.join(APPS, 'newscheck'))
fs.symlinkSync(path.join(ROOT, 'check', 'echo-app'), path.join(APPS, 'echo'))
env.CASBS_AGENTS_BOXES_DIR = BOXES
env.CASBS_AGENTS_APPS_DIR = APPS
delete env.CASBS_AGENTS_CONTACT_EMAIL         // without a contact address, Unpaywall is never asked
delete env.CASBS_AGENTS_BROWSER               // the browser is turned on later, with a restart
delete env.CASBS_AGENTS_LIBRARY_PROXY
// Reporter's stand-in for the mail service (the papers, the feed and the coverage page are in check/reporter-site.mjs)
export const mailbox = http.createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (mailbox.refuse) { res.writeHead(500); return res.end() }
  // invitations to a project, and what a newsletter's readers are told when an edition is late, are kept apart from the editions
  ;(/\/join\//.test(body.content[0].value) ? mailbox.invitations : body.from.name === 'The Workshop' ? mailbox.notices : mailbox.got).push({ path: req.url, auth: req.headers.authorization, body })
  res.writeHead(202); res.end()
})
mailbox.got = []
mailbox.invitations = []
mailbox.notices = []
mailbox.refuse = false
await new Promise(r => mailbox.listen(0, '127.0.0.1', r))
fs.writeFileSync(path.join(DATA, 'sendgrid-key'), 'made-up-sendgrid-key\n', { mode: 0o600 })
env.CASBS_AGENTS_MAIL_URL = `http://127.0.0.1:${mailbox.address().port}/v3/mail/send`
env.CASBS_AGENTS_SENDGRID_KEY_FILE = path.join(DATA, 'sendgrid-key')
fs.writeFileSync(path.join(DATA, 'openalex-key'), `${OA_KEY}\n`, { mode: 0o600 })
env.CASBS_AGENTS_OPENALEX_KEY_FILE = path.join(DATA, 'openalex-key')
delete env.CASBS_AGENTS_MAIL_FROM
// the schedule's clock (lib/clock.mjs): the check moves it by writing this file; the timer looks every 300 ms
const CLOCK = path.join(DATA, 'clock')
export const setClock = iso => fs.writeFileSync(CLOCK, iso)
setClock(new Date().toISOString())
env.CASBS_AGENTS_CLOCK_FILE = CLOCK
env.CASBS_AGENTS_SCHEDULE_TICK_MS = '300'
// where the backup drives are plugged in, for Site admin (pages.mjs)
export const VOLUMES = path.join(DATA, 'volumes')
fs.mkdirSync(VOLUMES)
env.CASBS_AGENTS_VOLUMES = VOLUMES
// the host Builder's pages are published to (check/fake-sites.mjs)
export const sites = await startFakeSites(path.join(DATA, 'sites-host'))
env.CASBS_AGENTS_SITES_FILE = sites.file
env.CASBS_AGENTS_SITES_ORIGIN = sites.origin
env.CASBS_AGENTS_SITES_TICK_MS = '300'
env.CASBS_AGENTS_COLLECT_ALLOW_HOSTS += `,${sites.host}`
export let server, serverLog = ''
export async function startServer() {
  server = spawn(process.execPath, ['--no-warnings', 'server.mjs'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] })
  server.stdout.on('data', d => { serverLog += d })
  server.stderr.on('data', d => { serverLog += d })
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${ORIGIN}/health`)).ok) break } catch {}
    await new Promise(r => setTimeout(r, 100))
  }
}
await startServer()

// ---- a browser stand-in: its own cookies, its own address, the last page's form token
let ipCount = 0
export function browser(name) {
  const jar = new Map()
  const b = { name, ip: `10.0.0.${++ipCount}`, csrf: '', last: null }
  async function go(method, url, fields, headers = {}, files = null) {
    const h = { 'X-Forwarded-For': b.ip, 'User-Agent': `check/${name}`, ...headers }
    if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    let body
    if (files) {
      if (!('Origin' in headers)) h.Origin = ORIGIN
      body = new FormData()
      body.append('csrf', b.csrf)
      for (const [k, v] of Object.entries(fields || {})) body.append(k, v)
      for (const f of files) body.append('files', new Blob([f.data]), f.name)
    } else if (method === 'POST') {
      h['Content-Type'] = 'application/x-www-form-urlencoded'
      if (!('Origin' in headers)) h.Origin = ORIGIN
      if (headers.Origin === null) delete h.Origin
      body = new URLSearchParams({ csrf: b.csrf, ...fields }).toString()
    }
    const res = await fetch(ORIGIN + url, { method, headers: h, body, redirect: 'manual' })
    for (const c of res.headers.getSetCookie()) {
      const [kv, ...attrs] = c.split(';')
      const i = kv.indexOf('=')
      const k = kv.slice(0, i), v = kv.slice(i + 1)
      if (attrs.some(a => a.trim() === 'Max-Age=0')) jar.delete(k); else jar.set(k, v)
    }
    const html = await res.text()
    const m = html.match(/name="csrf" value="([^"]+)"/)
    if (m) b.csrf = m[1]
    b.last = { status: res.status, location: res.headers.get('location') || '', html, headers: res.headers }
    return b.last
  }
  b.get = url => go('GET', url)
  b.post = (url, fields, headers) => go('POST', url, fields, headers)
  b.upload = async (url, files, headers = {}) => {
    const r = await go('POST', url, {}, headers, files)
    if (r.status === 303) return b.follow(r)
    return r
  }
  // POST, then follow the redirect with a GET (as a browser does)
  b.submit = async (url, fields, headers) => {
    const r = await b.post(url, fields, headers)
    if (r.status === 303) return b.follow(r)
    return r
  }
  // follow redirects with GETs, as a browser does; page.at is where it ended
  b.follow = async r => {
    let to = r.location, page
    for (let i = 0; i < 5; i++) { page = await b.get(to); if (![301, 302, 303, 307, 308].includes(page.status)) break; to = page.location }
    page.from = r; page.at = to
    // an answer being written: wait for it as the page's script does, then the page as it is after
    const live = !b.noWait && page.html.match(/data-live="([^"]+)"/)
    if (live) {
      for (let i = 0; i < 300; i++) { const a = await b.get(live[1]); if (!JSON.parse(a.html).answering) break; await new Promise(x => setTimeout(x, 50)) }
      const again = await b.get(to); again.from = r; again.at = to; return again
    }
    return page
  }
  b.open = url => b.follow({ location: url })
  b.forget = () => jar.clear()
  b.cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
  return b
}

// ---- adding someone to a project, as its owner does under Members: the page after, the email, and the link in it
export async function invite(x, at, email, role = 'member') {
  const before = mailbox.invitations.length
  await x.get(`${at}/settings`)
  const page = await x.submit(`${at}/members/invite`, { email, role })
  const mail = mailbox.invitations.slice(before).at(-1)?.body
  return { page, mail, link: mail?.content[0].value.match(/\/join\/[\w-]+/)?.[0] }
}
// the same, and they accept: the page they end on
export async function addTo(x, at, y, email, role) {
  const { page, link } = await invite(x, at, email, role)
  expect(link, `no invitation went to ${email}: ${page.status}`)
  await y.get(link)
  return y.submit(link, {})
}

// ---- steps
export let failed = 0
export async function step(name, fn) {
  try {
    const why = await fn()
    if (why) throw new Error(why)
    console.log(`ok    ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message}`)
  }
}
export const has = (r, text) => r.html.includes(text)
export const expect = (cond, msg) => { if (!cond) throw new Error(msg) }
