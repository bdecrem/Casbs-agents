// Reporter's pages: the conversation, the editions, the stories, the brief, and a story search's results on the job
// page. The look is in public/site.css; this file only says what is on each page.
import { html } from '../html.mjs'
import { icon } from '../icons.mjs'
import { layout, csrfField, formError, day, when, titleRow, helpLink, closeLink } from '../views.mjs'
import { markdown } from '../research/markdown.mjs'
import { kind, stepLi, liveAnswer, answerText, waitingLine, foldSteps, foldTable, tableActions, decidedLine, isGoAhead, allDeclined, INSTEAD } from './researcher.mjs'
import { STORY_SERVICES } from '../fideaux.mjs'
import { PARTS } from '../reporter/store.mjs'
import { rangeWords } from '../reporter/edition.mjs'
import { longDay, shortDay } from '../reporter/email.mjs'
import { GREETING } from '../reporter/agent.mjs'
import { countWords } from '../reporter/concepts.mjs'
import { recipientOf } from '../reporter/schedule.mjs'
import { conceptsHtml } from './designs.mjs'
import { REASONS } from '../reporter/votes.mjs'
import { narrated, worthALine, eventOf } from '../work-line.mjs'

const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`
const paras = t => String(t || '').split(/\n{2,}/).filter(x => x.trim()).map(p => html`<p>${p.split('\n').map((l, i) => i ? [html`<br>`, l] : l)}</p>`)
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }

// a step line: plain, or with its words a link (an edition, a job)
// a link to an archive (an edition, the brief, the stories, a job) opens it in the pane beside the conversation
const archived = h => /\/(editions\/\d+|brief|stories|jobs\/\d+|claims\/\d+|briefs\/\d+)$/.test(h)
const stepHtml = s => typeof s === 'string' ? stepLi(s, s) : s.said ? html`<li class="said">${s.said}</li>` : stepLi(s, html`<a href="${s.href}"${archived(s.href) ? html` data-pane="${s.href}?pane=1"` : ''}>${s.text}</a>`, archived(s.href) ? 'to-archive' : '')
// All of it is one line above the answer: what was made stands under the answer itself (the draft, the designs, what waits
// for a yes), and a search for stories reports in a line of its own when it ends.
function stepsHtml(steps) {
  const list = xs => xs.length ? html`<ul class="msg-steps">${xs.map(stepHtml)}</ul>` : ''
  return foldSteps(worthALine(steps), [], list)
}

// what a source is, in plain words; its exact query or address is folded away under it
export const sourceKind = s => s.service === 'feed' ? `Feed from ${hostOf(s.url) || 'the web'}` : `Studies on ${STORY_SERVICES[s.service]?.name || s.service}`
const sourceSub = (s, more = '') => html`<span class="sub">${sourceKind(s)}${more}</span><details class="exact"><summary>${s.service === 'feed' ? 'Address' : 'Exact search'}</summary>${s.query ?? s.url}</details>`

// The sources proposed in one answer (in the code: searches): one table like Researcher's sources, a check box on each row, Select all, and one
// button that approves the ticked ones and tells the agent to go on (Bart, Dec 17: the searches were cards with a
// button each, and approving them "does not seem to initiate an action").
function searchesHtml(list, { csrf, convUrl }) {
  const key = list[0].id
  const open = list.filter(p => p.status === 'proposed' && !p.retired_at)
  const state = p => p.retired_at ? 'Retired' : p.status === 'approved' ? 'Approved' : p.status === 'declined' ? 'Declined' : ''
  const row = p => {
    const s = JSON.parse(p.spec)
    return html`<tr id="search-${p.id}" class="${p.retired_at ? 'retired' : p.status}">
      <td class="pick">${p.status === 'proposed' && !p.retired_at ? html`<input type="checkbox" name="s${p.id}" value="1" aria-label="${s.label}"${list.some(x => x.status === 'approved') ? '' : html` checked`}>` : p.status === 'approved' && !p.retired_at ? icon('approved', { cls: 'tick' }) : ''}</td>
      <td class="what"><span class="t">${s.label}</span>${sourceSub(s, s.replaces ? ', in place of an earlier source' : '')}</td>
      <td class="why">${p.why || ''}</td>
      <td class="state">${state(p)}</td>
    </tr>`
  }
  const approved = list.filter(p => p.status === 'approved').length
  const all = plural(list.length, 'source'), count = [all, approved ? `${approved} approved` : ''].filter(Boolean).join(', ')
  const line = approved ? `${approved === list.length ? all : `${approved} of ${all}`}. Approved.` : `${all}. Declined.`
  return foldTable(approved > 0 || !open.length, line, html`<form class="sources" id="searches-${key}" method="post" action="${convUrl}/searches" data-sources>
    ${csrfField(csrf)}<input type="hidden" name="table" value="${key}">
    <div class="sources-bar">
      ${open.length ? html`<label class="pick-all js-only" hidden><input type="checkbox" data-all> ${approved ? 'Select the rest' : 'Select all'}</label>` : ''}
      <span class="sources-count">${count}</span>
    </div>
    <table>
      <colgroup><col class="c-pick"><col class="c-what"><col><col class="c-state"></colgroup>
      <thead class="visually-hidden"><tr><th scope="col">Choose</th><th scope="col">Source</th><th scope="col">Why</th><th scope="col">State</th></tr></thead>
      <tbody>${list.map(row)}</tbody>
    </table>
    ${tableActions(open, approved)}
  </form>`)
}

// a proposed schedule, with the buttons while nobody has decided. Without a zone of its own, Approve sends the zone
// of the approver's browser (site.js fills in [data-tz], and its name in [data-tz-name]).
function scheduleHtml(p, csrf, base, { email = '', gets = null, setup = false } = {}) {
  const s = JSON.parse(p.spec)
  const decided = p.status === 'approved' ? `Approved by ${p.decided_by}, ${day(p.decided_at)}` : p.status === 'declined' ? `Declined by ${p.decided_by}, ${day(p.decided_at)}` : ''
  return html`<li class="proposal" id="schedule-${p.id}">
    <p class="proposal-title">${p.title}${s.tz ? '' : html`<span data-tz-name>, in your time zone</span>`}</p>
    ${p.status === 'proposed' ? html`<p class="muted">${gets && gets.email !== email ? `Each edition is emailed to ${gets.name}.` : `Each edition is emailed to you${email ? ` at ${email}` : ''}.`}${setup ? ' The first one comes once we have settled the rest.' : ''}</p>
    <div class="proposal-actions">
      <form method="post" action="${base}/schedules/${p.id}/approve" class="inline">${csrfField(csrf)}${s.tz ? '' : html`<input type="hidden" name="tz" value="" data-tz>`}<button class="button small" type="submit">Approve</button></form>
      <form method="post" action="${base}/schedules/${p.id}/decline" class="inline">${csrfField(csrf)}<button class="button secondary small" type="submit">Decline</button></form>
    </div>` : html`<p class="proposal-decided">${decided}</p>`}
  </li>`
}

// a proposed format, shown whole, with the buttons while nobody has decided
function formatHtml(p, csrf, base) {
  const s = JSON.parse(p.spec)
  const decided = p.status === 'approved' ? `Approved by ${p.decided_by}, ${day(p.decided_at)}` : p.status === 'declined' ? `Declined by ${p.decided_by}, ${day(p.decided_at)}` : ''
  return html`<li class="proposal" id="format-${p.id}">
    <p class="proposal-title">The format</p>
    ${paras(s.mix)}${s.writing ? paras(s.writing) : ''}
    ${p.status === 'proposed' ? html`<div class="proposal-actions">
      <form method="post" action="${base}/formats/${p.id}/approve" class="inline">${csrfField(csrf)}<button class="button small" type="submit">Approve</button></form>
      <form method="post" action="${base}/formats/${p.id}/decline" class="inline">${csrfField(csrf)}<button class="button secondary small" type="submit">Decline</button></form>
    </div>` : html`<p class="proposal-decided">${decided}</p>`}
  </li>`
}

// the schedule on the Editions page: when the next edition comes and to whom, the last one that did not come, and
// pause or resume, stop, and other days or another hour
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
function scheduleBlock(v, csrf, base) {
  if (!v) return html`<p class="schedule-line">Editions come only when you ask for one. To have each one emailed to you on a schedule, agree the days and the hour in the <a href="${base}">conversation</a>.</p>`
  const order = [1, 2, 3, 4, 5, 6, 0]
  return html`<section class="schedule" aria-label="Schedule">
  <p class="schedule-line">${v.line}</p>
  ${v.last ? html`<p class="schedule-last">${v.last}</p>` : ''}
  <div class="edition-actions">
    <form method="post" action="${base}/schedule/${v.status === 'paused' ? 'resume' : 'pause'}" class="inline">${csrfField(csrf)}<button class="button small${v.status === 'paused' ? '' : ' secondary'}" type="submit">${v.status === 'paused' ? 'Resume' : 'Pause'}</button></form>
    <details class="schedule-change"><summary>Change the schedule</summary>
      <form method="post" action="${base}/schedule/change">${csrfField(csrf)}
        <fieldset class="days"><legend class="visually-hidden">Days</legend>${order.map(i => html`<label class="check-line"><input type="checkbox" name="d${i}" value="1"${v.days.includes(i) ? html` checked` : ''}> ${DAY_SHORT[i]}</label>`)}</fieldset>
        <p class="schedule-time"><label for="f-time">Hour</label> <input id="f-time" type="time" name="time" value="${v.time}" required> <span class="muted">${v.zone}</span></p>
        <button class="button small" type="submit">Save</button>
      </form>
      <form method="post" action="${base}/schedule/stop" data-confirm="Stop the schedule? No edition comes on its own until a new one is agreed.">${csrfField(csrf)}<button class="button secondary small" type="submit">Stop for good</button></form>
    </details>
  </div>
