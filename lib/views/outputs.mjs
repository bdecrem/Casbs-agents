// What the agent made: the list at /<person>/<project>/outputs and one output at /outputs/<id>. Tables sort by a
// link in each column head (no script); charts are SVG the server drew from the rows (lib/research/chart.mjs);
// documents and pages are the agent's Markdown through the safe renderer, with outputs placed by reference.
import { html, raw } from '../html.mjs'
import { layout, csrfField, day, when, titleRow } from '../views.mjs'
import { markdown, tooWide } from '../research/markdown.mjs'
import { drawChart, shape } from '../research/chart.mjs'
import { comparisonHtml } from '../coding/view.mjs'

const KIND = { table: 'Table', chart: 'Chart', document: 'Document', page: 'Page', workbook: 'Spreadsheet' }
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

export function list({ user, csrf, flash, project, outputs }) {
  return layout({ title: `Outputs · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Outputs', 'outputs')}
${outputs.length ? html`<table class="docs outputs-list">
  <thead><tr><th scope="col">Title</th><th scope="col">Kind</th><th scope="col">Made</th></tr></thead>
  <tbody>${outputs.map(o => html`<tr>
    <td data-label="Title"><a href="${project.path}/outputs/${o.id}">${o.title}</a>${o.error ? html`<span class="sub doc-problem">The last run failed.</span>` : ''}</td>
    <td data-label="Kind">${KIND[o.kind]}</td>
    <td data-label="Made">${o.created_by}, ${day(o.created_at)}</td>
  </tr>`)}</tbody></table>` : html`<p>Nothing yet. Ask the assistant for a table, a spreadsheet, a chart, a document or a page.</p>`}` })
}

// a table of rows; sortable when given a base address (column heads are links)
function rowsTable({ columns, rows }, { sortUrl = null, sort = null, dir = 'asc', max = 500, rest = true, file = 'The CSV' } = {}) {
  let shown = rows
  const si = sort === null ? -1 : columns.indexOf(sort)
  if (si >= 0) {
    const num = v => v !== null && v !== '' && Number.isFinite(Number(v))
    shown = [...rows].sort((a, b) => {
      const x = a[si], y = b[si]
      const c = num(x) && num(y) ? Number(x) - Number(y) : String(x ?? '').localeCompare(String(y ?? ''), 'en', { numeric: true })
      return dir === 'desc' ? -c : c
    })
  }
  const numeric = columns.map((_, k) => rows.length && rows.every(r => r[k] === null || r[k] === '' || typeof r[k] === 'number'))
  return html`<div class="table-wrap output-table"><table${tooWide(columns, rows) ? html` class="stack"` : ''}>
    <thead><tr>${columns.map((c, k) => html`<th scope="col"${numeric[k] ? html` class="num"` : ''}${k === si ? html` aria-sort="${dir === 'desc' ? 'descending' : 'ascending'}"` : ''}>${sortUrl
      ? html`<a href="${sortUrl}?sort=${encodeURIComponent(c)}&dir=${k === si && dir === 'asc' ? 'desc' : 'asc'}">${c}</a>` : c}</th>`)}</tr></thead>
    <tbody>${shown.slice(0, max).map(r => html`<tr>${r.map((v, k) => html`<td data-label="${columns[k]}"${numeric[k] ? html` class="num"` : ''}>${typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 4 }) : rest ? v ?? '' : html`<div class="cell${String(v ?? '').length > 60 ? ' long' : ''}">${v ?? ''}</div>`}</td>`)}</tr>`)}</tbody>
  </table></div>
  ${rest && rows.length > max ? html`<p class="muted">Showing ${plural(max, 'row')} of ${plural(rows.length, 'row')}. ${file} has them all.</p>` : ''}`
}

function chartFigure(o, { withData = true } = {}) {
  let svg
  try { const spec = { ...o.spec, title: o.title }, data = shape(o.spec, o.result.columns, o.result.rows); svg = drawChart(spec, data) + drawChart(spec, data, { narrow: true }) }
  catch (e) { return html`<p class="notice">The chart cannot be drawn from the current rows: ${e.message}</p>` }
  return html`<figure class="output-chart">
    <div class="chart-frame">${raw(svg)}</div>
    ${o.spec.note ? html`<figcaption>${o.spec.note}</figcaption>` : ''}
    ${withData ? html`<details class="chart-data"><summary>The numbers behind the chart</summary>${rowsTable(o.result, { max: 200 })}</details>` : ''}
  </figure>`
}

