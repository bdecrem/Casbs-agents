// Outputs (tables, charts, pages), the choice of model for each step, and reading on Claude with an owner's approval.
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DATA, ORIGIN, fake, inkling, step, has, expect } from './world.mjs'
import { O, M, N, pid, proj, conv } from './researcher.mjs'
import { waitFor } from './collecting.mjs'

await step('outputs: a table, a chart from its query, a page placing both; members see them, outsiders get 404; model HTML is text', async () => {
  await M.get(conv)
  const t = await M.submit(`${conv}/send`, { text: 'Please make a table of the PDFs.' })
  const tl = t.html.match(/<section class="made paper made-table" data-made>\s*<h3><a href="([^"]+\/outputs\/(\d+))" data-pane="[^"]+">PDFs and their pages<\/a>/)
  expect(tl, `no link to the table: ${t.html.match(/<ul class="msg-steps">[\s\S]{0,300}/g)?.at(-1)}`)
  const c = await M.submit(`${conv}/send`, { text: 'Now make a chart by kind.' })
  const cl = c.html.match(/<section class="made paper made-chart" data-made>\s*<h3><a href="([^"]+\/outputs\/(\d+))" data-pane="[^"]+">Documents by kind<\/a>/)
  expect(cl && /made-chart[\s\S]{0,600}<svg/.test(c.html), 'the chart is not drawn in the conversation')
  const bad = await M.submit(`${conv}/send`, { text: 'Make a bad chart.' })
  expect(has(bad, 'Could not make a chart.') && has(bad, 'the query has no column'), 'a bad chart was not refused with its reason')
  const pg = await M.submit(`${conv}/send`, { text: `Make a page with ${tl[2]} and ${cl[2]}.` })
  const pl = pg.html.match(/<section class="made paper made-page" data-made>\s*<h3><a href="([^"]+\/outputs\/(\d+))" data-pane="[^"]+">What the library holds<\/a>/)
  expect(pl, 'no link to the page')
  // the list, for a member; 404 for an outsider on every address
  const list = await O.get(`${proj}/outputs`)
  expect(has(list, 'PDFs and their pages') && has(list, 'Documents by kind') && has(list, 'What the library holds') && has(list, 'Reading job 2: Dockers and pay'), 'list')
  for (const u of ['/outputs', `/outputs/${cl[2]}`, `/outputs/${cl[2]}/chart.svg`, `/outputs/${cl[2]}/data.csv`, `/outputs/${pl[2]}/document.md`, '/outputs/999']) {
    const x = await N.get(proj + u); expect(x.status === 404, `${u} answered ${x.status} to an outsider`)
  }
  const nx = await N.post(`${proj}/outputs/${cl[2]}/rerun`, {}); expect(nx.status === 404, `outsider rerun: ${nx.status}`)
  // the table: sortable, the query shown, a CSV
  const tp = await O.get(`${tl[1]}?sort=Pages&dir=desc`)
  expect(tp.status === 200 && has(tp, 'How this was made') && has(tp, 'FROM documents WHERE kind = &#39;pdf&#39;') && has(tp, 'aria-sort="descending"') && has(tp, 'Asked for by Mo Member'), 'table page')
  const tcsv = await O.get(`${tl[1]}/data.csv`)
  expect(tcsv.status === 200 && tcsv.html.includes('Document,Pages'), 'table csv')
  // the chart: every bar is a row of the query, run here on the project file
  const db = new DatabaseSync(path.join(DATA, 'projects', pid, 'project.db'), { readOnly: true })
  const rows = db.prepare('SELECT kind AS k, count(*) AS n FROM documents GROUP BY kind ORDER BY kind').all()
  db.close()
  const svg = await O.get(`${cl[1]}/chart.svg`)
  expect(svg.status === 200 && svg.headers.get('content-type').startsWith('image/svg+xml') && !/<script|on\w+=/i.test(svg.html), 'svg')
  const drawn = [...svg.html.matchAll(/<path d="[^"]+" fill="#[0-9a-f]{6}"><title>([^<]+): ([\d,]+)<\/title>/g)].map(m => [m[1], Number(m[2].replace(/,/g, ''))])
  expect(rows.length > 1 && JSON.stringify(drawn) === JSON.stringify(rows.map(r => [r.k, r.n])), `chart ${JSON.stringify(drawn)} vs query ${JSON.stringify(rows)}`)
  const ccsv = await O.get(`${cl[1]}/data.csv`)
  expect(rows.every(r => ccsv.html.includes(`${r.k},${r.n}`)), 'chart csv')
  // the page: both placed, the quote checked, the model's HTML shown as text
  const pp = await M.get(pl[1])
  expect(has(pp, 'class="output-chart"') && has(pp, 'class="table-wrap output-table"') && has(pp, '<nav class="page-sections"'), `page does not place the outputs: ${pp.html.match(/<article[\s\S]{0,1500}/)?.[0]}`)
  expect(has(pp, '&lt;script&gt;alert(1)&lt;/script&gt;&lt;b&gt;not bold&lt;/b&gt;') && !has(pp, '<script>alert') && !has(pp, '<b>not bold'), 'model HTML reached the page')
  expect(has(pp, 'not found in this document') && /<a class="cite" href="[^"]+\/library\/1\?page=1/.test(pp.html), 'quotes not checked on the page')
  expect(has(pp, 'PDFs and their pages') && has(pp, 'come from these queries'), 'page does not show where its numbers come from')
  const md = await M.get(`${pl[1]}/document.md`)
  expect(md.status === 200 && md.html.startsWith('# What the library holds') && md.html.includes(`{{chart ${cl[2]}}}`), 'markdown download')
  // revise, then run again after the library changes
  const rv = await M.submit(`${conv}/send`, { text: `Rename output ${cl[2]} please.` })
  expect(rv.html.split('made-chart').length === 2 && /made-chart" data-made>\s*<h3><a [^>]*>Documents of each kind/.test(rv.html) && has(rv, 'Made a chart: <a'), 'revise')
  await O.get(cl[1])
  const rr = await O.submit(`${cl[1]}/rerun`, {})
  expect(has(rr, 'Ran it again on the library as it is now.') && has(rr, 'Revised by Mo Member'), 'rerun')
  // metered by step
  const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true })
  const st = main.prepare("SELECT step, count(*) AS n FROM usage WHERE step IN ('analysis', 'artifacts') GROUP BY step").all()
  main.close()
  expect(st.length === 2, `usage by step: ${JSON.stringify(st)}`)
})
await step('analysis and charts and pages on Inkling: the switch decides which model makes the output; the server still runs the query', async () => {
  await O.get(`${proj}/settings`)
  await O.submit(`${proj}/settings/steps`, { step_reading: 'inkling', step_analysis: 'inkling', step_artifacts: 'inkling' })
  const before = inkling.calls.length, claudeBefore = fake.calls.length
  await M.get(conv)
  const c = await M.submit(`${conv}/send`, { text: 'Please make a chart by kind.' })
  const jl = c.html.match(/Asked Inkling 2 Mini to make a chart: <a href="([^"]+\/jobs\/(\d+))">Documents by kind<\/a>/)
  expect(jl && has(c, 'Inkling 2 Mini is making it'), `chart not given to Inkling: ${c.html.match(/<ul class="msg-steps">[\s\S]{0,300}/g)?.at(-1)}`)
  expect(fake.calls.slice(claudeBefore).every(b => !b.tools || b.tools.find(t => t.name === 'make_chart').input_schema.properties.brief), 'Claude was offered the old chart tool')
  const job = await waitFor(M, jl[1], /Finished/)
  const ol = job.html.match(/<a href="([^"]+\/outputs\/(\d+))"[^>]*>Open the output<\/a>/)
  expect(ol, `no output from the job: ${job.html.match(/<h1[\s\S]{0,600}/)?.[0]}`)
  expect(inkling.calls.slice(before).some(b => /^You make a chart/.test(b.messages[0].content)), 'Inkling was not asked for the chart')
  const svg = await M.get(`${ol[1]}/chart.svg`)
  expect(svg.status === 200 && /<path d="[^"]+" fill="#[0-9a-f]{6}"><title>pdf: /.test(svg.html), 'the chart was not drawn from the query')
  // a table, with "analysis" on Inkling, goes to Inkling too
  const n = inkling.calls.length
  const t = await M.submit(`${conv}/send`, { text: 'Please make a table of the PDFs.' })
  const tj = t.html.match(/Asked Inkling 2 Mini to make a table: <a href="([^"]+\/jobs\/(\d+))">/)
  expect(tj, 'table not given to Inkling')
  await waitFor(M, tj[1], /Finished/)
  expect(inkling.calls.slice(n).some(b => /^You make a table/.test(b.messages[0].content)), 'Inkling was not asked for the table')
  const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true })
  const st = main.prepare("SELECT step FROM usage WHERE model = 'inkling-2-mini' AND step IN ('analysis', 'artifacts') GROUP BY step").all().map(r => r.step).sort()
  main.close()
  expect(JSON.stringify(st) === '["analysis","artifacts"]', `Inkling use by step: ${JSON.stringify(st)}`)
  // the conversation is told when it ends
  const back = await waitFor(M, conv, /Inkling job \d+ \(Documents by kind\) has finished/)
  expect(has(back, 'has finished'), 'the conversation was not told')
  await O.submit(`${proj}/settings/steps`, { step_reading: 'inkling', step_analysis: 'claude', step_artifacts: 'claude' })
})
await step('reading on Claude: a large job waits for an owner and runs once approved; past the allowance it is refused', async () => {
  await O.get(`${proj}/settings`)
  await O.submit(`${proj}/settings/steps`, { step_conversation: 'claude', step_sources: 'claude', step_reading: 'claude', step_analysis: 'claude', step_artifacts: 'claude' })
  await M.get(conv)
  const r = await M.submit(`${conv}/send`, { text: 'Now read all of them with Claude.' })
  expect(has(r, 'waiting for an owner to approve it'), 'not waiting')
  const j = await M.get(`${proj}/jobs/5`)
  expect(has(j, 'Waiting for an owner to approve it'), 'job page does not say it waits')
  const w = await O.get('/owners/approvals')
  expect(has(w, 'Dockers and pay'), 'not on the approvals page')
  const id = [...w.html.matchAll(/\/owners\/approvals\/(\d+)\/approve/g)].map(m => m[1]).find(x => w.html.indexOf(`/owners/approvals/${x}/approve`) > w.html.indexOf('Dockers and pay') - 2000)
  await O.submit(`/owners/approvals/${id}/approve`, {})
  const done = await waitFor(M, `${proj}/jobs/5`, /Finished/)
  expect(has(done, '4 of 4 documents') && has(done, 'What it found'), 'claude reading did not finish')
  const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'))
  const c = main.prepare("SELECT count(*) AS n FROM usage WHERE step = 'reading' AND model LIKE 'claude%'").get().n
  // past the allowance: a limit just above what Mo has used, smaller than the job
  const mo = main.prepare("SELECT id FROM users WHERE handle = 'mo-member'").get().id
  const used = main.prepare("SELECT coalesce(sum(input_tokens + output_tokens + cache_write_tokens + cache_read_tokens), 0) AS n FROM usage WHERE user_id = ? AND model LIKE 'claude%'").get(mo).n
  main.prepare('UPDATE users SET claude_limit = ? WHERE id = ?').run(used + 5000, mo)
  main.close()
  expect(c >= 4, `claude reading calls: ${c}`)
  await M.get(conv)
  const no = await M.submit(`${conv}/send`, { text: 'Read all again please.' })
  expect(has(no, 'I could not start it') && has(no, 'left this month'), 'not refused')
  await O.submit(`${proj}/settings/steps`, { step_conversation: 'claude', step_sources: 'claude', step_reading: 'inkling', step_analysis: 'claude', step_artifacts: 'claude' })
  const m2 = new DatabaseSync(path.join(DATA, 'casbs-agents.db')); m2.prepare('UPDATE users SET claude_limit = 100000000 WHERE id = ?').run(mo); m2.close()
})
await step('collecting: addresses that are not public are refused', async () => {
  process.env.CASBS_AGENTS_ORIGIN = ORIGIN; process.env.CASBS_AGENTS_DATA = DATA
  const { checkUrl } = await import('../../lib/research/fetcher.mjs')
  for (const u of ['http://127.0.0.1:9/', 'http://10.1.2.3/', 'http://[::1]/', 'http://169.254.169.254/latest', 'file:///etc/passwd', 'http://user:pw@example.org/', 'http://[::ffff:127.0.0.1]/'])
    expect(await checkUrl(u).then(() => false, () => true), `${u} was allowed`)
})
