// Researcher's pages. The look is in public/site.css; this file only says what is on each page.
import { html } from '../html.mjs'
import { workLine, eventParts, isFailed } from '../work-line.mjs'
import { icon, pile } from '../icons.mjs'
import { layout, csrfField, field, formError, day, when, tokens, typeIcon, titleRow, helpLink, closeLink } from '../views.mjs'
import { markdown, planBlocks } from '../research/markdown.mjs'
import { OUTCOME } from '../fideaux.mjs'
import { outputPane, preview } from './outputs.mjs'
import { conceptsHtml } from './designs.mjs'
import { TYPES, typesFor, STEPS, ENGINES, MODELS, EFFORT_LABELS, EFFORTS, ROLES } from '../projects.mjs'
import { UPLOAD_MB, FORM_UPLOAD_KB, ORIGIN as origin } from '../config.mjs'

const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`

// ---- a person's page, /<handle>: their projects, as far as the viewer is in them. Your own is the page you land on after signing in.
export function person({ user, csrf, flash, owner, projects }) {
  const self = owner.id === user.id
  return layout({ title: self ? 'Projects' : owner.name, user, csrf, flash, nav: self ? 'home' : '', body: html`
${titleRow(self ? 'Projects' : `Projects you share with ${owner.name}`, 'projects', self ? html`<a class="button" href="/new">New project</a>` : '')}
${projects.length ? html`<ul class="rows projects">${projects.map(p => html`<li class="row">
  ${typeIcon(p.type, 22)}
  <a class="row-title" href="${p.path}">${p.name}</a>
  <span class="muted">${TYPES[p.type].label}${p.role === 'owner' ? '' : `, ${p.owner_name}'s`}${p.members > 1 ? ` · ${plural(p.members, 'member')}` : ''} · started ${day(p.created_at)}</span>
</li>`)}</ul>` : html`<p>${self ? 'You have no projects yet.' : 'None.'}</p>`}` })
}

// ---- /new: pick one of the three types, name it
// parts: whether to offer the parts on their own (the site's owners only, TYPES with part: true); for anyone else the
// page is what it was before the parts existed
export function newProject({ user, csrf, flash, values = {}, error = '', parts = false }) {
  const offered = Object.entries(typesFor(user)).filter(([, t]) => parts || !t.part)
  const picked = offered.some(([k]) => k === values.type) ? values.type : 'researcher'
  const choice = ([key, t]) => html`<label class="type">
        <input class="visually-hidden" type="radio" name="type" value="${key}"${key === picked ? html` checked` : ''}>
        ${typeIcon(key, 26)}
        <span class="type-text"><span class="type-name">${t.label}${t.ready ? '' : html`<span class="type-note">Not ready yet</span>`}</span><span class="type-what">${t.what}</span></span>
        ${icon('tick', { cls: 'type-tick', size: 18 })}
      </label>`
  // the parts (Bart, Dec 17: "One part on its own ... is way nerdy/confusing"): behind "Advanced project options" under
  // the five types, a line each in the type's description size, no box, the same radio
  const small = ([key, t]) => html`<label class="type-small">
        <input type="radio" name="type" value="${key}"${key === picked ? html` checked` : ''}>
        <span><span class="type-name">${t.label}</span> <span class="type-what">${t.what}</span></span>
      </label>`
  return layout({ title: 'New project', user, csrf, flash, nav: 'home', body: html`
<div class="new-project">
  ${titleRow('New project', 'new')}
  <form method="post" action="/new" novalidate>
    ${csrfField(csrf)}
    <fieldset class="types">
      <legend class="visually-hidden">Type of project</legend>
      ${offered.filter(([, t]) => !t.part).map(choice)}
    </fieldset>${parts ? html`
    <details class="advanced"${offered.some(([k, t]) => t.part && k === picked) ? html` open` : ''}>
      <summary>Advanced project options</summary>
      <fieldset class="types-small">
        <legend class="visually-hidden">Advanced project options</legend>
        ${offered.filter(([, t]) => t.part).map(small)}
      </fieldset>
    </details>` : ''}
    ${field({ name: 'name', label: 'Project name', value: values.name, error, required: true, hint: 'A working title. You can change it later.' })}
    <p class="actions"><button class="button" type="submit">Start project</button></p>
  </form>
</div>` })
}

// the page of a project whose type of agent is not built yet
export function notReady({ user, csrf, flash, project }) {
  return layout({ title: project.name, user, csrf, flash, nav: 'home', body: html`
