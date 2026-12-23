// Deleting a project, spreadsheets as outputs, and the FDA reports made by recipe.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ROOT, DATA, ORIGIN, fake, env, step, has, expect } from './world.mjs'
import { O, M, N, pid, proj } from './researcher.mjs'

await step('delete the project: wrong name refused, then gone with its folder', async () => {
  await O.get(`${proj}/settings`)
  const wrong = await O.post(`${proj}/delete`, { confirm: 'harbour' })
  expect(wrong.status === 422, `status ${wrong.status}`)
  const r = await O.submit(`${proj}/delete`, { confirm: 'Harbour wages' })
  expect(r.at === '/olga-o' && has(r, 'Harbour wages is deleted.'), `ended at ${r.at}`)
  const gone = await M.get(proj)
  expect(gone.status === 404 && !fs.existsSync(path.join(DATA, 'projects', pid)), 'project still there')
})

// ---- Spreadsheets (kind 'workbook', lib/research/outputs.mjs and xlsx.mjs; Bart, Dec 18: "Spreadsheets as an output the
// Workshop offers"): an Excel file of several tabs, each a query; a table downloads as Excel too; the FDA study's 2026
// reports by recipe (lib/research/recipes/fda.mjs, ops/fda-reports.mjs) from a made-up study database.
let xproj = '', xconv = '', xpid = ''
const xdb = (pid = xpid) => new DatabaseSync(path.join(DATA, 'projects', pid, 'project.db'), { readOnly: true })
const xbytes = async (b, url) => { const r = await fetch(ORIGIN + url, { headers: { Cookie: b.cookie(), 'X-Forwarded-For': b.ip } }); return { status: r.status, type: r.headers.get('content-type') || '', disp: r.headers.get('content-disposition') || '', buf: Buffer.from(await r.arrayBuffer()) } }
// the parts of a zip, read here on their own (not with the app's reader), and a sheet's cells as { ref: { t, s, v } }
const xparts = buf => {
  const out = new Map(); let eocd = buf.length - 22
  while (eocd > 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--
  for (let k = 0, p = buf.readUInt32LE(eocd + 16); k < buf.readUInt16LE(eocd + 10); k++) {
    const len = buf.readUInt16LE(p + 28), name = buf.subarray(p + 46, p + 46 + len).toString(), local = buf.readUInt32LE(p + 42), size = buf.readUInt32LE(p + 20)
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    out.set(name, (buf.readUInt16LE(p + 10) === 8 ? zlib.inflateRawSync(buf.subarray(start, start + size)) : buf.subarray(start, start + size)).toString())
    p += 46 + len + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32)
  }
  return out
}
const xcells = (parts, n) => {
  const shared = [...(parts.get('xl/sharedStrings.xml') || '').matchAll(/<si><t[^>]*>([\s\S]*?)<\/t><\/si>/g)].map(m => m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'))
  const cells = {}
  for (const m of parts.get(`xl/worksheets/sheet${n}.xml`).matchAll(/<c r="([A-Z]+\d+)"(?: s="(\d+)")?(?: t="(\w+)")?><v>([^<]*)<\/v><\/c>/g)) cells[m[1]] = { s: Number(m[2] || 0), t: m[3] || 'n', v: m[3] === 's' ? shared[Number(m[4])] : Number(m[4]) }
  return cells
}
const zlib = await import('node:zlib')
await step('Spreadsheets: the agent makes one with several tabs and a notes tab; it downloads as a real .xlsx and reads back with the right cells and types', async () => {
  const r = await O.submit('/new', { type: 'researcher', name: 'Quay ledgers' })
  xproj = r.at
  { const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true }); xpid = main.prepare("SELECT public_id FROM projects WHERE slug = 'quay-ledgers'").get().public_id; main.close() }
  await O.upload(`${xproj}/library/upload`, [{ name: 'ships.csv', data: Buffer.from('ship,tons,launched,register,code\nAurora,300,1901-04-02,https://ships.example.org/aurora,090059\nHope,450.5,1902-11-30,https://ships.example.org/hope,12\n"Long, Tall Sally",1200,1903-07,,007\n') }])
  const d = xdb(); const sheet = d.prepare("SELECT sheet_table FROM documents WHERE filename = 'ships.csv'").get().sheet_table; d.close()
  const spec = { title: 'Harbour ships, 1901-1903', tabs: [
    { name: 'Ships: by tons', query: `SELECT ship AS "Ship", tons AS "Tons", launched AS "Launched", register AS "Register", code AS "Code" FROM ${sheet} ORDER BY CAST(tons AS REAL)`, link_from: { Ship: 'Register' }, freeze_columns: 1 },
    { name: 'Count', query: `SELECT count(*) AS "Ships", sum(tons) AS "All tons" FROM ${sheet}` }],
    about: 'About these ships\nMade up for the check: three ships & their tons.' }
  const w = await O.submit(`${xproj}/send`, { text: `do make_workbook ${JSON.stringify(spec)}` })
  xconv = w.at.replace('#end', '')
  const made = w.html.match(/<section class="made paper made-workbook" data-made>\s*<h3><a href="([^"]+\/outputs\/(\d+))"/)
  expect(made && has(w, 'Ships by tons<span class="muted">, 3 rows</span>') && has(w, `${made[1]}/data.xlsx`), 'the spreadsheet is not shown where it was made')
  const list = await O.get(`${xproj}/outputs`)
  expect(has(list, 'Harbour ships, 1901-1903') && has(list, '<td data-label="Kind">Spreadsheet</td>'), 'the outputs list')
  const page = await O.get(made[1])
  expect(page.status === 200 && has(page, '<h2>Ships by tons</h2>') && has(page, '<h2>About</h2>') && has(page, 'Download as Excel') && has(page, 'ORDER BY CAST(tons AS REAL)') && !has(page, 'data.csv'), 'the spreadsheet page')
  const x = await xbytes(O, `${made[1]}/data.xlsx`)
  expect(x.status === 200 && x.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' && x.buf.subarray(0, 2).toString() === 'PK' && /filename\*=UTF-8''Harbour%20ships%2C%201901-1903\.xlsx/.test(x.disp), `the download: ${x.status} ${x.type} ${x.disp}`)
  const parts = xparts(x.buf)
  expect(/<sheet name="Ships by tons" sheetId="1"/.test(parts.get('xl/workbook.xml')) && /<sheet name="Count"/.test(parts.get('xl/workbook.xml')) && /<sheet name="About"/.test(parts.get('xl/workbook.xml')), `the tabs: ${parts.get('xl/workbook.xml')}`)
  const c = xcells(parts, 1)
  expect(c.A1.s === 1 && c.A1.v === 'Ship' && /<pane xSplit="1" ySplit="1"[^>]*state="frozen"/.test(parts.get('xl/worksheets/sheet1.xml')) && /<autoFilter ref="A1:E4"\/>/.test(parts.get('xl/worksheets/sheet1.xml')), 'the header row: bold, in place, with a filter')
  expect(c.B2.t === 'n' && c.B2.v === 300 && c.B3.v === 450.5 && c.B4.v === 1200, `numbers are not numbers: ${JSON.stringify([c.B2, c.B3, c.B4])}`)
  expect(c.C2.t === 'n' && c.C2.s === 2 && c.C2.v === 458 && c.C4.t === 's' && c.C4.v === '1903-07', `dates: ${JSON.stringify([c.C2, c.C4])}`)
  expect(c.E2.t === 's' && c.E2.v === '090059' && c.E3.v === '12' && c.A4.v === 'Long, Tall Sally', `an id with a leading zero became a number: ${JSON.stringify([c.E2, c.E3])}`)
  expect(c.A2.s === 3 && /Target="https:\/\/ships\.example\.org\/aurora" TargetMode="External"/.test(parts.get('xl/worksheets/_rels/sheet1.xml.rels')) && (parts.get('xl/worksheets/sheet1.xml').match(/<hyperlink /g) || []).length === 4, 'links')
  expect(xcells(parts, 2).A2.v === 3 && xcells(parts, 2).B2.v === 1950.5 && xcells(parts, 3).A2.v === 'Made up for the check: three ships & their tons.', 'the second tab or the notes tab')
  // read back by the app's own reader, as an upload: every tab a sheet, the same cells
  await O.upload(`${xproj}/library/upload`, [{ name: 'back.xlsx', data: x.buf }])
  const b = xdb(); const back = b.prepare("SELECT sheet, sheet_table FROM documents WHERE filename = 'back.xlsx' ORDER BY id").all()
  const rows = back.length ? b.prepare(`SELECT ship, tons, launched, register, code FROM ${back[0].sheet_table} ORDER BY _row`).all() : []; b.close()
  expect(back.map(s => s.sheet).join('|') === 'Ships by tons|Count|About' && JSON.stringify(rows.map(r => [r.ship, r.tons, r.launched, r.code])) === JSON.stringify([['Aurora', '300', '458', '090059'], ['Hope', '450.5', '1065', '12'], ['Long, Tall Sally', '1200', '1903-07', '007']]), `read back: ${JSON.stringify(back)} ${JSON.stringify(rows)}`)
  // a table downloads as Excel beside its CSV; who may not see the project gets 404
  const t = await O.submit(`${xconv}/send`, { text: `do make_table ${JSON.stringify({ title: 'Ships', query: `SELECT ship AS "Ship", tons AS "Tons" FROM ${sheet}`, note: 'All ships.' })}` })
  const tl = t.html.match(/href="([^"]+\/outputs\/(\d+))" data-pane="[^"]+">Ships<\/a>/)
  const tp = await O.get(tl[1])
  expect(has(tp, 'Download as CSV') && has(tp, 'Download as Excel'), 'a table does not offer Excel')
  const tx = await xbytes(O, `${tl[1]}/data.xlsx`)
  expect(tx.status === 200 && /<sheet name="Ships"/.test(xparts(tx.buf).get('xl/workbook.xml')) && xcells(xparts(tx.buf), 1).B3.v === 450.5, 'the table as Excel')
  for (const u of [`${made[1]}/data.xlsx`, `${tl[1]}/data.xlsx`, made[1]]) expect((await xbytes(N, u)).status === 404, `${u} answered an outsider`)
  expect((await xbytes(O, `${made[1]}/data.csv`)).status === 404, 'a spreadsheet answered as CSV')
  // a tab whose query fails: refused with the reason, nothing made; run again; the apps get the tabs in words
  const bad = await O.submit(`${xconv}/send`, { text: `do make_workbook ${JSON.stringify({ title: 'Broken', tabs: [{ name: 'One', query: 'SELECT nothing FROM nowhere' }] })}` })
  expect(has(bad, 'Could not make a spreadsheet.') && has(bad, 'the tab'), 'a broken tab was not refused')
  const again = await O.submit(`${made[1]}/rerun`, {})
  expect(has(again, 'Ran it again on the library as it is now.'), 'run again')
  const api = JSON.parse((await O.get(`/api/p${xconv}`)).html)
  const item = api.items.find(i => i.t === 'made' && i.kind === 'workbook')
  expect(item && item.tabs.map(t => t.name).join('|') === 'Ships by tons|Count|About' && item.text.startsWith('- Ships by tons, 3 rows') && item.download.endsWith('/data.xlsx'), `the apps: ${JSON.stringify(item)}`)
  // an ordinary project's agent is offered no recipe
  const tool = fake.calls.map(c => c.body).reverse().find(b => b.tools?.some(t => t.name === 'make_workbook')).tools.find(t => t.name === 'make_workbook')
  expect(!tool.input_schema.properties.recipe && tool.input_schema.required.includes('tabs'), 'a recipe was offered in a project without the FDA sheets')
})
await step('FDA reports: the two 2026 spreadsheets made by recipe from the imported sheets, with the original\'s tabs, columns and counts; made again in place; offered to the agent', async () => {
  const file = path.join(DATA, 'made-up-study-2026.db')
  const s = new DatabaseSync(file)
  s.exec(`CREATE TABLE drugs (id TEXT PRIMARY KEY, name TEXT, active_ingredient TEXT, approval_date TEXT, listed_approval_date TEXT, approval_year INTEGER, indication TEXT, trial_search TEXT,
      boxed_warning INTEGER, boxed_at_approval INTEGER, withdrawn INTEGER, ac_vote TEXT, ac_notes TEXT, ac_source TEXT, application_number TEXT);
    CREATE TABLE sheet_rows (row INTEGER PRIMARY KEY, drug_id TEXT, data TEXT NOT NULL);
    CREATE TABLE fda_approvals (id INTEGER PRIMARY KEY, name TEXT, application_number TEXT, approval_date TEXT, approval_year INTEGER);
    CREATE TABLE applications (application_number TEXT PRIMARY KEY, drug_id TEXT);
    CREATE TABLE submissions (application_number TEXT, submission_type TEXT, submission_number TEXT, status_date TEXT);
    CREATE TABLE application_docs (id TEXT PRIMARY KEY, application_number TEXT, doc_date TEXT);
    CREATE TABLE trials (nct_id TEXT PRIMARY KEY, title TEXT, acronym TEXT, status TEXT, study_type TEXT, phases TEXT, allocation TEXT, intervention_model TEXT, masking TEXT, primary_purpose TEXT,
      enrollment INTEGER, sponsor TEXT, sponsor_class TEXT, collaborators TEXT, start_date TEXT, primary_completion_date TEXT, completion_date TEXT, first_posted TEXT, results_first_posted TEXT,
      last_update_posted TEXT, has_results INTEGER, conditions TEXT, interventions TEXT, primary_outcomes TEXT, secondary_outcomes TEXT, brief_summary TEXT);
    CREATE TABLE trial_results (nct_id TEXT PRIMARY KEY, results TEXT NOT NULL);
    CREATE TABLE drug_trials (drug_id TEXT, nct_id TEXT, in_sheet INTEGER, in_search INTEGER, PRIMARY KEY (drug_id, nct_id));
    CREATE TABLE documents (id TEXT PRIMARY KEY, drug_id TEXT, application_number TEXT, title TEXT NOT NULL, doc_type TEXT, doc_date TEXT, source_url TEXT, pages INTEGER, notes TEXT);
    CREATE TABLE pages (document_id TEXT, page INTEGER, text TEXT NOT NULL, PRIMARY KEY (document_id, page));
    INSERT INTO drugs (id, name, active_ingredient, approval_date, listed_approval_date, approval_year, indication, trial_search, boxed_at_approval, withdrawn) VALUES
      ('quayzol', 'Quayzol', 'quayzolin', '2020-03-02', NULL, 2020, 'To treat sprains', NULL, 0, 0),
      ('betamab', 'Betamab', 'betamumab', '2026-03-17', '2026-03-17', 2026, 'To treat tide sickness', 'Condition: tide sickness | Other terms: betamumab', 0, NULL),
      ('alphazol', 'Alphazol', 'alphazolin', '2026-03-18', '2026-03-17', 2026, 'To treat dock fever', 'Condition: dock fever | Other terms: (alphazolin) OR "AZ-1"', 1, NULL),
      ('cetrafen', 'Cetrafen', 'cetrafen', '2026-01-05', '2026-01-05', 2026, 'To treat rope burn', 'Condition: rope burn, mild | Other terms: cetrafen', NULL, NULL);
    INSERT INTO trials (nct_id, title, status, study_type, phases, allocation, intervention_model, masking, primary_purpose, enrollment, sponsor, sponsor_class, collaborators, start_date,
      primary_completion_date, completion_date, results_first_posted, has_results, conditions, interventions, brief_summary) VALUES
      ('NCT90000001', 'Alphazol and Betamab against placebo', 'COMPLETED', 'INTERVENTIONAL', 'PHASE3', 'RANDOMIZED', 'PARALLEL', 'DOUBLE', 'TREATMENT', 412, 'Harbour Pharma', 'INDUSTRY', 'Quay University | Tide Fund',
        '2023-01-10', '2025-06', '2026-05-01', '2025-12-01', 1, 'Dock Fever | Tide Sickness', 'DRUG: Alphazol | DRUG: Placebo', 'A made-up trial.'),
      ('NCT90000002', 'Alphazol in the long run', 'RECRUITING', 'OBSERVATIONAL', NULL, NULL, NULL, NULL, NULL, 80, 'Quay University', 'OTHER', NULL,
        '2026-02-01', NULL, '2027-01-01', NULL, 0, 'Dock Fever', NULL, NULL),
      ('NCT90000003', 'Betamab dose finding', 'COMPLETED', 'INTERVENTIONAL', 'PHASE2', 'RANDOMIZED', 'PARALLEL', 'NONE', 'TREATMENT', 60, 'Tide Bio', 'INDUSTRY', NULL,
        '2024-02-01', '2026-03-17', '2026-03-17', NULL, 0, 'Tide Sickness', 'BIOLOGICAL: Betamab', NULL);
    INSERT INTO drug_trials VALUES ('alphazol', 'NCT90000001', 0, 1), ('alphazol', 'NCT90000002', 0, 1), ('betamab', 'NCT90000001', 0, 1), ('betamab', 'NCT90000003', 0, 1),
      ('cetrafen', 'NCT90000002', 0, 1), ('quayzol', 'NCT90000001', 1, 0)`)
  s.close()
  const run = (script, ...a) => { try { return { code: 0, out: execFileSync(process.execPath, ['--no-warnings', script, ...a], { cwd: ROOT, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } } catch (e) { return { code: e.status, out: `${e.stdout}${e.stderr}` } } }
  const imp = run('ops/import-fda-study.mjs', file, '--owner', 'owner@example.org', '--name', 'FDA reports check')
  expect(imp.code === 0, `the import: ${imp.out}`)
  const at = imp.out.match(/ at (\/[\w-]+\/[\w-]+)\./)[1]
  const none = run('ops/fda-reports.mjs', '--project', xproj.slice(1))
  expect(none.code === 1 && /does not hold the FDA study's sheets/.test(none.out), `a project without the sheets: ${none.out}`)
  const first = run('ops/fda-reports.mjs', '--owner', 'owner@example.org', '--name', 'FDA reports check')
  expect(first.code === 0 && /Made "FDA novel drugs 2026" \(output (\d+)[^)]*\): Drugs 2026 3 rows, Studies 5 rows, How it was made\./.test(first.out) && /One row per study 5 rows, One row per drug 3 rows\./.test(first.out) && /Left the assistant a note/.test(first.out), `the reports: ${first.out}`)
  const acc = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true }); const fpid = acc.prepare("SELECT public_id FROM projects WHERE name = 'FDA reports check'").get().public_id; acc.close()
  const p = xdb(fpid)
  const outs = p.prepare("SELECT id, spec, result FROM outputs WHERE kind = 'workbook' ORDER BY id").all().map(o => ({ id: o.id, spec: JSON.parse(o.spec), result: JSON.parse(o.result) }))
  p.close()
  const [rep, lay] = outs
  const [drugs, studies] = rep.result.tabs
  const col = (t, h, k = 0) => t.rows.map(r => r[t.columns.indexOf(h, k)])
  expect(rep.spec.recipe === 'fda-2026' && lay.spec.recipe === 'fda-2026-layout' && drugs.columns.length === 26 && studies.columns.length === 42 && lay.result.tabs[0].columns.length === 75, `columns: ${drugs.columns.length}, ${studies.columns.length}, ${lay.result.tabs[0].columns.length}`)
  expect(JSON.stringify(col(drugs, 'Drug Name')) === '["Cetrafen","Alphazol","Betamab"]' && JSON.stringify(col(drugs, 'Approval Order')) === '[1,2,3]' && JSON.stringify(col(drugs, 'Used for search terms in clinicaltrials.gov')) === '["rope burn, mild","dock fever","tide sickness"]', `the drugs: ${JSON.stringify(drugs.rows.map(r => r.slice(0, 8)))}`)
  const counts = drugs.rows.map(r => drugs.columns.slice(8, 22).map((h, k) => r[8 + k]))
  expect(JSON.stringify(counts) === JSON.stringify([[1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0], [2, 1, 0, 0, 2, 1, 0, 1, 1, 0, 0, 1, 1, 0], [2, 2, 0, 1, 1, 1, 0, 2, 2, 0, 1, 1, 1, 0]]), `the counts: ${JSON.stringify(counts)}`)
  expect(col(drugs, 'The search on clinicaltrials.gov')[1] === 'https://clinicaltrials.gov/search?cond=dock+fever&term=%28alphazolin%29+OR+%22AZ-1%22' && col(drugs, 'The search on clinicaltrials.gov')[0].includes('cond=rope+burn%2C+mild'), `the search address: ${col(drugs, 'The search on clinicaltrials.gov')}`)
  expect(JSON.stringify(col(studies, 'NCT Number')) === '["NCT90000002","NCT90000001","NCT90000002","NCT90000001","NCT90000003"]' && JSON.stringify(col(studies, 'DaysFromPostedToPrimComp')) === '[null,183,null,183,null]' && JSON.stringify(col(studies, 'DaysFromPostedToComp')) === '[null,-151,null,-151,null]', `the studies: ${JSON.stringify(studies.rows.map(r => r.slice(2, 6)))}`)
  const one = studies.rows[1], at1 = h => one[studies.columns.indexOf(h)]
  expect(at1('Collaborators') === 'Quay University|Tide Fund' && at1('Study Design') === 'Allocation: RANDOMIZED | Intervention Model: PARALLEL | Masking: DOUBLE | Primary Purpose: TREATMENT' && at1('Study Design Filtered') === 'Randomized' && at1('Study Results') === 'YES' && at1('Study URL') === 'https://clinicaltrials.gov/study/NCT90000001' && at1('PrimCompBeforeAfterApproved') === 1 && at1('CompBeforeAfterApproved') === 2, `a study row: ${JSON.stringify(one)}`)
  const per = lay.result.tabs[1], L = lay.result.tabs[0].columns
  expect(L[0] === 'Year' && L[67] === 'Drug Name' && L[68] === 'boxed warning' && L[70] === '' && L[71] === 'Drug Name' && L[74] === 'AC Source' && JSON.stringify(col(per, 'NCT Number')) === '["NCT90000002","NCT90000001","NCT90000001"]' && JSON.stringify(per.rows.map(r => r[68])) === '[null,1,0]' && JSON.stringify(per.rows.map(r => r[69])) === '[0,0,0]', `the layout's one row per drug: ${JSON.stringify(per.rows.map(r => [r[2], r[12], r[68], r[69]]))}`)
  expect(/the 3 novel drugs of 2026 .* 3 different studies and 5 drug-and-study rows\. .* 1 of the studies have posted results/.test(rep.spec.about) && rep.spec.about_name === 'How it was made', `the notes: ${rep.spec.about}`)
  // the file opens with the original's tabs, its header frozen with three columns
  const f = await xbytes(O, `${at}/outputs/${rep.id}/data.xlsx`)
  const fp = xparts(f.buf)
  expect(f.status === 200 && /filename\*=UTF-8''FDA%20novel%20drugs%202026\.xlsx/.test(f.disp) && [...fp.get('xl/workbook.xml').matchAll(/<sheet name="([^"]+)"/g)].map(m => m[1]).join('|') === 'Drugs 2026|Studies|How it was made' && /<pane xSplit="3" ySplit="1"/.test(fp.get('xl/worksheets/sheet1.xml')), 'the report file')
  expect(xcells(fp, 1).E2.s === 2 && xcells(fp, 2).F3.s === 3 && /Target="https:\/\/clinicaltrials.gov\/study\/NCT90000001"/.test(fp.get('xl/worksheets/_rels/sheet2.xml.rels')), 'dates and links in the report file')
  // run again: made in place, no second note; run again from the page; the agent is offered the recipes here
  const second = run('ops/fda-reports.mjs', '--project', at.slice(1))
  expect(second.code === 0 && (second.out.match(/Made again/g) || []).length === 2 && !/note/.test(second.out), `a second run: ${second.out}`)
  const q = xdb(fpid); const n = q.prepare("SELECT count(*) AS n FROM outputs").get().n, notes = q.prepare("SELECT count(*) AS n FROM notes WHERE text LIKE 'The FDA study''s 2026 report spreadsheets%'").get().n; q.close()
  expect(n === 2 && notes === 1, `${n} outputs, ${notes} notes after a second run`)
  expect(has(await O.submit(`${at}/outputs/${rep.id}/rerun`, {}), 'Ran it again'), 'run again from the page')
  const ask = await O.submit(`${at}/send`, { text: `do make_workbook ${JSON.stringify({ title: 'The 2026 report again', recipe: 'fda-2026' })}` })
  const tool = fake.calls.at(-1).body.tools.find(t => t.name === 'make_workbook')
  expect(has(ask, 'made-workbook') && has(ask, 'The 2026 report again') && JSON.stringify(tool.input_schema.properties.recipe?.enum) === '["fda-2026","fda-2026-layout"]' && tool.description.includes('fda-2026-layout:'), `the recipe through the agent: ${JSON.stringify(tool.input_schema.properties.recipe)}`)
})
