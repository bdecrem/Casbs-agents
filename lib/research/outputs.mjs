// What the agent makes: tables, charts, documents and pages, kept in the project's database (outputs). A table or a
// chart is a read-only query the server runs; every number shown comes from the rows it returned, never from the
// model. A document or page is the agent's Markdown, rendered by the safe renderer, with tables and charts placed by
// reference ({{table 3}}, {{chart 4}}) and quotes checked against their page like answers in the conversation.
import { readOnlyQuery } from './query.mjs'
import { dbFile } from './store.mjs'
import { KINDS, shape } from './chart.mjs'
import { writeXlsx, tabNames, CELL_MAX } from './xlsx.mjs'

export const MAX_ROWS = 5000
export const EMBED = /^\s*\{\{\s*(table|chart)\s+(\d+)\s*\}\}\s*$/

export async function runQuery(store, query, { cellMax = 4000 } = {}) {
  if (!String(query || '').trim()) return { error: 'the query is empty' }
  const r = await readOnlyQuery(dbFile(store.pid), query, { maxRows: MAX_ROWS, cellMax })
  return r.error ? { error: r.error } : { result: { columns: r.columns, rows: r.rows, more: r.more } }
}

// the spec as the server keeps it, from what the agent sent; throws with a reason the agent can fix
// the step of the project's settings each kind of output belongs to (tables are analysis; the rest is "charts and pages")
export const STEP_OF = { table: 'analysis', chart: 'artifacts', document: 'artifacts', page: 'artifacts', workbook: 'analysis' }
export const MAX_TABS = 20

export function cleanSpec(kind, input, old = {}) {
  const pick = k => input[k] !== undefined ? input[k] : old[k]
  const str = (v, n = 300) => v === undefined || v === null ? undefined : String(v).slice(0, n)
  if (kind === 'table') {
    const query = str(pick('query'), 20000)
    if (!query) throw new Error('a table needs a query')
    return { query, note: str(pick('note'), 1000) || '' }
  }
  if (kind === 'workbook') return workbookSpec(input, old)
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
  if (kind === 'workbook') return evaluateWorkbook(store, spec)
  const r = await runQuery(store, spec.query)
  if (r.error) return r
  if (kind === 'chart') { try { shape(spec, r.result.columns, r.result.rows) } catch (e) { return { error: e.message, result: r.result } } }
  return r
}

// what the agent gets back: enough to describe the output truthfully without typing numbers of its own
export function summaryFor(o, path) {
  const out = { id: o.id, kind: o.kind, title: o.title, address: `${path}/outputs/${o.id}`, embed: o.kind === 'table' || o.kind === 'chart' ? `{{${o.kind} ${o.id}}}` : undefined }
  if (o.kind === 'workbook') {
    out.download = `${path}/outputs/${o.id}/data.xlsx`
    if (o.result) out.tabs = o.result.tabs.map(t => ({ name: t.name, columns: t.columns, rows: t.rows.length, first_rows: t.rows.slice(0, 5), ...(t.more ? { note: `only the first ${MAX_ROWS} rows are kept` } : {}) }))
    if (o.spec.about) out.about_tab = o.spec.about_name
    return out
  }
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

// ---- spreadsheets (kind 'workbook'): one Excel file with several named tabs, each a read-only query the server runs
// (every number in it comes from those rows), and an optional notes tab. spec: { tabs: [{ name, query, note,
// link_from: { column: column holding its address }, freeze_columns }], about, about_name, recipe }. A spreadsheet
// made from a recipe (lib/research/recipes.mjs) keeps the recipe's name, and is made from it again when it is run again.
function workbookSpec(input, old = {}) {
  const tabsIn = input.tabs !== undefined ? input.tabs : old.tabs
  if (!Array.isArray(tabsIn) || !tabsIn.length) throw new Error('a spreadsheet needs at least one tab, each with a name and a query')
  if (tabsIn.length > MAX_TABS) throw new Error(`a spreadsheet holds at most ${MAX_TABS} tabs`)
  const aboutIn = input.about !== undefined ? input.about : old.about
  const about = Array.isArray(aboutIn) ? aboutIn.map(l => String(l)).join('\n') : String(aboutIn ?? '')
  const lines = about.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 200).map(l => l.slice(0, 4000))
  const aboutName = String((input.about_name !== undefined ? input.about_name : old.about_name) || 'About')
  const names = tabNames([...tabsIn.map(t => t?.name), ...(lines.length ? [aboutName] : [])])
  const tabs = tabsIn.map((t, i) => {
    if (!t || typeof t !== 'object') throw new Error(`tab ${i + 1} must be an object with a name and a query`)
    const query = String(t.query ?? '').slice(0, 40000)
    if (!query.trim()) throw new Error(`the tab "${names[i]}" needs a query`)
    const link = t.link_from && typeof t.link_from === 'object' ? Object.fromEntries(Object.entries(t.link_from).slice(0, 20).map(([a, b]) => [String(a).slice(0, 200), String(b).slice(0, 200)])) : undefined
    const freeze = Math.max(0, Math.min(5, Math.floor(Number(t.freeze_columns) || 0)))
    return { name: names[i], query, ...(t.note ? { note: String(t.note).slice(0, 1000) } : {}), ...(link && Object.keys(link).length ? { link_from: link } : {}), ...(freeze ? { freeze_columns: freeze } : {}) }
  })
  return { tabs, ...(lines.length ? { about: lines.join('\n'), about_name: names[names.length - 1] } : {}), ...(input.recipe || (old.recipe && input.tabs === undefined) ? { recipe: String(input.recipe || old.recipe) } : {}) }
}
async function evaluateWorkbook(store, spec) {
  const tabs = []
  for (const t of spec.tabs) {
    const r = await runQuery(store, t.query, { cellMax: CELL_MAX })
    if (r.error) return { error: `the tab "${t.name}": ${r.error}` }
    for (const [col, from] of Object.entries(t.link_from || {})) {
      if (!r.result.columns.includes(col) || !r.result.columns.includes(from)) return { error: `the tab "${t.name}" links ${col} to the addresses in ${from}, and the query has no column ${!r.result.columns.includes(col) ? col : from}` }
    }
    tabs.push({ name: t.name, ...r.result })
  }
  return { result: { tabs } }
}
// the .xlsx file of a spreadsheet, or of a table (one tab named after it)
export function xlsxOf(o) {
  if (o.kind === 'table') return writeXlsx([{ name: o.title, columns: o.result.columns, rows: o.result.rows }], { title: o.title })
  const tabs = o.result.tabs.map((t, i) => {
    const spec = o.spec.tabs[i] || {}
    const linkFrom = Object.fromEntries(Object.entries(spec.link_from || {}).map(([a, b]) => [t.columns.indexOf(a), t.columns.indexOf(b)]).filter(([a, b]) => a >= 0 && b >= 0))
    return { name: t.name, columns: t.columns, rows: t.rows, linkFrom, freezeColumns: spec.freeze_columns || 0 }
  })
  if (o.spec.about) tabs.push({ name: o.spec.about_name || 'About', lines: o.spec.about.split('\n') })
  return writeXlsx(tabs, { title: o.title })
}
