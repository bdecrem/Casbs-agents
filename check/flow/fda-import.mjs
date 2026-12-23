// The FDA study: importing its documents and sheets.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ROOT, DATA, env, step, has, expect } from './world.mjs'
import { A } from './accounts.mjs'
import { proj } from './researcher.mjs'

await step('FDA study import: documents with their own page numbers and FDA address, typed sheets joined by drug, safe to run again, refuses a library it did not fill', async () => {
  // a made-up study database in the shape of the FDA study's (apps/fda-study/db/schema.sql in hilma)
  const file = path.join(DATA, 'made-up-study.db')
  const s = new DatabaseSync(file)
  s.exec(`CREATE TABLE drugs (id TEXT PRIMARY KEY, name TEXT, approval_date TEXT, approval_year INTEGER, application_number TEXT, boxed_warning INTEGER, boxed_at_approval INTEGER, ac_vote TEXT, ac_for INTEGER);
    CREATE TABLE sheet_rows (row INTEGER PRIMARY KEY, drug_id TEXT, data TEXT NOT NULL);
    CREATE TABLE fda_approvals (id INTEGER PRIMARY KEY, name TEXT, application_number TEXT, approval_date TEXT, approval_year INTEGER);
    CREATE TABLE applications (application_number TEXT PRIMARY KEY, drug_id TEXT, sponsor TEXT);
    CREATE TABLE submissions (application_number TEXT, submission_type TEXT, submission_number TEXT, status_date TEXT);
    CREATE TABLE application_docs (id TEXT PRIMARY KEY, application_number TEXT, doc_type TEXT, url TEXT, doc_date TEXT);
    CREATE TABLE trials (nct_id TEXT PRIMARY KEY, title TEXT, enrollment INTEGER, primary_completion_date TEXT);
    CREATE TABLE trial_results (nct_id TEXT PRIMARY KEY, results TEXT NOT NULL);
    CREATE TABLE drug_trials (drug_id TEXT, nct_id TEXT, PRIMARY KEY (drug_id, nct_id));
    CREATE TABLE documents (id TEXT PRIMARY KEY, drug_id TEXT, application_number TEXT, title TEXT NOT NULL, doc_type TEXT, doc_date TEXT, source_url TEXT, pages INTEGER, notes TEXT);
    CREATE TABLE pages (document_id TEXT, page INTEGER, text TEXT NOT NULL, PRIMARY KEY (document_id, page));
    INSERT INTO drugs VALUES ('quayzol', 'Quayzol', '2020-03-02', 2020, 'NDA900001', 0, 1, 'Favor', 9), ('tidomab', 'Tidomab', '2021-06-01', 2021, 'BLA900002', 0, 0, 'No AC meeting', NULL);
    INSERT INTO sheet_rows VALUES (2, 'quayzol', '{"Drug name":"Quayzol","Boxed warning":"No"}'), (3, 'tidomab', '{"Drug name":"Tidomab","Boxed warning":"No","Comment":"late"}');
    INSERT INTO fda_approvals VALUES (1, 'Oldone', '800001', '1999-01-05', 1999);
    INSERT INTO applications VALUES ('NDA900001', 'quayzol', 'Harbour Pharma'), ('BLA900002', 'tidomab', 'Tide Bio');
    INSERT INTO submissions VALUES ('NDA900001', 'ORIG', '1', '2020-03-02');
    INSERT INTO application_docs VALUES ('x1', 'NDA900001', 'Label', 'https://fda.example/x1.pdf', '2020-03-02');
    INSERT INTO trials VALUES ('NCT00000001', 'Quayzol against placebo in dockworkers', 812, '2019-01-01');
    INSERT INTO trial_results VALUES ('NCT00000001', '{"outcome":"fewer sprains"}');
    INSERT INTO drug_trials VALUES ('quayzol', 'NCT00000001');
    INSERT INTO documents VALUES ('nda900001-rev', 'quayzol', 'NDA900001', 'Quayzol: Clinical review', 'clinical review', '2020-04-10', 'https://fda.example/rev.pdf', 3, '1 of 3 pages have no text layer'),
      ('bla900002-ltr', 'tidomab', 'BLA900002', 'Tidomab: Approval letter', 'approval letter', '2021-06-01', 'https://fda.example/ltr.pdf', 1, NULL);
    INSERT INTO pages VALUES ('nda900001-rev', 1, 'The clinical reviewer found the hepatotoxicity signal worrying in the second trial.'), ('nda900001-rev', 2, ''),
      ('nda900001-rev', 3, 'The reviewer disagreed with the sponsor about the primary endpoint of the trial.'), ('bla900002-ltr', 1, '')`)
  s.close()
  const run = (...a) => { try { return { code: 0, out: execFileSync(process.execPath, ['--no-warnings', 'ops/import-fda-study.mjs', file, ...a], { cwd: ROOT, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } } catch (e) { return { code: e.status, out: `${e.stdout}${e.stderr}` } } }
  const first = run('--owner', 'ada@example.org', '--name', 'Drug study')
  expect(first.code === 0, `the import failed: ${first.out}`)
  const at = (first.out.match(/ at (\/[\w-]+\/[\w-]+)\./) || [])[1]
  expect(at && /Documents: added 2 with 4 pages/.test(first.out) && /Without readable text: 1 documents/.test(first.out), `what it said: ${first.out}`)
  const acc = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true })
  const ipid = acc.prepare("SELECT public_id FROM projects WHERE name = 'Drug study'").get().public_id
  acc.close()
  const p = new DatabaseSync(path.join(DATA, 'projects', ipid, 'project.db'), { readOnly: true })
  const rev = p.prepare("SELECT * FROM documents WHERE filename = 'nda900001-rev'").get()
  expect(rev.title === 'Quayzol: Clinical review, 2020-04-10' && rev.kind === 'pdf' && rev.pages === 3 && rev.source_url === 'https://fda.example/rev.pdf' && !rev.file_id && /no text layer/.test(rev.note), `the review: ${JSON.stringify(rev)}`)
  expect(p.prepare('SELECT group_concat(page) AS g FROM pages WHERE doc_id = ?').get(rev.id).g === '1,2,3', 'the page numbers changed')
  expect(p.prepare("SELECT status FROM documents WHERE filename = 'bla900002-ltr'").get().status === 'no_text', 'a document without text is not marked so')
  const sheet = k => p.prepare('SELECT * FROM documents WHERE filename = ?').get(`FDA study database: ${k}`)
  const byDrug = sheet('fda_documents'), drugs = sheet('drugs'), trials = sheet('trials'), spread = sheet('sheet_rows')
  expect([byDrug, drugs, trials, spread, sheet('trial_results'), sheet('drug_trials'), sheet('submissions'), sheet('application_docs'), sheet('applications'), sheet('fda_approvals')].every(d => d?.sheet_table), 'a sheet is missing')
  const linked = p.prepare(`SELECT x.library_document, d.title FROM ${byDrug.sheet_table} x JOIN ${drugs.sheet_table} g ON g.id = x.drug_id JOIN documents d ON d.id = x.library_document WHERE g.name = 'Quayzol'`).get()
  expect(linked?.library_document === rev.id, 'the documents sheet does not lead from the drug to its document')
  expect(p.prepare(`SELECT typeof(ac_for) AS t FROM ${drugs.sheet_table} WHERE id = 'quayzol'`).get().t === 'integer' && p.prepare(`SELECT count(*) AS n FROM ${trials.sheet_table} WHERE enrollment > 100`).get().n === 1, 'numbers did not stay numbers')
  expect(JSON.parse(spread.columns).map(c => c.header).join('|') === 'sheet_row|drug_id|Drug name|Boxed warning|Comment', `the spreadsheet's columns: ${spread.columns}`)
  const hits = p.prepare("SELECT d.filename FROM pages_fts f JOIN pages g ON g.id = f.rowid JOIN documents d ON d.id = g.doc_id WHERE pages_fts MATCH 'quayzol'").all().map(r => r.filename)
  expect(hits.includes('FDA study database: drugs') && !hits.includes('FDA study database: trials'), `the keyword search holds: ${hits}`)
  expect(/The Library now holds the FDA study/.test(p.prepare('SELECT text FROM notes ORDER BY id DESC LIMIT 1').get()?.text || '') && /sheet_\d+ \(FDA documents by drug\): library_document/.test(p.prepare('SELECT text FROM notes ORDER BY id DESC LIMIT 1').get().text), 'no note to the assistant')
  const count = () => p.prepare('SELECT count(*) AS n FROM documents').get().n
  const before = count()
  p.close()
  const lib = await A.get(`${at}/library/${rev.id}?page=3`)
  expect(lib.status === 200 && has(lib, 'The reviewer disagreed with the sponsor') && has(lib, 'https://fda.example/rev.pdf'), `the reader: ${lib.status}`)
  const again = run('--project', at.slice(1))
  expect(again.code === 1 && /not empty \(13 documents\)/.test(again.out) && /--continue/.test(again.out), `a second run without --continue: ${again.out}`)
  const cont = run('--project', at.slice(1), '--continue')
  expect(cont.code === 0 && /Documents: added 0 with 0 pages; 2 were already there/.test(cont.out) && /already there/.test(cont.out.split('Sheets:')[1] || ''), `--continue: ${cont.out}`)
  const q = new DatabaseSync(path.join(DATA, 'projects', ipid, 'project.db'), { readOnly: true })
  expect(q.prepare('SELECT count(*) AS n FROM documents').get().n === before && q.prepare("SELECT count(*) AS n FROM notes WHERE text LIKE 'The Library now holds%'").get().n === 1, 'running again added something')
  q.close()
  const other = run('--project', proj.slice(1), '--continue')
  expect(other.code === 1 && /was not filled by one/.test(other.out), `a library the script did not fill: ${other.out}`)
})
