// Pages only the site's owners see: people and their monthly Claude allowance, the Claude model per project, and
// jobs waiting for approval. Everyone else gets 404 for these addresses.
import { html } from '../html.mjs'
import { layout, csrfField, day, when, tokens, meter } from '../views.mjs'
import { MODELS, EFFORTS, EFFORT_LABELS } from '../projects.mjs'
import { markdown } from '../research/markdown.mjs'

const tabs = current => html`<nav class="tabs" aria-label="Site admin">
  <a href="/owners"${current === 'people' ? html` aria-current="page"` : ''}>People</a>
  <a href="/owners/projects"${current === 'projects' ? html` aria-current="page"` : ''}>Projects</a>
  <a href="/owners/approvals"${current === 'approvals' ? html` aria-current="page"` : ''}>Approvals</a>
  <a href="/owners/docs"${current === 'docs' ? html` aria-current="page"` : ''}>Docs</a>
</nav>`

export function people({ user, csrf, flash, people, month, errors = {} }) {
  return layout({ title: 'People · Site admin', user, csrf, flash, nav: 'owner', wide: true, body: html`
<h1 class="page-title">Site admin</h1>
${tabs('people')}
<p class="muted">Claude use in ${month}, in tokens. A person's assistant stops answering when they reach their allowance.</p>
<table class="people">
  <thead><tr><th scope="col">Person</th><th scope="col">Used</th><th scope="col">Monthly allowance</th></tr></thead>
  <tbody>${people.map(p => html`<tr>
    <td data-label="Person">${p.name}<span class="sub">${p.email}</span></td>
    <td data-label="Used">${tokens(p.used)}${meter(p.used, p.claude_limit)}</td>
    <td data-label="Allowance"><form method="post" action="/owners/limit" class="limit-form">
      ${csrfField(csrf)}<input type="hidden" name="user" value="${p.id}">
      <label class="visually-hidden" for="limit-${p.id}">Monthly allowance for ${p.name}, in millions of tokens</label>
      <input id="limit-${p.id}" name="millions" type="text" inputmode="decimal" value="${p.claude_limit / 1e6}"${errors[p.id] ? html` aria-invalid="true"` : ''}> <span>million</span>
      <button class="button secondary small" type="submit">Set</button>
      ${errors[p.id] ? html`<span class="field-error">${errors[p.id]}</span>` : ''}
    </form></td>
  </tr>`)}</tbody>
</table>` })
}

export function projects({ user, csrf, flash, projects, month }) {
  return layout({ title: 'Projects · Site admin', user, csrf, flash, nav: 'owner', wide: true, body: html`
<h1 class="page-title">Site admin</h1>
${tabs('projects')}
<p class="muted">Every project, with the Claude model and effort it runs on and its use in ${month}. Members see these in their project's settings.</p>
${projects.length ? html`<table class="people">
  <thead><tr><th scope="col">Project</th><th scope="col">Used</th><th scope="col">Claude</th></tr></thead>
  <tbody>${projects.map(p => html`<tr>
    <td data-label="Project">${p.name}<span class="sub">${p.owner_name}, started ${day(p.created_at)}</span></td>
    <td data-label="Used">${tokens(p.used)}</td>
    <td data-label="Claude"><form method="post" action="/owners/projects/${p.public_id}/claude" class="limit-form">
      ${csrfField(csrf)}
      <label class="visually-hidden" for="m-${p.public_id}">Model</label>
      <select id="m-${p.public_id}" name="model">${Object.entries(MODELS).map(([k, v]) => html`<option value="${k}"${p.claude_model === k ? html` selected` : ''}>${v}</option>`)}</select>
      <label class="visually-hidden" for="e-${p.public_id}">Effort</label>
      <select id="e-${p.public_id}" name="effort">${EFFORTS.map(k => html`<option value="${k}"${p.claude_effort === k ? html` selected` : ''}>${EFFORT_LABELS[k]}</option>`)}</select>
      <button class="button secondary small" type="submit">Set</button>
      ${p.set_by_name ? html`<span class="sub">Changed by ${p.set_by_name}, ${day(p.claude_set_at)}</span>` : ''}
    </form></td>
  </tr>`)}</tbody>
</table>` : html`<p>No projects yet.</p>`}` })
}

export function approvals({ user, csrf, flash, waiting, decided, size }) {
  return layout({ title: 'Approvals · Site admin', user, csrf, flash, nav: 'owner', wide: true, body: html`
<h1 class="page-title">Site admin</h1>
${tabs('approvals')}
<p class="muted">A job estimated at more than ${tokens(size)} tokens of Claude waits here until an owner approves it.</p>
<section class="block first" aria-labelledby="wait-h">
  <h2 id="wait-h">Waiting</h2>
  ${waiting.length ? html`<ul class="rows">${waiting.map(j => html`<li class="row">
    <span><strong>${j.title}</strong><span class="sub">${j.project_name || 'A deleted project'}, asked by ${j.user_name || 'someone'} ${when(j.created_at)}. About ${tokens(j.estimate_tokens)} tokens.</span></span>
    <span class="proposal-actions">
      <form method="post" action="/owners/approvals/${j.id}/approve" class="inline">${csrfField(csrf)}<button class="button small" type="submit">Approve</button></form>
      <form method="post" action="/owners/approvals/${j.id}/decline" class="inline">${csrfField(csrf)}<button class="button secondary small" type="submit">Decline</button></form>
    </span>
  </li>`)}</ul>` : html`<p>Nothing is waiting.</p>`}
</section>
${decided.length ? html`<section class="block" aria-labelledby="done-h">
  <h2 id="done-h">Decided</h2>
  <ul class="rows compact">${decided.map(j => html`<li class="row"><span>${j.title}<span class="sub">${j.project_name || 'A deleted project'}. ${j.status === 'declined' ? 'Declined' : 'Approved'} by ${j.decided_by_name || 'an owner'}, ${when(j.decided_at || j.created_at)}.</span></span></li>`)}</ul>
</section>` : ''}` })
}

// ---- Docs: links to the plan's documents, newest first; each readable here
const longDay = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export function docs({ user, csrf, flash, docs }) {
  return layout({ title: 'Docs · Site admin', user, csrf, flash, nav: 'owner', wide: true, body: html`
<h1 class="page-title">Site admin</h1>
${tabs('docs')}
<h2 class="visually-hidden">Docs</h2>
<ul class="rows docs-list">${docs.map(d => html`<li class="row">
  <a class="row-title" href="/owners/docs/${d.name}">${d.title}</a>
  <span class="muted">${longDay(d.date)} · ${d.by}</span>
</li>`)}</ul>` })
}

export function doc({ user, csrf, flash, doc, parts }) {
  return layout({ title: `${doc.title} · Docs`, user, csrf, flash, nav: 'owner', wide: true, body: html`
<p class="crumb"><a href="/owners/docs">Docs</a></p>
<h1 class="page-title">${doc.title}</h1>
<p class="muted">${doc.live ? `Last changed ${longDay(doc.date)}` : longDay(doc.date)}. ${doc.by}.</p>
${parts.length > 1 ? html`<nav class="doc-parts" aria-label="Files">${parts.map(p => html`<a href="#${p.id}">${p.label}</a>`)}</nav>` : ''}
${parts.map(p => html`<article class="doc" id="${p.id}">${parts.length > 1 ? html`<h2 class="doc-file">${p.label}</h2>` : ''}${markdown(p.text, { doc: true })}</article>`)}` })
}