</section>`
}

// the conversation, turn by turn
// A draft, whole, in the conversation (Bart, Dec 21: "you change the real thing"): its thumbs work here as on its page.
function draftHtml(e, csrf, base, comes) {
  return html`<section class="draft" id="draft-${e.n}" aria-label="Edition ${e.n}">
  <iframe class="draft-frame" src="${base}/editions/${e.n}/email" title="Edition ${e.n}" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" data-votes="${csrf}" loading="lazy"></iframe>
  <p class="design-on"><a href="${base}/editions/${e.n}">Edition ${e.n}</a>${e.status === 'final' ? ', final.' : `, a draft for ${longDay(e.date)}.`}${comes(e) ? ` ${comes(e)}` : ''}</p>
</section>`
}
// the edition a message wrote, or drew again in a design someone chose
const REDRAWN = /^Edition (\d+) is now in the design /
export const editionIn = m => m.kind === 'said' ? m.author === 'Reporter' && REDRAWN.exec(m.shown || '')?.[1] : JSON.parse(m.steps || '[]').map(s => /^(Wrote edition \d+|Changed edition \d+|Changed the design|Chose the design )/.test(s?.text || '') && /\/editions\/(\d+)$/.exec(s.href)?.[1]).filter(Boolean).at(-1)
// what the conversation shows whole: `e` and the message that made the newest draft, or `r` and the newest round
export function newestShown(messages, edition, round) {
  let newest = null
  for (const m of messages) {
    const n = editionIn(m)
    if (n && edition(Number(n))) newest = `e${m.id}`
    for (const s of JSON.parse(m.steps || '[]')) if (s?.round && round(s.round)) newest = `r${s.round}`
  }
  return newest
}
export function threadHtml(messages, proposals, csrf, base, rounds = [], inForce = null, opts = {}) {
  const byMessage = new Map()
  for (const p of proposals) { if (!byMessage.has(p.message_id)) byMessage.set(p.message_id, []); byMessage.get(p.message_id).push(p) }
  const roundById = new Map(rounds.map(r => [r.id, r]))
  const out = []
  let steps = [], asks = [], drawn = [], draft = null
  // one draft or design is shown whole, the newest; what came before it is a line
  const editions = opts.editions || new Map()
  const newest = newestShown(messages, n => editions.has(n), id => roundById.has(id))
  const asides = narrated(messages)
  // what waits for a yes comes last in its turn, under the answer that asks for it (Bart, Dec 21)
  const flushAsks = () => {
    const searches = asks.filter(p => p.kind === 'search'), others = asks.filter(p => p.kind !== 'search')
    if (others.length) out.push(html`<ul class="proposals">${others.map(p => p.kind === 'schedule' ? decidedLine(p.title, p, scheduleHtml(p, csrf, base, opts)) : decidedLine('The format', p, formatHtml(p, csrf, base)))}</ul>`)
    if (searches.length) out.push(searchesHtml(searches, { csrf, ...opts }))
    for (const { round, pick } of drawn) out.push(conceptsHtml(roundById.get(round), csrf, base, inForce, { pick, open: newest === `r${round}` }))
    if (draft) out.push(draftHtml(draft, csrf, base, opts.comes || (() => '')))
    asks = []; drawn = []; draft = null
  }
  const flush = () => {
    if (!steps.length) return
    out.push(stepsHtml(steps))
    for (const s of steps) if (s?.round && roundById.has(s.round) && !drawn.some(d => d.round === s.round)) drawn.push(s)
    steps = []
  }
  const say = text => { if (text) out.push(html`<div class="msg msg-agent"><div class="answer">${markdown(text, { base })}</div></div>`) }
  for (const m of messages) {
    if (m.kind === 'said') { flush(); flushAsks() }
    if (newest === `e${m.id}`) draft = editions.get(Number(editionIn(m)))
    if (m.kind === 'said') {
      if (isGoAhead(m)) continue
      if (m.author === 'Reporter' || m.author === 'News Check') {
        const e = eventOf(m, base)
        out.push(html`<div class="msg-event">${kind('report')}<p>${e.href ? html`<a href="${e.href}" data-pane="${e.href}?pane=1">${e.text}</a>` : e.text}</p></div>`)
      } else out.push(html`<div class="msg msg-person" id="m-${m.id}"><p class="msg-who">${m.author}</p><div class="msg-body">${paras(m.shown)}</div></div>`)
      continue
    }
    if (m.kind === 'results') { steps.push(...JSON.parse(m.steps || '[]')); continue }
    if (m.kind === 'error') {
      flush()
      say(m.content ? answerText(JSON.parse(m.content)) : '')
      out.push(html`<p class="msg-error" role="alert">${m.shown}</p>`)
      continue
    }
    steps.push(...JSON.parse(m.steps || '[]'))
    const text = answerText(JSON.parse(m.content || '[]'))
    if (text && asides.has(m.id)) steps.push({ said: text })
    else if (text) { flush(); say(text) }
    asks.push(...(byMessage.get(m.id) || []).filter(p => ['search', 'schedule', 'format'].includes(p.kind)))
  }
  flush()
  const declined = allDeclined(asks) && !opts.live
  flushAsks()
  if (declined) say(INSTEAD)
  return out
}

// a job is running and the assistant goes on when it ends: the same moving blocks as while it answers, so the page does
// not look finished (site.js keeps the words up to date)
const workingHtml = w => html`<div class="live-answer"><p class="working" role="status"><span class="hop" aria-hidden="true"><i></i><i></i><i></i></span><a class="verb" href="${w.href}" data-pane="${w.href}?pane=1" data-working>${w.text}</a></p></div>`

export function conversation({ user, csrf, flash, project, conv, messages, proposals, rounds = [], inForce = null, editions = new Map(), comes, connected, live = null, working = null, where = null, help = null, error = '' }) {
  const base = project.path
  const convUrl = conv ? `${base}/chat/${conv.id}` : base
  const empty = !messages.length && !live
  const side = help ? html`<aside class="side paper" aria-label="What is this?">
  <div class="bar"><h2>${help.title}</h2><span>${closeLink(convUrl, html` data-pane="${convUrl}?open=none"`)}</span></div>
  <div class="pane-body"><article class="doc help-doc">${markdown(help.text, { doc: true })}</article></div>
