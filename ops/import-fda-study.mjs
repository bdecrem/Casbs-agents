// Brings the FDA study (Bart and Robert, ola.cx/fda-study; its loaders are apps/fda-study/ingest in hilma) into a
// project's Library, from a copy of its database, study.db. Bart, Dec 18, 2026, asked whether to load it into a
// Workshop project as a trial: "Yes. And we will need to backport the loaders etc".
//
// What it adds:
// - every FDA document of the study (approval letters, labels, reviews) as a Library document: its title (drug, kind
//   of document, date), its pages with the same page numbers as in the study, and the PDF's address at FDA. The text
//   was read by the study's loaders; no file is kept, as in the study.
// - the study's tables as sheets the assistant can query, with their own column names and types: drugs, the
//   spreadsheet as handed over, FDA's list since 1985, applications, submissions, the documents FDA lists, trials,
//   posted results, which trial goes with which drug, and one sheet of the Library's FDA documents by drug
//   (library_document is the document's id in the Library). Only drugs and the spreadsheet are also in the keyword
//   search, row by row; the others are for queries (the trials would crowd the reviews out of every search).
// - one upload report and one note to the assistant saying what is where and how the tables join.
//
// - the list of every file the study's loader asked FDA for (document_fetches: added, missing, failed), so a refresh
//   does not ask FDA again for a file it does not have, and the sheet that times each trial against its drug's approval.
//
// Safe to run again: a document or sheet already there is left alone. It refuses a project whose Library is not
// empty, unless --continue is given and the project was filled by an earlier run of this script. A project loaded
// before document_fetches came along gets it with --continue.
//
// After the load, the data is kept up to date from the Workshop itself, with no script: a person in the project asks
// the assistant to refresh the FDA data, and Fideaux runs it as a job (refresh_fda_study, lib/research/fdastudy.mjs):
// FDA's lists of novel approvals, drugs@FDA through openFDA, clinicaltrials.gov and FDA's documents, only what is new.
// A new version of Robert's spreadsheet comes in as an upload; the refresh never reads or changes the sheet.
//
// Run on the server with the server's settings (it opens the data folder the server uses):
//   set -a; . ~/.casbs-agents.env; set +a
//   node --no-warnings ops/import-fda-study.mjs <study.db> --owner <email> --name "FDA study"   (a new Researcher project)
//   node --no-warnings ops/import-fda-study.mjs <study.db> --project <handle>/<slug> [--continue]
// --type builder makes the new project a Builder project instead.
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { db } from '../lib/db.mjs'
import { userByEmail } from '../lib/auth.mjs'
import { createProject, projectByPid, TYPES } from '../lib/projects.mjs'
import { storeFor, closeStore } from '../lib/research/store.mjs'
import { addTextDocument, addTable } from '../lib/research/ingest.mjs'
import { MARK, fetchesSheet, buildTiming } from '../lib/research/fdastudy.mjs'

const BY = 'FDA study import'
const n = x => Number(x).toLocaleString('en-US')

function fail(msg) { console.error(msg); process.exit(1) }
function args(argv) {
  const a = { file: null, project: null, owner: null, name: null, type: 'researcher', cont: false }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    if (k === '--project') a.project = argv[++i]
    else if (k === '--owner') a.owner = argv[++i]
    else if (k === '--name') a.name = argv[++i]
    else if (k === '--type') a.type = argv[++i]
    else if (k === '--continue') a.cont = true
    else if (!k.startsWith('--') && !a.file) a.file = k
    else fail(`Unknown argument: ${k}`)
  }
  if (!a.file) fail('Give the path of a copy of study.db.')
  if (!!a.project === !!a.owner) fail('Give either --project <handle>/<slug>, or --owner <email> and --name "<project name>".')
  if (a.owner && !a.name) fail('Give the new project a name with --name.')
  if (a.owner && a.cont) fail('--continue carries on an earlier run in an existing project: use it with --project.')
  if (!(a.type in TYPES) || TYPES[a.type].part || TYPES[a.type].agent === false || !TYPES[a.type].ready) fail(`--type must be a type with an assistant and a library: researcher or builder, not ${a.type}.`)
  return a
}

