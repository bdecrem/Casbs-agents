// Fideaux, a service of the suite with three jobs (docs/FIDEAUX.md). This file is its one door; the engines stay in
// lib/research/ (papers.mjs and stories.mjs, with fetcher.mjs, browser.mjs, ingest.mjs, store.mjs and lib/keys.mjs).
//
// 1. The paper search: given a sheet of studies in a project's library, it brings each study's paper into the
//    library as a PDF. A project type's agent plugs it in, and never copies its tools:
//      a. offer the tools: spread TOOLS into the agent's tools;
//      b. put GUIDE in the agent's system prompt;
//      c. send a tool call to run(name, input, ctx) when has(name); show STEP_NOTE[name](input) as its step on the page,
//         ERROR_LINE[name] when it fails, and meter the round under USAGE_STEP[name].
//    ctx is { store, project, user, cid, proposals: [], jobs: [] }: the project's store (storeFor), its row
//    (projectById), the person the agent is answering, the conversation's id; run() pushes the proposals it adds and
//    the jobs it starts onto the two lists. Code with no model in the loop calls proposeSearch() and startSearch().
//    What a project needs: its own store (lib/research/store.mjs, storeFor(project.public_id)) with a sheet of studies
//    in its library (a CSV or XLSX brought in through ingest()).
//
// 2. The story search (Bart, Dec 16, for Reporter: "We use fideaux for the searches"): fed searches a person approved
//    (PubMed or OpenAlex with a query, or an outlet's RSS or Atom feed, each with a short label) and a window of dates,
//    it keeps the stories they find in the project's own file, one row per story however many searches found it,
//    with the summary exactly as the service gave it, and records what each search found per day. It never picks,
//    ranks or writes, and uses no model. STORY_SERVICES says what each service needs; checkStorySearch() says what is
//    wrong with one search; startStorySearch() starts a run (a job of kind "stories" on the web lane);
//    storiesOfRun(), storiesIn() and storyCounts() read what came back. No agent tools or prompt text for it here:
//    the type that uses it writes its own and calls these. keepPage() keeps one page from the open web as a story,
//    by its address, through the polite fetcher (for a page a type's agent found with its own web search).
//
// 3. Fetching from a list of addresses (Luke, Dec 17: "in effect an extension of fideaux"): given addresses from a sheet's
//    column or from the agent, and a member's approval site by site, it fetches each address once with the polite
//    fetcher and brings what comes back into the library, with one row per address saying what happened. No model, no
//    browsing, no following links. The agent's tools are here (propose_fetching_list, start_fetching_list); code with
//    no model in the loop calls proposeFetchList(), approveSites() and startFetchList() (lib/research/fetchlist.mjs).
//
// 4. Refreshing the FDA study (Bart, Dec 18: "Bring over the FDA fetchers/loaders from hilma ... and make them run through
//    Fideaux"): in a project whose library holds the FDA study (loaded by ops/import-fda-study.mjs), one job brings it
//    up to date from FDA's lists, openFDA's drugs@FDA file, clinicaltrials.gov and FDA's documents, adding only what is
//    new (lib/research/fdastudy.mjs; the sources any project could use are lib/research/sources/). The tool
//    refresh_fda_study is offered only in such a project: toolsFor(project) gives the tools a project has beyond TOOLS.
//
// register() is called once at the server's start, for the runners. A conversation is not required: a proposal and
// a job without one keep conversation_id null. The job's report goes to the conversation it came from through that
// type's agent (lib/agents.mjs: add the type's agent there), and without a conversation or an agent it becomes a
// note for the project. Today a person sees the approve button only on Researcher's conversation page, so a new type
// shows its proposals on its own page.
import { createJob, jobOf, placeInLine, registerRunner } from './jobs.mjs'
import { PAPERS_MAX_ROWS, CONTACT_EMAIL, BROWSER, STORIES_MAX_SEARCHES, STORIES_PER_SEARCH, STORIES_FEED_MB, STORIES_MAX_DAYS, OPENALEX_KEY_FILE } from './config.mjs'
import { resolveColumn, runPapers, papersCsv, OUTCOME, lookup, findDoi, sameTitle } from './research/papers.mjs'
import { runStories, daysOf, feedTrier, keepPage as keepOnePage, PageNotKept, PAGE_MB, PAGE_CHARS } from './research/stories.mjs'
import { SERVICES as KEY_SERVICES, serviceOf, hasKey, keysOf } from './keys.mjs'
import { fromRow, toBibtex, BIB_TYPE } from './bib.mjs'
import { proposeFetchList, approveSites, startFetchList, runFetchList, fetchCsv, FETCH_OUTCOME, FETCH_LIMITS } from './research/fetchlist.mjs'
import { holdsFdaStudy, startFdaRefresh, runFdaRefresh } from './research/fdastudy.mjs'
import { storeFor } from './research/store.mjs'