</aside>` : null
  return layout({ title: project.name, user, csrf, nav: 'home', fill: true, side, body: html`
<div class="convo-top"><h1>${project.name}</h1>${where ? html`<a class="where" href="${where.href}" data-pane="${where.href}?pane=1">${where.text}</a>` : ''}<span class="convo-tools">${helpLink('newsletter', `${convUrl}?open=help:newsletter`)}</span></div>
<section class="chat${empty ? ' empty' : ''}" aria-label="Conversation with the assistant"${conv && !live && working ? html` data-watch="${convUrl}/live" data-last="${messages.at(-1)?.id || 0}"` : ''}>
  <div class="thread" id="thread">
    ${empty ? html`<div class="msgs"><div class="msg msg-agent"><div class="answer"><p>${GREETING}</p></div></div></div>` : ''}
    <div class="msgs">${threadHtml(messages, proposals, csrf, base, rounds, inForce, { convUrl, connected, live, editions, comes, email: user.email, gets: recipientOf(project.id), setup: /^Step /.test(where?.text || '') })}</div>
    ${live ? liveAnswer(live, `${convUrl}/live`) : working ? workingHtml(working) : ''}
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
      <textarea id="f-text" name="text" rows="1" required placeholder="${empty ? 'Describe the newsletter' : 'Write to me'}"></textarea>
      <div class="composer-row">
        <button class="send" type="submit"><span class="visually-hidden">Send</span>${icon('send')}</button>
      </div>
    </form>` : html`<p class="notice">I am not connected on this server yet.</p>`}
  </div>
</section>
` })
}

