// Researcher's pages. The look is in public/site.css; this file only says what is on each page.
import { html } from '../html.mjs'
import { layout, csrfField, field, formError, day, when, tokens } from '../views.mjs'
import { markdown } from '../research/markdown.mjs'
import { OUTCOME } from '../research/papers.mjs'
import { outputPane } from './outputs.mjs'
import { STEPS, ENGINES, MODELS, EFFORT_LABELS, EFFORTS } from '../projects.mjs'
import { UPLOAD_MB, FORM_UPLOAD_KB, ORIGIN as origin } from '../config.mjs'

const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`

// ---- a person's page, /<handle>: their projects (as far as the viewer is in them); on your own, also a new project
// and your teams. It is the page you land on after signing in.
export function person({ user, csrf, flash, owner, projects, teams = [], values = {}, error = '' }) {
  const self = owner.id === user.id
  return layout({ title: owner.name, user, csrf, flash, nav: self ? 'home' : '', wide: true, body: html`
<h1 class="page-title">${owner.name}</h1>
<div class="two-col">
  <section aria-labelledby="yours-h">
    <h2 id="yours-h">${self ? 'Your projects' : `Projects you share with ${owner.name}`}</h2>
    ${projects.length ? html`<ul class="rows">${projects.map(p => html`<li class="row">
      <a class="row-title" href="${p.path}">${p.name}</a>
      <span class="muted">${p.role === 'owner' ? 'Yours' : `${p.owner_name}'s`} · ${plural(p.members, 'member')} · started ${day(p.created_at)}</span>
    </li>`)}</ul>` : html`<p>${self ? 'You have no projects yet. In a project, Researcher’s assistant works with you over your own sources.' : 'None.'}</p>`}
  </section>
  ${self ? html`<div>
  <section aria-labelledby="new-h" id="new">
    <h2 id="new-h">New project</h2>
    <p>You describe your research to the assistant; it writes the question with you, proposes sources, and works from the files you add.</p>
    <form method="post" action="/${owner.handle}" novalidate>
      ${csrfField(csrf)}
      ${field({ name: 'name', label: 'Project name', value: values.name, error, required: true, hint: 'A working title. You can change it later.' })}
      <p class="actions"><button class="button" type="submit">Start project</button></p>
    </form>
  </section>
  <section aria-labelledby="teams-h" class="side-block">
    <h2 id="teams-h">Teams</h2>
    ${teams.length ? html`<ul class="plain">${teams.map(t => html`<li><a href="/teams/${t.public_id}">${t.name}</a></li>`)}</ul>` : html`<p>You are not in a team yet. A team lets you add people to your projects.</p>`}
    <p><a href="/teams#new">Create a team</a></p>
  </section>
  </div>` : ''}
