// The project's agent: one Claude conversation loop with the app's own tools. Every write goes through this code
// (the question, the plan, proposed sources); every read of the library is either a query written here or the
// agent's own SELECT run read-only in a separate process. Every Claude call is metered into the usage ledger and
// refused once the person is over their monthly limit.
//
// The history sent to Claude is append-only: the system prompt and the tools never change, and what changed in the
// project since the agent last spoke (an upload, a decision on a source) is added to the next user message as a
// short note. That keeps earlier thinking blocks valid and the prompt cache warm.
import { callClaude, ClaudeError } from './claude.mjs'
import { readOnlyQuery } from './query.mjs'
import { dbFile } from './store.mjs'
import { recordUsage, overLimit, projectById } from '../projects.mjs'

const MAX_ROUNDS = 16          // tool rounds in one turn
const READ_CHARS = 200_000     // the most text one read_document returns

export const SYSTEM = `You are the research assistant in Researcher, an app where a fellow of the Center for Advanced Study in the Behavioral Sciences (CASBS) sets up a research project over their own sources. Everyone on the project sees this conversation; each of their messages starts with their name.

How a project goes:
1. Setup. Ask about the research until you understand it: what the person wants to find out, why, what material exists, what they already have, who will read the results. Ask one or two questions at a time. Never choose the research question or its scope for them.
2. When you understand it, write the project's question as one paragraph in their words (save_question) and show it to them. Then propose an approach (save_plan): what to collect, how to read it, what to produce. The person signs off on the plan with a button in the app.
3. Propose sources (propose_sources): where the material is, what it holds, roughly how much, why it bears on the question. Each one gets an approve and a decline button in the app. The person may also upload their own files (PDF, CSV, XLSX) at any time.
4. After an upload, call upload_report and tell them in plain words what came in: how many files, duplicates, files with no readable text, rows that look wrong in a spreadsheet. Ask what to do about problems; do not decide for them.
5. Then work with them on the material: answer questions from the library, query it, read documents.

What this version can and cannot do yet, so you say it truthfully when it comes up: you can read and search what is in the library and query it with SQL. Collecting approved sources from the web, reading many sources one by one in a long job, and making charts, tables to download and web pages are not built yet. Approved sources are kept and will be collected once that part opens.

Rules for answers:
- Answer from the library. Quote the exact words, in double quotes, followed by a link to the page: "the exact words" [p. 12](doc:7#12), where 7 is the document's id and 12 the page (for a spreadsheet, the row). Every quote must be copied exactly from a page you read in this conversation; never invent a document, a quote, a date or a page.
- When the library has nothing on a point, say so plainly.
- Mark anything from your own knowledge as not from the library.
- Write plainly and briefly, for a scholar who is not a programmer. Do not explain tools, SQL or how the app works unless asked. No emoji. Use short paragraphs, lists and tables in Markdown when they help.`