// ---- editions
const bySchedule = e => e.final_by === 'the schedule'      // emailed at its time, which makes it final (schedule.mjs)
export function editions({ user, csrf, flash, project, list, schedule = null, comes = () => '' }) {
  const base = project.path
  return layout({ title: `Editions · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Editions', 'editions')}
${scheduleBlock(schedule, csrf, base)}
${list.length ? html`<ol class="stories">${list.map(e => html`<li class="story">
  <p class="story-title"><a href="${base}/editions/${e.n}">Edition ${e.n}: ${e.subject}</a></p>
  <p class="muted">${longDay(e.date)} · ${e.status !== 'final' ? `Draft.${comes(e) ? ` ${comes(e)}` : ''}` : bySchedule(e) ? 'Sent' : 'Final'}</p>
</li>`)}</ol>` : html`<p>No editions yet. Ask for one in the <a href="${base}">conversation</a> once the brief and the sources are agreed.</p>`}` })
}

export function edition({ user, csrf, flash, project, e, mail, comes = '' }) {
  const base = project.path
  const state = e.status === 'final' ? bySchedule(e) ? `Sent ${day(e.final_at)}` : `Final, marked by ${e.final_by} on ${day(e.final_at)}` : `Draft, written ${when(e.created_at)}${e.version > 1 ? ` (version ${e.version})` : ''}`
  return layout({ title: `Edition ${e.n} · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
<p class="crumb"><a href="${base}/editions">Editions</a></p>
${titleRow(`Edition ${e.n}`, 'edition')}
<p class="edition-meta">${longDay(e.date)} · ${state}</p>
${comes ? html`<p class="edition-subject">${comes}</p>` : ''}
<p class="edition-subject"><span class="muted">Subject:</span> ${e.subject}</p>
<div class="edition-actions">
  <form method="post" action="${base}/editions/${e.n}/send" class="inline">${csrfField(csrf)}<button class="button secondary small" type="submit"${mail ? '' : html` disabled`}>Email me a copy now</button></form>
  ${e.status === 'draft' && !comes ? html`<form method="post" action="${base}/editions/${e.n}/final" class="inline" data-confirm="Mark edition ${e.n} as final? Its stories then count as used, and this cannot be undone.">${csrfField(csrf)}<button class="button secondary small" type="submit">Mark as final</button></form>` : ''}
  <a href="${base}">Ask for changes in the conversation</a>
</div>
${mail ? '' : html`<p class="muted">Email is not set up on this server yet, so the edition can only be read here.</p>`}
<iframe class="edition-frame" src="${base}/editions/${e.n}/email" title="Edition ${e.n} as an email" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" data-votes="${csrf}" loading="lazy"></iframe>
<section class="block" aria-labelledby="acc-h">
  <h2 id="acc-h">What was found and left out</h2>
  ${paras(e.account)}
</section>` })
}