// an output placed inside a document or page
function embedFor(store, base) {
  return (kind, id) => {
    const o = store.output(id)
    if (!o || o.kind !== kind) return html`<p class="notice">{{${kind} ${id}}} is not an output of this project.</p>`
    if (!o.result) return html`<p class="notice"><a href="${base}/outputs/${o.id}">${o.title}</a> has no rows: ${o.error || 'it has not run'}.</p>`
    return html`<div class="embed"><p class="embed-title"><a href="${base}/outputs/${o.id}">${o.title}</a></p>${kind === 'chart' ? chartFigure(o, { withData: false }) : rowsTable(o.result, { max: 50 })}${kind === 'table' && o.spec.note ? html`<p class="muted">${o.spec.note}</p>` : ''}</div>`
  }
}

// what an output shows: the rows, the chart, or the document; on its page, and in the pane beside a conversation
function bodyOf(o, store, base, { url = `${base}/outputs/${o.id}`, sort = null, dir = 'asc', inPane = false } = {}) {
  let body, downloads
  if (o.kind === 'table') {
    body = !o.result ? '' : o.spec.comparison ? comparisonHtml(o.result, { max: inPane ? 200 : 5000, compact: inPane }) : rowsTable(o.result, inPane ? { max: 200 } : { sortUrl: url, sort, dir })
    downloads = o.result ? [[`${url}/data.csv`, 'Download as CSV'], [`${url}/data.xlsx`, 'Download as Excel']] : []
  } else if (o.kind === 'workbook') {
    body = o.result ? workbookTabs(o, { max: inPane ? 50 : 200 }) : ''
    downloads = o.result ? [[`${url}/data.xlsx`, 'Download as Excel']] : []
  } else if (o.kind === 'chart') {
    body = o.result ? chartFigure(o) : ''
    downloads = o.result ? [[`${url}/chart.svg`, 'Download the chart (SVG)'], [`${url}/data.csv`, 'Download the numbers (CSV)']] : []
  } else {
    const ctx = { base, store, doc: true, output: true, embed: embedFor(store, base), sections: o.kind === 'page' ? [] : null }
    const blocks = markdown(o.spec.markdown, ctx)
    body = html`${o.kind === 'page' && ctx.sections.length > 1 ? html`<nav class="page-sections" aria-label="Sections"><ul>${ctx.sections.map(s => html`<li><a href="#${s.id}">${s.text}</a></li>`)}</ul></nav>` : ''}<article class="doc output-doc">${blocks}</article>`
    downloads = [[`${url}/document.md`, 'Download as Markdown']]
  }
  return { body, downloads }
}
// a spreadsheet on its page: each tab under its name with its first rows (the file has them all), then the notes tab
function workbookTabs(o, { max }) {
  const more = o.result.tabs.some(t => t.rows.length > max)
  return html`${o.result.tabs.map(t => html`<section class="block sheet-tab">
    <h2>${t.name}</h2>
    <p class="muted">${plural(t.rows.length, 'row')}${t.more ? ', the first ones only' : ''}${o.spec.tabs.find(x => x.name === t.name)?.note ? `. ${o.spec.tabs.find(x => x.name === t.name).note}` : ''}</p>
    ${t.rows.length ? rowsTable(t, { max, rest: !more, file: 'The Excel file' }) : ''}
    ${more && t.rows.length > max ? html`<p class="muted">Showing ${plural(max, 'row')} of ${plural(t.rows.length, 'row')}. The Excel file has them all.</p>` : ''}
  </section>`)}${o.spec.about ? html`<section class="block sheet-tab"><h2>${o.spec.about_name || 'About'}</h2>${o.spec.about.split('\n').map(l => html`<p>${l}</p>`)}</section>` : ''}`
}

// An output in the conversation, where it was made: the whole chart, the first rows of a table, or the opening of a
// document. Its title opens it beside the conversation (a click anywhere on it does, with the page's script). null when
// there is nothing to show.
const PREVIEW_ROWS = 5, PREVIEW_TEXT = 1800
export function preview(o, store, base, pane) {
  if (!o) return null
  let body, more = ''
  if (o.kind === 'chart') {
    if (!o.result) return null
    body = chartFigure(o, { withData: false })
  } else if (o.kind === 'workbook') {
    if (!o.result) return null
    body = html`<ul class="made-tabs">${o.result.tabs.map(t => html`<li>${t.name}<span class="muted">, ${plural(t.rows.length, 'row')}</span></li>`)}${o.spec.about ? html`<li>${o.spec.about_name || 'About'}</li>` : ''}</ul>
    <p class="made-more"><a href="${base}/outputs/${o.id}/data.xlsx" download>Download as Excel</a></p>`
  } else if (o.kind === 'table') {
    if (!o.result) return null
    const rest = o.result.rows.length - PREVIEW_ROWS
    if (o.spec.comparison) return html`<section class="made paper made-table" data-made>
    <h3><a href="${base}/outputs/${o.id}"${pane ? html` data-pane="${pane(`out:${o.id}`)}"` : ''}>${o.title}</a></h3>
    ${comparisonHtml(o.result, { max: 12, compact: true })}
  </section>`
    body = rowsTable(o.result, { max: PREVIEW_ROWS, rest: false })
    if (rest > 0) more = html`<p class="made-more">${plural(rest, 'more row')}</p>`
  } else {
    let text = ''
    for (const part of o.spec.markdown.split(/\n{2,}/)) { if (text.length > PREVIEW_TEXT) break; text += `${part}\n\n` }
    body = html`<div class="made-doc"><article class="doc output-doc">${markdown(text, { base, store, doc: true, output: true, embed: embedFor(store, base), pane })}</article></div>`
  }
  return html`<section class="made paper made-${o.kind}" data-made>
    <h3><a href="${base}/outputs/${o.id}"${pane ? html` data-pane="${pane(`out:${o.id}`)}"` : ''}>${o.title}</a></h3>
    ${body}${more}
  </section>`
}
export const outputPane = (o, store, base) => {
  const { body } = bodyOf(o, store, base, { inPane: true })
  return html`${o.kind === 'table' && o.spec.note ? html`<p>${o.spec.note}</p>` : ''}${o.error ? html`<p class="notice">The last run failed: ${o.error}</p>` : ''}${body}`
}