<h1 class="page-title">${project.name}</h1>
<p class="not-ready">The ${TYPES[project.type].label} agent is not ready yet. Your project is saved, and the agent will be here once it is built.</p>` })
}

// what an upload may hold: the plain form sends one request, which the tunnel caps; the page's script sends parts
const uploadLimit = () => html`<span class="no-js">up to ${FORM_UPLOAD_KB} KB at once (larger files need JavaScript on)</span><span class="js-only" hidden>up to ${UPLOAD_MB} MB in all</span>`

// the answer being written: what has come so far; the page's script asks for more about once a second
export function liveAnswer(a, url) {
  // in the order it happens: a sentence, the steps under it, the next sentence (site.js draws the same,
  // with the two marks it copies from .live-marks; the live address says which step failed)
  const flow = []
  let err = null
  for (const p of a.parts) {
    if (p.t === 'error') err = p.d
    else if (p.t === 'step' && Array.isArray(flow.at(-1))) flow.at(-1).push(p.d)
    else flow.push(p.t === 'step' ? [p.d] : p.d)
  }
  return html`<div class="live-answer" id="live" data-live="${url}">
    <div class="msg msg-agent"><span class="live-marks" hidden>${kind('steps')}${kind('failed')}</span><div class="live-flow">${flow.map(x => Array.isArray(x) ? html`<ul class="msg-steps">${x.map(t => stepLi(t, t))}</ul>` : html`<div class="answer live">${x.split(/\n{2,}/).filter(t => t.trim()).map(t => html`<p>${t}</p>`)}</div>`)}</div>
    ${err ? html`<p class="msg-error">${err}</p>` : ''}
    <p class="muted live-wait">I am answering ${a.by}. Reload the page in a moment to see the rest.</p></div>
  </div>`
}

// ---- The kinds of line in a conversation, each with a mark at its left (Luke, Dec 30, 2026: "Some icons to left of
// these items indicating what they are would be helpful for reviewing the transcript"): steps taken, a table of sources,
// the app's report of a job, a step that failed, a finding (lib/research/markdown.mjs). A person's message and the rest of
// an answer have none. Reporter's page draws its lines through these too, so a line looks the same in every type.
//   kind(name)            the mark: 'steps', 'sources', 'report', 'failed', 'finding', or 'approved' / 'declined' for
//                         one decision that was taken
//   isFailed(step)        a step that failed (lib/work-line.mjs)
//   stepLi(step, inner)   <li> for a step line, with its mark; inner is what stands after the mark
//   eventParts(text)      a job's report in its parts (lib/work-line.mjs)
//   eventHtml(text, o)    the app's own line: its mark, the report cut short, what it could not get folded under it
const DRAWN = { steps: 'k-steps', sources: 'k-sources', report: 'k-report', failed: 'k-failed', finding: 'k-finding', approved: 'approved', declined: 'close' }
export const kind = name => icon(DRAWN[name], { cls: `kind kind-${DRAWN[name]}`, size: 16 })

export const stepLi = (s, inner, cls = '') => isFailed(s) ? html`<li class="failed">${kind('failed')}${inner}</li>` : html`<li${cls ? html` class="${cls}"` : ''}>${kind('steps')}${inner}</li>`

// o: { base (the project's address), after (what follows the words: an output's preview is drawn by the caller) }
export function eventHtml(text, { base = '' } = {}) {
  const e = eventParts(text)
  const head = e.n ? `${e.word} ${e.n} (${e.title}) ${e.ended}.` : ''
  return html`<div class="msg-event">${kind('report')}<p>${[head, e.said].filter(Boolean).join(' ')}${e.n && base ? html` <a class="event-job" href="${base}/jobs/${e.n}">The job</a>` : ''}</p>${e.list.length ? html`<details class="event-more"><summary>${e.missed} it could not get</summary><ul>${e.list.map(x => html`<li>${x}</li>`)}</ul></details>` : ''}</div>`
}

// steps that stay on Claude, and why (Bart: grey them out "so i can revisit later")
const FIXED = {
  conversation: 'Stays on Claude: the conversation is the Opus loop that runs the project.',
  sources: 'Stays on Claude: finding sources uses Claude’s own web search.',
}

// a step line under an answer; an output the agent made links to it
// in the conversation, an output also opens in the pane beside it (data-pane, for the page's script)
const stepHtml = (s, ctx) => {
  if (typeof s === 'string') return stepLi(s, s)
  if (s.table) return stepLi(s.text, html`<a href="#sources-${s.table}">${s.text}</a>`)   // "Proposed 7 sources." goes to its table
  if (s.round) return stepLi(s, s.text)     // the designs it made follow the steps (threadHtml)
  const out = ctx?.pane && /\/outputs\/(\d+)$/.exec(s.href)
  const away = /^https?:/.test(s.href)              // a page a Builder project has on the web
  return stepLi(s, html`${s.text} <a href="${s.href}"${out ? html` data-pane="${ctx.pane(`out:${out[1]}`)}"` : away ? html` target="_blank" rel="noopener"` : ''}>${s.title}</a>`)
}

// what "Talk about this" puts in the message box (?say=question or ?say=plan)
export const SAY = { question: 'I want to talk about the question', plan: 'I want to talk about the plan', change: 'Please change the plan:' }

// ---- the project page: the conversation, with the question, the plan and the library beside it
// Claude's answer as one text. A quote from the web arrives as a block of its own in the middle of a sentence, so blocks
// that follow each other directly are joined as they are; a break only where something else stood between them.
export function answerText(content) {
  let out = '', last = null
  for (const b of content) {
    if (b.type === 'text') { out += (out && last !== 'text' ? '\n\n' : '') + b.text }
    last = b.type
  }
  return out.trim()
}
// The steps of the work, in one line that opens when there are many; what links somewhere (an output) always shows.
function stepsHtml(steps, ctx) {
  if (!steps.length) return ''
  const plain = steps.filter(s => typeof s === 'string' || s.table), linked = steps.filter(s => typeof s !== 'string' && !s.table)
  const list = xs => xs.length ? html`<ul class="msg-steps">${xs.map(x => stepHtml(x, ctx))}</ul>` : ''
  return foldSteps(plain, linked, list)
}
// what it did, folded into one small line above its answer; what it made stays in sight (Bart, Dec 21). The line says it
// in words (lib/work-line.mjs), and a single step has nothing to fold
export const foldSteps = (quiet, shown, list) => [quiet.length > 1 ? html`<details class="work"><summary>${kind('steps')}${workLine(quiet)}</summary>${list(quiet)}</details>` : list(quiet), list(shown)]
// The agent sometimes lists the sources it proposed in a table of its own. There is one table of sources, the one with
// the check boxes, and it goes where the agent put its list: the text before it and the text after it, or null.
function aroundOwnList(text) {
  const lines = text.split('\n')
  const at = lines.findIndex((l, i) => l.includes('|') && /\|\s*(proposed\s+)?sources?\s*(\||$)/i.test(l.startsWith('|') ? l : `|${l}`) && /^[\s|:-]+$/.test(lines[i + 1] || '') && /-{3}/.test(lines[i + 1]))
  if (at < 0) return null
  let end = at + 2
  while (end < lines.length && lines[end].includes('|') && lines[end].trim()) end++
  return [lines.slice(0, at).join('\n').trim(), lines.slice(end).join('\n').trim()]
}
// Something decided is one line where it stood, and opens to show what it was (Bart, Dec 21: approving shrinks it, and
// the conversation goes on below).
export const decidedLine = (title, p, card) => p.status === 'proposed' ? card : html`<li class="decided"><details><summary>${kind(p.status === 'approved' ? 'approved' : 'declined')}${title}. ${p.status === 'approved' ? 'Approved' : 'Declined'}.</summary><ul class="proposals">${card}</ul></details></li>`
// the message an approval sends for the person is for the agent; the page already shows what was approved
export const isGoAhead = m => /^(I (approved|chose the design) [\s\S]* Go ahead\.|Please collect the \d+ sources? I approved\.)$/.test(m.shown || '')
export const INSTEAD = 'What would you like instead?'
export const allDeclined = asks => asks.length > 0 && asks.every(p => p.status === 'declined')
const isSource = p => p.kind !== 'key' && !p.spec
// the conversation, turn by turn: a person's message, then what the assistant did and said, then what it proposed
function threadHtml(messages, v) {
  const { ctx, proposals, csrf, base } = v
  const byMessage = new Map()
  for (const p of proposals) { if (!byMessage.has(p.message_id)) byMessage.set(p.message_id, []); byMessage.get(p.message_id).push(p) }
  const out = []
  let steps = [], sources = [], asks = [], turn = [], drawn = []
  // a round of designs (the Designer's) is drawn after the steps that made it, as on Reporter's page
  const rounds = new Map((v.rounds || []).map(r => [r.id, r]))
  const flushSteps = () => {
    if (steps.length) out.push(stepsHtml(steps, ctx))
    for (const s of steps) if (s?.round && rounds.has(s.round) && !drawn.includes(s.round)) drawn.push(s.round)
    steps = []
  }
  const flushSources = () => { if (sources.length) out.push(sourcesHtml(sources, v)); sources = [] }
  // what waits for a yes comes last in its turn, under the answer that asks for it (Bart, Dec 21)
  const flushAsks = () => { if (asks.length) out.push(html`<ul class="proposals">${asks.map(p => p.kind === 'key' ? proposalHtml(p, csrf, base) : decidedLine(p.title, p, proposalHtml(p, csrf, base)))}</ul>`); for (const id of drawn) out.push(conceptsHtml(rounds.get(id), csrf, base, v.inForce, { open: id === Math.max(...rounds.keys()) })); asks = []; drawn = [] }
  // An output shows where it was made: after the steps that made it, or after the note of the job that did. One that was
  // changed later shows at its last change only, since there is one version of it; before that its line is a link.
  const madeIn = s => typeof s === 'string' ? null : /^(Made|Revised) /.test(s.text) ? /\/outputs\/(\d+)$/.exec(s.href)?.[1] : null
  const madeBy = m => m.kind === 'said' && m.author === 'Researcher' ? /(?:The results are|:) output (\d+), /.exec(m.shown)?.[1] : null
  const last = new Map()
  messages.forEach((m, i) => { const id = madeBy(m); if (id) last.set(id, i); for (const s of JSON.parse(m.steps || '[]')) if (madeIn(s)) last.set(madeIn(s), i) })
  const show = id => preview(v.store.output(id), v.store, base, ctx.pane)
  const say = text => { if (text) out.push(html`<div class="msg msg-agent"><div class="answer">${markdown(text, { ...ctx, findings: true })}</div></div>`) }
  // "Proposed 7 sources." is a link to the table of its turn, which stands under the answer (Luke, Dec 30: the line "is
  // not something that is clickable, apparentlt, and I don't know what it is anymore")
  const toTable = (list, own = []) => { const key = (sources[0] || own[0])?.id; return key ? list.map(s => typeof s === 'string' && /^Proposed (a source|\d+ sources)\.$/.test(s) ? { text: s, table: key } : s) : list }
  for (const [i, m] of messages.entries()) {
    if (m.kind === 'said') {
      flushSteps(); flushSources(); flushAsks(); turn = []
      if (isGoAhead(m)) continue
      const by = madeBy(m), made = by && last.get(by) === i ? show(by) : null
      out.push(m.author === 'Researcher' ? [eventHtml(made ? m.shown.replace(/ The results are output \d+, a table\./, '').replace(/: output \d+, /, ': ') : m.shown, { base }), made || '']
        : html`<div class="msg msg-person" id="m-${m.id}"><p class="msg-who">${m.author}</p><div class="msg-body">${m.shown.split(/\n{2,}/).map(p => html`<p>${p.split('\n').map((l, i) => i ? [html`<br>`, l] : l)}</p>`)}</div></div>`)
      continue
    }
    if (m.kind === 'results') {
      const done = JSON.parse(m.steps || '[]'), shown = new Map()
      for (const s of done) { const id = madeIn(s); if (id && last.get(id) === i && !shown.has(id)) { const p = show(id); if (p) shown.set(id, p) } }
      steps.push(...toTable(done.filter(s => !shown.has(madeIn(s)))))
      if (shown.size) { flushSteps(); out.push(...shown.values()) }
      continue
    }
    if (m.kind === 'error') {
      flushSteps()
      say(m.content ? answerText(JSON.parse(m.content)) : '')
      out.push(html`<p class="msg-error" role="alert">${m.shown}</p>`)
      continue
    }
    const props = byMessage.get(m.id) || []
    steps.push(...toTable(JSON.parse(m.steps || '[]'), props.filter(isSource)))
    const text = answerText(JSON.parse(m.content || '[]'))
    if (text) {
      flushSteps()
      const around = sources.length ? aroundOwnList(text) : null
      if (around) { say(around[0]); flushSources(); say(around[1]) } else say(text)
    }
    sources.push(...props.filter(isSource))
    asks.push(...props.filter(p => !isSource(p)))
    turn.push(...props)
  }
  flushSteps(); flushSources(); flushAsks()
  if (allDeclined(turn) && !v.live) say(INSTEAD)
  return out
}
// While something in the conversation waits for the person's yes, a line above the message box says so and goes to it
// (Bart, Dec 17: the ask to approve was "way at the bottom", and the UI "seems blocked"). Not while an answer is being
// written. The anchors are the rows' and cards' own ids.
const ANCHOR = { search: 'search', schedule: 'schedule', format: 'format' }
// waitingFor: the same as data, for the apps (lib/api.mjs): { text, id of the first one, href }, or null
export function waitingFor(proposals, live, messages) {
  if (live) return null
  // what was left out when the rest of its table was approved no longer waits
  const inTable = p => p.kind === 'search' || isSource(p)
  const settled = new Set(proposals.filter(p => inTable(p) && p.status === 'approved').map(p => p.message_id))
  const open = proposals.filter(p => p.status === 'proposed' && !p.retired_at && !(inTable(p) && settled.has(p.message_id)))
  // the newest ask stands right above the message box already
  const said = Math.max(0, ...messages.filter(m => m.kind === 'said').map(m => m.id))
  if (!open.some(p => p.message_id < said)) return null
  const first = open[0]
  const what = open.every(p => p.kind === 'search') ? (open.length === 1 ? 'a source' : `${open.length} sources`)
    : open.every(p => !p.spec && p.kind !== 'key' && !ANCHOR[p.kind]) ? (open.length === 1 ? 'a source' : `${open.length} sources`)
    : open.length === 1 ? 'one thing' : `${open.length} things`
  return { text: `Waiting for you: ${what} to approve above`, id: first.id, href: `#${ANCHOR[first.kind] || 'source'}-${first.id}` }
}
export function waitingLine(proposals, live, messages) {
  const w = waitingFor(proposals, live, messages)
  return w ? html`<p class="waiting"><a href="${w.href}">${w.text}</a></p>` : ''
}

