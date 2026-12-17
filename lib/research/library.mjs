// The Library's tools, for any type's agent whose project has a library (lib/research/store.mjs): what is in it, the
// upload reports, a keyword search, reading a document or a sheet page by page or row by row, the jobs and the
// outputs. One definition, used by Researcher's agent (which places each tool in its own list) and by the parts an
// owner opens on their own (lib/parts.mjs). In the shape of lib/fideaux.mjs: TOOL (by name), TOOLS, has/run,
// STEP_NOTE. ctx for run is the loop's: { store, project, ... }.
import { jobsOf } from '../jobs.mjs'

const READ_CHARS = 200_000     // the most text one read_document returns

export const TOOL = {
  list_jobs: { name: 'list_jobs', description: 'The project\'s jobs (collections, paper searches, reading jobs): what each is, its state, how far along, and its report when it ended. A paper search\'s rows are in the table paper_finds (sql).',
    input_schema: { type: 'object', properties: {}, additionalProperties: false } },
  library_overview: { name: 'library_overview', description: 'What is in the library: the documents (id, title, kind, pages or rows, whether the text is readable), the spreadsheet tables with their columns, and the decisions on proposed sources.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false } },
  upload_report: { name: 'upload_report', description: 'The reports of the latest uploads, file by file: what was added, duplicates, files without readable text, and problem rows in spreadsheets with their row numbers.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false } },
  search_library: { name: 'search_library', description: 'Keyword search over the text of every page and spreadsheet row (stemmed, every word must match). Returns documents and pages with a snippet; read the page before quoting it.',
    input_schema: { type: 'object', properties: { query: { type: 'string', description: 'Plain words' }, limit: { type: 'integer', description: 'At most 50' } }, required: ['query'], additionalProperties: false } },
  read_document: { name: 'read_document', description: 'The text of a document, page by page (for a spreadsheet: row by row). Give pages for a long document.',
    input_schema: { type: 'object', properties: { id: { type: 'integer' }, pages: { type: 'string', description: 'e.g. "1-3,7"; all pages if left out' } }, required: ['id'], additionalProperties: false } },
  list_outputs: { name: 'list_outputs', description: 'The outputs of this project: id, kind, title, who made it.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false } },
}
export const TOOLS = Object.values(TOOL)
const NAMES = new Set(Object.keys(TOOL))
export const has = name => NAMES.has(name)

export const STEP_NOTE = {
  list_jobs: () => 'Looked at the jobs.',
  library_overview: () => 'Looked at what is in the library.',
  upload_report: () => 'Read the upload report.',
  search_library: i => `Searched the library for “${String(i.query || '').slice(0, 80)}”.`,
  read_document: i => `Read document ${i.id}${i.pages ? `, pages ${i.pages}` : ''}.`,
  list_outputs: () => 'Looked at the outputs.',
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

export async function run(name, input, ctx) {
  const { store } = ctx
  switch (name) {
    case 'list_outputs': return store.outputs().map(o => ({ id: o.id, kind: o.kind, title: o.title, made_by: o.created_by, made: o.created_at.slice(0, 10) }))
    case 'list_jobs': return jobsOf(ctx.project.id, 20).map(j => ({ job: j.n, kind: j.kind, title: j.title, status: j.status, total: j.total, done: j.done, failed: j.failed, report: j.report }))
    case 'library_overview': {
      const docs = store.documents()
      return {
        counts: store.counts(),
        documents: docs.slice(0, 300).map(d => ({ id: d.id, kind: d.kind, title: d.title, filename: d.filename, sheet: d.sheet, [d.kind !== 'table' ? 'pages' : 'rows']: d.pages, status: d.status, note: d.note })),
        more_documents: Math.max(0, docs.length - 300),
        tables: docs.filter(d => d.sheet_table).map(d => ({ doc_id: d.id, table: d.sheet_table, columns: JSON.parse(d.columns || '[]') })),
        proposals: store.allProposals().map(p => ({ id: p.id, title: p.title, status: p.status, decided_by: p.decided_by })),
      }
    }
    case 'upload_report': return store.uploads(5).map(u => ({ id: u.id, by: u.by_name, at: u.created_at, summary: u.summary, files: u.details }))
    case 'search_library': {
      const r = store.search(input.query, Math.min(50, Math.max(1, Number(input.limit) || 20)))
      return { total_pages_matching: r.total, hits: r.hits.map(h => ({ doc_id: h.doc_id, title: h.title, [h.kind !== 'table' ? 'page' : 'row']: h.page, snippet: h.snippet.replace(/[\u0001\u0002]/g, '').replace(/\s+/g, ' ') })) }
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
  }
  throw new Error(`unknown tool ${name}`)
}