</div>` })
}

// what an upload may hold: the plain form sends one request, which the tunnel caps; the page's script sends parts
const uploadLimit = () => html`<span class="no-js">up to ${FORM_UPLOAD_KB} KB at once (larger files need JavaScript on)</span><span class="js-only" hidden>up to ${UPLOAD_MB} MB in all</span>`

// the answer being written: what has come so far; the page's script asks for more about once a second
function liveAnswer(a, url) {
  const paras = []
  const steps = []
  let err = null
  for (const p of a.parts) {
    if (p.t === 'step') steps.push(p.d)
    else if (p.t === 'error') err = p.d
    else paras.push(...p.d.split(/\n{2,}/).filter(t => t.trim()))
  }
  return html`<div class="live-answer" id="live" data-live="${url}">
    <ul class="msg-steps">${steps.map(t => html`<li>${t}</li>`)}</ul>
    <div class="msg msg-agent"><div class="answer live">${paras.map(t => html`<p>${t}</p>`)}</div>
    ${err ? html`<p class="msg-error">${err}</p>` : ''}
    <p class="muted live-wait">The assistant is answering ${a.by}. Reload the page in a moment to see the rest.</p></div>
  </div>`
}

// steps that stay on Claude, and why (Bart: grey them out "so i can revisit later")
const FIXED = {
  conversation: 'Stays on Claude: the conversation is the Opus loop that runs the project.',
  sources: 'Stays on Claude: finding sources uses Claude’s own web search.',
}

// a step line under an answer; an output the agent made links to it
// in the conversation, an output also opens in the pane beside it (data-pane, for the page's script)
const stepHtml = (s, ctx) => {
  if (typeof s === 'string') return html`<li>${s}</li>`
  const out = ctx?.pane && /\/outputs\/(\d+)$/.exec(s.href)
  return html`<li>${s.text} <a href="${s.href}"${out ? html` data-pane="${ctx.pane(`out:${out[1]}`)}"` : ''}>${s.title}</a></li>`
}

// what "Talk about this" puts in the message box (?say=question or ?say=plan)
export const SAY = { question: 'I want to talk about the question', plan: 'I want to talk about the plan' }

// ---- the project page: the conversation, with the question, the plan and the library beside it
function turnHtml(m, ctx, proposalsByMessage, csrf, base) {
  if (m.kind === 'said' && m.author === 'Researcher') return html`<p class="msg-event">${m.shown}</p>`
  if (m.kind === 'said') return html`<div class="msg msg-person" id="m-${m.id}"><p class="msg-who">${m.author}</p><div class="msg-body">${m.shown.split(/\n{2,}/).map(p => html`<p>${p.split('\n').map((l, i) => i ? [html`<br>`, l] : l)}</p>`)}</div></div>`
  if (m.kind === 'results') return html`<ul class="msg-steps">${JSON.parse(m.steps || '[]').map(x => stepHtml(x, ctx))}</ul>`
  if (m.kind === 'error') {
    const partial = m.content ? JSON.parse(m.content).map(b => b.text).join('\n\n') : ''
    return html`<div class="msg msg-agent">${partial ? html`<div class="answer">${markdown(partial, ctx)}</div>` : ''}<p class="msg-error" role="alert">${m.shown}</p></div>`
  }
  const text = JSON.parse(m.content || '[]').filter(b => b.type === 'text').map(b => b.text).join('\n\n').trim()
  const props = proposalsByMessage.get(m.id) || []
  const steps = JSON.parse(m.steps || '[]')
  if (!text && !props.length) return steps.length ? html`<ul class="msg-steps">${steps.map(x => stepHtml(x, ctx))}</ul>` : ''
  return html`${steps.length ? html`<ul class="msg-steps">${steps.map(x => stepHtml(x, ctx))}</ul>` : ''}<div class="msg msg-agent">
    ${text ? html`<div class="answer">${markdown(text, ctx)}</div>` : ''}
    ${props.length ? html`<ul class="proposals">${props.map(p => proposalHtml(p, csrf, base))}</ul>` : ''}
  </div>`
}
function linksHtml(p) {
  const links = JSON.parse(p.links || '[]')
  if (!links.length) return ''
  return html`<ul class="proposal-links">${links.slice(0, 3).map(l => html`<li><a href="${l}" rel="noopener noreferrer" target="_blank">${shortUrl(l)}</a></li>`)}${links.length > 3 ? html`<li class="muted">and ${links.length - 3} more</li>` : ''}</ul>`
}
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return 'the web' } }
const shortUrl = u => { try { const x = new URL(u); const s = x.hostname.replace(/^www\./, '') + x.pathname; return s.length > 70 ? `${s.slice(0, 67)}…` : s } catch { return u } }
// what a proposed paper search will look for, so the person approves knowing it
function paperSpecHtml(s) {
  const h = s.headers || {}
  const cols = [`the title from “${h.title}”`, h.authors && `the first author from “${h.authors}”`, h.year && `the year from “${h.year}”`, h.doi && `the DOI from “${h.doi}” where the row has one`].filter(Boolean)
  const places = `OpenAlex, ${s.unpaywall ? 'Unpaywall, ' : ''}Semantic Scholar, Europe PMC and the publisher's page`
  const which = s.retry_of ? ` (the rows paper search ${s.retry_of} could not get)` : s.rows ? ` (rows ${s.rows[0]} to ${s.rows[1]})` : ''
  const after = [s.keys?.includes('elsevier') && "Elsevier papers are fetched with the project's Elsevier key.", s.keys?.includes('wiley') && "Wiley papers are fetched with the project's Wiley key.",
    s.browser ? "Papers without a free copy are then fetched through the institution's access: a browser on the university network opens each paper's page on the publisher's site and downloads its PDF, one paper at a time per publisher, at least 30 seconds apart. It stops on any site that shows a check for robots and never signs in anywhere."
      : 'Only free copies will be fetched; papers behind a paywall are listed, not fetched.'].filter(Boolean)
  return html`<p>For each of the ${plural(s.count, 'row')}${which}, it takes ${cols.join(', ')}. Without a DOI it looks the title up in Crossref and OpenAlex. It looks for a free copy of the paper in ${places}, and keeps a file only if the paper's title is on its first pages. ${after.join(' ')}</p>
  ${s.no_title ? html`<p class="muted">${plural(s.no_title, 'row has', 'rows have')} no title and will be skipped.</p>` : ''}`
}
// the agent asks for a key: which service, what it would get, how to get one, and a field for it
function keyAskHtml(p, csrf, base) {
  const s = JSON.parse(p.spec)
  return html`<li class="proposal" id="source-${p.id}">
    <p class="proposal-title">${p.title}</p>
    ${p.why ? html`<p>${p.why}</p>` : ''}
    ${s.unlocks ? html`<p>${s.unlocks}</p>` : ''}
    ${s.use ? html`<p class="muted">${s.use}</p>` : html`<p class="muted">The app keeps the key, but does not use it yet.</p>`}
    <ol class="key-steps">${s.steps.map(x => html`<li>${x}</li>`)}</ol>
    ${s.link ? html`<p class="muted"><a href="${s.link}" rel="noopener noreferrer" target="_blank">${s.name}'s page on it</a></p>` : ''}
    ${p.status === 'proposed' ? html`<form method="post" action="${base}/keys/${p.id}" class="key-form">
      ${csrfField(csrf)}
      <div class="field"><label for="key-${p.id}">${s.name} key</label><input id="key-${p.id}" name="key" type="password" autocomplete="off" spellcheck="false" required></div>
      <p class="muted">Kept on the server for this project only. Nobody sees it again, the assistant included; the project's settings show its last four characters.</p>
      <div class="proposal-actions"><button class="button small" type="submit">Save the key</button></div>
    </form>
    <form method="post" action="${base}/sources/${p.id}/decline" class="inline">${csrfField(csrf)}<button class="link-button" type="submit">Not now</button></form>`
    : html`<p class="proposal-decided">${p.status === 'approved' ? `Key added by ${p.decided_by}` : `Not now, said ${p.decided_by}`}, ${day(p.decided_at)}</p>`}
  </li>`
}
function proposalHtml(p, csrf, base) {
  if (p.kind === 'key') return keyAskHtml(p, csrf, base)
  return html`<li class="proposal" id="source-${p.id}">
    <p class="proposal-title">${p.title}</p>
    <p class="muted">${[p.kind, p.location].filter(Boolean).join(' · ')}</p>
    ${p.why ? html`<p>${p.why}</p>` : ''}
    ${p.estimate || p.online ? html`<p class="muted">${[p.estimate, p.online === 'yes' ? 'Online' : p.online === 'partly' ? 'Partly online' : p.online === 'no' ? 'Not online' : ''].filter(Boolean).join(' · ')}</p>` : ''}
    ${linksHtml(p)}
    ${p.spec ? paperSpecHtml(JSON.parse(p.spec)) : ''}
    ${p.status === 'proposed' ? html`<div class="proposal-actions">
      <form method="post" action="${base}/sources/${p.id}/approve" class="inline">${csrfField(csrf)}<button class="button small" type="submit">Approve</button></form>
      <form method="post" action="${base}/sources/${p.id}/decline" class="inline">${csrfField(csrf)}<button class="button secondary small" type="submit">Decline</button></form>
    </div>` : html`<p class="proposal-decided">${p.status === 'approved' ? 'Approved' : 'Declined'} by ${p.decided_by}, ${day(p.decided_at)}</p>`}
  </li>`
}

export function project({ user, csrf, flash, project, setup, counts, conversations, conv, messages, proposals, store, connected, live = null, jobs = [], error = '', open = null, say = '' }) {
  const base = project.path
  const convUrl = conv ? `${base}/chat/${conv.id}` : base
  // a source page or an output opens in the pane beside the conversation: ?open=doc:<id>:<page> or ?open=out:<id>
  const pane = conv ? (key, q) => `${convUrl}?open=${encodeURIComponent(key)}${q ? `&q=${encodeURIComponent(String(q).slice(0, 600))}` : ''}` : null
  const ctx = { base: project.path, store, pane }
  const byMessage = new Map()
  for (const p of proposals) { if (!byMessage.has(p.message_id)) byMessage.set(p.message_id, []); byMessage.get(p.message_id).push(p) }
  const empty = !messages.length
  const sayText = Object.hasOwn(SAY, say) ? SAY[say] : ''
  // the lines the agent named as steps get a check box, and the step the work is at is marked; nothing else changes
  const steps = setup.plan && setup.planProgress ? { n: 0, marks: new Map(setup.planProgress.map(x => [x.block, x.state])) } : null
  // "Talk about this": a link back to this conversation with the message box filled in; the page's script fills the
  // box in place instead (data-say)
  const talk = what => connected ? html`<a class="talk" href="${convUrl}?say=${what}#f-text" data-say="${SAY[what]}">Talk about this</a>` : ''
  const info = html`<aside class="side info" aria-label="About this project">
    <details class="fold" open>
      <summary><h2 id="q-h">Question</h2></summary>
      <section aria-labelledby="q-h">
      ${setup.question ? html`<p>${setup.question}</p><p class="talk-line">${talk('question')}</p>` : html`<p class="muted">Not written yet. The assistant writes it with you.</p>`}
      </section>
    </details>
    <details class="fold" open>
      <summary><h2 id="plan-h">Plan</h2></summary>
      <section aria-labelledby="plan-h">
      ${setup.plan ? html`<div class="answer plan">${markdown(setup.plan, { ...ctx, steps })}</div>
        <p class="talk-line">${talk('plan')}</p>
        ${setup.planStatus === 'signed' ? html`<p class="muted">Signed off by ${setup.signedBy}, ${day(setup.signedAt)}.</p>` : html`
        <form method="post" action="${base}/plan/sign">${csrfField(csrf)}<input type="hidden" name="back" value="${convUrl}"><p class="actions"><button class="button small" type="submit">Sign off on this plan</button></p></form>`}`
        : html`<p class="muted">The assistant proposes one once it understands the project.</p>`}
      </section>
    </details>
    ${jobs.length ? html`<section aria-labelledby="jobs-h">
      <h2 id="jobs-h">Jobs</h2>
      <ul class="conv-list">${jobs.slice(0, 5).map(j => html`<li><a href="${base}/jobs/${j.n}">${jobName(j)}</a><span class="sub">${jobState(j)}</span></li>`)}</ul>
    </section>` : ''}
    <section aria-labelledby="lib-h">
      <h2 id="lib-h">Library</h2>
      <p>${counts.pdfs || counts.tables ? html`${plural(counts.pdfs, 'PDF')}, ${plural(counts.tables, 'spreadsheet')}.` : 'Empty.'} <a href="${base}/library">Open the library</a></p>
    </section>
    <section aria-labelledby="conv-h">
      <h2 id="conv-h">Conversations</h2>
      <ul class="conv-list">${conversations.map(c => html`<li><a href="${base}/chat/${c.id}"${conv && c.id === conv.id ? html` aria-current="page"` : ''}>${c.title || 'New conversation'}</a><span class="sub">${c.started_by}, ${day(c.last_at || c.created_at)}</span></li>`)}</ul>
      <form method="post" action="${base}/chat">${csrfField(csrf)}<button class="link-button" type="submit">Start a new conversation</button></form>
    </section>
    <p><a href="${base}/settings">Project settings</a></p>
  </aside>`
  return layout({ title: project.name, user, csrf, flash, nav: 'home', side: open ? openPane(open, convUrl, pane, base) : info, body: html`
<div class="bar"><h1 class="project-title">${project.name}</h1><a href="${base}/library">Library · ${(counts.pdfs || 0) + (counts.tables || 0) + (counts.webs || 0)}</a></div>
  <section class="chat" aria-label="Conversation with the assistant">
    ${empty ? html`<div class="chat-start">
      <p class="lede-small">${conversations.length > 1 ? 'A new conversation.' : 'Tell the assistant about your research: what you want to find out, what material exists, and what you already have. It will ask until it understands, then write the question and a plan with you.'}</p>
    </div>` : ''}
    <div class="msgs" id="msgs">${messages.map(m => turnHtml(m, ctx, byMessage, csrf, base))}</div>
    ${live ? liveAnswer(live, `${convUrl}/live`) : ''}
    ${connected ? html`
    <form class="composer" method="post" action="${convUrl}/send" data-send novalidate>
      ${csrfField(csrf)}
      ${formError(error)}
      <label class="visually-hidden" for="f-text">Your message</label>
      <textarea id="f-text" name="text" rows="2" required placeholder="${empty ? 'Describe your project' : 'Write to the assistant'}"${sayText ? html` autofocus` : ''}>${sayText}</textarea>
      <div class="composer-row">
        <button class="button" type="submit">Send</button>
      </div>
    </form>
    <form class="upload" method="post" action="${convUrl}/upload" enctype="multipart/form-data" data-parts="${base}/uploads" data-done="${conv ? `${convUrl}/uploads/done` : `${base}/uploads/done-chat`}">
      ${csrfField(csrf)}
      <label for="f-files">Add files to the library</label>
      <p class="hint" id="f-files-hint">PDF, CSV or XLSX, ${uploadLimit()}. The assistant reports what came in.</p>
      <div class="upload-row">
        <input id="f-files" name="files" type="file" multiple accept=".pdf,.csv,.tsv,.xlsx,application/pdf,text/csv" aria-describedby="f-files-hint">
        <button class="button secondary" type="submit">Upload</button>
      </div>
      <ul class="upload-progress" aria-live="polite" hidden></ul>
    </form>` : html`<p class="notice">The assistant is not connected on this server yet. You can still add files on the <a href="${base}/library">library</a> page.</p>`}
  </section>
` })
}

// the pane beside the conversation: one page of a source, with the quote marked, or one output
function openPane(open, convUrl, pane, base) {
  if (open.kind === 'doc') {
    const { doc, page, total, text, quote } = open
    const unit = doc.kind !== 'table' ? 'p.' : 'row'
    const marked = markQuote(text, quote)
    const nos = doc.kind !== 'table' ? { prev: page > 1 ? page - 1 : 0, next: page < total ? page + 1 : 0 } : { prev: total.prev, next: total.next }
    const go = (n, label) => n ? html`<a href="${base}/library/${doc.id}?page=${n}" data-pane="${pane(`doc:${doc.id}:${n}`, quote)}">${label}</a>` : ''
    return html`<aside class="side paper" aria-label="Source">
  <div class="bar"><h2>${doc.title}</h2><span>${unit} ${page}${doc.kind !== 'table' ? html` of ${total}` : ''} · <a href="${convUrl}" data-pane="${convUrl}?open=none">Close</a></span></div>
  ${quote && text !== null && !marked.found ? html`<p class="notice">The quoted words are not on this ${doc.kind !== 'table' ? 'page' : 'row'}.</p>` : ''}
  <div class="text">${text === null ? html`<p>There is no ${doc.kind !== 'table' ? 'page' : 'row'} ${page}.</p>` : text.trim() ? marked.parts : html`<p>This page has no readable text.</p>`}</div>
  <p class="pane-foot">${go(nos.prev, 'Previous')} ${go(nos.next, 'Next')} <a href="${base}/library/${doc.id}?page=${page}${quote ? `&q=${encodeURIComponent(quote)}` : ''}">Open in the reader</a></p>
</aside>`
  }
  return html`<aside class="side paper" aria-label="Output">
  <div class="bar"><h2>${open.o.title}</h2><span><a href="${convUrl}" data-pane="${convUrl}?open=none">Close</a></span></div>
  <div class="pane-body">${open.body}</div>
  <p class="pane-foot"><a href="${base}/outputs/${open.o.id}">Open the full page</a></p>
</aside>`
}

// ---- jobs: collections and reading jobs, and where each stands, in words
// an Inkling job's one item: the output it made, or why not
function makeResult(base, it) {
  if (!it || it.status === 'waiting') return ''
  const m = /^output (\d+)$/.exec(it.reason || '')
  return m ? html`<p><a href="${base}/outputs/${m[1]}">Open the output</a></p>` : html`<p>Not made: ${it.reason}</p>`
}
export const jobName = j => `${{ collect: 'Collection', papers: 'Paper search', read: 'Reading job', make: 'Inkling job' }[j.kind]} ${j.n}: ${j.title}`
const minutes = s => s < 90 ? 'about a minute' : s < 3600 * 1.5 ? `about ${Math.round(s / 60)} minutes` : `about ${(s / 3600).toLocaleString('en-US', { maximumFractionDigits: 1 })} hours`
export function jobState(j) {
  const unit = j.kind === 'collect' ? 'address' : j.kind === 'make' ? 'output' : j.kind === 'papers' ? 'row' : 'document'
  const prog = `${j.done + j.failed} of ${plural(j.total, unit, unit === 'address' ? 'addresses' : `${unit}s`)}`
  switch (j.status) {
    case 'waiting': return 'Waiting for an owner to approve it, because it is large.'
    case 'queued': return j.line ? `In line${j.line.ahead ? `, after ${plural(j.line.ahead, 'other job')}` : ''}${j.line.seconds ? `; ${minutes(j.line.seconds)} to go` : ''}.` : 'In line.'
    case 'running': return `Running: ${prog}${j.line?.seconds ? `; ${minutes(j.line.seconds)} to go` : ''}.`
    case 'done': return `Finished ${day(j.finished_at)}: ${prog}${j.failed && j.kind !== 'papers' ? `, ${j.failed} not got` : ''}.`
    case 'failed': return `Stopped by a fault, ${day(j.finished_at)}.`
    case 'declined': return 'An owner declined it.'
    case 'cancelled': return 'Stopped.'
  }
  return j.status
}
export function job({ user, csrf, flash, project, job: j, items, results = null }) {
  const base = project.path
  const live = ['queued', 'running', 'waiting'].includes(j.status)
  const shownItems = items.slice(0, 300)
  return layout({ title: `${jobName(j)} · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
<p class="crumb"><a href="/${project.owner_handle}">${project.owner_name}</a> / <a href="${base}">${project.name}</a></p>
<h1 class="page-title">${jobName(j)}</h1>
<p${live ? html` data-reload="8"` : ''}>${jobState(j)}${live ? ' This page updates by itself.' : ''}</p>
${j.report ? html`<p>${j.report}</p>` : ''}
${live ? html`<form method="post" action="${base}/jobs/${j.n}/cancel">${csrfField(csrf)}<p class="actions"><button class="button secondary small" type="submit">Stop this job</button></p></form>` : ''}
${results || ''}
${j.kind === 'make' ? makeResult(base, items[0]) : j.kind === 'papers' ? '' : html`<section class="block" aria-labelledby="items-h">
  <h2 id="items-h">${j.kind === 'collect' ? 'Addresses' : 'Documents'}</h2>
  <table class="docs job-items">
    <thead><tr><th scope="col">${j.kind === 'collect' ? 'Address' : 'Document'}</th><th scope="col">State</th></tr></thead>
    <tbody>${shownItems.map(it => html`<tr>
      <td data-label="${j.kind === 'collect' ? 'Address' : 'Document'}">${it.url ? html`<a href="${it.url}" rel="noopener noreferrer" target="_blank">${shortUrl(it.url)}</a>` : html`<a href="${base}/library/${it.doc_id}">${it.label || `Document ${it.doc_id}`}</a>`}${it.label && it.url ? html`<span class="sub">${it.label}</span>` : ''}</td>
      <td data-label="State">${it.status === 'done' ? (it.reason ? `Done: ${it.reason}` : 'Done') : it.status === 'waiting' ? 'Not yet' : it.status === 'skipped' ? `Skipped: ${it.reason}` : `Not got: ${it.reason}`}</td>
    </tr>`)}</tbody>
  </table>
  ${items.length > shownItems.length ? html`<p class="muted">And ${plural(items.length - shownItems.length, 'more')}.</p>` : ''}
</section>`}` })
}

// a reading job's results: one row per document, its findings below the summary, each quote with its check
const FOUND = { page: 'On the page', elsewhere: 'On another page', missing: 'Not found in the document' }
export function readingResults(base, j, readings) {
  if (!readings.length) return ''
  const rel = { yes: 'Yes', partly: 'Partly', no: 'No' }
  return html`<section class="block" aria-labelledby="res-h">
  <h2 id="res-h">What it found</h2>
  <p><a href="${base}/jobs/${j.n}/results.csv" download>Download as CSV</a> <span class="muted">(one row per finding)</span></p>
  <table class="docs readings">
    <thead><tr><th scope="col">Document</th><th scope="col">Bears on it</th><th scope="col">Reading</th></tr></thead>
    <tbody>${readings.map(r => html`<tr>
      <td data-label="Document"><a href="${base}/library/${r.doc_id}">${r.title}</a></td>
      <td data-label="Bears on it">${rel[r.relevant]}</td>
      <td data-label="Reading"><p>${r.summary}</p>${r.findings.length ? html`<ul class="findings">${r.findings.map(f => html`<li>${f.point}${f.quote ? html`<span class="finding-quote">“${f.quote}” ${f.page ? html`<a href="${base}/library/${r.doc_id}?page=${f.page}&q=${encodeURIComponent(f.quote)}#quote">${r.kind === 'table' ? 'row' : 'p.'} ${f.page}</a>` : ''}${f.found === 'missing' ? html` <span class="qcheck">${FOUND.missing.toLowerCase()}</span>` : f.found === 'elsewhere' ? html` <span class="muted">(the reading said page ${f.cited_page})</span>` : ''}</span>` : ''}</li>`)}</ul>` : ''}${r.note ? html`<p class="muted">${r.note}</p>` : ''}</td>
    </tr>`)}</tbody>
  </table>
</section>`
}
export function readingCsv(readings) {
  const cell = v => { const t = String(v ?? ''); return /[",\n\r]/.test(t) || /^[=+\-@]/.test(t) ? `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"` : t }
  const head = ['document_id', 'document', 'bears_on_brief', 'summary', 'note', 'finding', 'quote', 'page', 'quote_check', 'model']
  const rows = []
  for (const r of readings) {
    const base = [r.doc_id, r.title, r.relevant, r.summary, r.note]
    if (!r.findings.length) rows.push([...base, '', '', '', '', r.model])
    for (const f of r.findings) rows.push([...base, f.point, f.quote, f.page, f.found === 'none' ? '' : FOUND[f.found], r.model])
  }
  return [head, ...rows].map(x => x.map(cell).join(',')).join('\r\n') + '\r\n'
}

