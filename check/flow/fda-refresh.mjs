// Refreshing the FDA study from stand-ins for FDA, openFDA and clinicaltrials.gov.
import { execFileSync } from 'node:child_process'
import http from 'node:http'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { tinyPdf } from '../fake-claude.mjs'
import { ROOT, DATA, fake, env, server, startServer, step, has, expect } from './world.mjs'
import { O, N } from './researcher.mjs'
import { waitFor } from './collecting.mjs'
import { sconv, sdo, lastJob } from './coding.mjs'

// ---- refreshing the FDA study (lib/research/fdastudy.mjs, a Fideaux job): a made-up study loaded by
// ops/import-fda-study.mjs, then refreshed twice against a stand-in for FDA's site, openFDA and clinicaltrials.gov.
// Every drug, trial and document here is made up.
{
  const zlibm = (await import('node:zlib')).default
  const { trialRow } = await import('../../lib/research/sources/clinicaltrials.mjs')
  // a zip of stored files (an XLSX, openFDA's download)
  const zipStored = files => {
    const parts = [], central = []; let off = 0
    for (const f of files) {
      const name = Buffer.from(f.name), data = Buffer.from(f.data), crc = zlibm.crc32(data) >>> 0
      const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26)
      const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42)
      parts.push(lh, name, data); central.push(ch, name); off += 30 + name.length + data.length
    }
    const cd = Buffer.concat(central), end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16)
    return Buffer.concat([...parts, cd, end])
  }
  const serial = iso => String((Date.parse(iso) - Date.UTC(1899, 11, 30)) / 86400e3)
  const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const colRef = i => String.fromCharCode(65 + i)
  const xlsxOf = rows => zipStored([
    { name: 'xl/workbook.xml', data: '<workbook><sheets><sheet name="NME" sheetId="1" r:id="rId1"/></sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>' },
    { name: 'xl/worksheets/sheet1.xml', data: `<worksheet><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, k) => v == null ? '' : typeof v === 'object'
      ? `<c r="${colRef(k)}${i + 1}"><v>${serial(v.date)}</v></c>` : `<c r="${colRef(k)}${i + 1}" t="inlineStr"><is><t>${xmlEsc(v)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>` },
  ])
  const HEAD = ['Proprietary  Name', 'Active Ingredient/Moiety', 'Applicant', 'NDA/BLA', ' Application Number(1)', ' Application Number(2)', ' Application Number(3)', 'Dosage Form(1)',
    'Route of Administration(1)', 'FDA Receipt Date', 'FDA Approval Date', 'Approval Year', 'Abbreviated Indication(s)', 'Approved Use(s)', 'Review Designation', 'Orphan Drug Designation',
    'Accelerated Approval', 'Breakthrough Therapy Designation', 'Fast Track Designation', 'Qualified Infectious Disease Product', 'Issued a Priority Review Voucher', 'Redeemed a Priority Review Voucher', 'Notes']
  const COMPILATION = xlsxOf([HEAD,
    ['Oldquay', 'oldquaynib', 'Made-up Labs', 'NDA', '20001', null, null, 'Tablet', 'Oral', { date: '2009-01-02' }, { date: '2010-05-04' }, '2010', 'dock cough', 'To treat dock cough', 'Standard', 'No', 'No', 'N/A', 'No', 'No', 'No', 'No', null],
    ['Harborix', 'quayzumab-abcd', 'Made-up Pharma', 'BLA', '761001', null, null, 'Injection', 'Intravenous', { date: '2023-07-01' }, { date: '2024-03-05' }, '2024', 'quay fever', 'To treat quay fever', 'Priority', 'Yes', 'No', 'Yes', 'No', 'No', 'No', 'No', null]])
  // the stand-in's addresses, filled in once it listens
  let F = ''
  const pdfs = {}
  const docUrl = p => `${F}/accessdata/drugsatfda_docs/${p}`
  const record = (nct, status, extra = {}) => ({ protocolSection: { identificationModule: { nctId: nct, briefTitle: `A made-up trial ${nct}` },
    statusModule: { overallStatus: status, startDateStruct: { date: '2022-01' }, primaryCompletionDateStruct: { date: nct === 'NCT00000002' ? '2025-06' : '2023-09' }, lastUpdatePostDateStruct: { date: '2026-12-12' } },
    designModule: { studyType: 'INTERVENTIONAL', phases: ['PHASE3'], designInfo: { allocation: 'RANDOMIZED' }, enrollmentInfo: { count: 120, type: 'ACTUAL' } },
    sponsorCollaboratorsModule: { leadSponsor: { name: 'Made-up Pharma', class: 'INDUSTRY' } }, conditionsModule: { conditions: ['Quay fever'] },
    armsInterventionsModule: { interventions: [{ type: 'DRUG', name: 'made-up drug' }] } }, hasResults: !!extra.resultsSection, ...extra })
  const OPENFDA = () => zipStored([{ name: 'drug-drugsfda-0001-of-0001.json', data: JSON.stringify({ meta: {}, results: [
    { application_number: 'BLA761001', sponsor_name: 'MADE-UP PHARMA', products: [{ brand_name: 'HARBORIX', active_ingredients: [{ name: 'QUAYZUMAB-ABCD', strength: '10MG/ML' }] }],
      openfda: { brand_name: ['HARBORIX'], generic_name: ['QUAYZUMAB-ABCD'], substance_name: ['QUAYZUMAB'] }, submissions: [
        { submission_type: 'ORIG', submission_number: '1', submission_status: 'AP', submission_status_date: '20240305', review_priority: 'PRIORITY', submission_class_code: 'TYPE 1', submission_class_code_description: 'Type 1 - New Molecular Entity',
          application_docs: [{ id: 'd1', url: docUrl('appletter/2024/761001Orig1s000ltr.pdf'), date: '20240306', type: 'Letter' }, { id: 'd2', url: docUrl('label/2024/761001s000lbl.pdf'), date: '20240306', type: 'Label' },
            { id: 'd3', url: docUrl('nda/2024/761001Orig1s000TOC.cfm'), date: '20240401', type: 'Review' }] },
        { submission_type: 'SUPPL', submission_number: '2', submission_status: 'AP', submission_status_date: '20250101', submission_class_code: 'LABELING', submission_class_code_description: 'Labeling' }] },
    { application_number: 'NDA219999', sponsor_name: 'HARBOUR LABS', products: [{ brand_name: 'MOORANA' }], openfda: {}, submissions: [
      { submission_type: 'ORIG', submission_number: '1', submission_status: 'AP', submission_status_date: '20261201', review_priority: 'STANDARD', submission_class_code: 'TYPE 1', submission_class_code_description: 'Type 1 - New Molecular Entity',
        application_docs: [{ id: 'm1', url: docUrl('appletter/2026/219999Orig1s000ltr.pdf'), date: '20261202', type: 'Letter' }, { id: 'm2', url: docUrl('label/2026/219999s000lbl.pdf'), date: '20261202', type: 'Label' }] }] },
    { application_number: 'NDA000001', products: [{ brand_name: 'SOMETHING ELSE' }], submissions: [] }] }) }])
  pdfs['/accessdata/drugsatfda_docs/appletter/2024/761001Orig1s000ltr.pdf'] = tinyPdf(['Approval letter for Harborix', 'We approve your application.'])
  pdfs['/accessdata/drugsatfda_docs/label/2024/761001s000lbl.pdf'] = tinyPdf([['HIGHLIGHTS OF PRESCRIBING INFORMATION', 'WARNING: QUAY FEVER', 'See full prescribing information for the complete boxed warning.'],
    ['FULL PRESCRIBING INFORMATION', 'WARNING: QUAY FEVER AND TIDES', 'Serious harm can follow a tide.']])
  pdfs['/accessdata/drugsatfda_docs/nda/2024/761001Orig1s000SumR.pdf'] = tinyPdf(['Summary review of Harborix', 'The reviewers found the trials adequate and the benefit clear.'])
  pdfs['/accessdata/drugsatfda_docs/nda/2024/761001Orig1s000MedR.pdf'] = tinyPdf([''], 2)          // a scan: no text on its pages
  pdfs['/accessdata/drugsatfda_docs/appletter/2026/219999Orig1s000ltr.pdf'] = tinyPdf(['Approval letter for Moorana', 'We approve your new drug application.'])
  const fdaSite = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x')
    fdaSite.visits.push({ url: req.url, ua: String(req.headers['user-agent'] || '') })
    const send = (status, type, body) => { res.writeHead(status, { 'content-type': type }); res.end(body) }
    if (u.pathname === '/robots.txt') return send(200, 'text/plain', 'User-agent: *\nDisallow: /private/\n')
    if (u.pathname === `/fda/drugs/novel-drug-approvals-fda/novel-drug-approvals-${new Date().getUTCFullYear()}` && new Date().getUTCFullYear() !== 2026) return send(404, 'text/html', 'not yet')
    if (u.pathname === '/fda/drugs/novel-drug-approvals-fda/novel-drug-approvals-2026') return send(200, 'text/html', `<html><body><table class="table" summary="Novel Drug Approvals for 2026"><thead><tr><th scope="col">No.</th><th scope="col">Drug Name</th><th scope="col">Active Ingredient</th><th scope="col">Approval Date</th><th scope="col">FDA-approved use on approval date*</th></tr></thead><tbody>
      <tr><td>2.</td><td><a href="/x">Moorana</a> External Link Disclaimer</td><td>moorastat sodium</td><td>12/1/2026</td><td>To treat dock fever</td></tr>
      <tr><td>1.</td><td>Tidelin</td><td>tidelimab</td><td>2/10/2026</td><td>To treat tide fever</td></tr></tbody></table></body></html>`)
    if (u.pathname === '/fda/media/135307/download') return send(200, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', COMPILATION)
    if (u.pathname === '/openfda/drug/drugsfda/drug-drugsfda-0001-of-0001.json.zip') return send(200, 'application/zip', OPENFDA())
    if (u.pathname === '/accessdata/drugsatfda_docs/nda/2024/761001Orig1s000TOC.cfm') return send(200, 'text/html', `<html><script>var pdfBaseName = "761001Orig1s000"; var pdfBaseUrl = "";
      var pdfFiles = { SumR: 1, MedR: 1, ChemR: 1, StatR: 0 };
      a(pdfBaseName + 'SumR.pdf'); a(pdfBaseName + 'MedR.pdf'); a(pdfBaseName + 'ChemR.pdf'); a(pdfBaseName + 'StatR.pdf');</script></html>`)
    if (pdfs[u.pathname]) return send(200, 'application/pdf', pdfs[u.pathname])
    if (u.pathname === '/ctgov/api/v2/studies') {
      fdaSite.searches.push(Object.fromEntries(u.searchParams))
      const intr = u.searchParams.get('query.intr') || ''
      const studies = /quayzumab/.test(intr) ? [record('NCT00000001', 'COMPLETED'), record('NCT00000002', 'RECRUITING')]
        : /moorastat/.test(intr) ? [record('NCT00000003', 'COMPLETED', { resultsSection: { participantFlowModule: { groups: [{ id: 'FG000', title: 'Moorana 10 mg' }] } } })] : []
      return send(200, 'application/json', JSON.stringify({ studies }))
    }
    send(404, 'text/plain', 'not here')
  })
  fdaSite.visits = []; fdaSite.searches = []
  await new Promise(r => fdaSite.listen(0, '127.0.0.1', r))
  F = `http://127.0.0.1:${fdaSite.address().port}`
  // the made-up study's database, in the study's own shape (apps/fda-study/db/schema.sql in hilma), as it stood before
  const studyFile = path.join(DATA, 'made-up-study-2.db')
  {
    const s = new DatabaseSync(studyFile)
    s.exec(`CREATE TABLE drugs (id TEXT PRIMARY KEY, name TEXT NOT NULL, active_ingredient TEXT, approval_date TEXT, approval_year INTEGER, indication TEXT, sheet_year INTEGER, sheet_approval_order INTEGER,
        sheet_approval_date TEXT, boxed_warning INTEGER, withdrawn INTEGER, ac_vote TEXT, ac_for INTEGER, ac_against INTEGER, ac_abstain INTEGER, ac_vote_on TEXT, ac_notes TEXT, listed_approval_date TEXT,
        application_number TEXT, application_type TEXT, sponsor TEXT, fda_approval_date TEXT, receipt_date TEXT, review_priority TEXT, submission_class TEXT, orphan TEXT, accelerated_approval TEXT,
        breakthrough TEXT, fast_track TEXT, qidp TEXT, prv_issued TEXT, prv_redeemed TEXT, fda_match TEXT, boxed_at_approval INTEGER, boxed_warning_about TEXT, trial_search TEXT, trials_found INTEGER);
      CREATE TABLE sheet_rows (row INTEGER PRIMARY KEY, drug_id TEXT, data TEXT NOT NULL);
      CREATE TABLE fda_approvals (id INTEGER PRIMARY KEY, name TEXT, active_ingredient TEXT, applicant TEXT, application_type TEXT, application_number TEXT, application_number_2 TEXT, application_number_3 TEXT,
        dosage_form TEXT, route TEXT, receipt_date TEXT, approval_date TEXT, approval_year INTEGER, indication_short TEXT, approved_use TEXT, review_designation TEXT, orphan TEXT, accelerated_approval TEXT,
        breakthrough TEXT, fast_track TEXT, qidp TEXT, prv_issued TEXT, prv_redeemed TEXT, notes TEXT);
      CREATE TABLE applications (application_number TEXT PRIMARY KEY, drug_id TEXT, sponsor TEXT, brand_names TEXT, generic_names TEXT, substance_names TEXT, products TEXT);
      CREATE TABLE submissions (application_number TEXT NOT NULL, submission_type TEXT NOT NULL, submission_number TEXT NOT NULL, status TEXT, status_date TEXT, review_priority TEXT, class_code TEXT, class_description TEXT);
      CREATE TABLE application_docs (id TEXT PRIMARY KEY, application_number TEXT NOT NULL, submission_type TEXT, submission_number TEXT, doc_type TEXT, url TEXT, doc_date TEXT);
      CREATE TABLE trials (nct_id TEXT PRIMARY KEY, title TEXT, official_title TEXT, acronym TEXT, status TEXT, why_stopped TEXT, study_type TEXT, phases TEXT, allocation TEXT, intervention_model TEXT, masking TEXT,
        primary_purpose TEXT, enrollment INTEGER, enrollment_type TEXT, sponsor TEXT, sponsor_class TEXT, collaborators TEXT, start_date TEXT, primary_completion_date TEXT, completion_date TEXT, first_posted TEXT,
        results_first_posted TEXT, last_update_posted TEXT, has_results INTEGER, conditions TEXT, interventions TEXT, primary_outcomes TEXT, secondary_outcomes TEXT, brief_summary TEXT, fetched_at TEXT);
      CREATE TABLE trial_results (nct_id TEXT PRIMARY KEY, results TEXT NOT NULL);
      CREATE TABLE drug_trials (drug_id TEXT NOT NULL, nct_id TEXT NOT NULL, in_sheet INTEGER DEFAULT 0, in_search INTEGER DEFAULT 0, PRIMARY KEY (drug_id, nct_id));
      CREATE TABLE documents (id TEXT PRIMARY KEY, drug_id TEXT, application_number TEXT, title TEXT NOT NULL, doc_type TEXT, doc_date TEXT, source_url TEXT, pages INTEGER, added_at TEXT, notes TEXT);
      CREATE TABLE pages (document_id TEXT NOT NULL, page INTEGER NOT NULL, text TEXT NOT NULL, PRIMARY KEY (document_id, page));
      CREATE TABLE document_fetches (url TEXT PRIMARY KEY, drug_id TEXT, status TEXT, note TEXT, at TEXT);`)
    s.prepare(`INSERT INTO drugs (id, name, active_ingredient, approval_date, approval_year, sheet_year, sheet_approval_order, sheet_approval_date, boxed_warning, ac_vote, ac_for, ac_against, ac_abstain, ac_vote_on, ac_notes,
      application_number, application_type, sponsor, fda_approval_date, review_priority, fda_match, trial_search, trials_found) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      'harborix', 'Harborix', 'quayzumab-abcd', '2024-03-05', 2024, 2024, 1, '2024-03-05', 0, 'Favor', 9, 2, 0, 'benefits outweigh risks', 'voted 9-2 in favour', 'BLA761001', 'BLA', 'MADE-UP PHARMA', '2024-03-05', 'PRIORITY',
      'brand name, and the approval dates agree', '("quayzumab") OR "Harborix"', 1)
    s.prepare(`INSERT INTO drugs (id, name, active_ingredient, approval_date, approval_year, indication, listed_approval_date, fda_match, trial_search, trials_found) VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
      'tidelin', 'Tidelin', 'tidelimab', '2026-02-10', 2026, 'To treat tide fever', '2026-02-10', 'not matched: no approved application under this brand name in drugs@FDA', 'Condition: tide fever | Other terms: tidelimab', 0)
    s.prepare('INSERT INTO sheet_rows VALUES (?,?,?)').run(2, 'harborix', JSON.stringify({ 'Drug Name': 'Harborix', 'Approval Date': '2024-03-05', 'AC vote': 'Favor' }))
    s.prepare('INSERT INTO fda_approvals (id, name, application_type, application_number, approval_date, approval_year) VALUES (1, ?, ?, ?, ?, ?)').run('Oldquay', 'NDA', '20001', '2010-05-04', 2010)
    s.prepare('INSERT INTO applications VALUES (?,?,?,?,?,?,?)').run('BLA761001', 'harborix', 'MADE-UP PHARMA', 'HARBORIX', 'QUAYZUMAB-ABCD', 'QUAYZUMAB', '[{"brand_name": "HARBORIX", "active_ingredients": [{"name": "QUAYZUMAB-ABCD", "strength": "10MG/ML"}]}]')
    s.prepare('INSERT INTO submissions VALUES (?,?,?,?,?,?,?,?)').run('BLA761001', 'ORIG', '1', 'AP', '2024-03-05', 'PRIORITY', 'TYPE 1', 'Type 1 - New Molecular Entity')
    s.prepare('INSERT INTO application_docs VALUES (?,?,?,?,?,?,?)').run('d1', 'BLA761001', 'ORIG', '1', 'Letter', docUrl('appletter/2024/761001Orig1s000ltr.pdf'), '2024-03-06')
    const old = trialRow(record('NCT00000001', 'RECRUITING'))
    s.prepare(`INSERT INTO trials (${Object.keys(old).join(', ')}, fetched_at) VALUES (${Object.keys(old).map(() => '?').join(', ')}, ?)`).run(...Object.values(old), '2026-12-11T10:00:00Z')
    s.prepare('INSERT INTO drug_trials VALUES (?,?,?,?)').run('harborix', 'NCT00000001', 0, 1)
    s.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?,?,?,?,?)').run('bla761001-761001orig1s000ltr', 'harborix', 'BLA761001', 'Harborix: Approval letter', 'approval letter', '2024-03-06', docUrl('appletter/2024/761001Orig1s000ltr.pdf'), 1, '2026-12-11T10:00:00Z', null)
    s.prepare('INSERT INTO pages VALUES (?,?,?)').run('bla761001-761001orig1s000ltr', 1, 'Approval letter for Harborix\nWe approve your application.')
    s.prepare('INSERT INTO document_fetches VALUES (?,?,?,?,?)').run(docUrl('appletter/2024/761001Orig1s000ltr.pdf'), 'harborix', 'added', '1 pages', '2026-12-11T10:00:00Z')
    s.close()
  }
  env.CASBS_AGENTS_FDA_SOURCES_URL = F
  env.CASBS_AGENTS_COLLECT_ALLOW_HOSTS = `${env.CASBS_AGENTS_COLLECT_ALLOW_HOSTS},${F.replace('http://', '')}`
  server.kill(); await new Promise(r => server.exitCode !== null || server.signalCode ? r() : server.once('exit', r)); await startServer()
  let fproj = '', fconv = '', fpid = ''
  const fdb = () => new DatabaseSync(path.join(DATA, 'projects', fpid, 'project.db'), { readOnly: true })
  const fsay = async text => { await O.get(fconv); return O.submit(`${fconv}/send`, { text }) }
  // what the project holds: the rows of each of the study's sheets, and the documents by their file name
  const holds = () => {
    const d = fdb()
    const sheet = key => { const doc = d.prepare('SELECT sheet_table FROM documents WHERE filename = ?').get(`FDA study database: ${key}`); return doc ? d.prepare(`SELECT * FROM ${doc.sheet_table} ORDER BY _row`).all() : null }
    const out = { drugs: sheet('drugs'), apps: sheet('applications'), subs: sheet('submissions'), adocs: sheet('application_docs'), trials: sheet('trials'), links: sheet('drug_trials'), results: sheet('trial_results'),
      fdocs: sheet('fda_documents'), fetches: sheet('document_fetches'), approvals: sheet('fda_approvals'), timing: sheet('drug_trial_timing'), sheetRows: sheet('sheet_rows'),
      docs: d.prepare("SELECT id, filename, title, status, pages, note, source_url FROM documents WHERE kind = 'pdf' ORDER BY id").all(),
      drugPages: d.prepare("SELECT p.text FROM pages p JOIN documents x ON x.id = p.doc_id WHERE x.filename = 'FDA study database: drugs' ORDER BY p.page").all().map(r => r.text) }
    d.close()
    return out
  }
  await step('FDA study: the import brings a made-up study in, with the list of what FDA was asked for and the trials timed against each approval', async () => {
    const out = execFileSync(process.execPath, ['--no-warnings', 'ops/import-fda-study.mjs', studyFile, '--owner', 'owner@example.org', '--name', 'FDA made-up'], { cwd: ROOT, env, encoding: 'utf8' })
    fproj = out.match(/ at (\/\S+)\./)?.[1]
    expect(fproj && /document_fetches: sheet_\d+, 1 rows/.test(out) && /drug_trial_timing: 1 rows/.test(out), `the import said: ${out}`)
    { const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true }); fpid = main.prepare("SELECT public_id FROM projects WHERE slug = 'fda-made-up'").get().public_id; main.close() }
    const first = await O.submit(`${fproj}/send`, { text: 'Hello, this is the FDA study.' })
    fconv = first.at.replace('#end', '')
    const call = fake.calls.at(-1).body
    expect(call.tools.some(t => t.name === 'refresh_fda_study'), 'the FDA project is not offered the refresh')
    const researcher = await import('../../lib/research/agent.mjs'), parts = await import('../../lib/parts.mjs')
    expect(!researcher.toolsFor({ step_analysis: 'claude', step_artifacts: 'claude' }).some(t => t.name === 'refresh_fda_study') && !parts.FIDEAUX.toolsFor({}).some(t => t.name === 'refresh_fda_study'), 'a project without the study is offered the refresh')
  })
  let job1 = 0
  await step('FDA study: a refresh asked for in the conversation adds the new drugs, applications, trials and documents, and works out the boxed warnings and the timing', async () => {
    const r = await fsay(`do refresh_fda_study ${JSON.stringify({ why: 'Robert wants the new approvals.' })}`)
    job1 = lastJob(r.html)
    expect(job1 && has(r, 'Started refreshing the FDA study.'), 'not started')
    const again = await fsay(`do refresh_fda_study ${JSON.stringify({ why: 'twice' })}`)
    expect(has(again, 'That did not work') || has(again, 'already under way') || /Finished/.test((await O.get(`${fproj}/jobs/${job1}`)).html), 'a second refresh started while one was running')
    const page = await waitFor(O, `${fproj}/jobs/${job1}`, /Finished/, 400)
    expect(has(page, 'FDA study refresh 1: From FDA and clinicaltrials.gov') && has(page, '5 of 5 steps') && has(page, '>Steps<') && !has(page, 'Could not be done'), `the job page: ${(page.html.match(/<main[\s\S]*<\/main>/) || [''])[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 1500)}`)
    const h = holds()
    const drug = id => h.drugs.find(x => x.id === id)
    expect(h.drugs.length === 3 && drug('moorana')?.listed_approval_date === '2026-12-01' && drug('moorana').active_ingredient === 'moorastat sodium' && drug('moorana').application_number === 'NDA219999'
      && drug('moorana').fda_match === 'brand name, and the approval dates agree' && drug('moorana').approval_date === '2026-12-01', `drugs: ${JSON.stringify(h.drugs.map(x => [x.id, x.application_number, x.fda_match]))}`)
    expect(drug('harborix').ac_for === 9 && drug('harborix').ac_notes === 'voted 9-2 in favour' && drug('harborix').boxed_warning === 0 && h.sheetRows.length === 1, 'the votes or the spreadsheet were touched')
    expect(drug('harborix').boxed_at_approval === 1 && drug('harborix').boxed_warning_about === 'QUAY FEVER AND TIDES' && drug('moorana').boxed_at_approval == null, `boxed: ${drug('harborix').boxed_at_approval} ${drug('harborix').boxed_warning_about}`)
    expect(h.drugPages.some(t => t.includes('id: moorana') && t.includes('application_number: NDA219999')) && h.drugPages.some(t => t.includes('boxed_warning_about: QUAY FEVER AND TIDES')), 'the drugs\' search text was not rewritten')
    expect(h.apps.length === 2 && h.subs.length === 3 && h.adocs.length === 5 && h.approvals.length === 2 && h.approvals[1].approval_date === '2024-03-05', `applications ${h.apps.length}, submissions ${h.subs.length}, links ${h.adocs.length}, FDA's list ${h.approvals.length}`)
    expect(h.trials.length === 3 && h.trials.find(t => t.nct_id === 'NCT00000001').status === 'COMPLETED' && h.links.length === 3 && h.results.length === 1
      && drug('harborix').trials_found === 2 && drug('moorana').trials_found === 1 && drug('moorana').trial_search === '("moorastat") OR "Moorana"', `trials: ${JSON.stringify(h.trials.map(t => [t.nct_id, t.status]))}, links ${h.links.length}`)
    const s = fdaSite.searches
    expect(s.some(q => q['query.intr'] === '("quayzumab") OR "Harborix"' && q['filter.advanced'] === 'AREA[LastUpdatePostDate]RANGE[2026-12-11,MAX]')
      && s.some(q => q['query.cond'] === 'tide fever' && q['query.term'] === 'tidelimab' && q['filter.advanced']) && s.some(q => q['query.intr'] === '("moorastat") OR "Moorana"' && !q['filter.advanced']), `searches: ${JSON.stringify(s)}`)
    const byFile = Object.fromEntries(h.docs.map(x => [x.filename, x]))
    expect(h.docs.length === 5 && byFile['bla761001-761001s000lbl'] && byFile['bla761001-761001orig1s000sumr']?.title === 'Harborix: Summary review, 2024-04-01' && byFile['nda219999-219999orig1s000ltr'], `documents: ${JSON.stringify(h.docs.map(x => x.filename))}`)
    expect(byFile['bla761001-761001orig1s000medr'].status === 'no_text' && /2 of 2 pages have no text layer/.test(byFile['bla761001-761001orig1s000medr'].note), `the scan: ${JSON.stringify(byFile['bla761001-761001orig1s000medr'])}`)
    expect(!h.docs.some(x => /chemr/.test(x.filename)) && h.fdocs.length === 5 && h.fdocs.every(f => f.library_document), 'a review left out by default came in, or the sheet of documents is short')
    const st = Object.fromEntries(h.fetches.map(f => [f.url.replace(F, ''), f.status]))
    expect(st['/accessdata/drugsatfda_docs/label/2026/219999s000lbl.pdf'] === 'missing' && st['/accessdata/drugsatfda_docs/nda/2024/761001Orig1s000TOC.cfm'] === 'listed', `fetches: ${JSON.stringify(st)}`)
    expect(h.timing.length === 3 && h.timing.find(t => t.nct_id === 'NCT00000002').primary_done_before_approval === 0 && h.timing.find(t => t.nct_id === 'NCT00000001').primary_done_before_approval === 1, `timing: ${JSON.stringify(h.timing)}`)
    expect(fdaSite.visits.every(v => v.ua === fdaSite.visits[0].ua && !/@|mailto/.test(v.ua) && /casbs-researcher/.test(v.ua)), `user agents: ${[...new Set(fdaSite.visits.map(v => v.ua))].join(' | ')}`)
  })
  await step('FDA study: a second refresh right after finds nothing new and downloads no document again', async () => {
    const before = holds(), pdfHits = () => fdaSite.visits.filter(v => /\.(pdf|cfm)$/.test(v.url)).length, hits = pdfHits()
    const r = await fsay(`do refresh_fda_study ${JSON.stringify({ why: 'Once more.' })}`)
    const n = lastJob(r.html)
    expect(n && n !== job1, 'not started')
    const page = await waitFor(O, `${fproj}/jobs/${n}`, /Finished/, 400)
    const after = holds()
    for (const k of Object.keys(before)) expect(JSON.stringify(after[k]) === JSON.stringify(before[k]), `${k} changed on the second run`)
    expect(pdfHits() === hits, `${pdfHits() - hits} documents or contents pages asked for again`)
    expect(has(page, 'no new drugs') && has(page, 'no new documents') && has(page, 'trials 0 new, 0 changed') && has(page, 'applications 0 new'), `the second run said: ${(page.html.match(/<table class="docs job-items">[\s\S]*?<\/table>/) || [''])[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')}`)
    expect(fdaSite.searches.at(-1)['filter.advanced'] === `AREA[LastUpdatePostDate]RANGE[${new Date().toISOString().slice(0, 10)},MAX]`, 'the second run did not ask only for records changed since the first')
  })
  await step('FDA study: an outsider cannot see the refresh; a project without the study cannot start one', async () => {
    expect((await N.get(`${fproj}/jobs/${job1}`)).status === 404, 'an outsider opened the job')
    if (sconv) {
      const r = await sdo('refresh_fda_study', { why: 'no study here' })
      expect(has(r, 'That did not work') || has(r, 'could not start'), 'a project without the study started a refresh')
    }
  })
  fdaSite.close()
}
