// Reporter's pages: the conversation, the editions, the stories, the brief, and a story search's results on the job
// page. The look is in public/site.css; this file only says what is on each page.
import { html } from '../html.mjs'
import { layout, csrfField, formError, day, when, titleRow, helpLink } from '../views.mjs'
import { markdown } from '../research/markdown.mjs'
import { liveAnswer, answerText } from './researcher.mjs'
import { STORY_SERVICES } from '../fideaux.mjs'
import { PARTS } from '../reporter/store.mjs'
import { rangeWords } from '../reporter/edition.mjs'
import { longDay, shortDay } from '../reporter/email.mjs'
import { GREETING } from '../reporter/agent.mjs'

const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`
const paras = t => String(t || '').split(/\n{2,}/).filter(x => x.trim()).map(p => html`<p>${p.split('\n').map((l, i) => i ? [html`<br>`, l] : l)}</p>`)
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }

// a step line: plain, or with its words a link (an edition, a job)
const stepHtml = s => typeof s === 'string' ? html`<li>${s}</li>` : html`<li><a href="${s.href}">${s.text}</a></li>`
function stepsHtml(steps) {
  if (!steps.length) return ''
  const plain = steps.filter(s => typeof s === 'string'), linked = steps.filter(s => typeof s !== 'string')
  const list = xs => xs.length ? html`<ul class="msg-steps">${xs.map(stepHtml)}</ul>` : ''
  return plain.length > 3 ? [html`<details class="work"><summary>${plain.length} steps</summary>${list(plain)}</details>`, list(linked)] : list(steps)
}

// a proposed search, with the buttons while nobody has decided
function searchHtml(p, csrf, base) {
  const s = JSON.parse(p.spec)
  const decided = p.retired_at ? `Retired by ${p.retired_by}, ${day(p.retired_at)}` : p.status === 'approved' ? `Approved by ${p.decided_by}, ${day(p.decided_at)}` : p.status === 'declined' ? `Declined by ${p.decided_by}, ${day(p.decided_at)}` : ''
  return html`<li class="proposal" id="search-${p.id}">
    <p class="proposal-title">${s.label}</p>
    <p class="muted">${STORY_SERVICES[s.service]?.name || s.service}: ${s.query ?? s.url}</p>
    ${p.why ? html`<p>${p.why}</p>` : ''}
    ${s.replaces ? html`<p class="muted">Takes the place of an earlier search once approved.</p>` : ''}
    ${p.status === 'proposed' ? html`<div class="proposal-actions">
      <form method="post" action="${base}/searches/${p.id}/approve" class="inline">${csrfField(csrf)}<button class="button small" type="submit">Approve</button></form>
      <form method="post" action="${base}/searches/${p.id}/decline" class="inline">${csrfField(csrf)}<button class="button secondary small" type="submit">Decline</button></form>
    </div>` : html`<p class="proposal-decided">${decided}</p>`}
  </li>`
}

// the conversation, turn by turn
function threadHtml(messages, proposals, csrf, base) {
  const byMessage = new Map()
  for (const p of proposals) { if (!byMessage.has(p.message_id)) byMessage.set(p.message_id, []); byMessage.get(p.message_id).push(p) }
  const out = []
  let steps = []
  const flush = () => { if (steps.length) out.push(stepsHtml(steps)); steps = [] }
  const say = text => { if (text) out.push(html`<div class="msg msg-agent"><div class="answer">${markdown(text, { base })}</div></div>`) }
  for (const m of messages) {
    if (m.kind === 'said') {
      flush()
      if (m.author === 'Reporter') {
        const job = /^Story search (\d+) /.exec(m.shown)
        out.push(html`<p class="msg-event">${job ? html`<a href="${base}/jobs/${job[1]}">${m.shown.slice(0, m.shown.indexOf(')') + 1)}</a>${m.shown.slice(m.shown.indexOf(')') + 1)}` : m.shown}</p>`)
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
    if (text) { flush(); say(text) }
    const props = (byMessage.get(m.id) || []).filter(p => p.kind === 'search')
    if (props.length) { flush(); out.push(html`<ul class="proposals">${props.map(p => searchHtml(p, csrf, base))}</ul>`) }
  }
  flush()
  return out
}

export function conversation({ user, csrf, flash, project, conv, messages, proposals, connected, live = null, running = false, help = null, error = '' }) {
  const base = project.path
  const convUrl = conv ? `${base}/chat/${conv.id}` : base
  const empty = !messages.length && !live
  const side = help ? html`<aside class="side paper" aria-label="What is this?">
  <div class="bar"><h2>${help.title}</h2><span><a href="${convUrl}" data-pane="${convUrl}?open=none">Close</a></span></div>
  <div class="pane-body"><article class="doc help-doc">${markdown(help.text, { doc: true })}</article></div>