// a paper search's rows: what happened to each, with the outcomes counted at the top; every row in the CSV
const SHOWN_ROWS = 1000
export function paperResults(base, j, rows) {
  if (!rows.length) return ''
  const shown = rows.slice(0, SHOWN_ROWS)
  const doiLink = d => html`<a href="https://doi.org/${d}" rel="noopener noreferrer" target="_blank">${d}</a>`
  return html`<section class="block" aria-labelledby="res-h">
  <h2 id="res-h">The papers</h2>
  <p><a href="${base}/jobs/${j.n}/results.csv" download>Download as CSV</a> <span class="muted">(every row, with its DOI)</span></p>
  <table class="docs papers">
    <thead><tr><th scope="col">Row</th><th scope="col">Study</th><th scope="col">DOI</th><th scope="col">Paper</th></tr></thead>
    <tbody>${shown.map(r => html`<tr>
      <td data-label="Row"><a href="${base}/library/${r.sheet_doc_id}?page=${r.row}">${r.row}</a></td>
      <td data-label="Study">${r.title || r.label || html`<span class="muted">No title</span>`}</td>
      <td data-label="DOI">${r.doi ? doiLink(r.doi) : ''}${r.doi_from === 'crossref' || r.doi_from === 'openalex' ? html`<span class="sub">Found in ${r.doi_from === 'crossref' ? 'Crossref' : 'OpenAlex'} by its title</span>` : ''}</td>
      <td data-label="Paper">${!r.outcome ? html`<span class="muted">Not yet</span>`
        : r.doc_id ? html`<a href="${base}/library/${r.doc_id}">${OUTCOME[r.outcome]}</a>${r.source && r.outcome !== 'got_access' ? html`<span class="sub">From ${r.source}</span>` : ''}${r.reason && !/^got/.test(r.outcome) ? html`<span class="sub">${r.reason}</span>` : ''}`
        : html`${OUTCOME[r.outcome]}${r.reason ? html`<span class="sub">${r.reason}</span>` : ''}`}</td>
    </tr>`)}</tbody>
  </table>
  ${rows.length > shown.length ? html`<p class="muted">The first ${SHOWN_ROWS.toLocaleString('en-US')} rows; the CSV has all ${rows.length.toLocaleString('en-US')}.</p>` : ''}
</section>`
}