// Proposed sources: one table, a check box on each row, and one button for all that are ticked. Once some are approved,
// the button collects them; after that each row says what came of it.
function sourcesHtml(list, { csrf, convUrl, states, connected, live, base = '' }) {
  const key = list[0].id
  const open = list.filter(p => p.status === 'proposed'), approved = list.filter(p => p.status === 'approved')
  const ready = approved.filter(p => p.links && !states.has(p.id))
  const areas = new Map()
  for (const p of list) { const a = p.area || ''; if (!areas.has(a)) areas.set(a, []); areas.get(a).push(p) }
  const row = p => {
    const link = JSON.parse(p.links || '[]')
    const about = [p.location, p.estimate, p.online === 'no' ? 'Not online' : p.online === 'partly' ? 'Partly online' : ''].filter(Boolean).join(' · ')
    const state = states.get(p.id) || { say: p.status === 'approved' ? 'Approved' : p.status === 'declined' ? 'Declined' : '' }
    return html`<tr id="source-${p.id}" class="${p.status}">
      <td class="pick">${p.status === 'proposed' ? html`<input type="checkbox" name="s${p.id}" value="1"${approved.length ? '' : html` checked`} id="pick-${p.id}" aria-label="${p.title}">` : p.status === 'approved' && !state.missed ? icon('approved', { cls: 'tick' }) : ''}</td>
      <td class="what">${link.length ? html`<a href="${link[0]}" rel="noopener noreferrer" target="_blank">${p.title}</a>` : html`<span class="t">${p.title}</span>`}<span class="sub">${about}</span></td>
      <td class="why">${p.why}</td>
      <td class="state">${state.say}${state.why ? html`<span class="sub">${state.why}</span>` : ''}</td>
    </tr>`
  }
  const count = sourcesCount(list, states)
  const fold = !ready.length && (approved.length > 0 || !open.length)
  return foldTable(fold, `${count}.${approved.length ? ' Approved.' : ' Declined.'}`, html`<form class="sources" id="sources-${key}" method="post" action="${convUrl}/sources" data-sources>
    ${csrfField(csrf)}<input type="hidden" name="table" value="${key}">
    <div class="sources-bar">
      ${open.length ? html`<label class="pick-all js-only" hidden><input type="checkbox" data-all> ${approved.length ? 'Select the rest' : 'Select all'}</label>` : ''}
      <span class="sources-count">${count}</span>
      ${base ? html`<a class="sources-all" href="${base}/sources" data-pane="${base}/sources?pane=1">All sources</a>` : ''}
      ${ready.length && connected && !live ? html`<button class="button small collect" type="submit" form="collect-${key}" data-lock>Collect ${ready.length} approved</button>` : ''}
    </div>
    <table>
      <colgroup><col class="c-pick"><col class="c-what"><col><col class="c-state"></colgroup>
      <thead class="visually-hidden"><tr><th scope="col">Choose</th><th scope="col">Source</th><th scope="col">Why it bears on the question</th><th scope="col">State</th></tr></thead>
      ${[...areas].map(([a, ps]) => html`<tbody>${a ? html`<tr class="area"><th colspan="4" scope="rowgroup">${a}</th></tr>` : ''}${ps.map(row)}</tbody>`)}
    </table>
    ${tableActions(open, approved.length)}
  </form>${ready.length && connected && !live ? html`<form id="collect-${key}" method="post" action="${convUrl}/send" data-send hidden>${csrfField(csrf)}<input type="hidden" name="text" value="${collectText(ready.length)}"></form>` : ''}`)
}
// A table of proposed sources or searches: everything starts ticked and the buttons are under it, next to the message box;
// decided, it is one line that opens (Bart, Dec 21, on the mockup: "this is PERFECT").
export const tableActions = (open, approved) => open.length ? html`<div class="table-actions"><input type="hidden" name="all" value="${open.map(p => p.id).join(',')}">
      <button class="button small approve" type="submit">Approve<span data-n></span></button>${approved ? '' : html`<button class="button secondary small" type="submit" name="act" value="decline">Decline</button>`}</div>` : ''