export const TOOLS = [
  { name: 'save_question', description: "Save the project's question: one paragraph in the person's words saying what they want to find out and who will read the answers. Replaces the earlier one.",
    input_schema: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'], additionalProperties: false } },
  { name: 'save_plan', description: 'Save the proposed approach (Markdown, a short list: what to collect, how to read it, what to produce). Replaces the earlier plan; the person must sign off on it again with the button in the app.',
    input_schema: { type: 'object', properties: { plan: { type: 'string' } }, required: ['plan'], additionalProperties: false } },
  { name: 'propose_sources', description: 'Propose sources to collect. Each is shown to the person with approve and decline buttons.',
    input_schema: { type: 'object', properties: { sources: { type: 'array', items: { type: 'object', properties: {
      title: { type: 'string', description: 'A short name, e.g. "Bush Library memcons, 1989-90"' },
      kind: { type: 'string', enum: ['website', 'archive', 'database', 'dataset', 'publications', 'the person\'s own files', 'other'] },
      location: { type: 'string', description: 'Where it is: a web address, an archive and its collection, a database' },
      why: { type: 'string', description: 'Why it bears on the question, in one or two sentences' },
      estimate: { type: 'string', description: 'Roughly how much: e.g. "about 300 documents, 4,000 pages"' },
    }, required: ['title', 'kind', 'location', 'why', 'estimate'], additionalProperties: false } } }, required: ['sources'], additionalProperties: false } },
  { name: 'library_overview', description: 'What is in the library: the documents (id, title, kind, pages or rows, whether the text is readable), the spreadsheet tables with their columns, and the decisions on proposed sources.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'upload_report', description: 'The reports of the latest uploads, file by file: what was added, duplicates, files without readable text, and problem rows in spreadsheets with their row numbers.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'search_library', description: 'Keyword search over the text of every page and spreadsheet row (stemmed, every word must match). Returns documents and pages with a snippet; read the page before quoting it.',
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Plain words' }, limit: { type: 'integer', description: 'At most 50' } }, required: ['query'], additionalProperties: false } },
  { name: 'read_document', description: 'The text of a document, page by page (for a spreadsheet: row by row). Give pages for a long document.',
    input_schema: { type: 'object', properties: { id: { type: 'integer' }, pages: { type: 'string', description: 'e.g. "1-3,7"; all pages if left out' } }, required: ['id'], additionalProperties: false } },
  { name: 'sql', description: `One read-only SELECT against the project's SQLite database, at most 200 rows. Tables: documents (id, kind 'pdf' or 'table', title, filename, sheet, pages, words, status 'ok'/'partly'/'no_text'/'failed', note, sheet_table, columns), pages (doc_id, page, text, words), pages_fts (FTS5 over pages.text; join on pages_fts.rowid = pages.id), proposals (id, title, kind, location, why, estimate, status, decided_by), and one table per spreadsheet named in documents.sheet_table (_row is the row number in the spreadsheet; the other columns are listed in documents.columns).`,
    input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false } },
]

// a plain line for the page, per tool call
const STEP = {
  save_question: () => "Saved the project's question.",
  save_plan: () => 'Wrote the plan. It waits for sign-off.',
  propose_sources: i => `Proposed ${(i.sources || []).length === 1 ? 'a source' : `${(i.sources || []).length} sources`}.`,
  library_overview: () => 'Looked at what is in the library.',
  upload_report: () => 'Read the upload report.',
  search_library: i => `Searched the library for “${String(i.query || '').slice(0, 80)}”.`,
  read_document: i => `Read document ${i.id}${i.pages ? `, pages ${i.pages}` : ''}.`,
  sql: () => 'Looked something up in the library’s tables.',
}

function pageSet(spec, last) {
  if (!spec) return null
  const keep = new Set()
  for (const part of String(spec).split(',')) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/)
    if (!m) throw new Error(`pages: cannot read "${part}" (use e.g. "1-3,7")`)
    for (let p = +m[1]; p <= Math.min(+(m[2] || m[1]), last); p++) keep.add(p)
  }
  return keep
}