// ---- the library: documents, search, upload reports
export function library({ user, csrf, flash, project, docs, uploads, q, results, counts, jobNos = new Map() }) {
  const base = project.path
  const statusText = d => d.status === 'no_text' ? 'No readable text' : d.status === 'partly' ? d.note : d.status === 'failed' ? 'Could not be read' : ''
  return layout({ title: `Library · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
<p class="crumb"><a href="/${project.owner_handle}">${project.owner_name}</a> / <a href="${base}">${project.name}</a></p>
<h1 class="page-title">Library</h1>
<form class="search" method="get" action="${base}/library" role="search">
  <label class="visually-hidden" for="f-q">Search the library</label>
  <input id="f-q" name="q" type="search" value="${q}" placeholder="Search every page and row">
  <button class="button secondary" type="submit">Search</button>
</form>
${q ? html`<section class="block first" aria-labelledby="hits-h">
  <h2 id="hits-h">${results.total ? `${plural(results.total, 'page or row', 'pages and rows')} match` : 'Nothing matches'}</h2>
  ${results.hits.length ? html`<ul class="rows hits">${results.hits.map(h => html`<li class="row hit">
    <span><a class="row-title" href="${base}/library/${h.doc_id}?page=${h.page}">${h.title}</a> <span class="muted">${h.kind !== 'table' ? 'page' : 'row'} ${h.page}</span>
    <span class="snippet">${snippet(h.snippet)}</span></span>
  </li>`)}</ul>` : html`<p class="muted">Search looks for every word you type. Try fewer or other words.</p>`}
</section>` : ''}
<section class="block${q ? '' : ' first'}" aria-labelledby="docs-h">
  <h2 id="docs-h">${docs.length ? [counts.pdfs || !counts.webs ? plural(counts.pdfs, 'PDF') : '', counts.webs ? plural(counts.webs, 'web page') : '', plural(counts.tables, 'spreadsheet')].filter(Boolean).join(', ') : 'No documents yet'}</h2>
  ${docs.length ? html`<table class="docs">
    <thead><tr><th scope="col">Title</th><th scope="col">Size</th><th scope="col">Added</th></tr></thead>
    <tbody>${docs.map(d => html`<tr>
      <td data-label="Title"><a href="${base}/library/${d.id}">${d.title}</a>${statusText(d) ? html`<span class="sub doc-problem">${statusText(d)}</span>` : ''}${d.title !== d.filename ? html`<span class="sub">${d.filename}</span>` : ''}${d.source_url ? html`<span class="sub">From ${hostOf(d.source_url)}${jobNos.get(d.job_id) ? `, ${jobNos.get(d.job_id)}` : ''}</span>` : ''}</td>
      <td data-label="Size">${d.kind !== 'table' ? plural(d.pages, 'page') : plural(d.pages, 'row')}</td>
      <td data-label="Added">${day(d.created_at)}</td>
    </tr>`)}</tbody></table>` : html`<p>Add PDFs or a spreadsheet from the conversation, or here.</p>`}
</section>
<section class="block split" aria-labelledby="up-h">
  <div><h2 id="up-h">Add files</h2><p class="muted">PDF, CSV or XLSX, ${uploadLimit()}. Files already in the library are skipped.</p></div>
  <form method="post" action="${base}/library/upload" enctype="multipart/form-data" data-parts="${base}/uploads" data-done="${base}/uploads/done">
    ${csrfField(csrf)}
    <div class="field"><label for="f-files">Files</label><input id="f-files" name="files" type="file" multiple accept=".pdf,.csv,.tsv,.xlsx,application/pdf,text/csv"></div>
    <p class="actions"><button class="button" type="submit">Upload</button></p>
    <ul class="upload-progress" aria-live="polite" hidden></ul>
  </form>
</section>
${uploads.length ? html`<section class="block" aria-labelledby="rep-h">
  <h2 id="rep-h">Uploads</h2>
  <ul class="rows">${uploads.map(u => html`<li class="row upload-row-report"><span>${u.summary}<span class="sub">${u.by_name}, ${when(u.created_at)}</span></span></li>`)}</ul>
</section>` : ''}` })
}
const snippet = s => String(s).split('\u0001').map((part, i) => {
  if (!i) return part
  const [hit, rest = ''] = part.split('\u0002')
  return [html`<mark>${hit}</mark>`, rest]
})