// ---- the study's database, read only
const A = args(process.argv.slice(2))
if (!fs.existsSync(A.file)) fail(`There is no file at ${A.file}.`)
const study = new DatabaseSync(A.file, { readOnly: true })
const NEEDED = ['drugs', 'sheet_rows', 'fda_approvals', 'applications', 'submissions', 'application_docs', 'trials', 'trial_results', 'drug_trials', 'documents', 'pages']
const have = new Set(study.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name))
const missing = NEEDED.filter(t => !have.has(t))
if (missing.length) fail(`${A.file} is not the FDA study's database: it has no ${missing.join(', ')}.`)
const columnsOf = t => study.prepare(`PRAGMA table_info(${t})`).all().map(c => ({ name: c.name, type: c.type }))
function* rowsOf(sql, ...params) {
  const s = study.prepare(sql); s.setReturnArrays(true)
  yield* s.iterate(...params)
}

// ---- the project
let project
if (A.project) {
  const [handle, slug] = String(A.project).split('/')
  const row = db.prepare('SELECT p.public_id FROM projects p JOIN users u ON u.id = p.owner_id WHERE u.handle = ? AND p.slug = ?').get(handle || '', slug || '')
  project = row && projectByPid(row.public_id)
  if (!project) fail(`There is no project at /${A.project}.`)
  if (TYPES[project.type].part || TYPES[project.type].agent === false) fail(`/${A.project} is a ${TYPES[project.type].label} project, which has no assistant to answer from it.`)
} else {
  const owner = userByEmail(A.owner)
  if (!owner) fail(`There is no account with the email ${A.owner}.`)
  project = createProject(owner.id, A.name, A.type)
  console.log(`Made the ${TYPES[A.type].label} project "${project.name}" at ${project.path}.`)
}
const store = storeFor(project.public_id)
const mark = store.get(MARK)
const inLibrary = store.db.prepare('SELECT count(*) AS n FROM documents').get().n
if (inLibrary && !A.cont) fail(`The project's Library is not empty (${n(inLibrary)} documents). Load into an empty project, or give --continue to carry on an earlier run of this script.`)
if (A.cont && !mark) fail('--continue carries on an earlier run of this script, and this project was not filled by one.')
if (!mark) store.set(MARK, JSON.stringify({ from: A.file, started_at: new Date().toISOString() }), BY)

// ---- the FDA documents, in the order the drugs were approved
const byFilename = new Map(store.db.prepare("SELECT id, filename FROM documents WHERE kind = 'pdf'").all().map(r => [r.filename, r.id]))
const docs = study.prepare(`SELECT x.*, d.name AS drug FROM documents x LEFT JOIN drugs d ON d.id = x.drug_id
  ORDER BY d.approval_date, x.drug_id, x.doc_date, x.id`).all()
const pagesOf = study.prepare('SELECT page, text FROM pages WHERE document_id = ? ORDER BY page')
const done = { docs: 0, already: 0, pages: 0, noText: [], partly: 0, emptyPages: 0 }
const t0 = Date.now()
for (const d of docs) {
  if (byFilename.has(d.id)) { done.already++; continue }
  const pages = pagesOf.all(d.id)
  const r = addTextDocument(store, { title: d.doc_date ? `${d.title}, ${d.doc_date}` : d.title, filename: d.id, source_url: d.source_url, note: d.notes, pages })
  byFilename.set(d.id, r.doc_id)
  done.docs++; done.pages += r.pages; done.emptyPages += r.empty_pages
  if (r.status === 'no_text') done.noText.push(d.title)
  if (r.status === 'partly') done.partly++
  if (done.docs % 250 === 0) console.log(`  ${n(done.docs)} documents, ${n(done.pages)} pages (${Math.round((Date.now() - t0) / 1000)} s)`)
}
console.log(`Documents: added ${n(done.docs)} with ${n(done.pages)} pages${done.already ? `; ${n(done.already)} were already there` : ''}.`)
if (done.docs) console.log(`  Without readable text: ${n(done.noText.length)} documents${done.noText.length ? ` (${done.noText.slice(0, 10).join('; ')}${done.noText.length > 10 ? '; ...' : ''})` : ''}; ${n(done.partly)} more with over half their pages empty; ${n(done.emptyPages)} empty pages in all. Their text is as the study has it: nothing was made up for them.`)