// ---- a thumb pressed in an email: opened with ?v=, the form that saves it (site.js sends it at once; the button is for a
// browser without scripts); after that the vote, a reason for a thumbs down, and changing it
// Bart, Dec 22: "make that widget a little prettier - maybe stylize it like a card". The card carries the picture at the top
// of the edition it came from, so it is each newsletter's own.
export function vote({ user, csrf, ref, headline, newsletter, mine, asked, picture = null }) {
  const send = (v, label, { reason = '', cls = 'button secondary small', auto = false } = {}) => html`<form method="post" action="/vote/${ref}" class="inline"${auto ? html` data-send-now` : ''}>${csrfField(csrf)}<input type="hidden" name="vote" value="${v}">${reason ? html`<input type="hidden" name="reason" value="${reason}">` : ''}<button class="${cls}" type="submit">${label}</button></form>`
  const saving = asked && mine?.vote !== asked
  const way = saving ? asked : mine?.vote
  const other = mine?.vote === 'up' ? 'down' : 'up'
  return layout({ title: 'Your vote', user, csrf, noindex: true, body: html`<section class="vote-card">
  ${picture ? html`<img class="vote-top" src="${picture}" alt="">` : ''}
  <div class="vote-body">
    ${way ? html`<span class="vote-thumb ${way}">${icon('thumb', { size: 30 })}</span>` : ''}
    <h1>${saving ? `Thumbs ${asked}?` : mine ? `Thumbs ${mine.vote}, saved` : 'No vote'}</h1>
    <p class="vote-story">${headline}</p>
    <p class="muted">${newsletter}</p>
    ${saving ? html`<div class="vote-actions">${send(asked, `Save thumbs ${asked}`, { cls: 'button', auto: true })}</div>` : html`
    ${mine?.vote === 'down' ? mine.reason ? html`<p class="vote-why">${REASONS[mine.reason]}.</p>` : html`<p class="vote-why">What was wrong with it?</p>
    <div class="vote-actions">${Object.entries(REASONS).map(([k, label]) => send('down', label, { reason: k }))}</div>` : ''}
    ${mine ? html`<div class="vote-actions quiet">${send(other, `Change to thumbs ${other}`, { cls: 'link' })}${send('none', 'Remove my vote', { cls: 'link' })}</div>` : html`<div class="vote-actions">${send('up', 'Thumbs up')}${send('down', 'Thumbs down')}</div>`}`}
  </div>
</section>` })
}