export const foldTable = (fold, line, table) => fold ? html`<details class="table-done"><summary>${kind('sources')}${line}</summary>${table}</details>` : table
// the line above a table of proposed sources: how many, and how many are approved, in the library or not collected
// (also the apps', lib/api.mjs)
export function sourcesCount(list, states) {
  const approved = list.filter(p => p.status === 'approved')
  const got = approved.filter(p => states.get(p.id)?.in).length, missed = approved.filter(p => states.get(p.id)?.missed).length
  return [plural(list.length, 'source'), ...(got || missed ? [got && `${got} in the library`, missed && `${missed} not collected`] : [approved.length && `${approved.length} approved`])].filter(Boolean).join(', ')
}
// what "Collect N approved" sends for the person
export const collectText = n => `Please collect the ${plural(n, 'source')} I approved.`
// What collecting did with each source. An address given for the source counts when its file came in. An address that was
// a page with files on it counts by its first file, the paper itself; the others are what that page links to.
export function sourceStates(items, jobs) {
  const by = new Map()
  for (const it of items) { if (!by.has(it.proposal_id)) by.set(it.proposal_id, []); by.get(it.proposal_id).push(it) }
  const going = new Set(jobs.filter(j => ['waiting', 'queued', 'running'].includes(j.status)).map(j => j.id))
  const listing = i => i.status === 'done' && /^a page listing/.test(i.reason || '')
  const came = i => !listing(i) && (i.status === 'done' || /already in the library/.test(i.reason || ''))
  const out = new Map()
  for (const [id, its] of by) {
    const given = new Set(JSON.parse(its[0].links || '[]'))
    const first = [...new Set(its.map(i => i.job_id))].map(job => its.find(i => i.job_id === job && !listing(i) && !given.has(i.url))).filter(Boolean)
    const failed = its.find(i => i.status === 'failed')
    if (its.some(i => i.status === 'waiting' && going.has(i.job_id))) out.set(id, { say: 'Collecting' })
    else if (its.some(i => given.has(i.url) && came(i)) || first.some(came)) out.set(id, { say: 'In the library', in: true })
    else if (its.some(came)) out.set(id, { say: 'Only some files collected', missed: true })
    else if (failed) out.set(id, { say: 'Not collected', why: shortReason(failed.reason || ''), missed: true })
    else if (its.some(listing)) out.set(id, { say: 'Not collected', why: 'No file came in', missed: true })
  }
  return out
}
const shortReason = r => /robots\.txt/.test(r) ? 'The site does not allow it' : /refused access|check for robots/.test(r) ? 'The site refused' : /not be a PDF/i.test(r) ? 'No usable file' : /limit/.test(r) ? 'Over the size limit' : ''
function linksHtml(p) {
  const links = JSON.parse(p.links || '[]')
  if (!links.length) return ''
  return html`<ul class="proposal-links">${links.slice(0, 3).map(l => html`<li><a href="${l}" rel="noopener noreferrer" target="_blank">${shortUrl(l)}</a></li>`)}${links.length > 3 ? html`<li class="muted">and ${links.length - 3} more</li>` : ''}</ul>`
}
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return 'the web' } }
const shortUrl = u => { try { const x = new URL(u); const s = x.hostname.replace(/^www\./, '') + x.pathname; return s.length > 70 ? `${s.slice(0, 67)}…` : s } catch { return u } }
// what a proposed paper search will look for, so the person approves knowing it
export function paperSpecHtml(s) {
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
      <p class="muted">Kept on the server for this project only. Nobody sees it again, me included; the project's settings show its last four characters.</p>
      <div class="proposal-actions"><button class="button small" type="submit">Save the key</button></div>
    </form>
    <form method="post" action="${base}/sources/${p.id}/decline" class="inline">${csrfField(csrf)}<button class="link-button" type="submit">Not now</button></form>`
    : html`<p class="proposal-decided">${p.status === 'approved' ? `Key added by ${p.decided_by}` : `Not now, said ${p.decided_by}`}, ${day(p.decided_at)}</p>`}
  </li>`
}
// a proposed coding: what each row is asked, the fields of the answer, how many rows and roughly what it costs. The first
// proposal of a set lets its trial start; a second one (spec.stage 'rest') the other rows.
const about = n => `about ${tokens(n >= 1e6 ? n : Math.ceil(n / 1000) * 1000)}`
const FIELD_WORD = { label: 'one of', number: 'a number', yes_no: 'yes or no', text: 'a few words' }
export function codingSpecHtml(s) {
  if (s.stage === 'rest') return html`<p>The ${plural(s.count, 'row')} of the set the trial did not code, out of ${plural(s.total, 'row')}, with the same instruction and fields. ${about(s.est_all)} Claude tokens.</p>`
  const range = f => f.kind !== 'number' ? '' : f.min != null && f.max != null ? ` from ${f.min} to ${f.max}` : f.min != null ? `, at least ${f.min}` : f.max != null ? `, at most ${f.max}` : ''
  return html`<p>${s.source === 'sheet' ? `Each of the ${plural(s.count, 'row')} of “${s.sheet_title}”` : `Each of ${plural(s.count, 'document')}`} is read on its own by Claude with this instruction:</p>
    <blockquote class="coding-instruction">${s.instruction.split(/\n{2,}/).map(t => html`<p>${t}</p>`)}</blockquote>
    <p>It answers:</p>
    <ul class="coding-fields">${s.fields.map(f => html`<li><strong>${f.label}</strong>: ${FIELD_WORD[f.kind]}${f.kind === 'label' ? ` ${f.options.join(', ')}` : range(f)}${f.about ? html`<span class="sub">${f.about}</span>` : ''}</li>`)}</ul>
    ${s.quote ? html`<p>Each answer quotes the passage it rests on, and the quote is checked against the document.</p>` : ''}
    <p>${s.trial < s.count ? `Approving it codes the first ${plural(s.trial, 'row')} as a trial, ${about(s.est_trial)} Claude tokens. The other ${plural(s.count - s.trial, 'row')} wait until a member approves the whole set (${about(s.est_all)} Claude tokens for all of them).` : `That is ${about(s.est_all)} Claude tokens.`}</p>`
}
// a proposed list of addresses: one check box per site, approved together; a site left unticked is not fetched
function fetchAskHtml(p, csrf, base) {
  const s = JSON.parse(p.spec)
  const open = p.status === 'proposed'
  return html`<li class="proposal" id="source-${p.id}">
    <p class="proposal-title">${p.title}</p>
    ${p.why ? html`<p>${p.why}</p>` : ''}
    <p>${plural(s.addresses.length, 'address', 'addresses')}${s.from ? ` from ${s.from}` : ''}, on ${plural(s.sites.length, 'site')}. Each address is fetched once, keeping the site's robots rules; nothing else on the site is read.${s.invalid_count ? ` ${plural(s.invalid_count, 'entry is', 'entries are')} not a web address and will be listed as such.` : ''}</p>
    ${open ? html`<form method="post" action="${base}/sources/${p.id}/sites" id="sites-${p.id}">${csrfField(csrf)}
      <ul class="fetch-sites">${s.sites.map((x, k) => html`<li><label><input type="checkbox" name="site${k}" value="${x.origin}"> ${x.origin.replace(/^https?:\/\//, '')} <span class="muted">${plural(x.count, 'address', 'addresses')}</span></label></li>`)}</ul>
    </form>
    <div class="proposal-actions">
      <button class="button small" type="submit" form="sites-${p.id}">Approve the ticked sites</button>
      <form method="post" action="${base}/sources/${p.id}/decline" class="inline">${csrfField(csrf)}<button class="button secondary small" type="submit">Decline</button></form>
    </div>` : html`<ul class="fetch-sites">${s.sites.map(x => html`<li>${x.origin.replace(/^https?:\/\//, '')} <span class="muted">${plural(x.count, 'address', 'addresses')}${p.status === 'approved' && !s.approved_sites.includes(x.origin) ? ', not approved' : ''}</span></li>`)}</ul>
      <p class="proposal-decided">${p.status === 'approved' ? `${plural(s.approved_sites.length, 'site')} approved` : 'Declined'} by ${p.decided_by}, ${day(p.decided_at)}</p>`}
  </li>`
}
function codingAskHtml(p, csrf, base) {
  return html`<li class="proposal" id="source-${p.id}">
    <p class="proposal-title">${p.title}</p>
    ${p.why ? html`<p>${p.why}</p>` : ''}
    ${codingSpecHtml(JSON.parse(p.spec))}
    ${p.status === 'proposed' ? html`<div class="proposal-actions">
      <form method="post" action="${base}/sources/${p.id}/approve" class="inline">${csrfField(csrf)}<button class="button small" type="submit">Approve</button></form>
      <form method="post" action="${base}/sources/${p.id}/decline" class="inline">${csrfField(csrf)}<button class="button secondary small" type="submit">Decline</button></form>
    </div>` : html`<p class="proposal-decided">${p.status === 'approved' ? 'Approved' : 'Declined'} by ${p.decided_by}, ${day(p.decided_at)}</p>`}
  </li>`
}
function proposalHtml(p, csrf, base) {
  if (p.kind === 'key') return keyAskHtml(p, csrf, base)
  if (p.kind === 'coding') return codingAskHtml(p, csrf, base)
  if (p.kind === 'fetch') return fetchAskHtml(p, csrf, base)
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

// which step the work is at, for the apps (lib/api.mjs `step`): the plan's main
// steps, a line inside a step not counted; at is -1 when the plan is not approved or no step is marked now
export function planAt(setup) {
  const ranks = setup.planStatus === 'signed' && setup.planProgress ? planBlocks(setup.plan).map(b => b.rank) : null
  const main = ranks ? setup.planProgress.filter(x => ranks[x.block] === Math.min(...setup.planProgress.map(y => ranks[y.block]))) : []
  return { at: main.findIndex(x => x.state === 'here'), of: main.length }
}


export function project({ user, csrf, flash, project, setup, counts, conversations, conv, messages, proposals, store, connected, live = null, jobs = [], error = '', open = null, say = '', panel = false, rounds = [], inForce = null }) {
  const base = project.path
  const convUrl = conv ? `${base}/chat/${conv.id}` : base
  // a source page or an output opens in the pane beside the conversation: ?open=doc:<id>:<page> or ?open=out:<id>
  const pane = conv ? (key, q) => `${convUrl}?open=${encodeURIComponent(key)}${q ? `&q=${encodeURIComponent(String(q).slice(0, 600))}` : ''}` : null
  const ctx = { base: project.path, store, pane }
  const empty = !messages.length && !live
  const sayText = Object.hasOwn(SAY, say) ? SAY[say] : ''
  const draft = setup.plan && setup.planStatus !== 'signed'
  // the lines the agent named as steps are marked done, now or to come; nothing else changes
  const steps = setup.plan && setup.planProgress ? { n: 0, marks: new Map(setup.planProgress.map(x => [x.block, x.state])) } : null
  // "Talk about this": a link back to this conversation with the message box filled in; the page's script fills the
  // box in place instead (data-say)
  const talk = (what, label = 'Talk about this') => connected ? html`<a class="talk" href="${convUrl}?say=${what}#f-text" data-say="${SAY[what]}">${label}</a>` : ''
  const waiting = proposals.some(p => isSource(p) && p.status === 'proposed')
  // a part an owner opened on its own (TYPES with part: true) has no question or plan
  const part = TYPES[project.type]?.part ? TYPES[project.type] : null
  const info = html`<aside class="side info" id="overview" aria-label="Overview of this project">
    <div class="side-top"><h2>Overview</h2>${closeLink(convUrl, html` data-panel`)}</div>
    ${part ? '' : html`<details class="fold" open>
      <summary><h3 id="q-h">Question</h3></summary>
      <section aria-labelledby="q-h">
      ${setup.question ? html`<p>${setup.question}</p><p class="talk-line">${talk('question')}</p>` : html`<p class="muted">Not written yet. I will write it with you.</p>`}
      </section>
    </details>
    <details class="fold" open>
      <summary><h3 id="plan-h">Plan</h3></summary>
      <section aria-labelledby="plan-h">
      ${setup.plan ? html`<div class="answer plan">${markdown(setup.plan, { ...ctx, steps, plan: true })}</div>
        <p class="talk-line">${talk('plan')}</p>
        <p class="muted">${draft ? 'Waiting for your approval in the conversation.' : `Approved by ${setup.signedBy}, ${day(setup.signedAt)}.`}</p>`
        : html`<p class="muted">I will propose one once I understand the project.</p>`}
      </section>
    </details>`}
    ${jobs.length ? html`<section aria-labelledby="jobs-h">
      <h3 id="jobs-h">Jobs</h3>
      <ul class="conv-list">${jobs.slice(0, 5).map(j => html`<li><a href="${base}/jobs/${j.n}">${jobName(j)}</a><span class="sub">${jobState(j)}</span></li>`)}</ul>
    </section>` : ''}
    <section aria-labelledby="conv-h">
      <h3 id="conv-h">Conversations</h3>
      <ul class="conv-list">${conversations.map(c => html`<li><a href="${base}/chat/${c.id}"${conv && c.id === conv.id ? html` aria-current="page"` : ''}>${c.title || 'New conversation'}</a><span class="sub">${c.started_by}, ${day(c.last_at || c.created_at)}</span></li>`)}</ul>
      <form method="post" action="${base}/chat">${csrfField(csrf)}<button class="link-button" type="submit">Start a new conversation</button></form>
    </section>
  </aside>`
  // a plan waiting for approval is shown whole at the end of the conversation, with the button, until it is approved
  const planCard = conv && draft && !live ? html`<section class="plan-card" id="plan" aria-labelledby="plan-card-h">
      <h2 id="plan-card-h">Proposed plan</h2>
      <div class="answer">${markdown(setup.plan, { ...ctx, plan: true })}</div>
      <form method="post" action="${base}/plan/sign" class="plan-actions">${csrfField(csrf)}<input type="hidden" name="back" value="${convUrl}"><button class="button small" type="submit">${waiting || !connected ? 'Approve plan' : 'Approve and start'}</button>${talk('change', 'Ask for a change')}</form>
    </section>` : ''
  return layout({ title: project.name, user, csrf, nav: 'home', fill: true, panelOpen: panel, side: open ? openPane(open, convUrl, pane, base) : info, body: html`
<div class="convo-top"><h1>${conv?.title || 'New conversation'}</h1><span class="convo-tools">${helpLink('conversation', `${convUrl}?open=help:conversation`)}</span></div>
<section class="chat${empty ? ' empty' : ''}" aria-label="Conversation with the assistant"${conv && !live && jobs.some(j => ['waiting', 'queued', 'running'].includes(j.status)) ? html` data-watch="${convUrl}/live" data-last="${messages.at(-1)?.id || 0}"` : ''}>
  <div class="thread" id="thread">
    ${empty && part ? html`<div class="chat-start">
      <h2>${conversations.length > 1 ? 'New conversation' : part.label}</h2>
      ${conversations.length > 1 ? '' : html`<p>${part.what} Tell me what to give it, or add files to the Library first.</p>`}
    </div>` : empty ? html`<div class="chat-start">
      <h2>${conversations.length > 1 ? 'New conversation' : 'What do you want to find out?'}</h2>
      ${conversations.length > 1 ? '' : html`<p>Welcome to the Workshop! I would love to help you get some research done. As a starting point, just brain dump your project idea along with whatever material you already have. Then I will ask you questions until I have a shape of a plan for you, and then we will edit that plan.</p>`}
    </div>` : ''}
    <div class="msgs">${threadHtml(messages, { ctx, store, proposals, csrf, base, convUrl, connected, live, rounds, inForce, states: conv ? sourceStates(store.collectedItems(conv.id), jobs) : new Map() })}${planCard}</div>
    ${live ? liveAnswer(live, `${convUrl}/live`) : ''}
    ${flash ? html`<p class="notice" role="status">${flash}</p>` : ''}
    <div id="end"></div>
  </div>
  <div class="dock">
    ${conv ? waitingLine(proposals, live, messages) : ''}
    ${connected ? html`
    ${formError(error)}
    <form class="composer" method="post" action="${convUrl}/send" data-send data-write novalidate>
      ${csrfField(csrf)}
      <label class="visually-hidden" for="f-text">Your message</label>
      <textarea id="f-text" name="text" rows="1" required placeholder="${empty && !part ? 'Describe your project' : 'Write to me'}"${sayText ? html` autofocus` : ''}>${sayText}</textarea>
      <div class="composer-row">
        <button class="attach js-only" type="button" data-attach hidden>${icon('attach', { size: 18 })}Add files</button>
        <button class="send" type="submit"><span class="visually-hidden">Send</span>${icon('send')}</button>
      </div>
    </form>
    <form class="upload" method="post" action="${convUrl}/upload" enctype="multipart/form-data" data-parts="${base}/uploads" data-done="${conv ? `${convUrl}/uploads/done` : `${base}/uploads/done-chat`}">
      ${csrfField(csrf)}
      <div class="upload-row no-js">
        <label for="f-files">Add files</label>
        <input id="f-files" name="files" type="file" multiple accept=".pdf,.csv,.tsv,.xlsx,application/pdf,text/csv">
        <button class="button secondary small" type="submit">Upload</button>
        <span class="hint">PDF, CSV or XLSX, up to ${FORM_UPLOAD_KB} KB at once</span>
      </div>
      <ul class="upload-progress" aria-live="polite" hidden></ul>
    </form>` : html`<p class="notice">I am not connected on this server yet. You can still add files on the <a href="${base}/library">library</a> page.</p>`}
  </div>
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
  <div class="bar"><h2>${doc.title}</h2><span>${unit} ${page}${doc.kind !== 'table' ? html` of ${total}` : ''}${closeLink(convUrl, html` data-pane="${convUrl}?open=none"`)}</span></div>
  ${quote && text !== null && !marked.found ? html`<p class="notice">The quoted words are not on this ${doc.kind !== 'table' ? 'page' : 'row'}.</p>` : ''}
  <div class="text">${text === null ? html`<p>There is no ${doc.kind !== 'table' ? 'page' : 'row'} ${page}.</p>` : text.trim() ? marked.parts : html`<p>This page has no readable text.</p>`}</div>
  <p class="pane-foot">${go(nos.prev, 'Previous')} ${go(nos.next, 'Next')} <a href="${base}/library/${doc.id}?page=${page}${quote ? `&q=${encodeURIComponent(quote)}` : ''}">Open in the reader</a></p>
</aside>`
  }
  if (open.kind === 'help') return html`<aside class="side paper" aria-label="What is this?">
  <div class="bar"><h2>${open.title}</h2><span>${closeLink(convUrl, html` data-pane="${convUrl}?open=none"`)}</span></div>
  <div class="pane-body"><article class="doc help-doc">${markdown(open.text, { doc: true })}</article></div>
</aside>`
  return html`<aside class="side paper" aria-label="Output">
  <div class="bar"><h2>${open.o.title}</h2><span>${closeLink(convUrl, html` data-pane="${convUrl}?open=none"`)}</span></div>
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
export const jobName = j => `${{ collect: 'Collection', papers: 'Paper search', stories: 'Story search', read: 'Reading job', make: 'Inkling job', review_refs: 'References', review_cites: 'Citing sentences', review_checks: 'Citation check', review_report: 'Review', code: 'Coding job', fetchlist: 'Fetching from a list', edition: 'Scheduled edition', trending: 'Daily briefs', fdarefresh: 'FDA study refresh' }[j.kind]} ${j.n}: ${j.title}`
const minutes = s => s < 90 ? 'about a minute' : s < 3600 * 1.5 ? `about ${Math.round(s / 60)} minutes` : `about ${(s / 3600).toLocaleString('en-US', { maximumFractionDigits: 1 })} hours`
export function jobState(j) {
  const unit = j.kind === 'collect' || j.kind === 'fetchlist' ? 'address' : j.kind === 'make' ? 'output' : j.kind === 'papers' ? 'row' : j.kind === 'stories' ? 'source' : j.kind === 'review_refs' ? 'reference list' : j.kind === 'review_cites' ? 'part of the paper' : j.kind === 'review_checks' ? 'cited work' : j.kind === 'review_report' ? 'step' : j.kind === 'code' ? 'row' : j.kind === 'fdarefresh' ? 'step' : 'document'
  const prog = `${j.done + j.failed} of ${plural(j.total, unit, { address: 'addresses', search: 'searches', 'part of the paper': 'parts of the paper', 'reference list': 'reference lists' }[unit] || `${unit}s`)}`
  switch (j.status) {
    case 'waiting': return 'Waiting for an owner to approve it, because it is large.'
    case 'queued': return j.line ? `In line${j.line.ahead ? `, after ${plural(j.line.ahead, 'other job')}` : ''}${j.line.seconds ? `; ${minutes(j.line.seconds)} to go` : ''}.` : 'In line.'
    case 'running': return `Running: ${prog}${j.line?.seconds ? `; ${minutes(j.line.seconds)} to go` : ''}.`
    case 'done': return `Finished ${day(j.finished_at)}: ${prog}${j.failed && (j.kind === 'stories' || j.kind === 'fdarefresh') ? `, ${j.failed} failed` : j.failed && j.kind === 'code' ? `, ${j.failed} not coded` : j.failed && j.kind !== 'papers' ? `, ${j.failed} not got` : ''}.`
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
${titleRow(jobName(j), 'job')}
<p${live ? html` class="reading-now" data-reload="8"` : ''}>${j.status === 'running' && j.total && ['papers', 'fetchlist', 'collect', 'stories'].includes(j.kind) ? pile(j.done + j.failed, j.total) : ''}<span>${jobState(j)}${live ? ' This page updates by itself.' : ''}</span></p>
${j.report && j.kind !== 'fdarefresh' && !(j.kind === 'stories' && results) ? html`<p>${j.report}</p>` : ''}
${live ? html`<form method="post" action="${base}/jobs/${j.n}/cancel">${csrfField(csrf)}<p class="actions"><button class="button secondary small" type="submit">Stop this job</button></p></form>` : ''}
${results || ''}
${j.kind === 'make' ? makeResult(base, items[0]) : j.kind === 'papers' || j.kind === 'stories' || ((j.kind === 'code' || j.kind === 'fetchlist') && !live) ? '' : html`<section class="block" aria-labelledby="items-h">
  <h2 id="items-h">${j.kind === 'collect' ? 'Addresses' : j.kind === 'fdarefresh' ? 'Steps' : 'Documents'}</h2>
  <table class="docs job-items">
    <thead><tr><th scope="col">${j.kind === 'collect' ? 'Address' : j.kind === 'fdarefresh' ? 'Step' : 'Document'}</th><th scope="col">${j.kind === 'fdarefresh' ? 'What it did' : 'State'}</th></tr></thead>
    <tbody>${shownItems.map(it => html`<tr>
      <td data-label="${j.kind === 'collect' ? 'Address' : j.kind === 'fdarefresh' ? 'Step' : 'Document'}">${it.url ? html`<a href="${it.url}" rel="noopener noreferrer" target="_blank">${shortUrl(it.url)}</a>` : it.doc_id ? html`<a href="${base}/library/${it.doc_id}">${it.label || `Document ${it.doc_id}`}</a>` : it.label}${it.label && it.url ? html`<span class="sub">${it.label}</span>` : ''}</td>
      <td data-label="${j.kind === 'fdarefresh' ? 'What it did' : 'State'}">${it.status === 'done' ? (it.reason ? `Done: ${it.reason}` : 'Done') : it.status === 'waiting' ? 'Not yet' : it.status === 'skipped' ? `Skipped: ${it.reason}` : j.kind === 'fdarefresh' ? `Could not be done: ${it.reason}` : `Not got: ${it.reason}`}</td>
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
// a coding job's answers: one row per row coded, each field's answer with its quote and the quote check
export function codingResults(base, j, set, answers, comparisons = []) {
  if (!set || !answers.length) return ''
  const mine = answers.filter(a => a.job_id === j.id)
  return html`<section class="block" aria-labelledby="res-h">
  <h2 id="res-h">The answers</h2>
  <p><a href="${base}/jobs/${j.n}/results.csv" download>Download as CSV</a> <span class="muted">(every row of the set coded so far)</span></p>
  ${comparisons.length ? html`<p>Compared with human codes: ${comparisons.map((c, k) => html`${k ? ', ' : ''}<a href="${base}/outputs/${c.id}">${c.title}</a>`)}</p>` : ''}
  <table class="docs codings">
    <thead><tr><th scope="col">${set.source === 'sheet' ? 'Row' : 'Document'}</th><th scope="col">Answers</th></tr></thead>
    <tbody>${mine.slice(0, SHOWN_ROWS).map(a => html`<tr>
      <td data-label="${set.source === 'sheet' ? 'Row' : 'Document'}"><a href="${base}/library/${a.doc_id}${a.row != null ? `?page=${a.row}` : ''}">${a.label}</a></td>
      <td data-label="Answers">${a.status === 'failed' ? html`<span class="muted">Not coded: ${a.reason}</span>` : html`<dl class="coded">${set.fields.map(f => { const v = a.values[f.name] || {}
        return html`<dt>${f.label}</dt><dd>${v.value ?? html`<span class="muted">The text does not say</span>`}${v.quote ? html`<span class="finding-quote">“${v.quote}” ${v.page ? html`<a href="${base}/library/${a.doc_id}?page=${v.page}&q=${encodeURIComponent(v.quote)}#quote">p. ${v.page}</a>` : ''}${v.found === 'missing' ? html` <span class="qcheck">not found in the document</span>` : ''}</span>` : ''}</dd>` })}</dl>${a.note ? html`<p class="muted">${a.note}</p>` : ''}`}</td>
    </tr>`)}</tbody>
  </table>
  ${mine.length > SHOWN_ROWS ? html`<p class="muted">The first ${SHOWN_ROWS.toLocaleString('en-US')} rows; the CSV has them all.</p>` : ''}
</section>`
}
// fetching from a list: one row per address and what happened to it
export function fetchResults(base, j, finds, outcomes) {
  if (!finds.length) return ''
  const count = {}
  for (const f of finds) count[f.outcome] = (count[f.outcome] || 0) + 1
  return html`<section class="block" aria-labelledby="res-h">
  <h2 id="res-h">Each address</h2>
  <p>${(t => t[0].toUpperCase() + t.slice(1))(Object.keys(outcomes).filter(k => count[k]).map(k => `${outcomes[k]}: ${count[k].toLocaleString('en-US')}`).join(' · '))}</p>
  <p><a href="${base}/jobs/${j.n}/results.csv" download>Download as CSV</a></p>
  <table class="docs fetch-finds">
    <thead><tr><th scope="col">Address</th><th scope="col">What happened</th></tr></thead>
    <tbody>${finds.slice(0, SHOWN_ROWS).map(f => html`<tr>
      <td data-label="Address" class="fetch-url">${f.doc_id ? html`<a href="${base}/library/${f.doc_id}">${f.url}</a>` : f.url}</td>
      <td data-label="What happened">${outcomes[f.outcome]}${f.reason && f.outcome !== 'not_approved' ? html`<span class="sub">${f.reason}</span>` : ''}</td>
    </tr>`)}</tbody>
  </table>
  ${finds.length > SHOWN_ROWS ? html`<p class="muted">The first ${SHOWN_ROWS.toLocaleString('en-US')} addresses; the CSV has them all.</p>` : ''}
</section>`
}
export function paperResults(base, j, rows) {
  if (!rows.length) return ''
  const shown = rows.slice(0, SHOWN_ROWS)
  const doiLink = d => html`<a href="https://doi.org/${d}" rel="noopener noreferrer" target="_blank">${d}</a>`
  return html`<section class="block" aria-labelledby="res-h">
  <h2 id="res-h">The papers</h2>
  <p><a href="${base}/jobs/${j.n}/results.csv" download>Download as CSV</a> <span class="muted">(every row, with its DOI)</span></p>
  <p><a href="${base}/jobs/${j.n}/references.bib" download>Download as BibTeX</a> <span class="muted">(a reference for every row)</span></p>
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
${titleRow('Library', 'library')}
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
  <h2 id="docs-h" class="counts">${docs.length ? 'Contents: ' + [counts.pdfs || !counts.webs ? plural(counts.pdfs, 'PDF') : '', counts.webs ? plural(counts.webs, 'web page') : '', plural(counts.tables, 'spreadsheet')].filter(Boolean).join(', ') : 'No documents yet'}</h2>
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
  <h2 id="rep-h">Upload history</h2>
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
<p class="crumb">${project.type === 'reviewer' ? html`<a href="${base}">Back to the critique</a> · ` : ''}<a href="${base}/library">Library</a></p>
${titleRow(doc.title, 'document', '', 'page-title reader-title')}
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
// nobody to give the project to: no member yet, or none who can open such a project
const heirless = members => members.length > 1 ? 'Only owners of the site can own this kind of project.' : 'Add the new owner under Members first. Once they accept, you can transfer the project to them.'
const ROLE_NAMES = { owner: 'Owner', ...ROLES }
export function settings({ user, csrf, flash, project, members, pending = [], heirs = [], copy = null, canEdit, canSetClaude, setBy, used, keys = [], errors = {}, values = {}, network = null, canSetNetwork = false, webPage = null, samples = null }) {
  const base = project.path
  return layout({ title: `Settings · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Settings', 'settings')}

<section class="block split first" aria-labelledby="type-h">
  <div><h2 id="type-h">Type of project</h2><p class="muted">Chosen when the project was started; it cannot be changed.</p></div>
  <div><p class="project-type">${typeIcon(project.type)}<strong>${TYPES[project.type].label}</strong></p><p class="muted">${TYPES[project.type].what}</p></div>
</section>
${samples ? html`<section class="block split" aria-labelledby="samples-h">
  <div><h2 id="samples-h">Sample reviews</h2>
    <p class="muted">${samples.length ? `Reviews in this project follow the form and voice of ${samples.length === 1 ? 'this review' : 'these reviews'}.` : 'Reviews are written in the Workshop’s own form. Upload reviews you have written and new ones will follow their form and voice instead.'} Their content is not reused. They stay in this project.</p></div>
  <div>${samples.length ? html`<ul class="rows compact">${samples.map(x => html`<li class="row"><span>${x.filename}<span class="sub">${x.words.toLocaleString('en-US')} words${x.created_by ? `, added by ${x.created_by}` : ''}, ${day(x.created_at)}</span></span>
    <form method="post" action="${base}/samples/remove" class="inline" data-confirm="Remove ${x.filename}?">${csrfField(csrf)}<input type="hidden" name="id" value="${x.id}"><button class="link-button danger" type="submit">Remove</button></form></li>`)}</ul>` : ''}
  <form method="post" action="${base}/samples" enctype="multipart/form-data" data-parts="${base}/uploads" data-done="${base}/samples/done">
    ${csrfField(csrf)}
    <div class="field"><label for="f-samples">${samples.length ? 'Add another review' : 'A review you wrote'}</label><input id="f-samples" name="files" type="file" multiple accept=".docx,.pdf,.txt,.md">
      <p class="hint">Word (.docx), PDF, text or Markdown.<span class="no-js"> Up to ${FORM_UPLOAD_KB} KB at once (a larger file needs JavaScript on).</span></p></div>
    <p class="actions"><button class="button secondary" type="submit">Add</button></p>
    <ul class="upload-progress" aria-live="polite" hidden></ul>
  </form></div>
</section>` : ''}
${['researcher', 'builder'].includes(project.type) ? html`<section class="block split" aria-labelledby="steps-h">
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
</section>` : ''}

${TYPES[project.type].ready ? html`<section class="block split" aria-labelledby="claude-h">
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
</section>` : ''}
${network?.on ? html`<section class="block split" aria-labelledby="net-h">
  <div><h2 id="net-h">Website</h2>
    <p class="muted">Anyone can open <a href="${network.address}" target="_blank" rel="noopener">${network.address}</a>. It runs on the project's computer, which can reach the public internet. On since ${day(network.set_at)}${network.by ? `, turned on by ${network.by}` : ''}.</p></div>
  ${canSetNetwork ? html`<form method="post" action="${base}/settings/network" data-confirm="Turn off the website and the internet for ${project.name}?">
    ${csrfField(csrf)}<input type="hidden" name="on" value="0">
    <p class="actions"><button class="button secondary" type="submit">Turn off</button></p>
  </form>` : html`<div></div>`}
</section>` : ''}
${webPage ? html`<section class="block split" aria-labelledby="web-h">
  <div><h2 id="web-h">${network?.on ? 'Published page' : 'Website'}</h2>
    <p class="muted">Anyone can open <a href="${webPage.address}" target="_blank" rel="noopener">${webPage.address}</a>. Published by ${webPage.by_name}, ${day(webPage.at)}.</p></div>
  <form method="post" action="${base}/settings/page" data-confirm="Take ${webPage.address} off the web?">
    ${csrfField(csrf)}
    <p class="actions"><button class="button secondary" type="submit">Take it down</button></p>
  </form>
</section>` : ''}
${network && !network.on && canSetNetwork ? html`<section class="block split" aria-labelledby="net-h">
  <div><h2 id="net-h">Internet access</h2>
    <p class="muted">Off. When on, the project's computer can reach the public internet, and can run a website that keeps what its visitors add.</p></div>
  <form method="post" action="${base}/settings/network">
    ${csrfField(csrf)}<input type="hidden" name="on" value="1">
    <p class="actions"><button class="button" type="submit">Turn on</button></p>
  </form>
</section>` : ''}
${keys.length ? html`<section class="block split" aria-labelledby="keys-h">
  <div><h2 id="keys-h">Keys</h2><p class="muted">Keys members entered for a service. Only the last four characters are shown; the assistant never sees them.</p></div>
  <ul class="rows compact">${keys.map(k => html`<li class="row"><span>${k.name}<span class="sub">Ends in ${k.last4}${k.added_by ? `, added by ${k.added_by}` : ''}, ${day(k.added_at)}</span></span>
    <form method="post" action="${base}/keys/remove" class="inline" data-confirm="Remove the ${k.name} key?">${csrfField(csrf)}<input type="hidden" name="service" value="${k.service}"><button class="link-button danger" type="submit">Remove</button></form></li>`)}</ul>
</section>` : ''}

<section class="block split" aria-labelledby="mem-h">
  <div><h2 id="mem-h">Members</h2><p class="muted">Members and editors see and add to everything in the project, conversations included.${network?.on ? ' On the site, only editors and the owner add to what it keeps.' : ''}</p></div>
  <div>
    <ul class="rows compact">${members.map(m => html`<li class="row"><span>${m.name}${m.id === user.id ? html` <span class="muted">(you)</span>` : ''}<span class="sub">${m.email}</span></span>
      <span class="member-tools"><span class="muted">${ROLE_NAMES[m.role]}</span>${canEdit && m.role !== 'owner' ? html`<form method="post" action="${base}/members/role" class="inline">${csrfField(csrf)}<input type="hidden" name="user" value="${m.id}"><input type="hidden" name="role" value="${m.role === 'editor' ? 'member' : 'editor'}"><button class="link-button" type="submit">${m.role === 'editor' ? 'Make a member' : 'Make an editor'}</button></form>
        <form method="post" action="${base}/members/remove" class="inline" data-confirm="Remove ${m.name} from ${project.name}?">${csrfField(csrf)}<input type="hidden" name="user" value="${m.id}"><button class="link-button danger" type="submit">Remove</button></form>` : ''}${!canEdit && m.id === user.id ? html`<form method="post" action="${base}/leave" class="inline" data-confirm="Leave ${project.name}?">${csrfField(csrf)}<button class="link-button" type="submit">Leave</button></form>` : ''}</span></li>`)}${pending.map(i => html`<li class="row"><span>${i.email}<span class="sub">Invited as ${i.role === 'editor' ? 'an editor' : 'a member'}, ${day(i.created_at)}</span></span>
      <span class="member-tools"><span class="muted">Pending</span><form method="post" action="${base}/members/withdraw" class="inline" data-confirm="Withdraw the invitation to ${i.email}?">${csrfField(csrf)}<input type="hidden" name="invitation" value="${i.id}"><button class="link-button danger" type="submit">Withdraw</button></form></span></li>`)}</ul>
    ${canEdit ? html`<form method="post" action="${base}/members/invite#mem-h" class="add-member" novalidate>
      ${csrfField(csrf)}
      ${field({ name: 'email', label: 'Email', type: 'email', value: values.email ?? '', error: errors.email, required: true, attrs: 'autocomplete="off"' })}
      <div class="field"><label for="f-role">Role</label><select id="f-role" name="role">${Object.entries(ROLES).map(([k, v]) => html`<option value="${k}"${values.role === k ? html` selected` : ''}>${v}</option>`)}</select></div>
      <p class="actions"><button class="button" type="submit">Add member</button></p>
    </form>` : ''}
  </div>
</section>

${copy ? html`<section class="block split" aria-labelledby="copy-h">
  <div><h2 id="copy-h">Email me a copy</h2><p class="muted">${copy === 'off' ? `Get each edition of the newsletter at ${user.email} when it comes out.` : `Each edition of the newsletter is emailed to you at ${user.email} when it comes out.`}</p></div>
  ${copy === 'theirs' ? html`<div></div>` : html`<form method="post" action="${base}/settings/copy">
    ${csrfField(csrf)}<input type="hidden" name="on" value="${copy === 'on' ? '0' : '1'}">
    <p class="actions"><button class="button${copy === 'on' ? ' secondary' : ''}" type="submit">${copy === 'on' ? 'Turn off' : 'Turn on'}</button></p>
  </form>`}
</section>` : ''}

${canEdit ? html`<section class="block split" aria-labelledby="own-h">
  <div><h2 id="own-h">Transfer ownership</h2><p class="muted">The owner adds and removes people and can rename or delete the project. Its address moves to the new owner's name, and links to the old one still lead there.${copy === 'theirs' ? ' The newsletter will be emailed to them and use their Claude allowance. If you stay a member, you keep getting it too.' : ''}</p></div>
  ${heirs.length ? html`<form method="post" action="${base}/transfer" data-confirm="Transfer ${project.name}? Only the new owner can transfer it back.">
    ${csrfField(csrf)}
    <div class="field"><label for="f-heir">New owner</label><select id="f-heir" name="user">${heirs.map(m => html`<option value="${m.id}">${m.name} (${m.email})</option>`)}</select></div>
    <p><label class="check-line stay"><input type="checkbox" name="stay" value="1" checked> Stay a member</label></p>
    <p class="actions"><button class="button secondary" type="submit">Transfer ownership</button></p>
  </form>` : html`<p class="muted">${heirless(members)}</p>`}
</section>` : ''}

${canEdit ? html`
${TYPES[project.type].ready ? html`<section class="block split" aria-labelledby="db-h">
  <div><h2 id="db-h">The project's database</h2><p class="muted">${project.type === 'reporter' ? 'One file with everything in the project: the conversations, the brief, the sources, every story found, and the editions with their designs.' : 'One file with everything in the project: the files you added, their text, the conversations, the question, the plan, the sources and the lab notebook.'} It opens in any SQLite program.</p></div>
  <div><p class="actions"><a class="button secondary" href="${base}/settings/download">Download the database</a></p></div>
</section>` : ''}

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
</section>` : html`<p class="muted block-note">${project.owner_name || 'The owner'} owns this project and can download its database.</p>`}` })
}

// ---- the Sources page (Luke, Dec 29, 2026: the source list "should be one of the sub-tabs of the project so you can
// view it and see what pending sources need decisions (a column of in/out/to decide on left)"; Dec 30: "sources can
// change but it should be registered. The source table should have a column of what phase or event added the source").
// One table of every source of the project, under the headings the conversation's tables use, what is to decide first;
// "Take in" and "Leave out" work on any ticked row, decided or not. The answer to a press stands under the buttons.
const DECISION = { proposed: 'To decide', approved: 'In', declined: 'Out' }
const SHOWN = [['', 'All'], ['to-decide', 'To decide'], ['in', 'In'], ['out', 'Out']]
const SHOW_STATUS = { 'to-decide': 'proposed', in: 'approved', out: 'declined' }
export function sources({ user, csrf, flash, project, list, states, conversations, show = '' }) {
  const base = project.path
  const n = st => list.filter(p => p.status === st).length
  const shown = show ? list.filter(p => p.status === SHOW_STATUS[show]) : list
  const order = { proposed: 0, approved: 1, declined: 2 }
  const areas = new Map()
  for (const p of shown) { const a = p.area || ''; if (!areas.has(a)) areas.set(a, []); areas.get(a).push(p) }
  for (const ps of areas.values()) ps.sort((a, b) => order[a.status] - order[b.status] || a.id - b.id)
  const row = p => {
    const link = JSON.parse(p.links || '[]')
    const about = [p.location, p.estimate, p.online === 'no' ? 'Not online' : p.online === 'partly' ? 'Partly online' : ''].filter(Boolean).join(' · ')
    const state = states.get(p.id)
    const where = p.conversation_id ? html`<a href="${base}/chat/${p.conversation_id}#source-${p.id}">${day(p.created_at)}${conversations.get(p.conversation_id) ? `, in “${conversations.get(p.conversation_id)}”` : ''}</a>` : day(p.created_at)
    return html`<tr id="src-${p.id}" class="${p.status}">
      <td class="pick"><input type="checkbox" name="s${p.id}" value="1" id="src-pick-${p.id}" aria-label="${p.title}"></td>
      <td class="decision" data-label="Decision">${DECISION[p.status]}${p.decided_by ? html`<span class="sub">${p.decided_by}, ${day(p.decided_at)}</span>` : ''}</td>
      <td class="what" data-label="Source">${link.length ? html`<a href="${link[0]}" rel="noopener noreferrer" target="_blank">${p.title}</a>` : html`<span class="t">${p.title}</span>`}${about ? html`<span class="sub">${about}</span>` : ''}</td>
      <td class="why" data-label="Why">${p.why}</td>
      <td class="added" data-label="Added">${p.added_for || 'Proposed'}<span class="sub">${where}</span></td>
      <td class="state" data-label="Collected">${state ? html`${state.say}${state.why ? html`<span class="sub">${state.why}</span>` : ''}` : p.status === 'approved' ? 'Not collected yet' : ''}</td>
    </tr>`
  }
  const count = `${plural(list.length, 'source')}: ${n('proposed')} to decide, ${n('approved')} in, ${n('declined')} out.`
  return layout({ title: `Sources · ${project.name}`, user, csrf, flash: '', nav: 'home', wide: true, body: html`
${titleRow('Sources', 'sources')}
${list.length ? html`<p class="sources-where">${count}</p>
<p class="sources-show">${SHOWN.map(([k, label]) => html`<a href="${base}/sources${k ? `?show=${k}` : ''}"${show === k ? html` aria-current="page"` : ''}>${label}</a>`)}</p>
${shown.length ? html`<form method="post" action="${base}/sources" class="all-sources-form">
  ${csrfField(csrf)}<input type="hidden" name="show" value="${show}">
  <table class="docs all-sources">
    <thead><tr><th scope="col"><span class="visually-hidden">Choose</span></th><th scope="col">Decision</th><th scope="col">Source</th><th scope="col">Why it bears on the question</th><th scope="col">Added</th><th scope="col">Collected</th></tr></thead>
    ${[...areas].map(([a, ps]) => html`<tbody>${a ? html`<tr class="area"><th colspan="6" scope="rowgroup">${a}</th></tr>` : ''}${ps.map(row)}</tbody>`)}
  </table>
  <p class="sources-do"><button class="button small" type="submit" name="act" value="in">Take in</button><button class="button secondary small" type="submit" name="act" value="out">Leave out</button><span class="muted">for the sources you ticked. Collecting is started in the conversation.</span></p>
  ${flash ? html`<p class="notice said" role="status">${flash}</p>` : ''}
</form>` : html`<p>None of the sources ${show === 'to-decide' ? 'waits for a decision' : show === 'in' ? 'is in' : 'is out'}.</p>${flash ? html`<p class="notice said" role="status">${flash}</p>` : ''}`}`
  : html`<p>No sources yet. When the assistant proposes sources in a conversation, every one of them is listed here, with what was decided about it.</p>`}` })
}

// ---- the decision log, newest first. Read only: entries are never changed or removed.
export function decisions({ user, csrf, flash, project, decisions }) {
  const base = project.path
  // a decision about sources (logSources in lib/research/store.mjs) leads to the list of them all
  const onSources = d => d.kind === 'decision' && !d.why && /^(Took in|Left out) \d+ sources?( that (was|were) (in|out))?: /.test(d.decision)
  const where = d => [onSources(d) ? html` · <a href="${base}/sources">Sources</a>` : '', !d.conversation_id ? '' : html` · <a href="${base}/chat/${d.conversation_id}${d.message_id ? `#m-${d.message_id}` : ''}">${d.message_id ? 'Where it was decided' : 'The conversation'}</a>`]
  return layout({ title: `Lab Notebook · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Lab Notebook', 'notebook')}
${decisions.length ? html`<ol class="decisions">${decisions.map(d => html`<li class="decision" id="d-${d.id}">
  <p class="decision-what">${d.decision}</p>
  ${d.why ? html`<p class="decision-why">${d.why}</p>` : ''}
  <p class="decision-who">${d.decided_by}, ${when(d.decided_at)}${where(d)}</p>
  ${d.plan_before ? html`<details class="decision-plan"><summary>${d.kind === 'plan_signed' ? 'The plan as approved' : 'The plan before'}</summary>
    <div class="answer plan">${markdown(d.plan_before, { base })}</div></details>` : ''}
</li>`)}</ol>` : html`<p>Nothing in the lab notebook yet. When you decide something about the data or the method in a conversation, the assistant records it here, and every change to the plan is kept here too.</p>`}` })
}
