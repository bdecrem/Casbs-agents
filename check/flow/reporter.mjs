// Reporter: the brief, the searches and stories, an edition, its email and the thumbs.
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ROOT, DATA, ORIGIN, fake, mailbox, browser, step, has, expect } from './world.mjs'
import { site, SITE } from './web.mjs'
import { O, N, lastCall, quiet } from './researcher.mjs'

// ---- Reporter: one conversation that makes a newsletter (lib/reporter/), on a made-up harbour topic
export let rproj = '', rconv = '', rpid = ''
export const rdb = () => new DatabaseSync(path.join(DATA, 'projects', rpid, 'project.db'), { readOnly: true })
export const rsay = async text => { await O.get(rconv); return O.submit(`${rconv}/send`, { text }) }
export const rdo = (tool, input) => rsay(`do ${tool} ${JSON.stringify(input)}`)
await step('Reporter: a template can set the lead story apart with is_lead, the first story of the edition only', async () => {
  const { valuesOf, render } = await import(path.join(ROOT, 'lib/reporter/email.mjs'))
  const item = h => ({ headline: h, summary: 'Text.', link: 'https://example.org/' + h, kind: 'Study', lines: [], coverage: [] })
  const v = valuesOf({ newsletter: 'N', n: 1, date: '2026-01-05', subject: 'S', content: { opening: '', closing: '', sections: [{ title: 'A', items: [item('one'), item('two')] }, { title: 'B', items: [item('three')] }] } })
  const out = render('{{#each sections}}{{#each items}}{{#if is_lead}}<h1>{{headline}}</h1>{{else}}<p>{{headline}}</p>{{/if}}{{/each}}{{/each}}', v)
  expect(out.includes('<h1>one</h1>') && out.includes('<p>two</p>') && out.includes('<p>three</p>') && !out.includes('<h1>two') && !out.includes('<h1>three'), out.slice(-200))
})
await step('Reporter: a new project opens with the assistant\'s own first words, and its own parts in the sidebar', async () => {
  await O.get('/new')
  const r = await O.submit('/new', { type: 'reporter', name: 'Harbour Letter' })
  rproj = r.at
  expect(/^\/olga[\w-]*\/harbour-letter$/.test(rproj) && has(r, 'What is the newsletter about, and who will read it?') && has(r, 'Describe the newsletter'), `ended at ${r.at}`)
  for (const part of ['/editions">Editions', '/stories">Stories', '/brief">Brief', '/settings">Settings']) expect(has(r, `${rproj}${part}`), `the sidebar has no ${part}`)
  expect(!has(r, `${rproj}/library`) && !has(r, 'Add files'), 'Researcher\'s parts show on a Reporter project')
  { const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true }); rpid = main.prepare("SELECT public_id FROM projects WHERE slug = 'harbour-letter'").get().public_id; main.close() }
  const first = await O.submit(`${rproj}/send`, { text: 'A weekly letter about life on the quays, for the harbour board.' })
  expect(/\/chat\/\d+#end$/.test(first.at) && has(first, 'Who reads it, and how often should it come out?'), `first answer: ${first.at}`)
  rconv = first.at.replace('#end', '')
  const b = lastCall()
  expect(b.system[1].text.startsWith('You are the newsletter assistant in Reporter') && b.tools.some(t => t.name === 'write_edition') && b.tools.some(t => t.type === 'web_search_20250305'), 'not Reporter\'s prompt and tools')
})
await step('Reporter: brief parts are saved, shown on the Brief page, and reach the agent with every message', async () => {
  const r = await rdo('save_brief', { part: 'name', text: 'The Harbour Letter' })
  expect(has(r, 'Named the newsletter '), 'no step line for the name')
  await rdo('save_brief', { part: 'selection', text: 'Studies on work and health at the quays. A study that found no effect is welcome; say so plainly.' })
  await rdo('save_brief', { part: 'selection', text: 'Studies on work and health at the quays, and local news. Null results are welcome.' })
  const b = lastCall()
  expect(b.messages.filter(m => m.role === 'user').at(-2).content.some(c => c.type === 'text' && c.text.includes('The brief as kept now') && c.text.includes('The Harbour Letter')), 'the brief did not reach the agent')
  const page = await O.get(`${rproj}/brief`)
  expect(page.status === 200 && has(page, 'The Harbour Letter') && has(page, 'and local news. Null results are welcome.') && !has(page, 'A study that found no effect is welcome') && has(page, 'What gets in'), 'the brief page is wrong')
  expect(!/<form[^>]*\/searches\//.test(page.html), 'the brief page has buttons')
  const v = await rdo('read_version', { part: 'selection' })
  expect(has(v, 'Looked at earlier versions of the brief: what gets in.') && has(v, 'A study that found no effect is welcome'), 'what the part said before cannot be read')
})
export let rsearch = []
await step('Reporter: searches proposed; one approved and one declined in the page; a wrong one refused; the agent hears', async () => {
  await rdo('propose_search', { label: 'PubMed: quay work', service: 'pubmed', query: 'quay workers health', why: 'Studies on work at the quays.' })
  await rdo('propose_search', { label: 'Quay Gazette', service: 'feed', url: `${SITE}/reporter/feed.xml`, why: 'Local news.' })
  await rdo('propose_search', { label: 'OpenAlex: harbours', service: 'openalex', query: 'harbour', why: 'Wider research.' })
  const bad = await rdo('propose_search', { label: 'A feed without an address', service: 'feed', why: 'none' })
  expect(has(bad, 'That did not work:') && !has(bad, 'Could not propose'), 'a feed without an address was not refused')
  // each answer's searches are one table: a box a row, one button that approves the ticked ones and tells the agent
  rsearch = [...bad.html.matchAll(/type="checkbox" name="s(\d+)" value="1" aria-label="[^"]*"/g)].map(m => m[1])
  expect(rsearch.length === 3 && has(bad, 'PubMed: quay work') && has(bad, 'quay workers health') && (bad.html.match(new RegExp(`action="${rconv}/searches"`, 'g')) || []).length === 3, `proposed searches on the page: ${rsearch}`)
  expect(has(bad, 'Waiting for you: 3 sources to approve above'), 'no line above the message box for the searches')
  await N.get('/account')
  expect((await N.post(`${rconv}/searches`, { [`s${rsearch[0]}`]: '1' })).status === 404, 'an outsider could approve')
  await O.get(rconv)
  const go = await O.submit(`${rconv}/searches`, { [`s${rsearch[0]}`]: '1' })
  expect(!has(go, 'Go ahead.') && has(go, '1 source. Approved.'), 'approving does not fold the table, or the go-ahead shows as something the person wrote')
  await quiet(O, rconv)
  expect(lastCall().messages.at(-1).content.some(c => /I approved the search "PubMed: quay work"\. Go ahead\./.test(c.text || '')), 'approving did not tell the agent to go on')
  await O.get(rconv)
  await O.submit(`${rconv}/searches`, { [`s${rsearch[1]}`]: '1' })
  await quiet(O, rconv)
  await O.get(rconv)
  const d = await O.submit(`${rconv}/searches`, { act: 'decline', all: rsearch[2] })
  expect(has(d, '>Approved<') && has(d, '>Declined<') && !has(d, 'Waiting for you'), 'the decisions do not show, or the line above the box stays')
  const r = await rsay('Thanks.')
  expect(lastCall().messages.at(-1).content.some(c => c.type === 'text' && /declined the proposed search "OpenAlex: harbours"/.test(c.text)), 'the agent did not hear of the decline')
  const brief = await O.get(`${rproj}/brief`)
  expect(has(brief, 'PubMed: quay work') && has(brief, 'Not in use: OpenAlex: harbours (declined)'), 'the brief page does not list the searches')
})
export let rjob = ''
await step('Reporter: the supply test runs, and its counts per search and per day come back into the conversation', async () => {
  const r = await rdo('find_stories', { since: '2026-12-01', until: '2026-12-07', trial: true })
  expect(has(r, 'Started a test of the sources.'), 'no step line for the search')
  let page
  for (let i = 0; i < 100; i++) { page = await O.open(rconv); if (has(page, 'The search ended.')) break; await new Promise(x => setTimeout(x, 100)) }
  expect(has(page, 'The search ended.'), 'the report did not come back')
  rjob = page.html.match(new RegExp(`<a href="${rproj}/jobs/(\\d+)"[^>]*>Found 4 stories in 2 sources\\.</a>`))?.[1]
  expect(rjob, 'the report does not link to its job')
  const report = fake.calls.map(c => c.body).reverse().find(b => b.messages.at(-1).content.some?.(c => /^Reporter \(the app/.test(c.text || '')))
  const detail = report?.messages.at(-1).content.find(c => /^The counts of this search/.test(c.text || ''))?.text || ''
  expect(/"label":"PubMed: quay work"[^}]*"found":2/.test(detail) && /"label":"Quay Gazette"[^}]*"found":2/.test(detail) && /"date":"2026-12-02","found":1/.test(detail), `the counts the agent got: ${detail.slice(0, 300)}`)
  const j = await O.get(`${rproj}/jobs/${rjob}`)
  expect(has(j, 'Story search') && has(j, 'By source, December 1 to 7') && has(j, 'Studies on PubMed') && has(j, '<summary>Exact search</summary>') && has(j, 'By day') && has(j, 'Quay Gazette') && /data-label="Found">2</.test(j.html), 'the job page does not show the counts')
})
await step('Reporter: the stories page lists them newest first, with source, date, link and the kept text behind a disclosure', async () => {
  const r = await O.get(`${rproj}/stories`)
  expect(r.status === 200 && has(r, '4 stories') && has(r, 'Night shifts on the quay and sleep') && has(r, 'Journal of Example Quays') && has(r, '<summary>Abstract</summary>'), 'the stories page is wrong')
  expect(r.html.indexOf('Fish market opens a night hall') < r.html.indexOf('Night shifts on the quay'), 'not newest first')
  expect(has(r, 'href="https://news.example.org/hall"'), 'no link to the original')
  const used = await O.get(`${rproj}/stories?used=used`)
  expect(has(used, 'None here.'), 'used stories before any edition is final')
})
let rpaper = 0, rpage = 0, rnull = 0, rnews = 0
await step('Reporter: a page from the open web is kept through the polite fetcher', async () => {
  const before = site.visits.length
  const r = await rdo('keep_page', { url: `${SITE}/reporter/coverage` })
  expect(has(r, 'Kept a page from the web.'), 'no step line for the page')
  const v = site.visits.slice(before)
  expect(v.some(x => x.url === '/reporter/coverage' && /casbs-researcher/.test(x.ua)), `not fetched by the polite fetcher: ${JSON.stringify(v.map(x => x.ua))}`)
  const db = rdb()
  const s = db.prepare("SELECT * FROM stories WHERE kind = 'page'").get()
  rpaper = db.prepare("SELECT id FROM stories WHERE doi = '10.5555/quay.1'").get().id
  rnull = db.prepare("SELECT id FROM stories WHERE doi = '10.5555/quay.2'").get().id
  rnews = db.prepare("SELECT id FROM stories WHERE title = 'Fish market opens a night hall'").get().id
  db.close()
  expect(s && s.title === 'Dock workers on nights lose an hour of sleep' && s.source === 'The Example Daily' && s.date === '2026-12-03', `the page story: ${JSON.stringify(s)}`)
  rpage = s.id
})
await step('Reporter: five designs and an edition are refused before their steps are settled, naming the step, with no call to the designer', async () => {
  const before = fake.calls.length
  const r = await rdo('propose_designs', { about: 'A weekly letter for the harbour board.', tone: 'Plain.', look: '' })
  expect(has(r, 'The designs were not made.') && has(r, 'not yet: the five designs come only after the steps are settled'), 'five designs were not refused before their steps')
  expect(!fake.calls.slice(before).some(c => /art director|one complete look/.test(c.body.system?.[1]?.text || '')), 'the designer was called before the steps')
  const e = await rdo('write_edition', { date: '2026-12-07', subject: 'Too early', account: 'none', sections: [{ title: 'A', items: [{ story: rpaper, headline: 'h', summary: 's' }] }] })
  expect(has(e, 'Could not write the edition.') && /What it is and who reads it\\?(&quot;|&#34;|")? is not settled/.test(e.html), 'an edition was not refused before the steps, with the step named')
})
await step('Reporter: a person\'s own words pass over the steps and are kept with their name; words they did not write pass nothing', async () => {
  const bad = await rsay('do skip_step {"steps":["when"],"words":"just\\u0020make one"}')
  expect(has(bad, 'The steps were not passed over.') && has(bad, 'not in the last message a person wrote'), 'words the person did not write passed a step')
  const ok = await rdo('skip_step', { steps: ['about', 'when', 'format', 'name'], words: 'just make one' })
  expect(has(ok, 'Noted the steps you asked to pass over.'), 'the steps were not passed over')
  const brief = await O.get(`${rproj}/brief`)
  expect(has(brief, 'Before the first edition') && has(brief, 'Passed over, as Olga Owner: “just make one”'), 'the brief does not show the step passed over in the person\'s words')
  await rdo('skip_step', { steps: ['design'], words: 'just make one' })
  expect(!has(await O.get(`${rproj}/brief`), 'Before the first edition'), 'the brief still lists the steps when all are settled')
})
let rlink = ''
await step('Reporter: an edition from a paper and its popular coverage, with the server\'s own link and source', async () => {
  const r = await rdo('write_edition', { date: '2026-12-07', subject: 'Night shifts and sleep', opening: 'One study this week.', account: 'Four stories came in; one study fits the brief.',
    sections: [{ title: 'Studies', items: [{ story: rpaper, headline: 'Night shifts cost dock workers an hour of sleep', summary: 'Forty dock workers were followed for six weeks.', lines: [{ label: 'Evidence', text: 'One cohort, forty people.' }],
      coverage: [rpage], link: 'https://evil.example.org/', source: 'A made-up journal' }] }] })
  expect(has(r, `href="${rproj}/editions/1" data-pane="${rproj}/editions/1?pane=1">Wrote edition 1.</a>`), 'no step line for the edition, opening in the pane')
  const list = await O.get(`${rproj}/editions`)
  expect(has(list, 'Edition 1') && has(list, 'Night shifts and sleep') && has(list, 'Draft'), 'the editions page is wrong')
  const e = await O.get(`${rproj}/editions/1`)
  expect(has(e, `<iframe class="edition-frame" src="${rproj}/editions/1/email"`) && has(e, 'sandbox="allow-scripts allow-popups') && has(e, 'Four stories came in') && has(e, 'Email me a copy now') && has(e, 'Mark as final'), 'the edition page is wrong')
  const mail = await O.get(`${rproj}/editions/1/email`)
  { const db = rdb(); rlink = db.prepare('SELECT url FROM stories WHERE id = ?').get(rpaper).url; db.close() }
  expect(has(mail, `href="${rlink}"`) && has(mail, 'Journal of Example Quays') && has(mail, 'Night shifts cost dock workers an hour of sleep') && has(mail, 'Dock workers on nights lose an hour of sleep') && has(mail, 'The Example Daily') && has(mail, 'Evidence:'), 'the email lacks the story\'s own link, source or coverage')
  expect(!has(mail, 'evil.example.org') && !has(mail, 'A made-up journal') && (mail.html.match(/<script/g) || []).length === 1, 'the email took a link or a source from the model, or has a script')
  const csp = mail.headers.get('content-security-policy')
  expect(/default-src 'none'/.test(csp) && /frame-ancestors 'self'/.test(csp) && /script-src 'nonce-[\w+/=]+'$/.test(csp) && mail.html.includes(`<script nonce="${/nonce-([\w+/=]+)/.exec(csp)[1]}">`) && /sandbox/.test(csp) && !/allow-same-origin/.test(csp) && mail.headers.get('x-frame-options') === 'SAMEORIGIN', `the email's headers: ${csp}`)
})
await step('Reporter: "Email it to me" reaches only the signed-in person, from reporter@ola.cx, with both parts; then the hourly limit', async () => {
  await O.get(`${rproj}/editions/1`)
  const r = await O.submit(`${rproj}/editions/1/send`, {})
  expect(has(r, 'Sent to owner@example.org.'), 'not sent')
  expect(mailbox.got.length === 1, `${mailbox.got.length} requests to the mail service`)
  const m = mailbox.got[0]
  expect(m.auth === 'Bearer made-up-sendgrid-key' && m.path === '/v3/mail/send', 'wrong key or address')
  expect(m.body.personalizations.length === 1 && m.body.personalizations[0].to.length === 1 && m.body.personalizations[0].to[0].email === 'owner@example.org' && !m.body.personalizations[0].cc && !m.body.personalizations[0].bcc, `recipients: ${JSON.stringify(m.body.personalizations)}`)
  expect(m.body.from.email === 'reporter@ola.cx' && m.body.from.name === 'The Harbour Letter' && m.body.subject === 'Night shifts and sleep' && !/\[test\]/i.test(m.body.subject), `from or subject: ${JSON.stringify([m.body.from, m.body.subject])}`)
  const [plain, rich] = m.body.content
  expect(plain.type === 'text/plain' && plain.value.includes('Night shifts cost dock workers an hour of sleep') && plain.value.includes(rlink) && !plain.value.includes('<'), 'the plain part is wrong')
  expect(rich.type === 'text/html' && rich.value.includes('Night shifts cost dock workers an hour of sleep') && !rich.value.includes('target="_blank"'), 'the HTML part is wrong')
  expect((await N.post(`${rproj}/editions/1/send`, {})).status === 404, 'an outsider could send it')
  for (let i = 1; i < 20; i++) { await O.get(`${rproj}/editions/1`); await O.post(`${rproj}/editions/1/send`, {}) }
  await O.get(`${rproj}/editions/1`)
  const over = await O.submit(`${rproj}/editions/1/send`, {})
  expect(mailbox.got.length === 20 && has(over, 'in the last hour, the most there can be') && mailbox.got.every(g => g.body.personalizations[0].to[0].email === 'owner@example.org'), `${mailbox.got.length} sent; the 21st said: ${(over.html.match(/class="notice"[^>]*>([^<]*)/) || [])[1]}`)
})
await step('Reporter: a thumb in the email votes with no sign-in, and only once the form is sent; the vote shows on the site and reaches the agent', async () => {
  const mailed = mailbox.got[0].body.content[1].value
  const [up, down] = ['up', 'down'].map(w => (mailed.match(new RegExp(`href="${ORIGIN}(/vote/[\\w.-]+\\?v=${w})"`)) || [])[1])
  expect(up && down && !mailed.includes('<!--vote') && !mailed.includes('<script') && mailed.includes('/static/reporter/thumb-up-dark.png'), 'the email has no thumbs')
  const V = browser('mail program'), at = down.split('?')[0]
  const rows = () => { const db = rdb(); const r = db.prepare('SELECT * FROM votes').all(); db.close(); return r }
  const ask = await V.get(down)
  expect(ask.status === 200 && has(ask, 'data-send-now') && has(ask, 'Save thumbs down') && has(ask, 'Night shifts cost dock workers an hour of sleep') && rows().length === 0, 'opening the link did not ask, or already voted')
  expect(has(ask, 'class="vote-card"'), 'the vote is not on its card')
  const saved = await V.submit(at, { vote: 'down' })
  expect(has(saved, 'Thumbs down, saved') && has(saved, 'Too thin') && rows().length === 1 && rows()[0].vote === 'down' && rows()[0].story_id === rpaper, 'the thumbs down was not saved')
  expect(has(await V.submit(at, { vote: 'down', reason: 'too_thin' }), 'Too thin.') && rows()[0].reason === 'too_thin', 'the reason was not saved')
  const forged = at.replace(/\.(\d+)\.([\w-]+)$/, '.999.$2')
  expect((await V.get(forged)).status === 404 && (await V.get(at.slice(0, -1) + (at.endsWith('A') ? 'B' : 'A'))).status === 404, 'a changed address was taken')
  expect(has(await O.get(`${rproj}/editions/1/email`), 'thumb-down-dark-on.png'), 'the edition does not show the vote')
  expect(/Thumbs down from Olga[^<]*: too thin/.test((await O.get(`${rproj}/stories`)).html), 'the Stories page does not show the vote')
  expect(/Votes on its stories: 0 up, 1 down/.test((await O.get(`${rproj}/brief`)).html), 'the Brief does not count the vote')
  await rsay('Thanks.')
  expect(JSON.stringify(lastCall()).includes('thumbs down (too thin)'), 'the agent does not see the vote')
})
await step('Reporter: after Mark as final its stories are used and refused; a story sent before Reporter is refused too', async () => {
  await O.get(`${rproj}/editions/1`)
  const f = await O.submit(`${rproj}/editions/1/final`, {})
  expect(has(f, 'Edition 1 is final.') && has(f, 'Final, marked by Olga') && !has(f, 'Mark as final</button>'), 'not final')
  const again = await rdo('write_edition', { date: '2026-12-08', subject: 'Again', account: 'x', sections: [{ title: 'Studies', items: [{ story: rpaper, headline: 'Again', summary: 'Again.' }] }] })
  expect(has(again, 'That did not work:') && has(again, 'was used before: it was in edition 1'), 'a used story was not refused')
  await rdo('record_sent', { stories: [{ title: 'Harbour noise and blood pressure', doi: 'https://doi.org/10.5555/QUAY.2' }] })
  const sent = await rdo('write_edition', { date: '2026-12-08', subject: 'Noise', account: 'x', sections: [{ title: 'Studies', items: [{ story: rnull, headline: 'Noise', summary: 'No effect.' }] }] })
  expect(has(sent, 'was used before: it was sent before Reporter'), 'a story sent before was not refused')
  const used = await O.get(`${rproj}/stories?used=used`)
  expect(has(used, 'Night shifts on the quay and sleep') && has(used, `href="${rproj}/editions/1">edition 1</a>`) && has(used, 'Sent before Reporter'), 'the used stories do not show')
})
await step('Reporter: a design change redraws the draft (not the final edition); a bad template is refused', async () => {
  const w = await rdo('write_edition', { date: '2026-12-08', subject: 'The night hall', account: 'One local story.', sections: [{ title: 'Local news', items: [{ story: rnews, headline: 'The fish market opens a night hall', summary: 'Late boats can now sell their catch.' }] }] })
  expect(has(w, 'Wrote edition 2.'), 'edition 2 not written')
  const d = await rdo('change_design', { brief: 'Georgia for everything, section titles in deep green.' })
  expect(has(d, 'Changed the design.'), 'no step line for the design')
  const two = await O.get(`${rproj}/editions/2/email`), one = await O.get(`${rproj}/editions/1/email`)
  expect(has(two, 'Designed by the stand-in') && has(two, 'The fish market opens a night hall') && !has(one, 'Designed by the stand-in'), 'the draft was not redrawn, or the final edition was')
  const designer = fake.calls.map(c => c.body).reverse().find(b => b.system[1].text.startsWith('You design HTML email templates'))
  expect(designer && !designer.tools && designer.messages[0].content[0].text.includes('Georgia for everything'), 'the designer was not asked with its own prompt')
  const bad = await rdo('change_design', { brief: 'A bad one.' })
  expect(has(bad, 'The design was not changed.') && has(bad, 'the designer&#39;s template was refused: no scripts') || has(bad, "the designer's template was refused: no scripts"), 'a bad template was not refused')
  const still = await O.get(`${rproj}/editions/2/email`)
  { const db = rdb(); expect(db.prepare('SELECT count(*) AS n FROM designs').get().n === 1, 'the bad design was kept'); db.close() }
  expect(has(still, 'Designed by the stand-in'), 'the draft changed after a refused design')
  { const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true }); const n = main.prepare("SELECT count(*) AS n FROM usage WHERE step = 'design'").get().n; main.close(); expect(n === 2, `${n} design calls metered`) }
})
