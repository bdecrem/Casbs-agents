// Screenshots of every page, signed out and signed in, at 1440 and 390 wide, against a fresh server with made-up people.
//   node check/shots.mjs <dir>
// Needs Playwright. It is not a dependency of this repo: set PLAYWRIGHT to a folder holding node_modules/playwright
// (default: the hilma checkout next to this repo).
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.resolve(process.argv[2] || '')
if (!process.argv[2]) { console.error('Usage: node check/shots.mjs <dir>'); process.exit(1) }
fs.mkdirSync(OUT, { recursive: true })
const PW_HOME = process.env.PLAYWRIGHT || path.join(ROOT, '..', 'hilma')
const { chromium } = createRequire(path.join(PW_HOME, 'package.json'))('playwright')

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'casbs-agents-shots-'))
const port = await new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)) }) })
const ORIGIN = `http://localhost:${port}`
const env = { ...process.env, PORT: String(port), CASBS_AGENTS_DATA: DATA, CASBS_AGENTS_ORIGIN: ORIGIN }
const server = spawn(process.execPath, ['--no-warnings', 'server.mjs'], { cwd: ROOT, env, stdio: 'ignore' })
for (let i = 0; i < 50; i++) { try { if ((await fetch(`${ORIGIN}/health`)).ok) break } catch {} await new Promise(r => setTimeout(r, 100)) }

const browser = await chromium.launch()
const shots = []
async function person(width) {
  const ctx = await browser.newContext({ viewport: { width, height: width > 600 ? 900 : 844 }, deviceScaleFactor: width > 600 ? 1 : 2 })
  return ctx.newPage()
}
async function shot(page, name, url) {
  if (url) await page.goto(ORIGIN + url)
  await page.evaluate(() => document.fonts.ready)
  const file = path.join(OUT, `${name}.png`)
  await page.screenshot({ path: file, fullPage: true })
  shots.push(file)
}
async function fill(page, url, fields, button) {
  await page.goto(ORIGIN + url)
  for (const [k, v] of Object.entries(fields)) await page.fill(`[name="${k}"]`, v)
  await Promise.all([page.waitForLoadState('load'), page.click(`button:has-text("${button}")`)])
}

for (const width of [1440, 390]) {
  const w = `-${width}`
  const tag = width === 1440 ? 'w' : 'p'
  // signed out
  const out = await person(width)
  await shot(out, `01-landing${w}`, '/')
  await shot(out, `02-signup${w}`, '/signup')
  await shot(out, `03-signin${w}`, '/signin')
  await fill(out, '/signin', { email: 'nobody@example.org', password: 'wrong password' }, 'Sign in')
  await shot(out, `04-signin-error${w}`)
  await fill(out, '/signup', { name: '', email: 'not-an-email', password: 'short' }, 'Create account')
  await shot(out, `05-signup-errors${w}`)
  await shot(out, `06-not-found${w}`, '/teams/nothing-here')
  await shot(out, `07-invitation-gone${w}`, '/join/not-a-real-token')

  // a fellow signs up, makes a team, invites a colleague
  const a = await person(width)
  await fill(a, '/signup', { name: 'Margaret Okafor', email: `margaret.${tag}@example.edu`, password: 'long enough password',
    fellowship_year: '2026-27', affiliation: 'University of Michigan' }, 'Create account')
  await shot(a, `10-home-empty${w}`)
  await shot(a, `11-teams-empty${w}`, '/teams')
  await fill(a, '/teams', { name: 'Migration and memory reading group' }, 'Create team')
  const teamUrl = new URL(a.url()).pathname
  await shot(a, `12-team-new${w}`)
  await fill(a, teamUrl, { email: '' }, 'Make an invitation link')
  await shot(a, `13-team-link${w}`)
  const link = new URL(await a.inputValue('#invite-link')).pathname

  const b = await person(width)
  await shot(b, `08-join-signed-out${w}`, link)
  await b.goto(ORIGIN + link)
  await Promise.all([b.waitForLoadState('load'), b.click('text=Create an account and join')])
  await shot(b, `09-signup-invited${w}`)
  await b.fill('[name="name"]', 'Daniel Reyes'); await b.fill('[name="email"]', `daniel.${tag}@law.example.edu`); await b.fill('[name="password"]', 'another long password')
  await Promise.all([b.waitForLoadState('load'), b.click('button:has-text("Create account")')])
  await shot(b, `14-team-as-member${w}`)

  await fill(a, teamUrl, { email: `ines.${tag}@example.org` }, 'Make an invitation link')
  await a.goto(ORIGIN + teamUrl)
  await shot(a, `15-team-owner${w}`)
  await shot(a, `16-home${w}`, '/home')
  await shot(a, `17-teams${w}`, '/teams')
  await shot(a, `18-account${w}`, '/account')
  await shot(b, `19-account-member${w}`, '/account')

  // a signed-in person opens an invitation
  await fill(a, teamUrl, { email: '' }, 'Make an invitation link')
  const link2 = new URL(await a.inputValue('#invite-link')).pathname
  const c = await person(width)
  await fill(c, '/signup', { name: 'Ines Park', email: `ines2.${tag}@example.org`, password: 'yet another password' }, 'Create account')
  await shot(c, `20-join-signed-in${w}`, link2)

  const reset = execFileSync(process.execPath, ['--no-warnings', 'server.mjs', 'reset-password', `daniel.${tag}@law.example.edu`], { cwd: ROOT, env, encoding: 'utf8' })
  await shot(await person(width), `21-reset${w}`, new URL(reset.split('\n')[0]).pathname)
  await shot(await person(width), `22-reset-gone${w}`, '/reset/not-a-real-token')
}

await browser.close()
server.kill()
fs.rmSync(DATA, { recursive: true, force: true })
console.log(`${shots.length} screenshots in ${OUT}`)