// ---- the tables
const pageText = cols => r => cols.map((c, k) => r[k] == null || r[k] === '' ? '' : `${c.name}: ${r[k]}`).filter(Boolean).join('\n')
const statusOf = new Map(store.db.prepare("SELECT filename, status, pages FROM documents WHERE kind = 'pdf'").all().map(r => [r.filename, r]))
const sheetHeaders = []
for (const r of study.prepare('SELECT data FROM sheet_rows ORDER BY row').all()) for (const k of Object.keys(JSON.parse(r.data))) if (!sheetHeaders.includes(k)) sheetHeaders.push(k)
const plain = (t, order) => ({ columns: columnsOf(t), rows: () => rowsOf(`SELECT ${columnsOf(t).map(c => `"${c.name}"`).join(', ')} FROM ${t} ORDER BY ${order}`) })
const SHEETS = [
  { key: 'drugs', title: 'Drugs: one row per novel drug (2016-2024 from the spreadsheet, and 2026)', search: true, ...plain('drugs', 'approval_date, id') },
  { key: 'fda_documents', title: 'FDA documents in the Library, by drug', search: false,
    columns: [{ name: 'library_document', type: 'INTEGER' }, { name: 'study_document', type: 'TEXT' }, { name: 'drug_id', type: 'TEXT' }, { name: 'drug', type: 'TEXT' },
      { name: 'application_number', type: 'TEXT' }, { name: 'doc_type', type: 'TEXT' }, { name: 'doc_date', type: 'TEXT' }, { name: 'title', type: 'TEXT' },
      { name: 'source_url', type: 'TEXT' }, { name: 'pages', type: 'INTEGER' }, { name: 'text', type: 'TEXT' }],
    rows: () => docs.map(d => [byFilename.get(d.id), d.id, d.drug_id, d.drug, d.application_number, d.doc_type, d.doc_date, d.title, d.source_url, d.pages,
      { ok: 'readable', partly: 'over half the pages empty', no_text: 'no readable text' }[statusOf.get(d.id)?.status] || null]) },
  { key: 'sheet_rows', title: 'The spreadsheet as handed over (novel drugs 2016-2024)', search: true,
    columns: [{ name: 'sheet_row', type: 'INTEGER' }, { name: 'drug_id', type: 'TEXT' }, ...sheetHeaders.map(h => ({ name: h, type: '' }))],
    rows: function* () { for (const r of study.prepare('SELECT row, drug_id, data FROM sheet_rows ORDER BY row').all()) { const o = JSON.parse(r.data); yield [r.row, r.drug_id, ...sheetHeaders.map(h => o[h] ?? null)] } } },
  { key: 'fda_approvals', title: "FDA's list of novel approvals since 1985 (to the end of 2022)", search: false, ...plain('fda_approvals', 'approval_date, id') },
  { key: 'applications', title: "Each drug's FDA application", search: false, ...plain('applications', 'application_number') },
  { key: 'submissions', title: 'Everything approved under each application (the original and supplements)', search: false, ...plain('submissions', 'application_number, status_date, submission_type, submission_number') },
  { key: 'application_docs', title: 'The documents FDA lists for each submission', search: false, ...plain('application_docs', 'application_number, doc_date, id') },
  { key: 'trials', title: 'Trials registered on clinicaltrials.gov with the drugs', search: false, ...plain('trials', 'nct_id') },
  { key: 'drug_trials', title: 'Which trial goes with which drug', search: false, ...plain('drug_trials', 'drug_id, nct_id') },
  { key: 'trial_results', title: 'Posted results of the trials (as clinicaltrials.gov gives them, JSON)', search: false, ...plain('trial_results', 'nct_id') },
]
const sheetOf = new Map(store.db.prepare("SELECT id, filename, sheet_table FROM documents WHERE kind = 'table'").all().map(r => [r.filename, r]))
const made = {}
for (const s of SHEETS) {
  const filename = `FDA study database: ${s.key}`
  const old = sheetOf.get(filename)
  if (old) { made[s.key] = { table: old.sheet_table, rows: store.db.prepare(`SELECT count(*) AS n FROM ${old.sheet_table}`).get().n, already: true }; continue }
  const t1 = Date.now()
  const r = addTable(store, { title: s.title, filename, columns: s.columns, rows: s.rows(), pageOf: s.search ? pageText(s.columns) : null,
    note: s.search ? null : 'Its rows are for queries (sql); they are not in the keyword search.' })
  made[s.key] = { table: r.table, rows: r.rows }
  console.log(`  ${s.key}: ${r.table}, ${n(r.rows)} rows (${Math.round((Date.now() - t1) / 1000)} s)`)
}
console.log(`Sheets: ${SHEETS.map(s => `${s.key} ${made[s.key].table} (${n(made[s.key].rows)} rows${made[s.key].already ? ', already there' : ''})`).join(', ')}.`)
// what the study's loader asked FDA for, and the trials timed against each approval (both made again by a refresh)
if (have.has('document_fetches') && !sheetOf.has('FDA study database: document_fetches')) {
  const f = fetchesSheet(store, rowsOf('SELECT url, drug_id, status, note, at FROM document_fetches ORDER BY at, url'))
  console.log(`  document_fetches: ${f.t}, ${n(f.doc.pages)} rows`)
}
console.log(`  drug_trial_timing: ${n(buildTiming(store))} rows`)