</aside>` : null
  return layout({ title: project.name, user, csrf, nav: 'home', fill: true, side, body: html`
<div class="convo-top"><h1>${conv?.title || 'New conversation'}</h1><span class="convo-tools">${helpLink('newsletter', `${convUrl}?open=help:newsletter`)}</span></div>
<section class="chat${empty ? ' empty' : ''}" aria-label="Conversation with the assistant"${conv && !live && running ? html` data-watch="${convUrl}/live" data-last="${messages.at(-1)?.id || 0}"` : ''}>
  <div class="thread" id="thread">
    ${empty ? html`<div class="msgs"><div class="msg msg-agent"><div class="answer"><p>${GREETING}</p></div></div></div>` : ''}
    <div class="msgs">${threadHtml(messages, proposals, csrf, base)}</div>
    ${live ? liveAnswer(live, `${convUrl}/live`) : ''}
    ${flash ? html`<p class="notice" role="status">${flash}</p>` : ''}
    <div id="end"></div>
  </div>
  <div class="dock">
    ${connected ? html`
    ${formError(error)}
    <form class="composer" method="post" action="${convUrl}/send" data-send data-write novalidate>
      ${csrfField(csrf)}
      <label class="visually-hidden" for="f-text">Your message</label>
      <textarea id="f-text" name="text" rows="1" required placeholder="${empty ? 'Describe the newsletter' : 'Write to me'}"></textarea>
      <div class="composer-row">
        <button class="send" type="submit"><span class="visually-hidden">Send</span><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M10 16V4.5M4.75 9.5 10 4.25l5.25 5.25"/></svg></button>
      </div>
    </form>` : html`<p class="notice">I am not connected on this server yet.</p>`}
  </div>
</section>
` })
}

// ---- editions
export function editions({ user, csrf, flash, project, list }) {
  const base = project.path
  return layout({ title: `Editions · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Editions', 'editions')}
${list.length ? html`<ol class="stories">${list.map(e => html`<li class="story">
  <p class="story-title"><a href="${base}/editions/${e.n}">Edition ${e.n}: ${e.subject}</a></p>
  <p class="muted">${longDay(e.date)} · ${e.status === 'final' ? 'Final' : 'Draft'}</p>
</li>`)}</ol>` : html`<p>No editions yet. Ask for one in the <a href="${base}">conversation</a> once the brief and the searches are agreed.</p>`}` })
}

export function edition({ user, csrf, flash, project, e, mail }) {
  const base = project.path
  const state = e.status === 'final' ? `Final, marked by ${e.final_by} on ${day(e.final_at)}` : `Draft, written ${when(e.created_at)}${e.version > 1 ? ` (version ${e.version})` : ''}`
  return layout({ title: `Edition ${e.n} · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
<p class="crumb"><a href="${base}/editions">Editions</a></p>
${titleRow(`Edition ${e.n}`, 'edition')}
<p class="edition-meta">${longDay(e.date)} · ${state}</p>
<p class="edition-subject"><span class="muted">Subject:</span> ${e.subject}</p>
<div class="edition-actions">
  <form method="post" action="${base}/editions/${e.n}/send" class="inline">${csrfField(csrf)}<button class="button small" type="submit"${mail ? '' : html` disabled`}>Email it to me</button></form>
  ${e.status === 'draft' ? html`<form method="post" action="${base}/editions/${e.n}/final" class="inline" data-confirm="Mark edition ${e.n} as final? Its stories then count as used, and this cannot be undone.">${csrfField(csrf)}<button class="button secondary small" type="submit">Mark as final</button></form>` : ''}
  <a href="${base}">Ask for changes in the conversation</a>
</div>
${mail ? '' : html`<p class="muted">Email is not set up on this server yet, so the edition can only be read here.</p>`}
<iframe class="edition-frame" src="${base}/editions/${e.n}/email" title="Edition ${e.n} as an email" sandbox="allow-popups allow-popups-to-escape-sandbox" loading="lazy"></iframe>
<section class="block" aria-labelledby="acc-h">
  <h2 id="acc-h">What was found and left out</h2>
  ${paras(e.account)}
