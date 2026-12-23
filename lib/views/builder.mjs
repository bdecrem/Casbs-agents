// A Builder project's computer, as its members see it (docs/BUILDER.md, component 2's Files and Runs): every command
// run in it, and the files in its folder. Nothing from the computer is ever served as a page: a file is shown as
// escaped text or downloaded as an attachment (lib/builder/routes.mjs).
import { html } from '../html.mjs'
import { layout, when, titleRow } from '../views.mjs'
import { madeWords } from '../builder/runs.mjs'

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
export function size(n) {
  if (n < 1024) return plural(n, 'byte')
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`
  return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`
}
const secs = s => s == null ? '' : s < 60 ? `${s < 10 ? s.toFixed(1) : Math.round(s)} seconds` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`
const CHANGE = { added: 'added', changed: 'changed', removed: 'removed' }
const fileHref = (base, p) => `${base}/files/view?path=${encodeURIComponent(p)}`

function outcome(r) {
  if (r.timed_out) return 'stopped at the time limit'
  if (r.exit_code === 0) return 'finished'
  return `failed (exit code ${r.exit_code})`
}

export function runs({ user, csrf, flash, project, runs, problem = '' }) {
  const base = project.path
  return layout({ title: `Runs · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Runs', 'runs')}
${problem ? html`<p class="notice">${problem}</p>` : ''}
${runs.length ? html`<ol class="runs">${runs.map(r => html`<li id="r-${r.id}">
  <h2 class="run-head">Run ${r.id} <span class="muted">${outcome(r)}</span></h2>
  <p class="muted">${r.by_name ? `For ${r.by_name}, ` : ''}${when(r.started_at)} · ${secs(r.seconds)}</p>
  <pre class="query"><code>${r.command}</code></pre>
  ${r.scripts.map(s => html`<details class="chart-data"><summary>${s.path}, as it was run</summary><pre class="query"><code>${s.text}</code></pre></details>`)}
  <details class="chart-data"${r.exit_code !== 0 || r.timed_out ? html` open` : ''}><summary>What it printed</summary><pre class="query"><code>${r.output || '(nothing)'}</code></pre></details>
  ${r.changed.length ? html`<p class="run-files">${plural(r.changed.length, 'file')} changed: ${r.changed.slice(0, 40).map((c, k) => html`${k ? ', ' : ''}${c.change === 'removed' ? c.path : html`<a href="${fileHref(base, c.path)}">${c.path}</a>`} (${CHANGE[c.change]})`)}${r.changed.length > 40 ? ` and ${r.changed.length - 40} more` : ''}</p>` : html`<p class="run-files muted">No files changed.</p>`}
</li>`)}</ol>` : html`<p>Nothing has run yet. Ask the assistant to load your data or build a table, and every command it runs shows here, with its script, how long it took, what it printed and the files it changed.</p>`}` })
}

export function files({ user, csrf, flash, project, files, made, problem = '' }) {
  const base = project.path
  const madeCell = f => {
    const m = made.get(f.path)
    return m?.made_by === 'run' ? html`<a href="${base}/runs#r-${m.run_id}">Run ${m.run_id}</a>` : madeWords(m)
  }
  return layout({ title: `Files · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Files', 'files')}
${problem ? html`<p class="notice">${problem}</p>` : files.length ? html`<table class="docs outputs-list box-files">
  <thead><tr><th scope="col">File</th><th scope="col">Size</th><th scope="col">Changed</th><th scope="col">Made by</th></tr></thead>
  <tbody>${files.map(f => html`<tr>
    <td data-label="File"><a href="${fileHref(base, f.path)}">${f.path}</a></td>
    <td data-label="Size">${size(f.size)}</td>
    <td data-label="Changed">${when(f.mtime)}</td>
    <td data-label="Made by">${madeCell(f)}</td>
  </tr>`)}</tbody></table>` : html`<p>The project's folder is empty. Files the assistant writes, copies from the library or makes by running code show here, newest first.</p>`}` })
}

export function file({ user, csrf, flash, project, path, size: total, text, made, problem = '' }) {
  const base = project.path
  const m = made
  return layout({ title: `${path} · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow(path, 'files', '', 'page-title output-title')}
<p class="muted output-made">${size(total)} · ${m?.made_by === 'run' ? html`made by <a href="${base}/runs#r-${m.run_id}">Run ${m.run_id}</a>` : madeWords(m)} · <a href="${base}/files">All files</a></p>
${problem ? html`<p class="notice">${problem}</p>` : text === null ? html`<p>This is not a text file.</p>` : html`<pre class="query"><code>${text}</code></pre>
${text.length && total > Buffer.byteLength(text) ? html`<p class="muted">Showing the first ${size(Buffer.byteLength(text))}. Download it for the rest.</p>` : ''}`}
${problem ? '' : html`<p class="output-downloads"><a href="${base}/files/download?path=${encodeURIComponent(path)}" download>Download</a></p>`}` })
}