export { proposeFetchList, approveSites, startFetchList, fetchCsv, FETCH_OUTCOME, FETCH_LIMITS }

export { papersCsv, OUTCOME }       // for the job page and its CSV
// for the Reviewer and other parts: a lookup service at its pace (openalex, s2, crossref; null for not found), the DOI of
// a work by its title ({ doi, from } or null), and the title match a paper search uses
export { lookup, findDoi, sameTitle }

// a search's rows as one bibliography file (lib/bib.mjs; Luke, Dec 16: "whenever we are grabbing a bunch of references,
// make a bib file of all those references"): a reference for every row, got or not. Each is the full reference the
// search kept for the row (paper_finds.ref: what Crossref or OpenAlex said, with journal, volume and pages), and what
// that lacks comes from the sheet (its title, and its authors and year where the search named those columns). A row
// of a search from before references were kept has the sheet's fields only. The DOI is the one the search found.
export { BIB_TYPE }
export function bibliography(store, job) {
  const spec = JSON.parse(job.spec), c = spec.columns || {}
  const sheet = store.document(spec.doc_id)
  const getRow = sheet?.sheet_table ? store.db.prepare(`SELECT * FROM ${sheet.sheet_table} WHERE _row = ?`) : null
  const refs = store.paperFinds(job.id).map(f => {
    const r = getRow?.get(f.row) || {}
    const ref = fromRow({ title: f.title || r[c.title] || f.label, authors: c.authors ? r[c.authors] : '', year: c.year ? r[c.year] : '', doi: f.doi || (c.doi ? r[c.doi] : '') })
    let kept = {}
    try { kept = f.ref ? JSON.parse(f.ref) : {} } catch {}
    for (const [k, v] of Object.entries(kept)) if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) ref[k] = v
    if (f.doi) ref.doi = f.doi
    return ref
  })
  return toBibtex(refs, { from: job.title })
}

// the runners, registered with the jobs: job kinds "papers" and "stories", both on the web lane
export const register = () => { registerRunner('papers', runPapers); registerRunner('stories', runStories); registerRunner('fetchlist', runFetchList); registerRunner('fdarefresh', runFdaRefresh) }

// ---- what an agent's system prompt needs to use the tools well
export const GUIDE = `When the library has a list of studies (a spreadsheet with a title for each, perhaps authors, a year or a DOI) and the person wants the papers themselves, offer to find them. First propose it (propose_finding_papers): name the sheet and which columns hold the title, the authors, the year and the DOI; it is shown with approve and decline buttons, saying how many rows it covers and how the papers will be fetched. For a long list, offer a pilot on the first 20 or so rows first. Start it only after a member approved it (start_finding_papers). For each row the app finds the DOI by title where the row has none and looks for a free copy of the paper first. ${BROWSER ? "For a paper with no free copy it then uses a key the project has for the publisher (Elsevier, Wiley; their papers need one), and then the institution's access: a browser on the university network opens the paper's page on the publisher's site and downloads its PDF, one paper at a time per publisher. The proposal says so before anyone approves it. It stops on any site that shows a check for robots and never signs in anywhere." : "On this server only free copies are fetched (and Elsevier and Wiley papers with a key the project has): the institution's access through a browser is turned off. Say so when it matters."} It keeps a file only if the paper's title is on its first pages. When it ends, say plainly how many papers came in and what is left: rows with no DOI found, rows with no free copy, rows where the publisher gave only the abstract, rows that need a key, rows stopped at a site's check that need a person, files that were not the paper. Those rows are listed on the job page with their DOIs and can be downloaded as a table. Rows an earlier search could not get can be tried again in a new search (propose_finding_papers with retry_from_job), for example once the project has a key. Never suggest ways around a refusal, a check for robots, a sign-in or a paywall.
When papers or sources the person needs come only through a service that needs an account or a key, and free material will not do, ask them for it (ask_for_key): which service, what it would get them (for this project, how many papers or documents), and the steps to get one. It is shown with a field where they paste the key; you never see the key, only a note that one was added. The app uses a key only for services it knows: today Elsevier and Wiley (their papers, in a paper search; neither publisher's site is opened in the browser). Ask for one when a paper search ended with rows that need that publisher's key. For any other service, say plainly that the app will keep the key but cannot use it yet.
When the person has a list of web addresses of documents (a column of a sheet, or addresses you have), and wants the documents themselves, offer to fetch them (propose_fetching_list). It is shown with one check box per site; a member approves the sites one by one, and addresses on a site left unticked are not fetched. Start it once approved (start_fetching_list). Each address is fetched once, politely, keeping each site's robots rules; nothing else on the sites is read and no links are followed. When it ends, say how many came in and what happened to the rest (refused, barred by robots rules, not found, too big, not a document, failed); each address is listed on the job page.`