async function runTool(name, input, ctx) {
  const { store, cid, user } = ctx
  switch (name) {
    case 'save_question': {
      const q = String(input.question || '').trim()
      if (!q) throw new Error('the question is empty')
      store.set('question', q.slice(0, 4000), user.name)
      return { saved: true }
    }
    case 'save_plan': {
      const p = String(input.plan || '').trim()
      if (!p) throw new Error('the plan is empty')
      store.tx(() => { store.set('plan', p.slice(0, 12000), user.name); store.set('plan_status', 'draft', user.name) })
      return { saved: true, note: 'The person sees the plan with a button to sign off.' }
    }
    case 'propose_sources': {
      const list = Array.isArray(input.sources) ? input.sources.slice(0, 20) : []
      if (!list.length) throw new Error('no sources given')
      const ids = store.tx(() => list.map(s => store.addProposal({ conversation_id: cid, title: String(s.title || 'Untitled source').slice(0, 200),
        kind: String(s.kind || '').slice(0, 40), location: String(s.location || '').slice(0, 500), why: String(s.why || '').slice(0, 1000), estimate: String(s.estimate || '').slice(0, 200) })))
      ctx.proposals.push(...ids)
      return { proposed: ids.map((id, i) => ({ id, title: list[i].title })), note: 'Each is shown with approve and decline buttons.' }
    }
    case 'library_overview': {
      const docs = store.documents()
      return {
        counts: store.counts(),
        documents: docs.slice(0, 300).map(d => ({ id: d.id, kind: d.kind, title: d.title, filename: d.filename, sheet: d.sheet, [d.kind === 'pdf' ? 'pages' : 'rows']: d.pages, status: d.status, note: d.note })),
        more_documents: Math.max(0, docs.length - 300),
        tables: docs.filter(d => d.sheet_table).map(d => ({ doc_id: d.id, table: d.sheet_table, columns: JSON.parse(d.columns || '[]') })),
        proposals: store.allProposals().map(p => ({ id: p.id, title: p.title, status: p.status, decided_by: p.decided_by })),
      }
    }
    case 'upload_report': return store.uploads(5).map(u => ({ id: u.id, by: u.by_name, at: u.created_at, summary: u.summary, files: u.details }))
    case 'search_library': {
      const r = store.search(input.query, Math.min(50, Math.max(1, Number(input.limit) || 20)))
      return { total_pages_matching: r.total, hits: r.hits.map(h => ({ doc_id: h.doc_id, title: h.title, [h.kind === 'pdf' ? 'page' : 'row']: h.page, snippet: h.snippet.replace(/[\u0001\u0002]/g, '').replace(/\s+/g, ' ') })) }
    }
    case 'read_document': {
      const d = store.document(input.id)
      if (!d) throw new Error(`no document with id ${input.id}`)
      const all = store.pagesOf(d.id)
      const keep = pageSet(input.pages, all.length ? all[all.length - 1].page : 0)
      const chosen = keep ? all.filter(p => keep.has(p.page)) : all
      let used = 0; const pages = []
      for (const p of chosen) { if (used + p.text.length > READ_CHARS && pages.length) break; pages.push({ page: p.page, text: p.text }); used += p.text.length }
      return { id: d.id, title: d.title, kind: d.kind, total: all.length, status: d.status, note: d.note, pages,
        ...(pages.length < chosen.length ? { cut: `Only the first ${pages.length} of the pages asked for fit; ask for pages from ${chosen[pages.length].page} on.` } : {}) }
    }
    case 'sql': {
      const r = await readOnlyQuery(dbFile(ctx.project.public_id), input.query)
      if (r.error) throw new Error(r.error)
      return r
    }
  }
  throw new Error(`unknown tool ${name}`)
}

// The first message of a conversation tells the agent where the project stands; later ones carry the notes.
function opening(store, project) {
  const s = store.setup(), c = store.counts()
  const lines = [`Project: ${project.name}.`]
  lines.push(s.question ? `Its question, as saved: ${s.question}` : 'Its question has not been written yet.')
  if (s.plan) lines.push(`The plan (${s.planStatus === 'signed' ? `signed off by ${s.signedBy}` : 'not signed off yet'}):\n${s.plan}`)
  lines.push(c.pdfs || c.tables ? `The library has ${c.pdfs} PDFs (${c.pages} pages) and ${c.tables} spreadsheets (${c.rows} rows).` : 'The library is empty.')
  return lines.join('\n\n')
}

