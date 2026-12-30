// Screenshots of every page, signed out and signed in, at 1440 and 390 wide, against a fresh server with made-up people.
//   node check/shots.mjs <dir> [1440 or 390]      one width only: the two can run side by side, each on its own server
// Needs Playwright. It is not a dependency of this repo: set PLAYWRIGHT to a folder holding node_modules/playwright
// (default: the hilma checkout next to this repo).
import { LOOK_LIST } from '../lib/look.mjs'
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startFakeClaude, startFakeInkling, tinyPdf } from './fake-claude.mjs'
import { startFakeSites } from './fake-sites.mjs'
import { reporterSite } from './reporter-site.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.resolve(process.argv[2] || '')
if (!process.argv[2]) { console.error('Usage: node check/shots.mjs <dir>'); process.exit(1) }
fs.mkdirSync(OUT, { recursive: true })
const PW_HOME = process.env.PLAYWRIGHT || path.join(ROOT, '..', 'hilma')
const { chromium } = createRequire(path.join(PW_HOME, 'package.json'))('playwright')

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'casbs-agents-shots-'))
const port = await new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)) }) })
const ORIGIN = `http://localhost:${port}`
const fake = await startFakeClaude()
const inkling = await startFakeInkling()
// a small web site to collect from
const site = http.createServer((req, res) => {
  const send = (type, body) => { res.writeHead(200, { 'content-type': type }); res.end(body) }
  if (req.url.startsWith('/lookup/pubmed/') || req.url.startsWith('/reporter/')) return reporterSite(req, res, (status, type, body) => { res.writeHead(status, { 'content-type': type }); res.end(body) })
  if (req.url === '/robots.txt') return send('text/plain', 'User-agent: *\nDisallow: /private/\n')
  if (req.url === '/records') return send('text/html', '<title>Harbour records</title><ul><li><a href="/files/wages-1901.pdf">Wages</a></li><li><a href="/files/ships.csv">Ships</a></li><li><a href="/private/kept.pdf">Kept</a></li></ul>')
  if (req.url === '/files/wages-1901.pdf') return send('application/pdf', tinyPdf(['Quay wages for 1901', 'A docker earned twenty shillings a week in summer.']))
  if (req.url === '/files/ships.csv') return send('text/csv', 'ship,year,tons\nAurora,1901,300\nHope,1902,450\n')
  if (reviewerLookup(req, res)) return
  res.writeHead(404); res.end()
})
// what the Reviewer looks up for its made-up paper (see REVIEW_PAPER below): its own DOI by title, the cited paper's DOI
// by title, and an open copy of the cited paper. Anything else is not answered here.
function reviewerLookup(req, res) {
  const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname)
  const json = o => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); return true }
  if (p === '/lookup/crossref/works') return json({ message: { items: /Ships of the harbour/.test(u.searchParams.get('query.bibliographic') || '')
    ? [{ DOI: '10.5555/SHIPS.1', title: ['Ships of the harbour'], author: [{ family: 'Hope' }], issued: { 'date-parts': [[1901]] } }] : [] } })
  if (p === '/lookup/openalex/works' && /Ships and wages on the quay/.test(u.searchParams.get('search') || ''))
    return json({ results: [{ doi: 'https://doi.org/10.5555/quay.9', display_name: 'Ships and wages on the quay', publication_year: 1950, authorships: [] }] })
  if (p.startsWith('/lookup/openalex/works/doi:')) {
    const doi = p.slice('/lookup/openalex/works/doi:'.length)
    return json({ doi: `https://doi.org/${doi}`, type: 'article', locations: doi === '10.5555/ships.1' ? [{ is_oa: true, pdf_url: `${SITE}/oa/ships.pdf` }] : [] })
  }
  if (p === '/oa/ships.pdf') { res.writeHead(200, { 'content-type': 'application/pdf' }); res.end(tinyPdf(['Ships of the harbour', 'A. Hope, 1901', 'Ships left the harbour at dawn in summer.'])); return true }
  return false
}
const REVIEW_PAPER = [['Ships and wages on the quay', 'Ships sail at dawn [1]. Wages rose (Hope, 1901).'], ['The tide sets the hours of work.'],
  ['References', '[1] A. Hope (1901). Ships of the harbour. Harbour Notes 3, 10-20.']]
await new Promise(r => site.listen(0, '127.0.0.1', r))
const SITE = `http://127.0.0.1:${site.address().port}`
fs.writeFileSync(path.join(DATA, 'claude-token'), 'fake-token\n', { mode: 0o600 })
// a stand-in for the mail service, so the edition page shows "Email it to me" as it is where email is set up
// (it keeps the last invitation: its link and how it looks)
const mailbox = http.createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const [text, html] = JSON.parse(Buffer.concat(chunks).toString('utf8')).content.map(c => c.value), link = text.match(/\/join\/[\w-]+/)?.[0]
  if (link) Object.assign(mailbox, { link, html })
  res.writeHead(202); res.end()
})
await new Promise(r => mailbox.listen(0, '127.0.0.1', r))
fs.writeFileSync(path.join(DATA, 'sendgrid-key'), 'made-up-sendgrid-key\n', { mode: 0o600 })
fs.writeFileSync(path.join(DATA, 'inkling-key'), 'fake-inkling-key\n', { mode: 0o600 })
const sites = await startFakeSites(path.join(DATA, 'sites-host'))        // where a Builder project's page is published to
const env = { ...process.env, PORT: String(port), CASBS_AGENTS_DATA: DATA, CASBS_AGENTS_ORIGIN: ORIGIN,
  CASBS_AGENTS_OWNERS: 'margaret.w@example.edu,margaret.p@example.edu', CASBS_AGENTS_CLAUDE_URL: fake.url, CASBS_AGENTS_CLAUDE_TOKEN_FILE: path.join(DATA, 'claude-token'),
  CASBS_AGENTS_COLLECT_ALLOW_HOSTS: `${SITE.replace('http://', '')},${sites.host}`, CASBS_AGENTS_SITES_FILE: sites.file, CASBS_AGENTS_SITES_ORIGIN: sites.origin, CASBS_AGENTS_COLLECT_DELAY_MS: '50',
  CASBS_AGENTS_INKLING_URL: inkling.url, CASBS_AGENTS_INKLING_KEY_FILE: path.join(DATA, 'inkling-key'),
  CASBS_AGENTS_PAPER_LOOKUP_URL: `${SITE}/lookup`, CASBS_AGENTS_MAIL_URL: `http://127.0.0.1:${mailbox.address().port}/v3/mail/send`, CASBS_AGENTS_SENDGRID_KEY_FILE: path.join(DATA, 'sendgrid-key'),
  CASBS_AGENTS_BOX: 'stand-in', CASBS_AGENTS_NETWORK_TICK_MS: '300', CASBS_AGENTS_VOLUMES: path.join(DATA, 'volumes') }