// ---- the tools an agent offers
export const TOOLS = [
  { name: 'propose_finding_papers', description: `Propose finding the papers for the rows of a spreadsheet of studies in the library. It is shown with approve and decline buttons, what it will look for and how the papers will be fetched; only after a member approves it can it start (start_finding_papers). At most ${PAPERS_MAX_ROWS.toLocaleString('en-US')} rows in one search. Name columns by their header as in library_overview. To try again the rows an earlier search could not get (no free copy, no access, needing a key or a person), give retry_from_job alone.`,
    input_schema: { type: 'object', properties: {
      retry_from_job: { type: 'integer', description: 'Optional: the number of an earlier paper search; the new one takes the rows it could not get, with the same sheet and columns' },
      table: { type: 'integer', description: 'The id of the spreadsheet document (library_overview lists them)' },
      title_column: { type: 'string', description: 'The column with each study\'s title' },
      authors_column: { type: 'string', description: 'Optional: the column with the authors (the first author helps find the DOI)' },
      year_column: { type: 'string', description: 'Optional: the column with the year' },
      doi_column: { type: 'string', description: 'Optional: the column with the DOI, where rows have one' },
      rows: { type: 'string', description: 'Optional: which rows, by their number in the spreadsheet, e.g. "2-21" for a pilot of 20; all rows if left out. Row 1 is the column headings, so the first study is row 2: "2-21" is the first 20 studies.' },
      why: { type: 'string', description: 'One sentence on why, in the person\'s terms' },
    }, required: ['why'], additionalProperties: false } },
  { name: 'ask_for_key', description: `Ask the people on the project for an account key (an API key) for a service, when what they need comes only through it and free material will not do. Shown in the conversation with what it would get them, the steps to get one, and a field where a member pastes the key. You never see the key; you get a note when one is added. The app uses keys only for: ${Object.values(KEY_SERVICES).map(v => v.name).join(', ')} (in a paper search). For those the app shows its own steps; for any other service write the steps.`,
    input_schema: { type: 'object', properties: {
      service: { type: 'string', description: 'The service, e.g. "Elsevier"' },
      unlocks: { type: 'string', description: 'What it would get them, for this project, in one or two sentences: e.g. "The 14 Elsevier papers the paper search could not get."' },
      steps: { type: 'array', items: { type: 'string' }, description: 'How to get a key, step by step, in plain words (for a service the app does not know)' },
      why: { type: 'string', description: 'One sentence on why free material will not do' },
    }, required: ['service', 'unlocks', 'why'], additionalProperties: false } },
  { name: 'start_finding_papers', description: 'Start a paper search a member approved: for each row the app finds the DOI (by title where missing), looks for an open copy, fetches it politely, checks that the paper\'s title is on its first pages, and brings it into the library linked to its row. Runs in the background, for hours on a long list; you get a note when it ends.',
    input_schema: { type: 'object', properties: { proposal: { type: 'integer', description: 'The id of the approved proposal' } }, required: ['proposal'], additionalProperties: false } },
]
TOOLS.push(
  { name: 'propose_fetching_list', description: `Propose fetching the documents at a list of web addresses into the library: from a column of a sheet, or addresses you give. Shown with a check box for each site; a member approves the sites one by one. Each address is fetched once with the polite fetcher; no links are followed. At most ${FETCH_LIMITS.addresses.toLocaleString('en-US')} addresses in one list, ${FETCH_LIMITS.file_mb} MB a file.`,
    input_schema: { type: 'object', properties: {
      addresses: { type: 'array', items: { type: 'string' }, description: 'The addresses, each a full https:// address' },
      sheet: { type: 'object', description: 'Or the addresses in a column of a sheet in the library', properties: {
        table: { type: 'integer', description: 'The id of the spreadsheet document' }, column: { type: 'string', description: 'The heading of the column with the addresses' },
        rows: { type: 'string', description: 'Optional: which rows, e.g. "2-41"; row 1 is the headings' } }, required: ['table', 'column'], additionalProperties: false },
      title: { type: 'string', description: 'Optional: a short name for the list' },
      why: { type: 'string', description: 'One sentence on why, in the person\'s terms' },
    }, required: ['why'], additionalProperties: false } },
  { name: 'start_fetching_list', description: 'Start fetching a list of addresses whose sites a member approved. Runs in the background; you get a note when it ends.',
    input_schema: { type: 'object', properties: { proposal: { type: 'integer', description: 'The id of the approved proposal' } }, required: ['proposal'], additionalProperties: false } },
)
// only in a project whose library holds the FDA study
export const REFRESH_FDA = { name: 'refresh_fda_study', description: "Bring the FDA study in this project's library up to date, when a person asks to refresh or update the FDA data. One job, in the background, that asks FDA and clinicaltrials.gov again: FDA's lists of novel drug approvals (new drugs), drugs@FDA through openFDA (each drug's application, its submissions and the documents FDA lists), clinicaltrials.gov (trials of new drugs, and records changed since the last refresh for the others) and FDA's approval letters, labels and reviews the library does not have yet; then the boxed warnings read from the labels and the sheet that times each trial against its approval. Rows are updated in place and nothing is doubled; a second run finds only what changed since. Robert's spreadsheet and the committee votes read from it are left as they are. It uses no model. You get a note with what it added when it ends.",
  input_schema: { type: 'object', properties: { why: { type: 'string', description: "One sentence on why, in the person's terms" } }, additionalProperties: false } }
