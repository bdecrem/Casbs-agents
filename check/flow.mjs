// Walks through the app with plain HTTP against a fresh server on a temporary data folder and a free port.
//   node check/flow.mjs          one line per step; exit code 0 only when every step passed
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'casbs-agents-check-'))
const port = await new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)) }) })
const ORIGIN = `http://localhost:${port}`
const env = { ...process.env, PORT: String(port), CASBS_AGENTS_DATA: DATA, CASBS_AGENTS_ORIGIN: ORIGIN, CASBS_AGENTS_TRUST_PROXY: '1' }
const server = spawn(process.execPath, ['--no-warnings', 'server.mjs'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] })
let serverLog = ''
server.stdout.on('data', d => { serverLog += d })
server.stderr.on('data', d => { serverLog += d })
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(`${ORIGIN}/health`)).ok) break } catch {}
  await new Promise(r => setTimeout(r, 100))
}

// ---- a browser stand-in: its own cookies, its own address, the last page's form token
let ipCount = 0
function browser(name) {
  const jar = new Map()
  const b = { name, ip: `10.0.0.${++ipCount}`, csrf: '', last: null }
  async function go(method, url, fields, headers = {}) {
    const h = { 'X-Forwarded-For': b.ip, 'User-Agent': `check/${name}`, ...headers }
    if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    let body
    if (method === 'POST') {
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
  // POST, then follow the redirect with a GET (as a browser does)
  b.submit = async (url, fields, headers) => {
    const r = await b.post(url, fields, headers)
    if (r.status === 303) { const to = r.location; const page = await b.get(to); page.from = r; page.at = to; return page }
    return r
  }
  b.forget = () => jar.clear()
  return b
}

// ---- steps
let failed = 0
async function step(name, fn) {
  try {
    const why = await fn()
    if (why) throw new Error(why)
    console.log(`ok    ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message}`)
  }
}
const has = (r, text) => r.html.includes(text)
const expect = (cond, msg) => { if (!cond) throw new Error(msg) }

const A = browser('a'), B = browser('b'), C = browser('c')
const PW_A = 'correct horse battery', PW_B = 'second-person-pass', PW_C = 'third person pass'
let teamUrl = '', inviteUrl = ''

await step('landing page answers, with the security headers', async () => {
  const r = await A.get('/')
  expect(r.status === 200, `status ${r.status}`)
  expect(has(r, 'Create an account') && has(r, 'Researcher') && has(r, 'Fact Checker'), 'missing landing text')
  const csp = r.headers.get('content-security-policy') || ''
  expect(csp.includes("frame-ancestors 'none'") && csp.includes("script-src 'self'"), 'CSP missing or loose')
  expect(r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('referrer-policy'), 'headers missing')
  expect(!/<script>(?!<\/script>)|<script(?![^>]*src=)/.test(r.html), 'inline script on the page')
})
await step('sign up A', async () => {
  await A.get('/signup')
  const r = await A.submit('/signup', { name: 'Ada Fellow', email: 'Ada@Example.org', password: PW_A, fellowship_year: '2026-27', affiliation: 'University of Somewhere' })
  expect(r.at === '/home' && r.status === 200, `ended at ${r.at} ${r.status}`)
  expect(has(r, 'Ada Fellow'), 'name not on home')
})
await step('sign-up with a short password is refused with a message', async () => {
  const D = browser('d'); await D.get('/signup')
  const r = await D.post('/signup', { name: 'Short', email: 'short@example.org', password: 'short' })
  expect(r.status === 422 && has(r, 'at least 10 characters'), `status ${r.status}`)
})
await step('sign out A', async () => {
  const r = await A.submit('/signout', {})
  expect(r.at === '/', `ended at ${r.at}`)
  const home = await A.get('/home')
  expect(home.status === 303 && home.location.startsWith('/signin'), 'home still open after sign-out')
})
await step('wrong password is refused, same message as an unknown email', async () => {
  await A.get('/signin')
  const wrong = await A.post('/signin', { email: 'ada@example.org', password: 'not the password' })
  const unknown = await A.post('/signin', { email: 'nobody@example.org', password: 'not the password' })
  const msg = 'That email and password do not match an account.'
  expect(wrong.status === 401 && has(wrong, msg) && has(unknown, msg), `status ${wrong.status}`)
})
await step('sign in A (email in another case)', async () => {
  const r = await A.submit('/signin', { email: 'ADA@example.org', password: PW_A })
  expect(r.at === '/home', `ended at ${r.at}`)
})
await step('change profile', async () => {
  await A.get('/account')
  const bad = await A.post('/account/profile', { name: 'Ada', fellowship_year: '2026' })
  expect(bad.status === 422 && has(bad, 'like 2026-27'), 'bad year accepted')
  const r = await A.submit('/account/profile', { name: 'Ada Lovelace', fellowship_year: '2026–27', affiliation: 'Analytical Engines' })
  expect(r.at === '/account' && has(r, 'Profile saved.') && has(r, 'value="2026-27"') && has(r, 'Analytical Engines'), 'profile not saved')
})
await step('what a user typed is escaped', async () => {
  await A.get('/account')
  const r = await A.submit('/account/profile', { name: 'Ada <script>alert(1)</script> "Lovelace"', fellowship_year: '', affiliation: '' })
  expect(has(r, 'Ada &lt;script&gt;alert(1)&lt;/script&gt; &quot;Lovelace&quot;') && !has(r, '<script>alert'), 'not escaped')
  await A.submit('/account/profile', { name: 'Ada Lovelace', fellowship_year: '2026-27', affiliation: 'Analytical Engines' })
})
await step('create a team', async () => {
  await A.get('/teams')
  const r = await A.submit('/teams', { name: 'Engines Group' })
  expect(/^\/teams\/[\w-]{12}$/.test(r.at) && has(r, 'Engines Group') && has(r, 'You own this team.'), `ended at ${r.at}`)
  teamUrl = r.at
})
await step('make an invitation link', async () => {
  const r = await A.submit(`${teamUrl}/invitations`, { email: '' })
  const m = r.html.match(/value="(http:\/\/localhost:\d+\/join\/[\w-]+)"/)
  expect(m, 'no link on the page')
  inviteUrl = new URL(m[1]).pathname
  const again = await A.get(teamUrl)
  expect(!again.html.includes(inviteUrl), 'link shown a second time')
  expect(has(again, 'For anyone with the link'), 'open invitation not listed')
})
await step('sign up B through the invitation, lands in the team', async () => {
  const j = await B.get(inviteUrl)
  expect(j.status === 200 && has(j, 'Join Engines Group'), `join page ${j.status}`)
  const token = inviteUrl.split('/').pop()
  await B.get(`/signup?invite=${token}`)
  const r = await B.submit('/signup', { name: 'Bea Colleague', email: 'bea@elsewhere.net', password: PW_B, invite: token })
  expect(r.at === teamUrl && has(r, 'You joined Engines Group.'), `ended at ${r.at}`)
})
await step('B appears in the team', async () => {
  const r = await A.get(teamUrl)
  expect(has(r, 'Bea Colleague') && has(r, 'bea@elsewhere.net'), 'B not listed')
  expect(!has(r, 'For anyone with the link'), 'used invitation still listed as open')
})
await step('a used invitation answers 404', async () => {
  const r = await C.get(inviteUrl)
  expect(r.status === 404, `status ${r.status}`)
})
await step('A removes B', async () => {
  const id = A.last.html.match(/name="user" value="(\d+)"><button class="link-button danger"/)?.[1]
  expect(id, 'no remove button')
  const r = await A.submit(`${teamUrl}/remove`, { user: id })
  expect(has(r, 'is no longer in the team') && !has(r, 'bea@elsewhere.net'), 'B still listed')
  const b = await B.get(teamUrl)
  expect(b.status === 404, `B still sees the team: ${b.status}`)
})
await step('an invitation for one email: the wrong person cannot use it, the right one can', async () => {
  await A.get(teamUrl)
  const r = await A.submit(`${teamUrl}/invitations`, { email: 'bea@elsewhere.net' })
  const link = new URL(r.html.match(/value="(http:\/\/localhost:\d+\/join\/[\w-]+)"/)[1]).pathname
  await C.get('/signup')
  await C.submit('/signup', { name: 'Cy Outsider', email: 'cy@example.com', password: PW_C })
  const wrong = await C.get(link)
  expect(has(wrong, 'This invitation is for another address'), 'C was offered the join')
  const forced = await C.post(link, {})
  expect(forced.status === 403, `C joined anyway: ${forced.status}`)
  await B.get(link)
  const ok = await B.submit(link, {})
  expect(ok.at === teamUrl && has(ok, 'You joined'), `B ended at ${ok.at}`)
})
await step('account deletion is refused while A owns a team with others', async () => {
  const r = await A.get('/account')
  expect(has(r, 'First make someone else the owner') && !has(r, 'Type delete my account'), 'delete form shown')
  const p = await A.post('/account/delete', { password: PW_A, confirm: 'delete my account' })
  expect(p.status === 409, `status ${p.status}`)
})
await step('A hands the team to B and leaves', async () => {
  const page = await A.get(teamUrl)
  const id = page.html.match(/action="[^"]+\/handover"[^>]*>.*?name="user" value="(\d+)"/s)?.[1]
  expect(id, 'no hand-over button')
  const h = await A.submit(`${teamUrl}/handover`, { user: id })
  expect(has(h, 'now owns the team') && has(h, 'You are a member of this team.'), 'hand-over not done')
  const l = await A.submit(`${teamUrl}/leave`, {})
  expect(l.at === '/teams' && has(l, 'You left Engines Group.'), `ended at ${l.at}`)
  const gone = await A.get(teamUrl)
  expect(gone.status === 404, `A still sees the team: ${gone.status}`)
  const b = await B.get(teamUrl)
  expect(has(b, 'You own this team.') && !has(b, 'Ada Lovelace'), 'B is not the owner')
})
await step('a POST with a wrong Origin is refused', async () => {
  await A.get('/teams')
  const evil = await A.post('/teams', { name: 'From elsewhere' }, { Origin: 'https://evil.example' })
  const none = await A.post('/teams', { name: 'From nowhere' }, { Origin: null })
  const list = await A.get('/teams')
  expect(evil.status === 403 && none.status === 403, `statuses ${evil.status} ${none.status}`)
  expect(!has(list, 'From elsewhere') && !has(list, 'From nowhere'), 'team was created')
})
await step('a POST without the form token is refused', async () => {
  const saved = A.csrf; A.csrf = 'x'.repeat(43)
  const r = await A.post('/teams', { name: 'No token' })
  A.csrf = saved
  expect(r.status === 403, `status ${r.status}`)
})
await step('a foreign team id answers 404', async () => {
  const look = await C.get(teamUrl)
  await C.get('/home')
  const rename = await C.post(`${teamUrl}/rename`, { name: 'Taken over' })
  const invite = await C.post(`${teamUrl}/invitations`, { email: '' })
  const made = await C.get('/no/such/page')
  expect(look.status === 404 && rename.status === 404 && invite.status === 404 && made.status === 404,
    `statuses ${look.status} ${rename.status} ${invite.status} ${made.status}`)
  const b = await B.get(teamUrl)
  expect(has(b, 'Engines Group'), 'team was renamed')
})
await step('changing the password ends the other sessions', async () => {
  const A2 = browser('a2')
  await A2.get('/signin'); await A2.submit('/signin', { email: 'ada@example.org', password: PW_A })
  await A.get('/account')
  const acc = await A2.get('/account')
  expect(has(acc, '(this browser)') && (acc.html.match(/<li class="row">/g) || []).length >= 2, 'second session not listed')
  const r = await A2.submit('/account/password', { current: PW_A, password: 'a brand new password' })
  expect(has(r, 'Password changed'), 'not changed')
  const old = await A.get('/home')
  expect(old.status === 303, `the other session is still signed in: ${old.status}`)
  await A.get('/signin'); const back = await A.submit('/signin', { email: 'ada@example.org', password: 'a brand new password' })
  expect(back.at === '/home', 'new password does not work')
})
await step('the lockout engages after ten wrong tries for one email', async () => {
  const X = browser('x')
  await X.get('/signin')
  for (let i = 0; i < 10; i++) { X.ip = `10.1.0.${i + 1}`; await X.post('/signin', { email: 'cy@example.com', password: `wrong ${i}` }) }
  X.ip = '10.1.0.99'
  const r = await X.post('/signin', { email: 'cy@example.com', password: PW_C })
  expect(r.status === 429 && has(r, 'Too many wrong tries'), `status ${r.status}`)
})
await step('the lockout engages after ten wrong tries from one address', async () => {
  const Y = browser('y')
  await Y.get('/signin')
  for (let i = 0; i < 10; i++) await Y.post('/signin', { email: `someone${i}@example.org`, password: 'wrong password' })
  const r = await Y.post('/signin', { email: 'bea@elsewhere.net', password: PW_B })
  expect(r.status === 429, `status ${r.status}`)
  const Z = browser('z'); await Z.get('/signin')
  const other = await Z.submit('/signin', { email: 'bea@elsewhere.net', password: PW_B })
  expect(other.at === '/home', 'another address is locked too')
})
await step('password reset through the admin link', async () => {
  const out = execFileSync(process.execPath, ['--no-warnings', 'server.mjs', 'reset-password', 'BEA@elsewhere.net'], { cwd: ROOT, env, encoding: 'utf8' })
  const link = out.match(/^(http\S+\/reset\/[\w-]+)$/m)?.[1]
  expect(link, `no link in: ${out}`)
  const p = new URL(link).pathname
  const R = browser('r')
  const page = await R.get(p)
  expect(page.status === 200 && has(page, 'bea@elsewhere.net'), `reset page ${page.status}`)
  const short = await R.post(p, { password: 'short' })
  expect(short.status === 422, 'short password accepted')
  const r = await R.submit(p, { password: 'reset and remembered' })
  expect(r.at === '/home' && has(r, 'Your new password is set.'), `ended at ${r.at}`)
  const again = await browser('r2').get(p)
  expect(again.status === 404, 'link works twice')
  const oldSession = await B.get('/home')
  expect(oldSession.status === 303, 'older session survived the reset')
  const users = execFileSync(process.execPath, ['--no-warnings', 'server.mjs', 'users'], { cwd: ROOT, env, encoding: 'utf8' })
  expect(users.includes('bea@elsewhere.net') && users.includes('3 accounts'), `users: ${users}`)
})
await step('delete an account', async () => {
  const D = browser('del'); await D.get('/signup')
  await D.submit('/signup', { name: 'Dee Temporary', email: 'dee@example.org', password: 'temporary password' })
  await D.submit('/teams', { name: 'Solo team' })
  await D.get('/account')
  const wrong = await D.post('/account/delete', { password: 'temporary password', confirm: 'yes' })
  expect(wrong.status === 422, 'deleted without the words')
  const r = await D.post('/account/delete', { password: 'temporary password', confirm: 'delete my account' })
  expect(r.status === 200 && has(r, 'Your account is deleted'), `status ${r.status}`)
  const E = browser('del2'); await E.get('/signin')
  const s = await E.post('/signin', { email: 'dee@example.org', password: 'temporary password' })
  expect(s.status === 401, `sign-in after deletion: ${s.status}`)
})

server.kill()
fs.rmSync(DATA, { recursive: true, force: true })
if (failed) { console.log(`\n${failed} failed. Server log:\n${serverLog}`); process.exit(1) }
console.log('\nall steps passed')