</section>` })
}

// ---- stories: newest first, used or not, paged, the kept text behind a disclosure
export function stories({ user, csrf, flash, project, rows, total, used, page, pages, usedIn }) {
  const base = project.path
  const tab = (v, label) => html`<a href="${base}/stories${v ? `?used=${v}` : ''}"${used === v ? html` aria-current="page"` : ''}>${label}</a>`
  const go = (n, label) => html`<a href="${base}/stories?${used ? `used=${used}&` : ''}page=${n}">${label}</a>`
  const KIND = { paper: 'Study', item: 'News', page: 'Web page' }
  return layout({ title: `Stories · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Stories', 'stories')}
<nav class="tabs" aria-label="Which stories">${tab('', 'All')}${tab('unused', 'Not used')}${tab('used', 'Used')}</nav>
<p class="muted">${plural(total, 'story', 'stories')}${pages > 1 ? `, page ${page} of ${pages}` : ''}.</p>
${rows.length ? html`<ol class="stories">${rows.map(s => {
  const u = usedIn.get(s.id)
  return html`<li class="story">
    <p class="story-title">${s.url ? html`<a href="${s.url}" rel="noopener noreferrer" target="_blank">${s.title}</a>` : s.title}</p>
    <p class="muted">${[s.source || hostOf(s.url), s.date ? shortDay(s.date) : '', KIND[s.kind]].filter(Boolean).join(' · ')}${u ? html` · ${u.n ? html`Used in <a href="${base}/editions/${u.n}">edition ${u.n}</a>` : 'Sent before Reporter'}` : ''}</p>
    ${s.summary ? html`<details class="story-text"><summary>Kept text</summary>${paras(s.summary)}</details>` : ''}
  </li>`
})}</ol>` : html`<p>${used ? 'None here.' : 'No stories yet. They come in when the searches run.'}</p>`}
${pages > 1 ? html`<p class="pager">${page > 1 ? go(page - 1, 'Newer') : ''} ${page < pages ? go(page + 1, 'Older') : ''}</p>` : ''}` })
}

// ---- the brief: read only; it changes in the conversation
export function brief({ user, csrf, flash, project, parts, searches }) {
  const base = project.path
  const inUse = searches.filter(s => s.state === 'approved'), proposed = searches.filter(s => s.state === 'proposed'), out = searches.filter(s => ['declined', 'retired'].includes(s.state))
  const line = s => html`<li class="story"><p class="story-title">${s.spec.label}</p><p class="muted">${STORY_SERVICES[s.spec.service]?.name || s.spec.service}: ${s.spec.query ?? s.spec.url}</p></li>`
  return layout({ title: `Brief · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Brief', 'brief')}
${parts.length ? html`<div class="brief">${Object.keys(PARTS).map(k => parts.find(p => p.part === k)).filter(Boolean).map(p => html`<section class="brief-part" aria-labelledby="b-${p.part}">
  <h2 id="b-${p.part}">${PARTS[p.part]}</h2>
  ${paras(p.text)}
  <p class="muted">Changed ${day(p.changed_at)}</p>
</section>`)}</div>` : html`<p>Nothing agreed yet. The brief fills in as you talk about the newsletter in the <a href="${base}">conversation</a>.</p>`}
<section class="block" aria-labelledby="s-h">
  <h2 id="s-h">Searches</h2>
  ${inUse.length ? html`<ul class="stories">${inUse.map(line)}</ul>` : html`<p class="muted">No search is approved yet.</p>`}
  ${proposed.length ? html`<p class="muted">Waiting for a decision in the conversation: ${proposed.map(s => s.spec.label).join(', ')}.</p>` : ''}
  ${out.length ? html`<p class="muted brief-out">Not in use: ${out.map(s => `${s.spec.label} (${s.state})`).join(', ')}.</p>` : ''}
</section>` })
}

// ---- a story search's results on its job page: what was searched, counts per search and per day, what failed
export function storyResults(c, spec) {
  const asked = n => spec.searches[n] || {}
  const shownDays = c.by_day.length > 31 ? c.by_day.filter(d => d.found) : c.by_day
  return html`<section class="block" aria-labelledby="runs-h">
  <h2 id="runs-h">Searches, ${rangeWords(c.since, c.until)}</h2>
  <table class="docs">
    <thead><tr><th scope="col">Search</th><th scope="col">Found</th><th scope="col">New</th></tr></thead>
    <tbody>${c.searches.map(s => html`<tr>
      <td data-label="Search">${s.label}<span class="sub">${STORY_SERVICES[s.service]?.name || s.service}: ${asked(s.n).query ?? asked(s.n).url ?? ''}</span>${s.status === 'failed' ? html`<span class="sub">Failed: ${s.reason}</span>` : s.note ? html`<span class="sub">${s.note}</span>` : ''}</td>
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