// the tools a project has beyond TOOLS: p is the project's row (a stand-in without public_id has none)
export function toolsFor(p) {
  if (!p?.public_id) return []
  try { return holdsFdaStudy(storeFor(p.public_id)) ? [REFRESH_FDA] : [] } catch { return [] }
}
const NAMES = new Set([...TOOLS, REFRESH_FDA].map(t => t.name))
export const has = name => NAMES.has(name)

// a plain line for the page per tool call, the line when it fails, and the step of the work for the usage ledger
export const STEP_NOTE = {
  propose_finding_papers: () => 'Proposed finding the papers for a list of studies.',
  ask_for_key: i => `Asked for a key for ${String(i.service || 'a service').slice(0, 60)}.`,
  start_finding_papers: () => 'Started finding the papers.',
  propose_fetching_list: () => 'Proposed fetching a list of addresses.',
  start_fetching_list: () => 'Started fetching the list.',
  refresh_fda_study: () => 'Started refreshing the FDA study.',
}
export const ERROR_LINE = {
  start_finding_papers: 'The paper search could not start.',
  propose_finding_papers: 'Could not propose the paper search.',
  ask_for_key: 'Could not ask for the key.',
  propose_fetching_list: 'Could not propose fetching the list.',
  start_fetching_list: 'The fetching could not start.',
  refresh_fda_study: 'The refresh of the FDA study could not start.',
}
export const USAGE_STEP = { propose_finding_papers: 'sources', start_finding_papers: 'sources', ask_for_key: 'sources', propose_fetching_list: 'sources', start_fetching_list: 'sources', refresh_fda_study: 'sources' }