// ---- the reader: one page of a document, with a quoted passage marked
export function reader({ user, csrf, flash, project, doc, page, total, text, quote, studies = [] }) {
  const base = project.path
  const unit = doc.kind !== 'table' ? 'Page' : 'Row'
  const marked = markQuote(text, quote)
  const nav = (n, label) => n ? html`<a href="${base}/library/${doc.id}?page=${n}${quote ? `&q=${encodeURIComponent(quote)}` : ''}">${label}</a>` : html`<span class="muted">${label}</span>`
  const pageNos = doc.kind !== 'table' ? { prev: page > 1 ? page - 1 : 0, next: page < total ? page + 1 : 0 } : { prev: total.prev, next: total.next }
  return layout({ title: `${doc.title} · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, paper: true, body: html`
<p class="crumb"><a href="/${project.owner_handle}">${project.owner_name}</a> / <a href="${base}">${project.name}</a> / <a href="${base}/library">Library</a></p>
<h1 class="page-title reader-title">${doc.title}</h1>
<p class="muted subtitle">${doc.filename}${doc.kind !== 'table' ? html` · ${plural(doc.pages, 'page')}` : html` · ${plural(doc.pages, 'row')}`}${doc.source_url ? html` · <a href="${doc.source_url}" rel="noopener noreferrer" target="_blank">From the web</a>` : ''}${doc.file_id ? html` · <a href="${base}/library/${doc.id}/file">Download the original</a>` : ''}</p>
${studies.length ? html`<p class="subtitle">The paper for ${studies.slice(0, 5).map((st, i) => [i ? ', ' : '', html`<a href="${base}/library/${st.sheet_doc_id}?page=${st.row}">row ${st.row} of ${st.sheet_title}</a>`])}${studies.length > 5 ? ` and ${studies.length - 5} more rows` : ''}.</p>` : ''}
${quote && !marked.found ? html`<p class="notice">The quoted words are not on this ${unit.toLowerCase()}.</p>` : ''}
${doc.note ? html`<p class="notice">${doc.note}</p>` : ''}
<nav class="pager" aria-label="${unit}s">${nav(pageNos.prev, `Previous ${unit.toLowerCase()}`)} <span>${unit} ${page}${doc.kind !== 'table' ? html` of ${total}` : ''}</span> ${nav(pageNos.next, `Next ${unit.toLowerCase()}`)}</nav>
<article class="page-text" id="page-${page}">${text === null ? html`<p class="muted">There is no ${unit.toLowerCase()} ${page}.</p>` : text.trim() ? marked.parts : html`<p class="muted">This page has no readable text.</p>`}</article>` })
}
// the page's text with the quote's words marked, matching across line breaks, hyphens and quote marks
function markQuote(text, quote) {
  if (text === null) return { parts: '', found: false }
  if (!quote) return { parts: text, found: false }
  const words = String(quote).normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[A-Za-z0-9]+/g) || []
  if (words.length < 2) return { parts: text, found: false }
  const base = text.normalize('NFKD').replace(/[̀-ͯ]/g, '')
  // same length as text only when NFKD changed nothing; otherwise search the plain text itself
  const hay = base.length === text.length ? base : text
  const re = new RegExp(words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^A-Za-z0-9]+'), 'i')
  const m = hay.match(re)
  if (!m) return { parts: text, found: false }
  return { parts: [text.slice(0, m.index), html`<mark id="quote">${text.slice(m.index, m.index + m[0].length)}</mark>`, text.slice(m.index + m[0].length)], found: true }
}

// ---- settings: the five steps, the Claude model (owners only), members, the database, rename and delete
export function settings({ user, csrf, flash, project, members, candidates, canEdit, canSetClaude, setBy, used, keys = [], errors = {}, values = {} }) {
  const base = project.path
  return layout({ title: `Settings · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
<p class="crumb"><a href="/${project.owner_handle}">${project.owner_name}</a> / <a href="${base}">${project.name}</a></p>
<h1 class="page-title">Project settings</h1>

<section class="block split first" aria-labelledby="steps-h">
  <div><h2 id="steps-h">Which model does each step</h2>
    <p class="muted">Claude is stronger; Inkling 2 Mini runs on our own computer, so the text it reads never leaves it.${canEdit ? '' : ' Only the project’s owner can change these.'}</p></div>
  <form method="post" action="${base}/settings/steps">
    ${csrfField(csrf)}
    <table class="steps">
      <thead><tr><th scope="col">Step</th>${Object.values(ENGINES).map(e => html`<th scope="col">${e}</th>`)}</tr></thead>
      <tbody>${STEPS.map(s => FIXED[s.key] ? html`<tr class="step-fixed">
        <th scope="row">${s.label}<span class="sub">${FIXED[s.key]}</span></th>
        ${Object.keys(ENGINES).map(e => html`<td><label class="radio"><input type="radio" name="fixed_${s.key}" value="${e}"${e === 'claude' ? html` checked` : ''} disabled><span class="visually-hidden">${ENGINES[e]} for ${s.label}</span></label></td>`)}
      </tr>` : html`<tr>
        <th scope="row">${s.label}</th>
        ${Object.keys(ENGINES).map(e => html`<td><label class="radio"><input type="radio" name="step_${s.key}" value="${e}"${project[`step_${s.key}`] === e ? html` checked` : ''}${canEdit ? '' : html` disabled`}><span class="visually-hidden">${ENGINES[e]} for ${s.label}</span></label></td>`)}
      </tr>`)}</tbody>
    </table>
    ${canEdit ? html`<p class="actions"><button class="button" type="submit">Save</button></p>` : ''}
  </form>
</section>

<section class="block split" aria-labelledby="claude-h">
  <div><h2 id="claude-h">Claude for this project</h2>
    <p class="muted">${canSetClaude ? 'Only owners of the site can change this.' : 'Set by the owners of the site.'} ${tokens(used)} tokens used on this project this month.</p></div>
  ${canSetClaude ? html`<form method="post" action="${base}/settings/claude">
    ${csrfField(csrf)}
    <div class="field"><label for="f-model">Model</label><select id="f-model" name="model">${Object.entries(MODELS).map(([k, v]) => html`<option value="${k}"${project.claude_model === k ? html` selected` : ''}>${v}</option>`)}</select></div>
    <div class="field"><label for="f-effort">Effort</label><select id="f-effort" name="effort">${EFFORTS.map(k => html`<option value="${k}"${project.claude_effort === k ? html` selected` : ''}>${EFFORT_LABELS[k]}</option>`)}</select></div>
    ${setBy ? html`<p class="muted">Last changed by ${setBy}, ${day(project.claude_set_at)}.</p>` : ''}
    <p class="actions"><button class="button" type="submit">Save</button></p>
  </form>` : html`<dl class="facts">
    <dt>Model</dt><dd>${MODELS[project.claude_model] || project.claude_model}</dd>
    <dt>Effort</dt><dd>${EFFORT_LABELS[project.claude_effort] || project.claude_effort}</dd>
    ${setBy ? html`<dt>Changed</dt><dd>by ${setBy}, ${day(project.claude_set_at)}</dd>` : ''}
  </dl>`}
</section>

${keys.length ? html`<section class="block split" aria-labelledby="keys-h">
  <div><h2 id="keys-h">Keys</h2><p class="muted">Keys members entered for a service. Only the last four characters are shown; the assistant never sees them.</p></div>
  <ul class="rows compact">${keys.map(k => html`<li class="row"><span>${k.name}<span class="sub">Ends in ${k.last4}${k.added_by ? `, added by ${k.added_by}` : ''}, ${day(k.added_at)}</span></span>
    <form method="post" action="${base}/keys/remove" class="inline" data-confirm="Remove the ${k.name} key?">${csrfField(csrf)}<input type="hidden" name="service" value="${k.service}"><button class="link-button danger" type="submit">Remove</button></form></li>`)}</ul>
</section>` : ''}

<section class="block split" aria-labelledby="mem-h">
  <div><h2 id="mem-h">Members</h2><p class="muted">Members see and add to everything in the project, conversations included.${canEdit ? ' You can add people from your teams.' : ''}</p></div>
  <div>
    <ul class="rows compact">${members.map(m => html`<li class="row"><span>${m.name}${m.id === user.id ? html` <span class="muted">(you)</span>` : ''}<span class="sub">${m.email}</span></span>
      ${m.role === 'owner' ? html`<span class="muted">Owner</span>` : canEdit ? html`<form method="post" action="${base}/members/remove" class="inline" data-confirm="Remove ${m.name} from ${project.name}?">${csrfField(csrf)}<input type="hidden" name="user" value="${m.id}"><button class="link-button danger" type="submit">Remove</button></form>` : ''}</li>`)}</ul>
    ${canEdit ? candidates.length ? html`<form method="post" action="${base}/members" class="add-member">
      ${csrfField(csrf)}
      <div class="field"><label for="f-user">Add someone from your teams</label><select id="f-user" name="user">${candidates.map(c => html`<option value="${c.id}">${c.name} (${c.email})</option>`)}</select></div>
      <p class="actions"><button class="button secondary" type="submit">Add to project</button></p>
    </form>` : html`<p class="muted">Everyone in your <a href="/teams">teams</a> is in the project. To add someone else, invite them to a team first.</p>` : ''}
  </div>
</section>

${canEdit ? html`
<section class="block split" aria-labelledby="db-h">
  <div><h2 id="db-h">The project's database</h2><p class="muted">One file with everything in the project: the files you added, their text, the conversations, the question, the plan, the sources and the decision log. It opens in any SQLite program.</p></div>
  <div><p class="actions"><a class="button secondary" href="${base}/settings/download">Download the database</a></p></div>
</section>

<section class="block split" aria-labelledby="name-h">
  <div><h2 id="name-h">Name and address</h2><p class="muted">After a change of address, links to the old one still lead here.</p></div>
  <form method="post" action="${base}/rename" novalidate>
    ${csrfField(csrf)}
    ${field({ name: 'name', label: 'Project name', value: values.name ?? project.name, error: errors.name, required: true })}
    ${field({ name: 'slug', label: 'Address', value: values.slug ?? project.slug, error: errors.slug, required: true, hint: `${origin}/${project.owner_handle}/…`, attrs: 'autocomplete="off" spellcheck="false" autocapitalize="none"' })}
    <p class="actions"><button class="button secondary" type="submit">Save</button></p>
  </form>
</section>

<section class="block split" aria-labelledby="del-h">
  <div><h2 id="del-h">Delete project</h2><p class="muted">Deletes the project for every member: its files, conversations and database. Download the database first to keep a copy.</p></div>
  <form method="post" action="${base}/delete" novalidate>
    ${csrfField(csrf)}
    ${formError(errors.delete)}
    ${field({ name: 'confirm', label: `Type the project's name to confirm`, value: '', required: true, attrs: 'autocomplete="off" spellcheck="false"' })}
    <p class="actions"><button class="button danger" type="submit">Delete project</button></p>
  </form>
</section>` : html`<div class="muted block-note">${project.owner_name || 'The owner'} owns this project and can download its database. <form method="post" action="${base}/leave" class="inline" data-confirm="Leave ${project.name}?">${csrfField(csrf)}<button class="link-button" type="submit">Leave the project</button></form></div>`}` })
}

// ---- the decision log, newest first. Read only: entries are never changed or removed.
export function decisions({ user, csrf, flash, project, decisions }) {
  const base = project.path
  const where = d => !d.conversation_id ? '' : html` · <a href="${base}/chat/${d.conversation_id}${d.message_id ? `#m-${d.message_id}` : ''}">${d.message_id ? 'Where it was decided' : 'The conversation'}</a>`
  return layout({ title: `Decisions · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
<p class="crumb"><a href="/${project.owner_handle}">${project.owner_name}</a> / <a href="${base}">${project.name}</a></p>
<h1 class="page-title">Decisions</h1>
${decisions.length ? html`<ol class="decisions">${decisions.map(d => html`<li class="decision" id="d-${d.id}">
  <p class="decision-what">${d.decision}</p>
  ${d.why ? html`<p class="decision-why">${d.why}</p>` : ''}
  <p class="decision-who">${d.decided_by}, ${when(d.decided_at)}${where(d)}</p>
  ${d.plan_before ? html`<details class="decision-plan"><summary>${d.kind === 'plan_signed' ? 'The plan as signed off' : 'The plan before'}</summary>
    <div class="answer plan">${markdown(d.plan_before, { base })}</div></details>` : ''}
</li>`)}</ol>` : html`<p>No decisions yet. When you decide something about the data or the method in a conversation, the assistant records it here, and every change to the plan is kept here too.</p>`}` })
}