export function output({ user, csrf, flash, project, o, store, conv, sort, dir, uses = [] }) {
  const base = project.path
  const url = `${base}/outputs/${o.id}`
  const made = html`${KIND[o.kind]}. Asked for by ${o.created_by}, ${when(o.created_at)}${conv ? html`, in <a href="${base}/chat/${conv.id}">${conv.title || 'a conversation'}</a>` : ''}.${o.updated_at ? ` Revised by ${o.updated_by}, ${when(o.updated_at)}.` : ''}${o.spec.comparison ? ' A comparison of a coding with human codes; no model was used.' : o.spec.coding ? ' From a coding job.' : o.job_id ? (o.created_by === 'Researcher' ? ' From a reading job.' : ' Made by Inkling 2 Mini.') : ''}`
  const { body, downloads } = bodyOf(o, store, base, { url, sort, dir })
  return layout({ title: `${o.title} · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, paper: true, body: html`
<p class="crumb"><a href="${base}/outputs">Outputs</a></p>
${titleRow(o.title, 'output', '', 'page-title output-title')}
<p class="muted output-made">${made}</p>
${o.error ? html`<p class="notice" role="alert">The last run failed: ${o.error}${o.result ? ' The rows below are from the run before.' : ''}</p>` : ''}
${o.kind === 'table' && o.spec.note ? html`<p>${o.spec.note}</p>` : ''}
${body}
${downloads.length ? html`<p class="output-downloads">${downloads.map(([h, l], k) => html`${k ? ' · ' : ''}<a href="${h}" download>${l}</a>`)}</p>` : ''}
<section class="block how-made" aria-labelledby="how-h">
  <h2 id="how-h">How this was made</h2>
  ${o.kind === 'workbook' ? html`
    <p class="muted">The server ran one query per tab on the project's database${o.ran_at ? `, last on ${when(o.ran_at)}` : ''}${o.spec.recipe ? ', from a saved recipe that it makes again the same way each time' : ''}. Every number in the file comes from them.</p>
    ${o.spec.tabs.map(t => html`<h3>${t.name}</h3><pre class="query"><code>${t.query}</code></pre>`)}
    <form method="post" action="${url}/rerun">${csrfField(csrf)}<p class="actions"><button class="button secondary small" type="submit">Run it again</button> <span class="muted">after the library has changed</span></p></form>`
  : o.kind === 'table' || o.kind === 'chart' ? html`
    <p class="muted">The server ran this query on the project's database${o.ran_at ? `, last on ${when(o.ran_at)}` : ''}${o.result ? `, and got ${plural(o.result.rows.length, 'row')}${o.result.more ? ' (the first ones only)' : ''}` : ''}. Every number shown comes from it.${o.kind === 'chart' ? ` It is drawn as a ${o.spec.kind.replace('_', ' ')} chart: ${o.spec.x} along the bottom${o.spec.y.length ? `, ${o.spec.y.join(', ')} as the values` : ''}${o.spec.series ? `, one series per ${o.spec.series}` : ''}.` : ''}</p>
    <pre class="query"><code>${o.spec.query}</code></pre>
    <form method="post" action="${url}/rerun">${csrfField(csrf)}<p class="actions"><button class="button secondary small" type="submit">Run it again</button> <span class="muted">after the library has changed</span></p></form>`
  : html`<p class="muted">Written by the assistant${o.updated_at ? ' and revised' : ''}. Quotes are checked against their page; a quote that is not on it is marked.${uses.length ? ' The tables and charts in it come from these queries:' : ''}</p>
    ${uses.length ? html`<ul class="uses">${uses.map(u => html`<li><a href="${base}/outputs/${u.id}">${u.title}</a><pre class="query"><code>${u.spec.query}</code></pre></li>`)}</ul>` : ''}`}
</section>` })
}