// ---- proposing a search: a proposal of kind "papers" in the project's store, waiting for a member to approve it.
// input as the tool takes it: { table, title_column, authors_column, year_column, doi_column, rows, why } or
// { retry_from_job, why }. cid: the conversation it is shown in, or null.
// Returns { id, title, count, noTitle, firstRow, lastRow } (the sheet's first and last study rows).
export function proposeSearch({ store, project, cid = null, input }) {
  let doc, cols, range = null, rowList = null, dois = null, retryOf = null
  if (input.retry_from_job != null) {
    const earlier = jobOf(project.id, input.retry_from_job)
    if (!earlier || earlier.kind !== 'papers') throw new Error(`no paper search with number ${input.retry_from_job}; list_jobs lists them`)
    if (!['done', 'failed', 'cancelled'].includes(earlier.status)) throw new Error(`paper search ${earlier.n} has not ended yet`)
    const es = JSON.parse(earlier.spec)
    doc = store.document(es.doc_id)
    if (!doc?.sheet_table) throw new Error('the spreadsheet of that search is no longer in the library')
    cols = Object.fromEntries(Object.entries(es.columns).map(([k, name]) => [k, name ? JSON.parse(doc.columns || '[]').find(c => c.name === name) : null]))
    const left = store.db.prepare(`SELECT row, doi, doi_from FROM paper_finds WHERE job_id = ? AND outcome IN ('no_open_copy', 'no_access', 'needs_key', 'needs_person', 'refused', 'failed') ORDER BY row`).all(earlier.id)
    if (!left.length) throw new Error(`paper search ${earlier.n} left no rows to try again`)
    rowList = left.map(r => r.row)
    dois = Object.fromEntries(left.filter(r => r.doi).map(r => [r.row, { doi: r.doi, from: r.doi_from }]))
    retryOf = earlier.n
  } else {
    doc = store.document(input.table)
    if (!doc || !doc.sheet_table) throw new Error(`no spreadsheet with id ${input.table}; library_overview lists them`)
    cols = { title: resolveColumn(doc, input.title_column), authors: resolveColumn(doc, input.authors_column), year: resolveColumn(doc, input.year_column), doi: resolveColumn(doc, input.doi_column) }
    if (input.rows) {
      const m = String(input.rows).trim().match(/^(\d+)\s*-\s*(\d+)$/)
      if (!m || +m[1] > +m[2]) throw new Error('rows: give a range of row numbers, e.g. "2-21"')
      range = [+m[1], +m[2]]
    }
  }
  if (!cols.title) throw new Error('name the column with the titles')
  const where = rowList ? ` WHERE _row IN (${rowList.join(',')})` : range ? ` WHERE _row BETWEEN ${range[0]} AND ${range[1]}` : ''
  const count = store.db.prepare(`SELECT count(*) AS n FROM ${doc.sheet_table}${where}`).get().n
  if (!count) throw new Error('no rows in that range')
  if (count > PAPERS_MAX_ROWS) throw new Error(`that is ${count.toLocaleString('en-US')} rows; one search takes at most ${PAPERS_MAX_ROWS.toLocaleString('en-US')}: give rows, and propose the rest as a second search`)
  const noTitle = store.db.prepare(`SELECT count(*) AS n FROM ${doc.sheet_table}${where ? `${where} AND` : ' WHERE'} trim(coalesce("${cols.title.name}", '')) = ''`).get().n
  const spec = { doc_id: doc.id, columns: Object.fromEntries(Object.entries(cols).map(([k, c]) => [k, c?.name ?? null])),
    headers: Object.fromEntries(Object.entries(cols).map(([k, c]) => [k, c?.header ?? null])), rows: range, row_list: rowList, dois, retry_of: retryOf, count, no_title: noTitle,
    unpaywall: !!CONTACT_EMAIL, browser: !!BROWSER, keys: keysOf(project.id).map(k => k.service).filter(k => KEY_SERVICES[k]) }
  const title = `Papers for ${doc.title}${retryOf ? `, rows left by paper search ${retryOf}` : range ? `, rows ${range[0]}-${range[1]}` : ''}`.slice(0, 200)
  const [id] = store.tx(() => [store.addProposal({ conversation_id: cid, title, kind: 'papers', location: doc.title, why: String(input.why || '').slice(0, 1000),
    estimate: `${count.toLocaleString('en-US')} ${count === 1 ? 'row' : 'rows'}`, est_count: count, spec })])
  const span = store.db.prepare(`SELECT min(_row) AS a, max(_row) AS b FROM ${doc.sheet_table}`).get()
  return { id, title, count, noTitle, firstRow: span.a, lastRow: span.b }
}