// ---- the report and the note to the assistant, once
const m = JSON.parse(store.get(MARK).value)
if (!m.done_at) {
  const T = k => made[k].table
  const total = store.db.prepare("SELECT count(*) AS docs, coalesce(sum(pages), 0) AS pages, sum(status = 'no_text') AS no_text FROM documents WHERE kind = 'pdf'").get()
  const facts = study.prepare(`SELECT sum(ac_vote IS NOT NULL AND ac_vote NOT IN ('', 'No AC meeting')) AS ac, sum(boxed_at_approval = 1 AND boxed_warning = 0) AS missed,
    min(approval_year) AS first, max(approval_year) AS last FROM drugs`).get()
  const summary = `Loaded the FDA study: ${n(total.docs)} FDA documents (${n(total.pages)} pages${total.no_text ? `; ${n(total.no_text)} without readable text` : ''}) and ${SHEETS.length} sheets: ${SHEETS.map(s => `${s.title} (${n(made[s.key].rows)} rows)`).join('; ')}.`
  store.addUpload(BY, summary, SHEETS.map(s => ({ file: `FDA study database: ${s.key}`, result: 'added', kind: 'table', table: made[s.key].table, rows: made[s.key].rows })))
  store.addNote(`The Library now holds the FDA study (have FDA's standards for approving new drugs become more lax since 2016, and with what consequences for public health?), loaded from its database. ${summary}
How it fits together:
- ${T('drugs')} (drugs): one row per drug; id is the drug's key everywhere, application_number its FDA application, approval_date FDA's date. boxed_at_approval and boxed_warning_about are read from the label FDA approved; boxed_warning is the spreadsheet's and is often wrong (${n(facts.missed)} drugs with a boxed warning at approval are marked no there). ac_vote, ac_for, ac_against, ac_abstain, ac_vote_on and ac_notes are the advisory committee: ${n(facts.ac)} drugs went to one. Approval years ${facts.first} to ${facts.last}.
- ${T('fda_documents')} (FDA documents by drug): library_document is the document's id in the Library, for read_document and for quote links; drug_id, application_number, doc_type (approval letter, label, summary review, clinical review, statistical review ...), doc_date. Each document's pages keep their page numbers; the PDF at FDA is its source address.
- ${T('applications')} and ${T('submissions')} (application_number; submissions holds the original approval and every supplement since), ${T('application_docs')} (what FDA lists for each submission).
- ${T('fda_approvals')}: FDA's own list of every novel approval since 1985; application_number is digits only (drugs.application_number without NDA/BLA). The years before 2016 are the baseline. It ends with 2022, so orphan, accelerated approval, breakthrough and fast track are empty for 2023-2024; review priority (in drugs) covers every year.
- ${T('trials')} (nct_id), ${T('drug_trials')} (drug_id, nct_id: every trial that names the drug, for any use, before or after approval; which ones FDA relied on is in the reviews), ${T('trial_results')} (nct_id, results as JSON). To time a trial against the approval, compare trials.primary_completion_date with drugs.approval_date.
- The sheet of each drug's trials timed against its approval (drug_trial_timing): started, primary completion and results posted, each before the approval (1) or not (0).
- ${T('sheet_rows')}: the spreadsheet exactly as handed over. Its boxed-warning and withdrawn columns sit one row off from sheet row 159 down; ${T('drugs')} has the corrected values. The 2026 drugs are not in it.
Only the documents, the drugs and the spreadsheet are in the keyword search; the other sheets are for queries.
To bring the study up to date from FDA and clinicaltrials.gov, a person asks for it and you start refresh_fda_study.`)
  store.set(MARK, JSON.stringify({ ...m, done_at: new Date().toISOString() }), BY)
  console.log('Wrote the upload report and the note to the assistant.')
}
console.log(`Done in ${Math.round((Date.now() - t0) / 1000)} s: ${project.path}`)
closeStore(project.public_id)
study.close()
