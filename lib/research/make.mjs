// An output made by Inkling 2 Mini, as a job, when the project has "analysis" (tables) or "charts and pages"
// (charts, documents, pages) set to it. The conversation's agent gives a brief; Inkling writes the query and the chart's
// spec, or the Markdown. The server still runs every query and draws every chart from its rows, and quotes are
// checked by code when the document is shown, exactly as for an output the agent made itself. A query that fails or
// a chart that cannot be drawn goes back to Inkling with the reason, up to three times.
import { ask } from './read.mjs'
import { MODEL_NAME as INKLING } from './inkling.mjs'
import { cleanSpec, evaluate, STEP_OF } from './outputs.mjs'
import { KINDS as CHART_KINDS } from './chart.mjs'
import { TABLES } from './agent.mjs'
import { recordUsage } from '../projects.mjs'
import { userById } from '../auth.mjs'

const WORD = { table: 'a table', chart: 'a chart', document: 'a document', page: 'a page' }

const SCHEMAS = {
  table: { type: 'object', required: ['query', 'note'], properties: {
    query: { type: 'string', description: 'One read-only SQLite SELECT. Name the columns plainly with AS.' },
    note: { type: 'string', description: 'One line on what the table shows' } } },
  chart: { type: 'object', required: ['chart_kind', 'query', 'x', 'y', 'x_label', 'y_label', 'note'], properties: {
    chart_kind: { type: 'string', enum: CHART_KINDS }, query: { type: 'string', description: 'One read-only SQLite SELECT' },
    x: { type: 'string', description: 'A column of the query' }, y: { type: 'array', items: { type: 'string' }, description: 'Value columns of the query' },
    series: { type: 'string', description: 'Optional: a column whose values name the series' },
    x_label: { type: 'string' }, y_label: { type: 'string' }, note: { type: 'string', description: 'One line on what the chart shows' } } },
  document: { type: 'object', required: ['markdown'], properties: { markdown: { type: 'string' } } },
}
SCHEMAS.page = SCHEMAS.document

// what Inkling needs to know about the project's data
function context(store, kind) {
  const sheets = store.db.prepare("SELECT id, title, sheet_table, columns FROM documents WHERE sheet_table IS NOT NULL").all()
  const parts = [TABLES]
  if (sheets.length) parts.push('The spreadsheets:\n' + sheets.map(s => `- ${s.sheet_table} (from "${s.title}", document ${s.id}): columns ${s.columns}`).join('\n'))
  const docs = store.db.prepare('SELECT id, kind, title, pages FROM documents ORDER BY id LIMIT 200').all()
  parts.push('The library:\n' + (docs.map(d => `- document ${d.id}: ${d.title} (${d.kind}, ${d.pages} ${d.kind === 'table' ? 'rows' : 'pages'})`).join('\n') || '(empty)'))
  if (kind === 'document' || kind === 'page') {
    const outs = store.db.prepare("SELECT id FROM outputs WHERE kind IN ('table', 'chart') ORDER BY id DESC LIMIT 30").all().map(o => store.output(o.id))
    parts.push('Tables and charts already made, to place with {{table N}} or {{chart N}} on a line of its own:\n' + (outs.map(o =>
      `- ${o.kind} ${o.id}: ${o.title}${o.result ? `; columns ${o.result.columns.join(', ')}; rows: ${JSON.stringify(o.result.rows.slice(0, 20))}` : ''}`).join('\n') || '(none)'))
  }
  return parts.join('\n\n')
}
function passages(store, brief) {
  const words = String(brief).match(/[\p{L}\p{N}]{4,}/gu) || []
  const seen = new Set(), out = []
  for (const w of words.slice(0, 12)) {
    for (const h of store.search(w, 3).hits) {
      const key = `${h.doc_id}#${h.page}`
      if (seen.has(key) || out.length >= 8) continue
      seen.add(key)
      const p = store.db.prepare('SELECT text FROM pages WHERE doc_id = ? AND page = ?').get(h.doc_id, h.page)
      if (p) out.push(`[document ${h.doc_id}, "${h.title}", page ${h.page}]\n${p.text.slice(0, 4000)}`)
    }
  }
  return out.join('\n\n')
}

export async function runMaking({ job, store, project, update, log }) {
  const spec = JSON.parse(job.spec)
  const old = spec.revise ? store.output(spec.revise) : null
  const kind = old ? old.kind : spec.kind
  const user = job.user_id ? userById(job.user_id) : null
  const record = (model, usage) => recordUsage({ userId: job.user_id, projectId: project.id, step: STEP_OF[kind], model, usage })
  const item = store.nextItem(job.id)
  const writing = kind === 'document' || kind === 'page'
  const system = `You make ${WORD[kind]} for a research project in Researcher, from a brief written by the project's assistant. ${writing
    ? 'Write Markdown: ## headings for sections, short paragraphs, lists. Place a table or chart already made on a line of its own as {{table N}} or {{chart N}}. Quote sources only from the passages given, copied exactly, in double quotes, followed by a link to the page: "the exact words" [p. 12](doc:7#12). Every number must come from the tables and charts given. No HTML.'
    : 'Write one read-only SQLite SELECT over the project\'s tables; the server runs it and every number shown comes from its rows. Use only tables and columns that exist.'} Call submit once.`
  let user_ = `Title: ${spec.title || old?.title}\nBrief: ${spec.brief}\n\n${old ? `The current version, to revise:\n${JSON.stringify(old.spec).slice(0, 20000)}\n\n` : ''}${context(store, kind)}`
  if (writing) user_ += `\n\nPassages from the library that may bear on it:\n${passages(store, spec.brief) || '(none found)'}`
  const submit = { name: 'submit', description: `The ${kind}, once, when done.`, input_schema: SCHEMAS[kind],
    check: a => { try { cleanSpec(kind, a || {}); return null } catch (e) { return e.message } } }
  const t0 = Date.now()
  let made = null, last = ''
  for (let tries = 1; tries <= 3 && !made; tries++) {
    let a
    try { a = await ask({ engine: 'inkling', project, system, user: user_ + (last ? `\n\nYour last try did not work: ${last}. Fix it.` : ''), tool: submit, record }) }
    catch (e) { last = e.message; log('make failed', e.message); continue }
    const s = cleanSpec(kind, a)
    const r = await evaluate(store, kind, s)
    if (r.error) { last = r.error; continue }
    const title = String(spec.title || old?.title).slice(0, 200)
    if (old) { store.reviseOutput(old.id, { title, spec: s, result: r.result }, user?.name || 'Researcher', job.conversation_id); made = old.id }
    else made = store.addOutput({ kind, title, spec: s, result: r.result, conversation_id: job.conversation_id, job_id: job.id, created_by: user?.name || 'Researcher' })
  }
  if (item) store.finishItem(item.id, made ? 'done' : 'failed', made ? `output ${made}` : String(last).slice(0, 300), (Date.now() - t0) / 1000)
  update()
  if (!made) return `Inkling 2 Mini could not make ${WORD[kind]} that works in three tries. The last reason: ${String(last).slice(0, 300)}.`
  return `Inkling 2 Mini ${old ? 'revised' : 'made'} ${WORD[kind]}: output ${made}, "${spec.title || old.title}". ${writing ? 'Its quotes are checked against the library when it is shown.' : 'The server ran its query; every number comes from it.'}`
}