// ---- starting a search a member approved (store.decideProposal, as the proposal's approve button does): a job of
// kind "papers" on the web lane, one item per row. user: who asked for it (the job's report is metered to them).
// Returns { job, rows } (rows: how many rows it will work through).
export function startSearch({ store, project, user, cid = null, proposal }) {
  const p = store.proposal(proposal)
  if (!p || p.kind !== 'papers' || !p.spec) throw new Error(`no proposed paper search with id ${proposal}`)
  if (p.status !== 'approved') throw new Error(`"${p.title}" (id ${p.id}) is ${p.status === 'proposed' ? 'not approved yet: a member approves it with the button in the app' : 'declined'}`)
  const spec = JSON.parse(p.spec)
  const doc = store.document(spec.doc_id)
  if (!doc?.sheet_table) throw new Error('the spreadsheet is no longer in the library')
  const rows = store.db.prepare(`SELECT _row, "${spec.columns.title}" AS t FROM ${doc.sheet_table}${spec.row_list ? ` WHERE _row IN (${spec.row_list.map(Number).join(',')})` : spec.rows ? ' WHERE _row BETWEEN ? AND ?' : ''} ORDER BY _row`).all(...(spec.row_list ? [] : spec.rows || []))
  const job = createJob({ project, user, cid, kind: 'papers', lane: 'web', title: p.title, spec: { proposal: p.id, ...spec },
    items: rows.map(r => ({ doc_id: doc.id, row: r._row, proposal_id: p.id, label: String(r.t ?? '').slice(0, 300) })) })
  if (job.refused) throw new Error(job.refused)
  return { job, rows: rows.length }
}

// ---- the tools' handlers: the result a model gets, or an Error with the reason
export async function run(name, input, ctx) {
  const { store, cid, user } = ctx
  switch (name) {
    case 'propose_finding_papers': {
      const r = proposeSearch({ store, project: ctx.project, cid, input })
      ctx.proposals.push(r.id)
      return { proposed: { id: r.id, title: r.title, rows: r.count, rows_without_a_title: r.noTitle }, numbering: `Rows are numbered as in the spreadsheet: row 1 is the column headings, so this sheet's studies are rows ${r.firstRow} to ${r.lastRow}. Say the rows plainly; do not guess aloud about the headings.`, fetched_by: BROWSER ? "free copies, then the project's keys, then the institution's access" : "free copies and the project's keys only (the institution's access is turned off on this server)",
        note: 'It is shown with approve and decline buttons. Start it with start_finding_papers once a member approves it.' }
    }
    case 'ask_for_key': {
      const name = String(input.service || '').replace(/\s+/g, ' ').trim().slice(0, 80)
      const service = serviceOf(name)
      if (!service) throw new Error('name the service')
      const known = KEY_SERVICES[service]
      const steps = known ? known.steps : (Array.isArray(input.steps) ? input.steps : []).map(x => String(x).trim().slice(0, 600)).filter(Boolean).slice(0, 12)
      if (!steps.length) throw new Error('give the steps to get a key')
      let unlocks = String(input.unlocks || '').trim().slice(0, 600)
      if (known) {
        const n = store.db.prepare("SELECT count(DISTINCT sheet_doc_id || ':' || row) AS n FROM paper_finds WHERE outcome = 'needs_key' AND source = ?").get(known.name).n
        if (n) unlocks = `${unlocks}${unlocks ? ' ' : ''}In this project's paper searches, ${n.toLocaleString('en-US')} ${n === 1 ? 'row waits' : 'rows wait'} for it.`.trim()
      }
      if (hasKey(ctx.project.id, service)) throw new Error(`the project already has a key for ${known?.name || name}; a member can remove it in the project's settings`)
      const open = store.allProposals().find(p => p.kind === 'key' && p.status === 'proposed' && JSON.parse(p.spec).service === service)
      if (open) throw new Error(`a request for this key is already waiting in the conversation (id ${open.id})`)
      const spec = { service, name: known?.name || name, unlocks, steps, use: known?.use || null, link: known?.link || null }
      const [id] = store.tx(() => [store.addProposal({ conversation_id: cid, title: `A key for ${spec.name}`, kind: 'key', location: spec.name, why: String(input.why || '').slice(0, 1000), spec })])
      ctx.proposals.push(id)
      return { asked: { id, service: spec.name }, used_by_the_app: !!known, note: `Shown with the steps and a field for the key. You never see the key; you get a note when one is added.${known ? '' : ' The app keeps a key for this service but does not use it yet: say so.'}` }
    }
    case 'start_finding_papers': {
      const { job, rows } = startSearch({ store, project: ctx.project, user, cid, proposal: input.proposal })
      ctx.jobs.push(job.n)
      const line = placeInLine(job)
      return { started: true, job: job.n, rows, jobs_ahead_in_line: line.ahead,
        note: 'It runs in the background, a few seconds a row or more; the people see each row on the job page. You get a note when it ends.' }
    }
    case 'propose_fetching_list': {
      const r = proposeFetchList({ store, project: ctx.project, cid, input })
      ctx.proposals.push(r.id)
      return { proposed: { id: r.id, title: r.title, addresses: r.count, sites: r.sites.map(x => `${x.origin} (${x.count})`), not_web_addresses: r.invalid.slice(0, 10) },
        note: 'It is shown with a check box for each site. Start it with start_fetching_list once a member approves the sites; addresses on sites left unticked are not fetched.' }
    }
    case 'start_fetching_list': {
      const { job, addresses } = startFetchList({ store, project: ctx.project, user, cid, proposal: Number(input.proposal) })
      ctx.jobs.push(job.n)
      const line = placeInLine(job)
      return { started: true, job: job.n, addresses, jobs_ahead_in_line: line.ahead, note: 'It runs in the background, a few seconds an address or more; the people see each address on the job page. You get a note when it ends.' }
    }
    case 'refresh_fda_study': {
      const { job } = startFdaRefresh({ store, project: ctx.project, user, cid })
      ctx.jobs.push(job.n)
      const line = placeInLine(job)
      return { started: true, job: job.n, jobs_ahead_in_line: line.ahead, note: 'It runs in the background, from a few minutes to an hour or more when FDA has posted many documents; the people see each step on the job page. You get a note with what it added when it ends.' }
    }
  }
  throw new Error(`unknown tool ${name}`)
}

