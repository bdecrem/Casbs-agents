// A Builder project's computer, as its members see it (docs/BUILDER.md, component 2's Files and Runs): every command
// run in it, and the files in its folder. Nothing from the computer is ever served as a page: a file is shown as
// escaped text or downloaded as an attachment (lib/builder/routes.mjs).
import { html } from '../html.mjs'
import { layout, when, titleRow, csrfField } from '../views.mjs'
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

// ---- the versions of its code
const changedFiles = v => v.files.length ? `${plural(v.files.length, 'file')}: ${v.files.slice(0, 12).map(f => `${f.path} (${CHANGE[f.change]})`).join(', ')}${v.files.length > 12 ? ` and ${v.files.length - 12} more` : ''}` : 'No files'
export function versions({ user, csrf, flash, project, versions, total }) {
  const base = project.path, last = versions.at(-1)
  return layout({ title: `Versions · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Versions', 'versions')}
${versions.length ? html`<ol class="runs versions">${versions.map(v => html`<li id="v-${v.n}">
  <h2 class="run-head"><a href="${base}/versions/${v.n}">Version ${v.n}</a>${v.n === total ? html` <span class="muted">the code as it is now</span>` : ''}</h2>
  <p>${v.what}</p>
  <p class="muted">${v.by}, ${when(v.at)}${v.run ? html` · <a href="${base}/runs#r-${v.run}">Run ${v.run}</a>` : ''}</p>
  <p class="run-files">${changedFiles(v)}</p>
</li>`)}</ol>
${last.n > 1 ? html`<p><a href="${base}/versions?before=${last.n}">Earlier versions</a></p>` : ''}
<p class="versions-all"><a href="${base}/versions/all" download>Download every version as a git file</a></p>` : html`<p>There is no code yet. Every change the assistant makes to the code is kept here as a version, and you can go back to any of them.</p>`}` })
}
// git's diff, one file at a time, in the order of v.files, without its header lines
const changesOf = v => v.diff.split(/^(?=diff --git )/m).filter(Boolean).map((d, i) => {
  const at = d.search(/^@@ /m)
  return { path: v.files[i]?.path || '', change: /^Binary files/m.test(d) && at < 0 ? `${CHANGE[v.files[i]?.change] || 'changed'}, not text` : CHANGE[v.files[i]?.change] || 'changed', lines: at < 0 ? '' : d.slice(at) }
})
export function version({ user, csrf, flash, project, v, newest }) {
  const base = project.path
  return layout({ title: `Version ${v.n} · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow(`Version ${v.n}`, 'versions', '', 'page-title output-title')}
<p class="muted output-made">${v.by}, ${when(v.at)}${v.run ? html` · <a href="${base}/runs#r-${v.run}">Run ${v.run}</a>` : ''} · <a href="${base}/versions">All versions</a></p>
<p>${v.what}</p>
<p class="run-files">${changedFiles(v)}</p>
${newest ? '' : html`<form method="post" action="${base}/versions/${v.n}/restore" data-confirm="Put the project's code back to version ${v.n}? The code as it is now stays a version.">${csrfField(csrf)}<p class="actions"><button class="button secondary" type="submit">Go back to this version</button></p></form>`}
<p class="output-downloads"><a href="${base}/versions/${v.n}/download" download>Download the code of this version</a></p>
${v.diff ? html`<h2>What changed</h2>
${changesOf(v).map(c => html`<h3 class="change-file">${c.path} <span class="muted">${c.change}</span></h3>${c.lines ? html`<pre class="query"><code>${c.lines}</code></pre>` : ''}`)}${v.cut ? html`<p class="muted">The change is longer than fits here. Download the version for all of it.</p>` : ''}` : ''}` })
}

// ---- its downloads
export function downloads({ user, csrf, flash, project, list, addressOf, origin }) {
  const base = project.path, owner = project.is_owner_of_project
  const act = (d, what, label, fields = '', confirm = '') => html`<form class="inline" method="post" action="${base}/downloads/${d.slug}/${what}"${confirm ? html` data-confirm="${confirm}"` : ''}>${csrfField(csrf)}${fields}<button class="link-button${what === 'remove' ? ' danger' : ''}" type="submit">${label}</button></form>`
  return layout({ title: `Downloads · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Downloads', 'downloads')}
${list.length ? html`<ol class="runs versions">${list.map(d => {
    const r = d.releases[0], open = d.releases.find(x => x.open)
    return html`<li id="d-${d.slug}">
  <h2 class="run-head">${d.name} <span class="muted">version ${r.version}</span></h2>
  <p><a href="${addressOf(d)}" download>${r.file}</a> · ${size(r.size)}</p>
  <p class="muted">Made from ${d.path} by ${r.made_by}, ${when(r.made_at)}${r.code_version ? html` · <a href="${base}/versions/${r.code_version}">code version ${r.code_version}</a>` : ''}</p>
  <p>${open ? html`Anyone can download version ${open.version} at <span class="address">${origin}${addressOf(d)}</span>, opened by ${open.opened_by}.${open.id === r.id ? '' : ` The project's members get version ${r.version}.`}` : r.private ? "Only the project's members can download it: it holds a private file, such as a key." : "Only the project's members can download it."}</p>
  ${owner ? html`<div class="download-acts">${!r.open && !r.private ? act(d, 'open', `Let anyone download version ${r.version}`, html`<input type="hidden" name="version" value="${r.version}">`, `Let anyone with the address download ${d.name} ${r.version}?`) : ''}${open ? act(d, 'close', 'Members only') : ''}${act(d, 'remove', 'Remove', '', `Remove ${d.name} and all its versions from the downloads? The code it was made from stays.`)}</div>` : ''}
</li>`
  })}</ol>` : html`<p>There is nothing to download yet. When the project has made something to install or keep, such as a browser extension or a data file, ask the assistant to make it a download.</p>`}` })
}