// ---- one design to choose from, at full size
export function concept({ user, csrf, flash, project, c, round, others, inForce }) {
  const base = project.path
  const back = round.conversation_id ? `${base}/chat/${round.conversation_id}#designs-${round.id}` : base
  const i = others.findIndex(o => o.id === c.id), prev = others[i - 1], next = others[i + 1]
  const chosen = c.id === inForce
  const named = new Set(others.map(o => o.name)).size === others.length     // each has a name of its own
  return layout({ title: `${c.name} · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
<p class="crumb"><a href="${back}">Back to the ${countWords(others.length)} designs</a></p>
${titleRow(c.name, 'design')}
<p class="concept-page-line">${c.line}</p>
<p class="edition-meta">Design ${c.n} of ${others.length}, drawn on ${round.edition_n ? `edition ${round.edition_n}` : JSON.parse(round.asked || '{}').sample ? 'a sample edition with made-up stories' : 'sample stories from the test'}.</p>
<div class="edition-actions">
  ${chosen ? html`<p class="concept-chosen">${c.name} is the design now.</p>`
    : html`<form method="post" action="${base}/designs/${c.id}/choose" class="inline">${csrfField(csrf)}<button class="button small" type="submit">Use ${c.name}</button></form>`}
  ${prev ? html`<a href="${base}/designs/${prev.id}">${named ? `Previous: ${prev.name}` : 'Previous design'}</a>` : ''}
  ${next ? html`<a href="${base}/designs/${next.id}">${named ? `Next: ${next.name}` : 'Next design'}</a>` : ''}
</div>
<iframe class="edition-frame" src="${base}/designs/${c.id}/email" title="${c.name} as an email" sandbox="allow-popups allow-popups-to-escape-sandbox" loading="lazy"></iframe>` })
}