// One turn: the person's message, then Claude and the tools until Claude answers. emit(event) streams to the browser:
// { t: 'text', d } as Claude writes, { t: 'step', d } per tool call, { t: 'error', d }.
export async function turn({ store, project, user, cid, text, emit = () => {} }) {
  const limit = overLimit(user)
  if (limit) {
    store.addMessage(cid, { role: 'assistant', kind: 'error', shown: limit, api: 0 })
    emit({ t: 'error', d: limit })
    return
  }
  const first = !store.history(cid).length
  const notes = first ? [] : store.takeNotes(cid)
  if (first) store.skipNotes(cid)
  const content = []
  if (first) content.push({ type: 'text', text: opening(store, project) })
  if (notes.length) content.push({ type: 'text', text: `Since your last message:\n${notes.map(n => `- ${n}`).join('\n')}` })
  content.push({ type: 'text', text: `${user.name}: ${text}` })
  store.addMessage(cid, { role: 'user', kind: 'said', author: user.name, shown: text, content })
  const flat = text.replace(/\s+/g, ' ').trim()
  store.setTitle(cid, flat.length <= 60 ? flat : `${flat.slice(0, 60).replace(/\s+\S*$/, '')}…`)

  const ctx = { store, cid, user, project, proposals: [] }
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const p = projectById(project.id)        // the model and effort in force now
    if (round && overLimit(user)) { const m = overLimit(user); store.addMessage(cid, { role: 'assistant', kind: 'error', shown: m, api: 0 }); emit({ t: 'error', d: m }); return }
    let r
    try {
      r = await callClaude({ model: p.claude_model, effort: p.claude_effort, system: SYSTEM, tools: TOOLS, messages: store.history(cid), maxTokens: 32000,
        onText: d => emit({ t: 'text', d }) })
    } catch (e) {
      if (e.usage && (e.usage.input_tokens || e.usage.output_tokens)) recordUsage({ userId: user.id, projectId: project.id, step: 'conversation', model: p.claude_model, usage: e.usage })
      const msg = e instanceof ClaudeError ? e.message : 'Something went wrong while Claude was answering. Try again.'
      if (!(e instanceof ClaudeError)) console.error(new Date().toISOString().slice(0, 19), 'agent', e?.stack || e)
      store.addMessage(cid, { role: 'assistant', kind: 'error', shown: msg, api: 0 })
      emit({ t: 'error', d: msg })
      return
    }
    recordUsage({ userId: user.id, projectId: project.id, step: 'conversation', model: r.model || p.claude_model, usage: r.usage })

    if (r.stop_reason === 'refusal' || r.stop_reason === 'max_tokens' || !['end_turn', 'tool_use', 'stop_sequence'].includes(r.stop_reason)) {
      const msg = r.stop_reason === 'refusal' ? 'Claude declined to answer this. Try putting the question another way.'
        : r.stop_reason === 'max_tokens' ? 'The answer was cut off because it ran too long. Ask for less at once.'
        : 'Claude stopped before it finished. Try again.'
      const partial = r.content.filter(b => b.type === 'text').map(b => b.text).join('\n\n')
      store.addMessage(cid, { role: 'assistant', kind: 'error', shown: msg, content: partial ? [{ type: 'text', text: partial }] : null, api: 0, model: r.model })
      emit({ t: 'error', d: msg })
      return
    }
    const calls = r.content.filter(b => b.type === 'tool_use')
    if (r.stop_reason !== 'tool_use' || !calls.length) {
      store.addMessage(cid, { role: 'assistant', kind: 'reply', content: r.content, model: r.model })
      return
    }
    // run the tools, then store the reply and its results together, so the history never ends in a call without a result
    const results = [], steps = []
    ctx.proposals = []
    for (const c of calls) {
      const step = (STEP[c.name] || (() => 'Worked on the project.'))(c.input || {})
      steps.push(step); emit({ t: 'step', d: step })
      let out, isError = false
      try {
        if (c._bad) throw new Error('the tool input was not valid JSON')
        out = await runTool(c.name, c.input || {}, ctx)
      } catch (e) { out = { error: String(e.message || e) }; isError = true }
      let s = JSON.stringify(out)
      if (s.length > 250_000) s = s.slice(0, 250_000) + '…[cut: ask for less]'
      results.push({ type: 'tool_result', tool_use_id: c.id, content: s, ...(isError ? { is_error: true } : {}) })
    }
    const replyContent = r.content.map(b => { const { _bad, ...rest } = b; return rest })
    store.tx(() => {
      const mid = store.addMessage(cid, { role: 'assistant', kind: 'reply', content: replyContent, model: r.model })
      if (ctx.proposals.length) store.setProposalMessage(ctx.proposals, mid)
      store.addMessage(cid, { role: 'user', kind: 'results', content: results, steps })
    })
  }
  const msg = 'This took more steps than one answer allows. Ask again, or ask for one part at a time.'
  store.addMessage(cid, { role: 'assistant', kind: 'error', shown: msg, api: 0 })
  emit({ t: 'error', d: msg })
}
