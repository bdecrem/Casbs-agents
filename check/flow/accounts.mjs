// The hard rules, the landing page, accounts, a project's members (invited by email, their roles, the transfer to a new
// owner), the form checks, passwords and the lockout.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ROOT, DATA, env, mailbox, browser, invite, step, has, expect } from './world.mjs'

export const A = browser('a'), B = browser('b'), C = browser('c')
const PW_A = 'correct horse battery', PW_B = 'second-person-pass', PW_C = 'third person pass'
let at = '', link = ''      // the project, and the last invitation's link

await step("the Workshop's hard rules hold (check/rules.mjs)", async () => {
  const r = spawnSync(process.execPath, ['--no-warnings', path.join(ROOT, 'check/rules.mjs'), '--root', ROOT], { encoding: 'utf8' })
  expect(r.status === 0, `\n${r.stdout}${r.stderr}`)
})
await step('the limits rule: a line that refuses for a number is stopped until check/limits.txt says who hears it', async () => {
  const root = path.join(DATA, 'made-up-repo')
  for (const d of ['lib', 'check']) fs.mkdirSync(path.join(root, d), { recursive: true })
  spawnSync('git', ['init', '-q', root])
  const check = () => spawnSync(process.execPath, ['--no-warnings', path.join(ROOT, 'check/rules.mjs'), '--root', root], { encoding: 'utf8' })
  fs.writeFileSync(path.join(root, 'check/exceptions.txt'), '')
  fs.writeFileSync(path.join(root, 'lib/jobs.mjs'), "if (list.length > MOST) throw new Error('too many')\n")
  const stopped = check()
  expect(stopped.status === 1 && stopped.stdout.includes('lib/jobs.mjs:1') && stopped.stdout.includes('MOST'), `let through: ${stopped.stdout}${stopped.stderr}`)
  fs.writeFileSync(path.join(root, 'check/limits.txt'), 'lib/jobs.mjs | MOST | the person who asks, on the page\n')
  const ok = check()
  expect(ok.status === 0, `${ok.stdout}${ok.stderr}`)
  fs.rmSync(root, { recursive: true, force: true })
})