// ---- stories: newest first, used or not, paged, the kept text behind a disclosure
export function stories({ user, csrf, flash, project, rows, total, used, page, pages, usedIn, votesOn = () => [] }) {
  const base = project.path
  const tab = (v, label) => html`<a href="${base}/stories${v ? `?used=${v}` : ''}"${used === v ? html` aria-current="page"` : ''}>${label}</a>`
  const go = (n, label) => html`<a href="${base}/stories?${used ? `used=${used}&` : ''}page=${n}">${label}</a>`
  const KIND = { paper: 'Study', item: 'News', page: 'Web page' }, TEXT = { paper: 'Abstract', item: 'Summary', page: 'Text' }
  return layout({ title: `Stories · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Stories', 'stories')}
<nav class="tabs" aria-label="Which stories">${tab('', 'All')}${tab('unused', 'Not used')}${tab('used', 'Used')}</nav>
<p class="muted">${plural(total, 'story', 'stories')}${used ? '' : ' from your sources'}${pages > 1 ? `, page ${page} of ${pages}` : ''}.</p>
${rows.length ? html`<ol class="stories">${rows.map(s => {
  const u = usedIn.get(s.id)
  return html`<li class="story">
    <p class="story-title">${s.url ? html`<a href="${s.url}" rel="noopener noreferrer" target="_blank">${s.title}</a>` : s.title}</p>
    <p class="muted">${[s.source || hostOf(s.url), s.date ? shortDay(s.date) : '', KIND[s.kind]].filter(Boolean).join(' · ')}${u ? html` · ${u.n ? html`Used in <a href="${base}/editions/${u.n}">edition ${u.n}</a>` : 'Sent before Reporter'}` : ''}</p>
    ${votesOn(s.id).map(v => html`<p class="muted">Thumbs ${v.vote} from ${v.by_name}${v.reason ? `: ${REASONS[v.reason].toLowerCase()}` : ''}</p>`)}
    ${s.summary ? html`<details class="story-text"><summary>${TEXT[s.kind] || 'Text'}</summary>${paras(s.summary)}</details>` : ''}
  </li>`
})}</ol>` : html`<p>${used ? 'None here.' : 'No stories yet. They come in once your sources are approved and tested.'}</p>`}
${pages > 1 ? html`<p class="pager">${page > 1 ? go(page - 1, 'Newer') : ''} ${page < pages ? go(page + 1, 'Older') : ''}</p>` : ''}` })
}