// ---- the story search
// the services a search can use, with what each needs (for a caller to validate and to show)
export const STORY_SERVICES = {
  pubmed: { name: 'PubMed', needs: ['query'], what: 'Papers in PubMed (biomedicine and life sciences) matching a query, by the date each was added to PubMed. The query is in PubMed\'s own syntax.' },
  openalex: { name: 'OpenAlex', needs: ['query'], what: `Scholarly works in every field matching some words, by their publication date. ${OPENALEX_KEY_FILE ? 'With the server\'s key it allows about a thousand search pages a day for the whole server.' : 'Its free daily allowance is small: about a hundred search pages a day for the whole server.'}` },
  feed: { name: 'Feed', needs: ['url'], what: 'The items of an outlet\'s RSS or Atom feed, by their date. A feed lists only its latest items, so it cannot reach far back.' },
}
export const STORY_LIMITS = { searches: STORIES_MAX_SEARCHES, stories_per_search: STORIES_PER_SEARCH, feed_mb: STORIES_FEED_MB, days: STORIES_MAX_DAYS }

// a feed's address tried once, before it is offered to anyone: feedTrier() gives a function of an address that resolves to
// null, or to why it cannot be read
export { feedTrier }

// what is wrong with one search, in plain words, or null when it can be run
export function checkStorySearch(s) {
  if (!s || typeof s !== 'object') return 'a search is a service, a label and a query or a feed\'s address'
  const svc = STORY_SERVICES[s.service]
  if (!svc) return `the service "${String(s.service ?? '').slice(0, 40)}" is not one of ${Object.keys(STORY_SERVICES).join(', ')}`
  const label = String(s.label ?? '').trim()
  if (!label) return 'give the search a short label'
  if (label.length > 80) return 'the label is longer than 80 characters'
  if (svc.needs.includes('query')) {
    const q = String(s.query ?? '').trim()
    if (!q) return `"${label}": give the words to search ${svc.name} for`
    if (q.length > 500) return `"${label}": the query is longer than 500 characters`
  }
  if (svc.needs.includes('url')) {
    let u
    try { u = new URL(String(s.url ?? '').trim()) } catch { return `"${label}": give the feed's full web address (https://...)` }
    if (!['http:', 'https:'].includes(u.protocol)) return `"${label}": a feed's address starts with https:// or http://`
    if (u.username || u.password) return `"${label}": a feed's address cannot hold a name and password`
  }
  const extra = Object.keys(s).filter(k => !['service', 'label', ...svc.needs].includes(k))
  if (extra.length) return `"${label}": ${svc.name} takes no ${extra.join(', ')}`
  return null
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const isDay = d => DAY.test(String(d)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d

// start a story search over approved searches and a window of dates (YYYY-MM-DD, both days included): a job of kind
// "stories" on the web lane, one item per search. user: who asked for it (a report told in a conversation is metered
// to them); cid: the conversation, or null. Returns { job }; throws an Error saying what is wrong.
export function startStorySearch({ store, project, user, cid = null, searches, since, until, title }) {
  if (!Array.isArray(searches) || !searches.length) throw new Error('give at least one search')
  if (searches.length > STORIES_MAX_SEARCHES) throw new Error(`that is ${searches.length} searches; one run takes at most ${STORIES_MAX_SEARCHES}`)
  const wrong = searches.map(checkStorySearch).filter(Boolean)
  if (wrong.length) throw new Error(wrong.join('; '))
  const labels = searches.map(s => String(s.label).trim())
  if (new Set(labels).size !== labels.length) throw new Error('give each search its own label')
  if (!isDay(since) || !isDay(until)) throw new Error('give the window as two dates, YYYY-MM-DD')
  if (since > until) throw new Error('the window ends before it starts')
  if (daysOf(since, until).length > STORIES_MAX_DAYS) throw new Error(`the window is longer than ${STORIES_MAX_DAYS} days`)
  const clean = searches.map(s => ({ service: s.service, label: String(s.label).trim(), ...(s.query != null ? { query: String(s.query).trim() } : {}), ...(s.url != null ? { url: String(s.url).trim() } : {}) }))
  const name = String(title || '').trim() || `Stories from ${since} to ${until}`
  const job = createJob({ project, user, cid, kind: 'stories', lane: 'web', title: name.slice(0, 200), spec: { searches: clean, since, until },
    items: clean.map((s, i) => ({ row: i, label: s.label })) })
  if (job.refused) throw new Error(job.refused)
  return { job }
}

// the stories a run found, each with the searches that found it (found_by) and when it was first found
export const storiesOfRun = (store, job) => store.storiesOfJob(job.id)
// the project's stories dated in a window (YYYY-MM-DD, both days included), whichever run found them
export const storiesIn = (store, { since, until }) => store.storiesBetween(since, until)
// what a run found, per search and per day: { since, until, searches: [{ n, label, service, status, reason, note,
// total, found, new, by_day: { day: { found, new } } }], by_day: [{ date, found, new }] (each story once across the
// run's searches, on the earliest date they gave; new: first found by this run) }. Every day of the window is listed.
export function storyCounts(store, job) {
  const spec = JSON.parse(job.spec)
  const runs = store.storyRuns(job.id)
  // a story found by several searches of the run counts once, on the earliest date they gave
  const rows = store.db.prepare('SELECT f.story_id, min(f.date) AS date, s.first_job_id FROM story_finds f JOIN stories s ON s.id = f.story_id WHERE f.job_id = ? GROUP BY f.story_id').all(job.id)
  const by = Object.fromEntries(daysOf(spec.since, spec.until).map(d => [d, { date: d, found: 0, new: 0 }]))
  for (const r of rows) { const d = by[r.date] ??= { date: r.date, found: 0, new: 0 }; d.found++; if (r.first_job_id === job.id) d.new++ }
  return { since: spec.since, until: spec.until,
    searches: runs.map(r => ({ n: r.search_n, label: r.label, service: r.service, status: r.status, reason: r.reason, note: r.note, total: r.total, found: r.found, new: r.new, by_day: r.by_day })),
    by_day: Object.values(by).sort((a, b) => String(a.date).localeCompare(String(b.date))) }
}

// one page from the open web, kept as a story by its address (kind 'page'): its title, outlet, date and authors where
// the page states them, and its readable text (at most PAGE_LIMITS.chars characters) as the story's text, so a writer
// still writes only from kept text. Through the polite fetcher (robots.txt, the delay per site, a refusal or a check for
// robots stops it, public addresses only). One story per address: a page kept before is not fetched again.
// Returns { story, isNew, cut }; throws PageNotKept with the reason in plain words.
export { PageNotKept }
export const PAGE_LIMITS = { mb: PAGE_MB, chars: PAGE_CHARS }
export const keepPage = ({ store, url, log }) => keepOnePage({ store, url, log })