// two backup drives, one plugged in, for Site admin (lib/backups.mjs)
fs.mkdirSync(path.join(DATA, 'volumes', 'One'), { recursive: true })
const ago = h => new Date(Date.now() - h * 3600e3).toISOString()
const backups = (runs, away) => fs.writeFileSync(path.join(DATA, 'backups.json'), JSON.stringify({ attached: ['sandisk'], swapped: ago(away), drives: { sandisk: { volume: 'One', last: ago(6) }, ssk: { volume: 'Two', last: ago(away + 8) } }, runs }))
const goodRun = { started: ago(6), finished: ago(5.98), ok: true, drives: ['sandisk'], bytes: 4_051_390_344, left: [] }
// Builder's network switch: the sockets in a short folder (a socket's path is limited), News Check from the repo
const BOXES = fs.mkdtempSync('/tmp/cas-')
env.CASBS_AGENTS_BOXES_DIR = BOXES
const server = spawn(process.execPath, ['--no-warnings', 'server.mjs'], { cwd: ROOT, env, stdio: 'ignore' })
for (let i = 0; i < 50; i++) { try { if ((await fetch(`${ORIGIN}/health`)).ok) break } catch {} await new Promise(r => setTimeout(r, 100)) }

const browser = await chromium.launch()
const shots = []
async function person(width) {
  const ctx = await browser.newContext({ viewport: { width, height: width > 600 ? 900 : 844 }, deviceScaleFactor: width > 600 ? 1 : 2 })
  return ctx.newPage()
}
// On a phone the page only moves up and down: nothing may be wider than the screen, or slide sideways inside it, and no
// field may have text under 16 px (an iPhone zooms in on those, and then the whole page slides). The one exception is
// Reporter's strip of designs to choose from ([data-strip]), which is swiped sideways one design at a time on purpose:
// the strip itself must fit the screen, and what is inside it may lie beyond its edges.
async function locked(page, name) {
  if (page.viewportSize().width > 600) return
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const bad = await page.evaluate(W => {
      const what = e => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}.${e.getAttribute('class') || ''} "${e.textContent.trim().slice(0, 40)}"`
      const out = [], seen = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'
      if (document.scrollingElement.scrollWidth > W) out.push(`the page is ${document.scrollingElement.scrollWidth} wide`)
      for (const e of document.querySelectorAll('body *')) {
        if (!seen(e) || e.closest('.visually-hidden') || e.parentElement?.closest('[data-strip]')) continue
        const c = getComputedStyle(e), r = e.getBoundingClientRect()
        if (r.width && (r.right > W + 1 || r.left < -1)) out.push(`${Math.round(r.left)} to ${Math.round(r.right)}: ${what(e)}`)
        if (/auto|scroll/.test(c.overflowX) && e.scrollWidth > e.clientWidth + 1 && !e.matches('[data-strip]')) out.push(`slides, ${e.scrollWidth} in ${e.clientWidth}: ${what(e)}`)
        if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && !/hidden|checkbox|radio|file/.test(e.type) && parseFloat(c.fontSize) < 16) out.push(`text of ${c.fontSize}: ${what(e)} ${e.name}`)
      }
      return out
    }, width)
    if (bad.length) wide.push(`${name} at ${width}:\n    ${bad.slice(0, 6).join('\n    ')}`)
  }
  await page.setViewportSize({ width: 390, height: 844 })
}
const wide = []
async function shot(page, name, url) {
  if (url) await page.goto(ORIGIN + url)
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => window.scrollTo(0, 0))      // a page that scrolled to its answer is pictured from its top
  await locked(page, name)
  const file = path.join(OUT, `${name}.png`)
  await page.screenshot({ path: file, fullPage: true })
  shots.push(file)
}
async function fill(page, url, fields, button) {
  await page.goto(ORIGIN + url)
  for (const [k, v] of Object.entries(fields)) await page.fill(`[name="${k}"]`, v)
  await Promise.all([page.waitForLoadState('load'), page.click(`button:has-text("${button}")`)])
}

for (const width of process.argv[3] ? [Number(process.argv[3])] : [1440, 390]) {
  const w = `-${width}`
  const tag = width === 1440 ? 'w' : 'p'
  // signed out
  const out = await person(width)
  await shot(out, `01-landing${w}`, '/')
  await shot(out, `02-signup${w}`, '/signup')
  await shot(out, `03-signin${w}`, '/signin')
  // the old landing page (/landing/sources) in a look the sky does not turn through: its own example, and the plain switch in the footer
  const outLook = v => out.evaluate(async v => { const f = document.querySelector('form[data-sky], form[data-look]'); const d = new URLSearchParams(new FormData(f)); d.set('look', v)
    await fetch('/look', { method: 'POST', body: d, headers: { Accept: 'application/json' } }) }, v)
  await out.goto(ORIGIN + '/landing/sources'); await outLook('blueprint')
  await shot(out, `03-landing-blueprint${w}`, '/landing/sources')
  await outLook('house')
  await fill(out, '/signin', { email: 'nobody@example.org', password: 'wrong password' }, 'Sign in')
  await shot(out, `04-signin-error${w}`)
  await fill(out, '/signup', { name: '', email: 'not-an-email', password: 'short' }, 'Create account')
  await shot(out, `05-signup-errors${w}`)
  await shot(out, `06-not-found${w}`, '/nothing/here')
  await shot(out, `07-invitation-gone${w}`, '/join/not-a-real-token')

  // a fellow signs up, starts a newsletter and adds a colleague, who joins through the link in the email
  const a = await person(width)
  await fill(a, '/signup', { name: 'Margaret Okafor', email: `margaret.${tag}@example.edu`, password: 'long enough password',
    fellowship_year: '2026-27', affiliation: 'University of Michigan' }, 'Create account')
  await shot(a, `10-home-empty${w}`)
  await a.goto(ORIGIN + '/new'); await a.click('label:has(input[name="type"][value="reporter"])')
  await a.fill('[name="name"]', 'Migration research weekly')
  await Promise.all([a.waitForLoadState('load'), a.click('button:has-text("Start project")')])
  const news = new URL(a.url()).pathname
  await shot(a, `11-members-alone${w}`, `${news}/settings`)
  const add = async (at, email, role = 'member') => {
    await a.goto(`${ORIGIN}${at}/settings`); await a.fill('#f-email', email); await a.selectOption('#f-role', role)
    await Promise.all([a.waitForLoadState('load'), a.click('button:has-text("Add member")')])
    return mailbox.link
  }
  const link = await add(news, `daniel.${tag}@law.example.edu`)
  await shot(a, `12-members-pending${w}`)
  { const m = await person(width); await m.setContent(mailbox.html); await shot(m, `13-invitation-email${w}`); await m.close() }

  const b = await person(width)
  await shot(b, `08-join-signed-out${w}`, link)
  await b.goto(ORIGIN + link)
  await Promise.all([b.waitForLoadState('load'), b.click('text=Create an account and join')])
  await shot(b, `09-signup-invited${w}`)
  await b.fill('[name="name"]', 'Daniel Reyes'); await b.fill('[name="password"]', 'another long password')
  await Promise.all([b.waitForLoadState('load'), b.click('button:has-text("Create account")')])
  await shot(b, `14-joined${w}`)
  await shot(b, `15-members-as-member${w}`, `${news}/settings`)

  await add(news, `ines.${tag}@example.org`, 'editor')
  await shot(a, `16-members-owner${w}`, `${news}/settings`)
  // the same page in the iPhone and Mac apps, whose web view has no window.confirm: the question stands in the page
  // (site.js askInPage), and the form is sent only after a yes
  { const ctx = await browser.newContext({ viewport: a.viewportSize(), deviceScaleFactor: width > 600 ? 1 : 2, userAgent: 'Workshop TheWorkshopApp/0.1', storageState: await a.context().storageState() }), m = await ctx.newPage()
    const ask = async () => { await m.click('form[action$="/members/withdraw"] button'); await m.waitForSelector('dialog.ask[open]') }
    await m.goto(`${ORIGIN}${news}/settings`); await ask()
    await shot(m, `16a-app-asks${w}`)
    await m.click('dialog.ask .secondary'); await m.waitForSelector('dialog.ask', { state: 'detached' })
    if (!/Invited as an editor/.test(await m.content())) throw new Error('in the apps, Cancel did not leave things as they were')
    await ask(); await Promise.all([m.waitForEvent('load'), m.click('dialog.ask .button:not(.secondary)')])
    if (!/The invitation is withdrawn/.test(await m.content())) throw new Error('in the apps, a yes did not send the form')
    await ctx.close() }
  await add(news, 'not an address')
  await shot(a, `17-members-error${w}`)
  await shot(a, `17-home${w}`, '/home')
  await shot(a, `18-account${w}`, '/account')
  await shot(b, `19-account-member${w}`, '/account')


  // Researcher: Margaret (an owner) starts a project, talks, uploads, adds Daniel
  await shot(a, `30-projects-empty${w}`, '/projects')
  await shot(a, `30-new-project${w}`, '/new')
  await a.click('.advanced summary')
  await shot(a, `30a-new-project-advanced${w}`)
  await fill(a, '/new', { name: 'Dock labour and seasonal wages' }, 'Start project')
  const proj = new URL(a.url()).pathname
  await shot(a, `31-project-new${w}`)
  // wait until no answer is being written (the page polls and reloads itself when it ends)
  const settled = async () => { for (let i = 0; i < 120; i++) { await new Promise(r => setTimeout(r, 250)); try { if (await a.evaluate(() => document.readyState === 'complete' && !document.querySelector('[data-live]'))) return } catch {} } }
  const say = async text => { await a.fill('textarea[name="text"]', text); await Promise.all([a.waitForEvent('load'), a.click('button:has-text("Send")')]); await settled()
    const gap = await a.evaluate(() => { const t = document.getElementById('thread'); return t.scrollHeight - t.clientHeight - t.scrollTop })
    if (gap > 4) throw new Error(`the conversation is not at its end after "${text}": ${gap} px above it`) }
  await say('I study how dockers in harbour towns were paid compared with farm hands, 1890 to 1910.')
  await say('Yes. Please write the question down.')
  await say('Now write a plan.')
  await say('Propose sources for it.')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-files-'))
  fs.writeFileSync(path.join(dir, 'quay-wages-1901.pdf'), tinyPdf(['In the busy months the dockers earned twice as much in the season as farm hands,', 'while in January many stood idle for weeks.', 'Wage books survive for eleven years between 1891 and 1908 at the quays.']))
  fs.writeFileSync(path.join(dir, 'ledgers.csv'), 'id,title,year\n1,Quay wage book,1901\n2,Farm accounts,1902\n2,Farm accounts,1902\n3,Short row\n4,Harbour office letters,1905\n')
  await Promise.all([a.waitForEvent('load'), a.setInputFiles('#f-files', [path.join(dir, 'quay-wages-1901.pdf'), path.join(dir, 'ledgers.csv')])])
  await settled()
  // an answer being written
  await a.fill('textarea[name="text"]', 'Please write slowly.')
  await Promise.all([a.waitForEvent('load'), a.click('button:has-text("Send")')])
  await new Promise(r => setTimeout(r, 2200))
  await shot(a, `31-answer-being-written${w}`)
  await settled()
  await say('Search the library for what it says about dockers.')
  await a.evaluate(() => window.scrollTo(0, 0))
  await shot(a, `32-project-chat${w}`)
  // an archive page from the rail, in the pane beside the conversation
  if (width > 900) {
    await a.click('.rail .archives a:has-text("Library")')
    await a.waitForSelector('.desk > .side.archive')
    await shot(a, `32a-library-in-pane${w}`)
    await a.click('.side.archive a[data-close-pane]')
    await a.waitForFunction(() => !document.querySelector('.desk > .side.archive'))
  }
  const cite = await a.getAttribute('a.cite', 'href')
  await shot(a, `33-library${w}`, `${proj.replace(/\/chat\/\d+$/, '')}/library`)
  await shot(a, `34-library-search${w}`, `${proj.replace(/\/chat\/\d+$/, '')}/library?q=dockers+season`)
  await shot(a, `35-reader${w}`, cite)
  const base = proj.replace(/\/chat\/\d+$/, '')
  { const l = await add(base, `daniel.${tag}@law.example.edu`); await b.goto(ORIGIN + l); await Promise.all([b.waitForLoadState('load'), b.click('button:has-text("Join project")')]) }
  await shot(a, `36-settings-owner${w}`, base + '/settings')
  await shot(b, `37-settings-member${w}`, base + '/settings')
  await shot(b, `38-projects${w}`, '/projects')
  backups([goodRun], 60)
  await shot(a, `39-owner-people${w}`, '/owners')
  backups([{ ...goodRun, started: ago(30), left: ['could not copy the computer of ab12cd34'] }, { started: ago(6), finished: ago(5.98), ok: false, drives: [], bytes: 0, left: [], error: 'the copy of casbs-agents.db is damaged' }], 240)
  await shot(a, `39a-owner-people-trouble${w}`, '/owners')
  await shot(a, `40-owner-projects${w}`, '/owners/projects')
  await shot(a, `41-owner-approvals${w}`, '/owners/approvals')
  // developer mode: the window that takes a note, its questions, and the Notes page
  const devMode = on => Promise.all([a.waitForEvent('load'), a.evaluate(on => { const f = document.querySelector('form[action="/account/developer-mode"]'); f.elements.on.value = on; f.submit() }, on)])
  await a.goto(ORIGIN + proj); await devMode('1')
  await a.locator('a.note-link.icon-button:visible').first().click()
  await a.fill('dialog.help-pop textarea', 'The grey line is unclear.')
  await shot(a, `41a-note${w}`)
  await a.click('dialog.help-pop button[type="submit"]'); await a.waitForSelector('dialog.help-pop .note-questions')
  await shot(a, `41b-note-questions${w}`)
  await shot(a, `41c-owner-notes${w}`, '/owners/notes')
  await devMode('0')
  await shot(a, `42-account-use${w}`, '/account')
  await shot(a, `43-docs${w}`, '/owners/docs')
  await shot(a, `44-docs-v2${w}`, '/owners/docs/v2')
  // collecting: find online, approve, collect, the job page, the report in the conversation
  await a.goto(ORIGIN + proj)
  await say(`Please find online ${SITE}/records`)
  const table = a.locator('form.sources').last()
  await table.locator('[data-all]').check()
  await shot(a, `44-sources-ticked${w}`)
  await Promise.all([a.waitForEvent('load'), table.locator('.approve').click()])
  await settled()
  const id = await a.evaluate(() => [...document.querySelectorAll('tr.approved')].at(-1).id.match(/\d+/)[0])
  await say(`Now collect ${id}`)
  await new Promise(r => setTimeout(r, 3000))
  await shot(a, `45-job${w}`, `${base}/jobs/1`)
  await a.goto(ORIGIN + proj)
  await a.evaluate(() => { const t = document.getElementById('thread'); t.scrollTop = t.scrollHeight })
  await shot(a, `46-chat-collected${w}`)
  await shot(a, `47-library-collected${w}`, `${base}/library`)
  // the Sources page, as a page and in the pane beside the conversation (Claudia, Dec 30: the set had no picture of it)
  await shot(a, `47a-sources${w}`, `${base}/sources`)
  if (width > 900) {
    await a.goto(ORIGIN + proj)
    await a.click('.rail .archives a:has-text("Sources")')
    await a.waitForSelector('.desk > .side.archive')
    await shot(a, `47b-sources-in-pane${w}`)
    await a.click('.side.archive a[data-close-pane]')
    await a.waitForFunction(() => !document.querySelector('.desk > .side.archive'))
  }
  await a.goto(ORIGIN + proj)
  await say('Please read all the documents.')
  await new Promise(r => setTimeout(r, 3000))
  await shot(a, `48-reading-job${w}`, `${base}/jobs/2`)
  // outputs: a table, a chart, a page placing both (the reading job's table is output 1)
  await a.goto(ORIGIN + proj)
  await say('Please make a table of the PDFs.')
  await a.goto(ORIGIN + proj)
  await say('Now make a chart by kind.')
  await a.goto(ORIGIN + proj)
  await say('Make a page with 2 and 3.')
  await a.goto(ORIGIN + proj)
  await a.evaluate(() => { const t = document.getElementById('thread'); t.scrollTop = t.scrollHeight })
  await shot(a, `49-chat-outputs${w}`)
  await shot(a, `50-outputs${w}`, `${base}/outputs`)
  await shot(a, `51-output-table${w}`, `${base}/outputs/2`)
  await shot(a, `52-output-chart${w}`, `${base}/outputs/3`)
  await shot(a, `53-output-page${w}`, `${base}/outputs/4`)
  // a spreadsheet (output 5): where it was made, and its page
  await a.goto(ORIGIN + proj)
  await say(`do make_workbook ${JSON.stringify({ title: 'The library, in a spreadsheet', tabs: [
    { name: 'Documents', query: `SELECT title AS "Document", kind AS "Kind", pages AS "Pages" FROM documents ORDER BY title`, freeze_columns: 1 },
    { name: 'By kind', query: 'SELECT kind AS "Kind", count(*) AS "Documents" FROM documents GROUP BY kind ORDER BY kind' }],
    about: 'What this holds\nEvery document in the library, and how many there are of each kind.' })}`)
  await a.goto(ORIGIN + proj)
  await a.evaluate(() => { const t = document.getElementById('thread'); t.scrollTop = t.scrollHeight })
  await shot(a, `53a-chat-spreadsheet${w}`)
  await shot(a, `53b-output-spreadsheet${w}`, `${base}/outputs/5`)

  // the looks: the conversation, with a source open beside it, the reader, an output and the settings, as the
  // window shows them (not the whole page)
  const look = async v => a.evaluate(async v => { const d = new URLSearchParams({ csrf: document.querySelector('input[name="csrf"]').value, look: v })
    await fetch('/look', { method: 'POST', body: d, headers: { Accept: 'application/json' } }) }, v)
  const view = async (name, url) => { await a.goto(ORIGIN + url); await a.evaluate(() => document.fonts.ready); await locked(a, name); const file = path.join(OUT, `${name}.png`); await a.screenshot({ path: file }); shots.push(file) }
  await a.goto(ORIGIN + proj)
  const paneUrl = await a.getAttribute('a.cite[data-pane]', 'data-pane')
  for (const v of LOOK_LIST.filter(l => width === 1440 || l.key === 'house' || l.icons).map(l => l.key)) {
    await look(v)
    // a look with its own icons: where the types of project are drawn
    if (LOOK_LIST.find(l => l.key === v).icons) { await view(`65-${v}-projects${w}`, '/home'); await view(`66-${v}-new-project${w}`, '/new') }
    await view(`60-${v}-chat${w}`, proj)
    await view(`61-${v}-chat-source${w}`, paneUrl)
    await view(`62-${v}-reader${w}`, cite)
    await view(`63-${v}-output-chart${w}`, `${base}/outputs/3`)
    await view(`64-${v}-settings${w}`, `${base}/settings`)
  }
  await look('house')
  // the look chooser on the Account page, in every look (on a phone also 320 wide)
  for (const v of LOOK_LIST.map(l => l.key)) {
    await look(v)
    await a.goto(`${ORIGIN}/account#look`)
    await a.reload()   // from /account#look to the same address the browser does not load the page again
    await a.evaluate(() => document.fonts.ready)
    await locked(a, `67-${v}-looks${w}`)
    for (const at of width === 1440 ? [1440] : [390, 320]) {
      await a.setViewportSize({ width: at, height: width === 1440 ? 900 : 844 })
      const file = path.join(OUT, `67-${v}-looks-${at}.png`)
      await a.locator('#look').screenshot({ path: file })
      shots.push(file)
    }
    if (width !== 1440) await a.setViewportSize({ width: 390, height: 844 })
  }
  await look('house')

  // Reporter: a newsletter from the first words to a designed edition
  await a.goto(ORIGIN + '/new')
  await a.check('input[name="type"][value="reporter"]', { force: true })
  await a.fill('[name="name"]', 'Harbour Letter')
  await Promise.all([a.waitForLoadState('load'), a.click('button:has-text("Start project")')])
  const rbase = new URL(a.url()).pathname
  await shot(a, `70-reporter-new${w}`)
  await say('A weekly letter for the harbour board about work and health at the quays.')
  const rchat = new URL(a.url()).pathname
  await say('Call it The Harbour Letter.')
  await shot(a, `75a-reporter-steps${w}`, `${rbase}/brief`)
  await a.goto(ORIGIN + rchat)
  await say(`Please propose searches. The Gazette's feed is at ${SITE}/reporter/feed.xml`)
  const searches = a.locator('form.sources').last()
  await searches.locator('[data-all]').check()
  await shot(a, `71b-reporter-searches${w}`)
  await Promise.all([a.waitForEvent('load'), searches.locator('.approve').click()])
  await settled()
  await say('Good. Now test the supply for the first week of December.')
  for (let i = 0; i < 60 && !(await a.content()).includes('The test is in'); i++) { await new Promise(r => setTimeout(r, 500)); await a.goto(ORIGIN + rchat) }
  await settled()
  await say(`Please keep ${SITE}/reporter/coverage.`)
  // the schedule: proposed in the conversation, approved in this browser's time zone; then the person passes over two steps
  await say('It should come out every weekday at 7 in the morning.')
  await shot(a, `71a-reporter-schedule${w}`)
  await Promise.all([a.waitForEvent('load'), a.locator('[id^="schedule-"] button:has-text("Approve")').click()])
  await say('Just make one now, skip the format and the design.')
  await say('Write the edition for 7 December.')
  await shot(a, `71-reporter-chat${w}`)
  // the five designs to choose from, side by side in the conversation; one at full size; then one chosen
  await say('Show me five designs to choose from.')
  const strip = a.locator('.concepts').last()
  await strip.scrollIntoViewIfNeeded()
  await a.waitForTimeout(1500)
  await shot(a, `78-reporter-designs${w}`)
  const stripShot = async name => { await a.waitForTimeout(900); const file = path.join(OUT, `${name}.png`); await strip.screenshot({ path: file }); shots.push(file) }
  await stripShot(`78a-reporter-designs-strip${w}`)
  await strip.locator('.design-row label').nth(1).click()
  await stripShot(`78b-reporter-designs-next${w}`)
  const firstDesign = await strip.locator('.design-foot a').first().getAttribute('href')
  await shot(a, `79-reporter-design${w}`, firstDesign)
  await a.goto(ORIGIN + rchat)
  await Promise.all([a.waitForEvent('load'), a.locator('.concepts').last().locator('.design-pane button:visible').click()])
  await a.locator('.concepts').last().scrollIntoViewIfNeeded()
  await a.waitForTimeout(1500)
  await shot(a, `79a-reporter-designs-chosen${w}`)
  await shot(a, `72-reporter-editions${w}`, `${rbase}/editions`)
  await a.locator('.schedule-change summary').click()
  await shot(a, `72a-reporter-schedule-change${w}`)
  await shot(a, `73-reporter-edition${w}`, `${rbase}/editions/1`)
  await shot(a, `74-reporter-stories${w}`, `${rbase}/stories`)
  // the page a thumb in the email opens, for someone not signed in: voting down (it sends its form), a reason, up, no vote
  { const mail = await (await a.context().request.get(`${ORIGIN}${rbase}/editions/1/email`)).text()
    const vote = (/\/vote\/[\w.-]+/.exec(mail) || [])[0]
    if (!vote) throw new Error('no thumbs in the edition')
    const out = await (await browser.newContext({ viewport: { width, height: 900 } })).newPage()
    const press = async label => { await Promise.all([out.waitForEvent('load'), out.getByRole('button', { name: label }).click()]) }
    await out.goto(`${ORIGIN}${vote}?v=down`)
    await out.getByText('Thumbs down, saved').waitFor()
    await shot(out, `81a-vote-down${w}`)
    await press('Too thin')
    await shot(out, `81b-vote-reason${w}`)
    await press('Change to thumbs up')
    await shot(out, `81c-vote-up${w}`)
    await press('Remove my vote')
    await shot(out, `81d-vote-none${w}`)
    await out.context().close() }
  await shot(a, `75-reporter-brief${w}`, `${rbase}/brief`)
  await shot(a, `76-reporter-job${w}`, `${rbase}/jobs/1`)
  await shot(a, `77-reporter-settings${w}`, `${rbase}/settings`)
  // the email itself, as a mail program shows it, at 600 and 375 wide: the default design, then the one asked for
  const email = async name => {
    const e = await a.context().newPage()
    for (const ew of [600, 375]) {
      await e.setViewportSize({ width: ew, height: 900 })
      await e.goto(`${ORIGIN}${rbase}/editions/1/email`)
      const over = await e.evaluate(() => document.scrollingElement.scrollWidth)
      if (over > ew) wide.push(`${name} at ${ew}: the email is ${over} wide`)
      const file = path.join(OUT, `${name}-${ew}.png`)
      await e.screenshot({ path: file, fullPage: true })
      shots.push(file)
    }
    await e.close()
  }
  if (width === 1440) await email('80-email-default')
  await a.goto(ORIGIN + rchat)
  await say('Let us change the design: Georgia, green section titles.')
  if (width === 1440) await email('81-email-designed')

  // Reviewer: one paper, its references listed, the cited papers fetched, the citing sentences, the result
  const until = async re => { for (let t = Date.now(); ; ) { await a.reload(); if (re.test(await a.content())) return; if (Date.now() - t > 60000) throw new Error(`the Reviewer page never showed ${re}`); await a.waitForTimeout(700) } }
  const press = async text => Promise.all([a.waitForLoadState('load'), a.click(`button:has-text("${text}")`)])
  await a.goto(ORIGIN + '/new')
  await a.check('input[name="type"][value="reviewer"]', { force: true })
  await a.fill('[name="name"]', 'Quay review')
  await press('Start project')
  const vbase = new URL(a.url()).pathname
  await shot(a, `90-reviewer-new${w}`)
  fs.writeFileSync(path.join(dir, 'quay.pdf'), tinyPdf(REVIEW_PAPER))
  await a.setInputFiles('#f-files', path.join(dir, 'quay.pdf'))
  // the page sends the file in parts and then moves on by itself: wait for that, not for a reload
  await a.click('button:has-text("Upload the paper")')
  await a.waitForSelector('button:has-text("List its references")', { timeout: 60000 })
  await shot(a, `91-reviewer-paper${w}`)
  await press('List its references')
  await until(/refs\.bib/)
  await shot(a, `92-reviewer-refs${w}`)
  await press('Fetch the cited papers')
  await until(/1 of 1 cited paper/)
  await shot(a, `93-reviewer-fetched${w}`)
  await press('Find the citing sentences')
  await until(/citing sentences?[;.]/)
  await shot(a, `94-reviewer-cites${w}`)
  await press('Check each citation')
  await until(/What the check found/)
  await shot(a, `95-reviewer-result${w}`)
  await shot(a, `96-reviewer-help${w}`, `/help/reviewer?from=${vbase}`)

  // Coding documents: a proposed coding with its approve button, then the trial's answers on the job page and in the conversation
  await fill(a, '/new', { name: 'Harbour statutes' }, 'Start project')
  const cbase = new URL(a.url()).pathname.replace(/\/chat\/\d+$/, '')
  const AREAS = ['labour', 'tax', 'trade']
  const statutes = Array.from({ length: 5 }, (_, i) => {
    const f = path.join(dir, `statute-${i + 1}.pdf`)
    fs.writeFileSync(f, tinyPdf([`Statute ${i + 1} of the Harbour Code.`, `Section 1. The harbour court=${i % 2 ? 'no' : 'yes'} hears disputes under it.`,
      `Section 2. A breach is punished by a fine=${(i + 1) * 20} shillings at most.${i === 2 ? ' misquote' : ''}`, ...(i === 3 ? [] : [`Section 3. It concerns area=${AREAS[i % 3]} on the quays.`])]))
    return f
  })
  await Promise.all([a.waitForEvent('load'), a.setInputFiles('#f-files', statutes)])
  await settled()
  await say(`do propose_coding ${JSON.stringify({ title: 'Courts, fines and areas', instruction: 'For each statute, say whether it names a court, the highest fine it sets, and which area of law it is about. Answer only from the statute.',
    fields: [{ name: 'court', label: 'Names a court', kind: 'yes_no' }, { name: 'fine', label: 'Highest fine', kind: 'number', min: 0, max: 1000, about: 'In shillings.' }, { name: 'area', label: 'Area of law', kind: 'label', options: AREAS }],
    quote: true, documents: { all: true }, why: 'To compare the statutes on the same three questions.' })}`)
  await shot(a, `97-coding-proposed${w}`)
  await Promise.all([a.waitForEvent('load'), a.click('.proposal button:has-text("Approve")')])
  await settled()
  await say('do start_coding {"proposal":1}')
  await a.goto(`${ORIGIN}${cbase}/jobs/1`)
  for (let t = Date.now(); !/Finished/.test(await a.content()); ) { if (Date.now() - t > 60000) throw new Error('the coding job never finished'); await a.waitForTimeout(500); await a.reload() }
  await shot(a, `98-coding-job${w}`)
  await a.goto(ORIGIN + cbase)
  await settled()
  await shot(a, `99-coding-in-conversation${w}`)
  // the comparison with codes people made: statute-2's court and statute-5's area differ, statute-3 has no human fine
  const hc = path.join(dir, 'human-codes.csv')
  fs.writeFileSync(hc, 'statute,court,fine,area\n' + Array.from({ length: 5 }, (_, i) => `statute-${i + 1},${i === 1 ? 'yes' : i % 2 ? 'no' : 'Yes'},${i === 2 ? '' : (i + 1) * 20},${i === 4 ? 'trade' : AREAS[i % 3]}`).join('\n') + '\n')
  await Promise.all([a.waitForEvent('load'), a.setInputFiles('#f-files', [hc])])
  await settled()
  await say(`do compare_with_human_codes ${JSON.stringify({ coding_set: 1, human_codes: 7, document_column: 'statute', columns: { court: 'court', fine: 'fine', area: 'area' } })}`)
  await shot(a, `99b-comparison-in-conversation${w}`)
  // documents 1 to 5 are the statutes, 6 the coded set as a sheet, 7 the human codes
  const cmp = await a.getAttribute('.made h3 a:has-text("machine and human codes")', 'href')
  await shot(a, `99c-comparison${w}`, cmp)
  // fetching from a list of addresses: the sites to tick, then each address with what happened to it
  await a.goto(ORIGIN + cbase)
  await settled()
  await say(`do propose_fetching_list ${JSON.stringify({ title: 'Harbour files', why: 'To bring in the files the statutes cite.', addresses: [`${SITE}/files/wages-1901.pdf`, `${SITE}/files/ships.csv`,
    `${SITE}/private/kept.pdf`, `${SITE}/list/gone.pdf`, 'https://records.harbour.example.org/annual-1902.pdf', 'https://records.harbour.example.org/annual-1903.pdf'] })}`)
  await shot(a, `99d-fetch-proposed${w}`)
  await a.check(`.fetch-sites input[value="${SITE}"]`)
  await Promise.all([a.waitForEvent('load'), a.click('button:has-text("Approve the ticked sites")')])
  await settled()
  await say('do start_fetching_list {"proposal":2}')
  await a.goto(`${ORIGIN}${cbase}/jobs/2`)
  for (let t = Date.now(); !/Finished/.test(await a.content()); ) { if (Date.now() - t > 60000) throw new Error('the fetching job never finished'); await a.waitForTimeout(500); await a.reload() }
  await shot(a, `99e-fetch-job${w}`)

  // Builder: a script written and run in the project's computer (the stand-in: nothing runs here), then
  // the Runs and Files pages and one file
  await a.goto(ORIGIN + '/new')
  await a.check('input[name="type"][value="builder"]', { force: true })
  await a.fill('[name="name"]', 'Migrant rights scores')
  await Promise.all([a.waitForLoadState('load'), a.click('button:has-text("Start project")')])
  const bbase = new URL(a.url()).pathname
  await say('Rebuild the score tables from the answers, and check Argentina 2023.')
  await say(`do write_file ${JSON.stringify({ path: 'scripts/scores.py', content: 'import pandas as pd\n\nanswers = pd.read_csv("library/answers.csv")\nscores = answers.groupby(["country", "year", "category", "question_type"])["subscore"].mean().round(1)\nscores.to_csv("out/scores.csv")\nprint(scores.loc["Argentina", 2023].head())\n' })}`)
  await say('do run_command {"command":"echo country,year,score > out/scores.csv && python3 scripts/scores.py","why":"Rebuild the scores"}')
  await a.evaluate(() => window.scrollTo(0, 0))
  await shot(a, `9a-builder-chat${w}`)
  await shot(a, `9b-builder-runs${w}`, `${bbase}/runs`)
  await shot(a, `9c-builder-files${w}`, `${bbase}/files`)
  await shot(a, `9d-builder-file${w}`, `${bbase}/files/view?path=scripts%2Fscores.py`)
  await shot(a, `9d1-builder-downloads-none${w}`, `${bbase}/downloads`)
  await a.goto(`${ORIGIN}${bbase}`)
  await say('do write_file {"path":"scripts/scores.py","content":"import pandas as pd\\n\\nanswers = pd.read_csv(\\"library/answers.csv\\")\\n"}')
  await say('do make_download {"path":"out/scores.csv","name":"Score table"}')
  await say('do make_download {"path":"scripts","name":"The scripts","version":"1.2"}')
  await shot(a, `9d2-builder-versions${w}`, `${bbase}/versions`)
  await shot(a, `9d3-builder-version${w}`, `${bbase}/versions/1`)
  // a page of the project on the web: published in the conversation, with Website in the sidebar, and in Settings
  await a.goto(`${ORIGIN}${bbase}`)
  await say('do write_file {"path":"site/index.html","content":"<title>Scores</title><canvas></canvas>"}')
  await say('do publish_page {"path":"site","name":"migrant-rights-scores"}')
  await shot(a, `9d6-builder-published${w}`)
  await shot(a, `9d7-builder-page-settings${w}`, `${bbase}/settings`)
  await a.goto(`${ORIGIN}${bbase}/downloads`)
  a.once('dialog', d => d.accept())
  await Promise.all([a.waitForLoadState('load'), a.click('button:has-text("Let anyone download version 1.2")')])
  await shot(a, `9d4-builder-downloads${w}`)
  for (const k of ['versions', 'downloads']) await shot(a, `9d5-help-${k}${w}`, `/help/${k}`)
  // News Check, a Builder project's own app (apps/newscheck), installed by the admin command in Margaret's project: the
  // switch in Settings, the site signed out and in, a story added by hand with a review and her rating, Known knowledge
  // with a brief asked for, the extension's key
  await a.goto(ORIGIN + '/new')
  await a.check('input[name="type"][value="builder"]', { force: true })
  await a.fill('[name="name"]', 'Calm Filter')
  await Promise.all([a.waitForLoadState('load'), a.click('button:has-text("Start project")')])
  const nproj = new URL(a.url()).pathname.split('/').slice(0, 3).join('/')
  await shot(a, `9e-network-off${w}`, `${nproj}/settings`)
  const made = execFileSync(process.execPath, ['--no-warnings', 'server.mjs', 'install-app', nproj.slice(1), 'newscheck'], { cwd: ROOT, env, encoding: 'utf8' })
  const nbase = new URL(made.match(/site is (http\S+)/)[1]).pathname.replace(/\/$/, '')
  for (let t = Date.now(); (await fetch(ORIGIN + nbase + '/')).status !== 200; ) { if (Date.now() - t > 20000) throw new Error('News Check never started'); await a.waitForTimeout(300) }
  await shot(a, `9f-network-on${w}`, `${nproj}/settings`)
  await a.goto(`${ORIGIN}${nbase}/claims`)
  await a.click('summary:has-text("Add a story")')
  await a.fill('[name="claim"]', 'Half of the quay was flooded on Monday')
  await Promise.all([a.waitForLoadState('load'), a.click('button:has-text("Check it")')])
  for (let t = Date.now(); /Being checked now/.test(await a.content()) && Date.now() - t < 20000; ) { await a.waitForTimeout(300); await a.reload() }
  { const add = a.locator('details.edit:has([name="note"]) > summary'); if (await add.count()) await add.first().click() }
  await a.fill('[name="note"]', 'The harbour office says only the north quay flooded.')
  await Promise.all([a.waitForLoadState('load'), a.click('button:has-text("Add review")')])
  await a.click('summary:has-text("Change the rating")')
  await a.check('form[action$="/rating"] input[name="verdict"][value="missing_context"]')
  await a.fill('[name="reason"]', 'The harbour office reports the north quay flooded, not half the quay.')
  await Promise.all([a.waitForLoadState('load'), a.click('button:has-text("Save rating")')])
  await shot(a, `9g-newscheck-story${w}`)
  await shot(a, `9h-newscheck-stories${w}`, `${nbase}/claims`)
  await a.goto(`${ORIGIN}${nbase}/briefs`)
  await a.click('summary:has-text("Ask for a brief")')
  await a.fill('[name="topic"]', 'Harbour bridge')
  await Promise.all([a.waitForLoadState('load'), a.click('button:has-text("Write the brief")')])
  for (let t = Date.now(); !/Harbour bridge<\/a>/.test(await a.content()) && Date.now() - t < 20000; ) { await a.waitForTimeout(300); await a.reload() }
  await shot(a, `9i-newscheck-briefs${w}`)
  await a.click('.stories li a')
  await a.waitForLoadState('load')
  await shot(a, `9j-newscheck-brief${w}`)
  await a.goto(`${ORIGIN}${nbase}/extension`)
  await Promise.all([a.waitForLoadState('load'), a.click('form[action$="/extension/key"] button')])
  await shot(a, `9k-newscheck-key${w}`)
  { const ctx = await a.context().browser().newContext({ viewport: a.viewportSize() }), anon = await ctx.newPage()
    await shot(anon, `9l-newscheck-signed-out${w}`, `${nbase}/`); await ctx.close() }
  // the parts on their own (the site's owners only): the member's New project page has none; Margaret's lists them
  // under their own heading; one part's conversation
  await shot(b, `80-new-project-member${w}`, '/new')
  await shot(a, `80-new-project-owner${w}`, '/new')
  await a.click('.advanced summary')
  await a.check('input[name="type"][value="coding"]')
  await a.fill('[name="name"]', 'Statute coding on its own')
  await Promise.all([a.waitForLoadState('load'), a.click('button:has-text("Start project")')])
  await shot(a, `81-part-new${w}`)
  await Promise.all([a.waitForEvent('load'), a.setInputFiles('#f-files', [path.join(dir, 'quay-wages-1901.pdf')])])
  await settled()
  await say(`do propose_coding ${JSON.stringify({ title: 'Pay by season', instruction: 'For each wage book, say which season pays most.', fields: [{ name: 'season', label: 'Season that pays most', kind: 'label', options: ['summer', 'winter'] }], quote: true, documents: { all: true }, why: 'To see the coding on its own.' })}`)
  await shot(a, `82-part-chat${w}`)
  if (width === 390) {
    await a.setViewportSize({ width: 320, height: 700 })
    for (const [name, url] of [['80-new-project-owner-320', '/new'], ['82-part-chat-320', new URL(a.url()).pathname]]) {
      await a.goto(ORIGIN + url); await a.evaluate(() => document.fonts.ready)
      const file = path.join(OUT, `${name}.png`); await a.screenshot({ path: file, fullPage: true }); shots.push(file)
    }
    await a.setViewportSize({ width: 390, height: 844 })
  }

  // a signed-in person opens an invitation
  const link2 = await add(news, `ines2.${tag}@example.org`)
  const c = await person(width)
  await fill(c, '/signup', { name: 'Ines Park', email: `ines2.${tag}@example.org`, password: 'yet another password' }, 'Create account')
  await shot(c, `20-join-signed-in${w}`, link2)

  const reset = execFileSync(process.execPath, ['--no-warnings', 'server.mjs', 'reset-password', `daniel.${tag}@law.example.edu`], { cwd: ROOT, env, encoding: 'utf8' })
  await shot(await person(width), `21-reset${w}`, new URL(reset.split('\n')[0]).pathname)
  await shot(await person(width), `22-reset-gone${w}`, '/reset/not-a-real-token')
}

await browser.close()
server.kill()
fake.close()
site.close()
mailbox.close()
sites.close()
inkling.close()
fs.rmSync(DATA, { recursive: true, force: true })
fs.rmSync(BOXES, { recursive: true, force: true })
console.log(`${shots.length} screenshots in ${OUT}`)
if (wide.length) { console.error(`\nOn a phone these pages are wider than the screen:\n  ${wide.join('\n  ')}`); process.exit(1) }