// ---- the brief: read only; it changes in the conversation
export function brief({ user, csrf, flash, project, parts, searches, votes = new Map(), schedule = null, steps = [] }) {
  const base = project.path
  const inUse = searches.filter(s => s.state === 'approved'), proposed = searches.filter(s => s.state === 'proposed'), out = searches.filter(s => ['declined', 'retired'].includes(s.state))
  const line = s => html`<li class="story source"><p class="story-title">${s.spec.label}</p>${sourceSub(s.spec)}${votes.has(s.spec.label) ? html`<p class="muted">Votes on its stories: ${votes.get(s.spec.label).up} up, ${votes.get(s.spec.label).down} down</p>` : ''}</li>`
  return layout({ title: `Brief · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Brief', 'brief')}
${steps.some(s => s.state === 'todo') ? html`<section class="steps" aria-labelledby="steps-h">
  <h2 id="steps-h">Before the first edition</h2>
  <ol class="steps-list">${steps.map(s => html`<li class="${s.state === 'todo' ? 'open' : 'settled'}"><span class="step-name">${s.label}</span>${s.state === 'done' ? html`<span class="step-what">${s.detail || 'Settled'}</span>` : s.state === 'skipped' ? html`<span class="step-what">Passed over, as ${s.detail}</span>` : steps.find(x => x.state === 'todo') === s ? html`<span class="step-what">Next, in the <a href="${base}">conversation</a></span>` : ''}</li>`)}</ol>
</section>` : ''}
${schedule ? '' : html`<p class="schedule-line">There is no schedule yet: editions come only when you ask for one.</p>`}
${parts.length || schedule ? html`<div class="brief">${Object.keys(PARTS).map(k => k === 'calendar' && schedule ? { part: k } : parts.find(p => p.part === k)).filter(Boolean).map(p => p.part === 'calendar' && schedule ? html`<section class="brief-part" aria-labelledby="b-calendar">
  <h2 id="b-calendar">${PARTS.calendar}</h2>
  <p>${schedule.line} <a href="${base}/editions">Change, pause or stop it</a></p>
</section>` : html`<section class="brief-part" aria-labelledby="b-${p.part}">
  <h2 id="b-${p.part}">${PARTS[p.part]}</h2>
  ${paras(p.text)}
  <p class="muted">Changed ${day(p.changed_at)}</p>
</section>`)}</div>` : html`<p>Nothing agreed yet. The brief fills in as you talk about the newsletter in the <a href="${base}">conversation</a>.</p>`}
<section class="block" aria-labelledby="s-h">
  <h2 id="s-h">Where the stories come from</h2>
  ${inUse.length ? html`<ul class="stories">${inUse.map(line)}</ul>` : html`<p class="muted">No source is approved yet.</p>`}
  ${proposed.length ? html`<p class="muted">Waiting for a decision in the conversation: ${proposed.map(s => s.spec.label).join(', ')}.</p>` : ''}
  ${out.length ? html`<p class="muted brief-out">Not in use: ${out.map(s => `${s.spec.label} (${s.state === 'retired' ? 'no longer used' : s.state})`).join(', ')}.</p>` : ''}
</section>` })
}

// ---- a story search's results on its job page: what was searched, counts per search and per day, what failed
export function storyResults(c, spec) {
  const asked = n => spec.searches[n] || {}
  const shownDays = c.by_day.length > 31 ? c.by_day.filter(d => d.found) : c.by_day
  return html`<section class="block" aria-labelledby="runs-h">
  <h2 id="runs-h">By source, ${rangeWords(c.since, c.until)}</h2>
  <table class="docs">
    <thead><tr><th scope="col">Source</th><th scope="col">Found</th><th scope="col">New</th></tr></thead>
    <tbody>${c.searches.map(s => html`<tr>
      <td data-label="Source">${s.label}${sourceSub({ service: s.service, ...asked(s.n) })}${s.status === 'failed' ? html`<span class="sub">Failed: ${s.reason}</span>` : s.note ? html`<span class="sub">${s.note[0].toUpperCase()}${s.note.slice(1)}.</span>` : ''}</td>
      <td data-label="Found">${s.status === 'failed' ? '' : s.found}</td>
      <td data-label="New">${s.status === 'failed' ? '' : s.new}</td>
    </tr>`)}</tbody>
  </table>
</section>
<section class="block" aria-labelledby="days-h">
  <h2 id="days-h">By day</h2>
  ${c.by_day.length > 31 ? html`<p class="muted">Only the days with stories are listed.</p>` : ''}
  <table class="docs">
    <thead><tr><th scope="col">Day</th><th scope="col">Found</th><th scope="col">New</th></tr></thead>
    <tbody>${shownDays.map(d => html`<tr><td data-label="Day">${shortDay(d.date)}</td><td data-label="Found">${d.found}</td><td data-label="New">${d.new}</td></tr>`)}</tbody>
  </table>
</section>`
}
