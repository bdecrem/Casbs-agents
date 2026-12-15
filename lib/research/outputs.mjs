// What the agent makes: tables, charts, documents and pages, kept in the project's database (outputs). A table or a
// chart is a read-only query the server runs; every number shown comes from the rows it returned, never from the
// model. A document or page is the agent's Markdown, rendered by the safe renderer, with tables and charts placed by
// reference ({{table 3}}, {{chart 4}}) and quotes checked against their page like answers in the conversation.
import { readOnlyQuery } from './query.mjs'
import { dbFile } from './store.mjs'
import { KINDS, shape } from './chart.mjs'

export const MAX_ROWS = 5000
export const EMBED = /^\s*\{\{\s*(table|chart)\s+(\d+)\s*\}\}\s*$/

export async function runQuery(store, query) {
  if (!String(query || '').trim()) return { error: 'the query is empty' }
  const r = await readOnlyQuery(dbFile(store.pid), query, { maxRows: MAX_ROWS, cellMax: 4000 })
  return r.error ? { error: r.error } : { result: { columns: r.columns, rows: r.rows, more: r.more } }
}

// the spec as the server keeps it, from what the agent sent; throws with a reason the agent can fix
// the step of the project's settings each kind of output belongs to (tables are analysis; the rest is "charts and pages")
export const STEP_OF = { table: 'analysis', chart: 'artifacts', document: 'artifacts', page: 'artifacts' }

export function cleanSpec(kind, input, old = {}) {
  const pick = k => input[k] !== undefined ? input[k] : old[k]
  const str = (v, n = 300) => v === undefined || v === null ? undefined : String(v).slice(0, n)
  if (kind === 'table') {
    const query = str(pick('query'), 20000)
    if (!query) throw new Error('a table needs a query')
    return { query, note: str(pick('note'), 1000) || '' }
  }
  if (kind === 'chart') {
    const spec = {
      kind: pick('chart_kind') ?? pick('kind'), query: str(pick('query'), 20000), x: str(pick('x')),
      y: [].concat(pick('y') ?? []).map(v => String(v).slice(0, 200)).slice(0, 6), series: str(pick('series')) || undefined,
      x_label: str(pick('x_label')) || '', y_label: str(pick('y_label')) || '', note: str(pick('note'), 1000) || '', bins: pick('bins') ? Number(pick('bins')) : undefined,
    }
    if (!KINDS.includes(spec.kind)) throw new Error(`the chart kind must be one of ${KINDS.join(', ')}`)
    if (!spec.query) throw new Error('a chart needs a query')
    if (!spec.x) throw new Error('say which column goes along the x axis (x)')
    if (spec.kind !== 'histogram' && !spec.y.length) throw new Error('say which column holds the values (y)')
    return spec
  }
  const markdown = String(pick('markdown') ?? '').slice(0, 200000)
  if (!markdown.trim()) throw new Error('the document is empty')
  return { markdown }
}

// runs a table's or chart's query and checks a chart can be drawn from the rows
export async function evaluate(store, kind, spec) {
  if (kind === 'document' || kind === 'page') {
    const missing = []
    for (const line of spec.markdown.split('\n')) {
      const m = line.match(EMBED)
      if (!m) continue
      const o = store.output(m[2])
      if (!o || o.kind !== m[1]) missing.push(`{{${m[1]} ${m[2]}}}`)
    }
    if (missing.length) return { error: `these are not ${missing.length === 1 ? 'an output' : 'outputs'} of that kind in this project: ${missing.join(', ')}` }
    return {}
  }
  const r = await runQuery(store, spec.query)
  if (r.error) return r
  if (kind === 'chart') { try { shape(spec, r.result.columns, r.result.rows) } catch (e) { return { error: e.message, result: r.result } } }
  return r
}

// what the agent gets back: enough to describe the output truthfully without typing numbers of its own
export function summaryFor(o, path) {
  const out = { id: o.id, kind: o.kind, title: o.title, address: `${path}/outputs/${o.id}`, embed: o.kind === 'table' || o.kind === 'chart' ? `{{${o.kind} ${o.id}}}` : undefined }
  if (o.result) {
    out.columns = o.result.columns
    out.rows = o.result.rows.length
    out.first_rows = o.result.rows.slice(0, 30)
    if (o.result.more) out.note = `only the first ${MAX_ROWS} rows are kept`
  }
  return out
}

export function csv(columns, rows) {
  const cell = v => {
    let t = String(v ?? '')
    if (/^[=+\-@]/.test(t) && !/^-?\d/.test(t)) t = `'${t}`                // not a formula when opened in a spreadsheet
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }
  return [columns, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