await step('landing page answers, with the security headers', async () => {
  const r = await A.get('/')
  expect(r.status === 200, `status ${r.status}`)
  expect(has(r, 'Get access now') && has(r, 'href="/signup"') && has(r, 'href="/signin"') && has(r, '<h1>Workshop</h1>') && has(r, 'data-theme="house"'), 'missing landing text')
  const old = await A.get('/landing/sources')
  expect(old.status === 200 && has(old, '<h1>Ask your sources</h1>'), 'the old landing page is gone')
  const csp = r.headers.get('content-security-policy') || ''
  expect(csp.includes("frame-ancestors 'none'") && csp.includes("script-src 'self'"), 'CSP missing or loose')
  expect(r.headers.get('x-content-type-options') === 'nosniff' && r.headers.get('referrer-policy'), 'headers missing')
  expect(!/<script>(?!<\/script>)|<script(?![^>]*src=)/.test(r.html), 'inline script on the page')
})
await step('sign up A', async () => {
  await A.get('/signup')
  const r = await A.submit('/signup', { name: 'Ada Fellow', email: 'Ada@Example.org', password: PW_A, fellowship_year: '2026-27', affiliation: 'University of Somewhere' })
  expect(r.at === '/ada' && r.status === 200, `ended at ${r.at} ${r.status}`)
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
  expect(r.at === '/ada', `ended at ${r.at}`)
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
const accounts = () => new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true })
await step('there are no teams: not in the menu, and the old address leads to your own page', async () => {
  const home = await A.get('/ada')
  expect(!/\bteams?\b/i.test(home.html), 'a page still speaks of teams')
  const old = await A.get('/teams')
  expect(old.status === 303 && old.location === '/ada', `/teams: ${old.status} ${old.location}`)
})
await step('add a member: an email with a link goes to them, and they show as pending with their role', async () => {
  await A.get('/new')
  at = (await A.submit('/new', { type: 'researcher', name: 'Engines' })).at
  const s = await A.get(`${at}/settings`)
  expect(at === '/ada/engines' && has(s, 'Add member') && has(s, '<option value="member">Member</option><option value="editor">Editor</option>') && has(s, 'Add the new owner under Members first.'), 'the Members part of Settings')
  const bad = await A.post(`${at}/members/invite`, { email: 'not an address', role: 'member' })
  const self = await A.post(`${at}/members/invite`, { email: 'ada@example.org', role: 'member' })
  const role = await A.post(`${at}/members/invite`, { email: 'bea@elsewhere.net', role: 'owner' })
  expect(bad.status === 422 && has(bad, 'value="not an address"') && self.status === 422 && has(self, 'That is your own address.') && role.status === 422, `${bad.status} ${self.status} ${role.status}`)
  expect(mailbox.invitations.length === 0, 'an email went out for a refused invitation')
  const r = await invite(A, at, 'Bea@Elsewhere.net')
  link = r.link
  expect(r.page.at === `${at}/settings` && has(r.page, 'An invitation is on its way to bea@elsewhere.net.') && has(r.page, 'Pending') && has(r.page, 'Invited as a member'), 'not shown as pending')
  expect(r.mail.personalizations.length === 1 && r.mail.personalizations[0].to[0].email === 'bea@elsewhere.net' && r.mail.from.name === 'Ada Lovelace via The Workshop' && r.mail.reply_to.email === 'ada@example.org', `the email: ${JSON.stringify(r.mail.from)}`)
  expect(r.mail.subject === 'Ada Lovelace invited you to Engines' && r.mail.content[1].value.includes(`${link}"`) && r.mail.tracking_settings.click_tracking.enable === false, 'the email has the wrong words, or its link is tracked')
  const d = accounts(), row = JSON.stringify(d.prepare('SELECT * FROM invitations').all()); d.close()
  expect(!r.page.html.includes(link) && !row.includes(link.split('/').pop()), 'the link is on the page or in the database')
})
await step('sign up through the invitation, with your own name and password: you land in the project', async () => {
  const j = await B.get(link)
  expect(j.status === 200 && has(j, 'Join Engines') && has(j, 'The invitation is for bea@elsewhere.net.'), `join page ${j.status}`)
  const token = link.split('/').pop()
  const form = await B.get(`/signup?invite=${token}`)
  expect(has(form, 'value="bea@elsewhere.net"') && has(form, 'invited you to <strong>Engines</strong>'), 'the form does not say what it is for')
  const other = await B.post('/signup', { name: 'Bea Colleague', email: 'other@elsewhere.net', password: PW_B, invite: token })
  expect(other.status === 422 && has(other, 'This invitation is for bea@elsewhere.net.'), 'another address could use it')
  const r = await B.submit('/signup', { name: 'Bea Colleague', email: 'bea@elsewhere.net', password: PW_B, invite: token })
  expect(r.at === at && has(r, 'You joined Engines.'), `ended at ${r.at}`)
  const s = await A.get(`${at}/settings`)
  expect(has(s, 'Bea Colleague') && has(s, '<span class="muted">Member</span>') && !has(s, 'Pending'), 'B is not listed as a member')
  expect((await C.get(link)).status === 404, 'the link works twice')
})
await step('a member sees who is in the project and changes nothing about it; the owner makes them an editor and removes them', async () => {
  const s = await B.get(`${at}/settings`)
  const uid = (() => { const d = accounts(); const r = d.prepare("SELECT id FROM users WHERE email = 'bea@elsewhere.net'").get().id; d.close(); return String(r) })()
  expect(has(s, 'Ada Lovelace') && has(s, '>Leave</button>') && !has(s, 'Add member') && !has(s, 'Transfer ownership') && !has(s, '>Remove</button>'), 'a member is offered what only the owner does')
  for (const [sub, f] of [['members/invite', { email: 'x@example.org', role: 'member' }], ['members/withdraw', { invitation: '1' }], ['members/role', { user: uid, role: 'editor' }], ['members/remove', { user: '1' }], ['transfer', { user: uid, stay: '1' }]])
    expect((await B.post(`${at}/${sub}`, f)).status === 404, `a member could post ${sub}`)
  await A.get(`${at}/settings`)
  expect(has(await A.submit(`${at}/members/role`, { user: uid, role: 'editor' }), '<span class="muted">Editor</span>'), 'not an editor')
  expect(has(await A.submit(`${at}/members/role`, { user: uid, role: 'member' }), 'Bea Colleague is now a member.'), 'not a member again')
  const r = await A.submit(`${at}/members/remove`, { user: uid })
  expect(has(r, 'Bea Colleague is no longer in the project.') && !has(r, 'bea@elsewhere.net'), 'B still listed')
  expect((await B.get(at)).status === 404, 'B still sees the project')
})
await step('an invitation is for one person: a newer one or a withdrawal ends it, someone else cannot use it; an editor joins as one', async () => {
  const first = await invite(A, at, 'bea@elsewhere.net'), second = await invite(A, at, 'bea@elsewhere.net', 'editor')
  expect((await B.get(first.link)).status === 404 && (second.page.html.match(/>Pending</g) || []).length === 1 && has(second.page, 'Invited as an editor'), 'the first link still works')
  await C.get('/signup')
  await C.submit('/signup', { name: 'Cy Outsider', email: 'cy@example.com', password: PW_C })
  expect(has(await C.get(second.link), 'This invitation is for another address'), 'C was offered the join')
  const forced = await C.post(second.link, {})
  expect(forced.status === 403 && (await C.get(at)).status === 404, `C joined anyway: ${forced.status}`)
  const id = second.page.html.match(/name="invitation" value="(\d+)"/)[1]
  expect((await C.post(`${at}/members/withdraw`, { invitation: id })).status === 404, 'C could withdraw it')
  const w = await A.submit(`${at}/members/withdraw`, { invitation: id })
  expect(has(w, 'The invitation is withdrawn.') && !has(w, 'Pending') && (await B.get(second.link)).status === 404, 'a withdrawn link still works')
  const third = await invite(A, at, 'bea@elsewhere.net', 'editor')
  await B.get(third.link)
  const ok = await B.submit(third.link, {})
  expect(ok.at === at && has(ok, 'You joined Engines.'), `B ended at ${ok.at}`)
  const again = await A.post(`${at}/members/invite`, { email: 'bea@elsewhere.net', role: 'member' })
  expect(again.status === 422 && has(again, 'Bea Colleague is already in the project.') && has(again, '<span class="muted">Editor</span>'), 'B did not join as an editor, or was invited again')
})
await step('an invitation that could not be emailed is not left behind', async () => {
  mailbox.refuse = true
  const r = await A.post(`${at}/members/invite`, { email: 'dan@example.org', role: 'member' })
  mailbox.refuse = false
  expect(r.status === 422 && has(r, 'The mail service did not take the email.') && !has(r, 'Pending') && has(r, 'value="dan@example.org"'), `status ${r.status}`)
})
await step('account deletion is refused while A owns a project with others', async () => {
  const r = await A.get('/account')
  expect(has(r, 'First transfer this project to someone else') && has(r, `href="${at}/settings"`) && !has(r, 'Type delete my account'), 'delete form shown')
  const p = await A.post('/account/delete', { password: PW_A, confirm: 'delete my account' })
  expect(p.status === 409, `status ${p.status}`)
})
await step('transfer ownership: to a member only; the old owner stays a member, the address moves and the old one leads there', async () => {
  await B.get('/new'); await B.submit('/new', { type: 'researcher', name: 'Engines' })      // B has that address already
  const s = await A.get(`${at}/settings`)
  const id = s.html.match(/<option value="(\d+)">Bea Colleague \(bea@elsewhere\.net\)/)?.[1]
  expect(id && has(s, 'name="stay" value="1" checked> Stay a member'), 'the form')
  expect(has(await A.submit(`${at}/leave`, {}), 'You own this project. Transfer it to someone else before you leave.'), 'the owner could leave')
  expect((await A.post(`${at}/transfer`, { user: String(Number(id) + 1), stay: '1' })).status === 404, 'given to someone who is not a member')
  const t = await A.submit(`${at}/transfer`, { user: id, stay: '1' })
  expect(t.at === '/bea/engines-2/settings' && has(t, 'Bea Colleague owns the project now. You are a member.') && has(t, '>Leave</button>') && !has(t, 'Add member'), `ended at ${t.at}`)
  const old = await A.get(at), b = await B.get('/bea/engines-2/settings')
  expect(old.status === 301 && old.location === '/bea/engines-2' && (await C.get(at)).status === 404, `the old address: ${old.status} ${old.location}`)
  expect(has(b, 'Transfer ownership') && has(b, 'Add member') && has(b, 'Ada Lovelace (ada@example.org)'), 'B is not the owner')
  at = '/bea/engines-2'
  await A.get(`${at}/settings`)
  const l = await A.submit(`${at}/leave`, {})
  expect(l.at === '/ada' && has(l, 'You left Engines.') && (await A.get(at)).status === 404, `leaving ended at ${l.at}`)
})
await step('transfer without staying: the old owner is out', async () => {
  const back = await invite(B, at, 'ada@example.org')
  await A.get(back.link); await A.submit(back.link, {})
  const s = await B.get(`${at}/settings`)
  const t = await B.submit(`${at}/transfer`, { user: s.html.match(/<option value="(\d+)">Ada Lovelace/)[1] })
  expect(t.at === '/bea' && has(t, 'Ada Lovelace owns Engines now. You left the project.') && (await B.get('/ada/engines')).status === 404, `ended at ${t.at}`)
  at = '/ada/engines-2'
  const first = await A.get('/ada/engines')
  expect(has(await A.get(`${at}/settings`), 'Transfer ownership') && first.status === 301 && first.location === at, `A does not own it, or its first address is lost: ${first.status} ${first.location}`)
})
await step('a person can invite ten people in a day, and no more', async () => {
  await C.get('/new'); const p = (await C.submit('/new', { type: 'researcher', name: 'Many' })).at
  await C.get(`${p}/settings`)
  for (let i = 0; i < 10; i++) expect((await C.post(`${p}/members/invite`, { email: `guest${i}@example.org`, role: 'member' })).status === 303, `number ${i + 1} was refused`)
  const n = mailbox.invitations.length, r = await C.post(`${p}/members/invite`, { email: 'guest10@example.org', role: 'member' })
  expect(r.status === 422 && has(r, 'You have sent 10 invitations in the last day') && mailbox.invitations.length === n, `status ${r.status}`)
  await C.submit(`${p}/delete`, { confirm: 'Many' })
})
await step('a POST with a wrong Origin is refused', async () => {
  await A.get('/new')
  const evil = await A.post('/new', { type: 'researcher', name: 'From elsewhere' }, { Origin: 'https://evil.example' })
  const none = await A.post('/new', { type: 'researcher', name: 'From nowhere' }, { Origin: null })
  const list = await A.get('/ada')
  expect(evil.status === 403 && none.status === 403, `statuses ${evil.status} ${none.status}`)
  expect(!has(list, 'From elsewhere') && !has(list, 'From nowhere'), 'a project was created')
})
await step('a POST without the form token is refused', async () => {
  const saved = A.csrf; A.csrf = 'x'.repeat(43)
  const r = await A.post('/new', { type: 'researcher', name: 'No token' })
  A.csrf = saved
  expect(r.status === 403, `status ${r.status}`)
})
await step('the settings of a project you are not in answer 404', async () => {
  await C.get('/account')
  const all = [await C.get(`${at}/settings`), await C.post(`${at}/rename`, { name: 'Taken over' }), await C.post(`${at}/members/invite`, { email: 'cy@example.com', role: 'editor' }), await C.post(`${at}/transfer`, { user: '3', stay: '1' }), await C.get('/no/such/page')]
  expect(all.every(r => r.status === 404), `statuses ${all.map(r => r.status).join(' ')}`)
  expect(has(await A.get(`${at}/settings`), 'value="Engines"'), 'the project was renamed')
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
  expect(old.status === 303 && old.location.startsWith('/signin'), `the other session is still signed in: ${old.status}`)
  await A.get('/signin'); const back = await A.submit('/signin', { email: 'ada@example.org', password: 'a brand new password' })
  expect(back.at === '/ada', 'new password does not work')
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
  expect(other.at === '/bea', 'another address is locked too')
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
  expect(r.at === '/bea' && has(r, 'Your new password is set.'), `ended at ${r.at}`)
  const again = await browser('r2').get(p)
  expect(again.status === 404, 'link works twice')
  const oldSession = await B.get('/home')
  expect(oldSession.status === 303 && oldSession.location.startsWith('/signin'), 'older session survived the reset')
  const users = execFileSync(process.execPath, ['--no-warnings', 'server.mjs', 'users'], { cwd: ROOT, env, encoding: 'utf8' })
  expect(users.includes('bea@elsewhere.net') && users.includes('3 accounts'), `users: ${users}`)
})
await step('delete an account', async () => {
  const D = browser('del'); await D.get('/signup')
  await D.submit('/signup', { name: 'Dee Temporary', email: 'dee@example.org', password: 'temporary password' })
  await D.get('/new'); await D.submit('/new', { type: 'researcher', name: 'Solo work' })
  await D.get('/account')
  const wrong = await D.post('/account/delete', { password: 'temporary password', confirm: 'yes' })
  expect(wrong.status === 422, 'deleted without the words')
  const r = await D.post('/account/delete', { password: 'temporary password', confirm: 'delete my account' })
  expect(r.status === 200 && has(r, 'Your account is deleted'), `status ${r.status}`)
  const E = browser('del2'); await E.get('/signin')
  const s = await E.post('/signin', { email: 'dee@example.org', password: 'temporary password' })
  expect(s.status === 401, `sign-in after deletion: ${s.status}`)
})
