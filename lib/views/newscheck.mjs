// News Check's pages: the conversation, the Stories page (every claim checked, with its rating, summary and
// sources), one story (reviews, and the owner's own rating), Known knowledge (the briefs), one brief, and the part of
// the settings page with the Chrome extension's address and key. The look is in public/site.css.
import { html } from '../html.mjs'
import { icon } from '../icons.mjs'
import { layout, csrfField, formError, day, when, titleRow, helpLink, closeLink } from '../views.mjs'
import { markdown } from '../research/markdown.mjs'
import { liveAnswer, waitingLine } from './researcher.mjs'
import { threadHtml } from './reporter.mjs'
import { GREETING } from '../newscheck/agent.mjs'
import { LABELS, VERDICTS, ratingOf, summaryOf } from '../newscheck/store.mjs'
import { HOUR, MINUTE } from '../newscheck/trending.mjs'

const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`
const paras = t => String(t || '').split(/\n{2,}/).filter(x => x.trim()).map(p => html`<p>${p.split('\n').map((l, i) => i ? [html`<br>`, l] : l)}</p>`)
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }
const ext = u => html`<a href="${u}" rel="noopener noreferrer" target="_blank">`
const CAME = { extension: 'From the Chrome extension', person: 'Added', assistant: 'From the conversation' }

// the rating as words; "Checking" while the check runs, "Did not work" when it failed
function rating(c) {
  const v = ratingOf(c)
  if (v) return html`<span class="rating rating-${v}">${LABELS[v]}</span>`
  return html`<span class="rating">${c.status === 'failed' ? 'The check did not work' : 'Checking'}</span>`
}
const sourcesHtml = list => list.length ? html`<ul class="nc-sources">${list.map(s => html`<li>${ext(s.url)}${s.title || hostOf(s.url)}</a> <span class="muted">${[s.outlet || hostOf(s.url), s.published].filter(Boolean).join(', ')}</span></li>`)}</ul>` : ''

// ---- the conversation
export function conversation({ user, csrf, flash, project, conv, messages, proposals, connected, live = null, help = null, error = '' }) {
  const base = project.path
  const convUrl = conv ? `${base}/chat/${conv.id}` : base
  const empty = !messages.length && !live
  const side = help ? html`<aside class="side paper" aria-label="What is this?">
  <div class="bar"><h2>${help.title}</h2><span>${closeLink(convUrl, html` data-pane="${convUrl}?open=none"`)}</span></div>
  <div class="pane-body"><article class="doc help-doc">${markdown(help.text, { doc: true })}</article></div>
</aside>` : null
  return layout({ title: project.name, user, csrf, nav: 'home', fill: true, side, body: html`
<div class="convo-top"><h1>${conv?.title || 'New conversation'}</h1><span class="convo-tools">${helpLink('newscheck', `${convUrl}?open=help:newscheck`)}</span></div>
<section class="chat${empty ? ' empty' : ''}" aria-label="Conversation with the assistant">
  <div class="thread" id="thread">
    ${empty ? html`<div class="msgs"><div class="msg msg-agent"><div class="answer"><p>${GREETING}</p></div></div></div>` : ''}
    <div class="msgs">${threadHtml(messages, proposals, csrf, base, [], null, { convUrl, connected, live })}</div>
    ${live ? liveAnswer(live, `${convUrl}/live`) : ''}
    ${flash ? html`<p class="notice" role="status">${flash}</p>` : ''}
    <div id="end"></div>
  </div>
  <div class="dock">
    ${conv ? waitingLine(proposals, live) : ''}
    ${connected ? html`
    ${formError(error)}
    <form class="composer" method="post" action="${convUrl}/send" data-send data-write novalidate>
      ${csrfField(csrf)}
      <label class="visually-hidden" for="f-text">Your message</label>
      <textarea id="f-text" name="text" rows="1" required placeholder="${empty ? 'Paste a claim, a post or a link' : 'Write to me'}"></textarea>
      <div class="composer-row">
        <button class="send" type="submit"><span class="visually-hidden">Send</span>${icon('send')}</button>
      </div>
    </form>` : html`<p class="notice">I am not connected on this server yet.</p>`}
  </div>
</section>
` })
}

// ---- Stories: every claim checked
export function claims({ user, csrf, flash, project, rows, total, q, ratingFilter, page, pages, error = '', values = {} }) {
  const base = project.path
  const qs = (o) => { const p = new URLSearchParams(); if (o.q) p.set('q', o.q); if (o.rating) p.set('rating', o.rating); if (o.page > 1) p.set('page', o.page); const s = p.toString(); return s ? `?${s}` : '' }
  const tab = (v, label) => html`<a href="${base}/claims${qs({ q, rating: v })}"${ratingFilter === v ? html` aria-current="page"` : ''}>${label}</a>`
  return layout({ title: `Stories · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Stories', 'newscheck')}
<nav class="tabs nc-tabs" aria-label="Which ratings">${tab('', 'All')}${VERDICTS.map(v => tab(v, LABELS[v]))}</nav>
<div class="nc-tools">
  <form method="get" action="${base}/claims" class="nc-search" role="search">
    ${ratingFilter ? html`<input type="hidden" name="rating" value="${ratingFilter}">` : ''}
    <label class="visually-hidden" for="f-q">Search the claims</label>
    <input id="f-q" type="search" name="q" value="${q}" placeholder="Search the claims">
    <button class="button secondary" type="submit">Search</button>
  </form>
  <details class="nc-add"${error ? html` open` : ''}>
    <summary>Add a story</summary>
    <form method="post" action="${base}/claims" novalidate>
      ${csrfField(csrf)}
      ${formError(error)}
      <div class="field"><label for="f-claim">The claim</label><textarea id="f-claim" name="claim" rows="2" required maxlength="1000">${values.claim || ''}</textarea></div>
      <div class="field"><label for="f-url">Where it was posted <span class="muted">(optional)</span></label><input id="f-url" name="url" type="text" inputmode="url" value="${values.url || ''}" maxlength="1000"></div>
      <p class="actions"><button class="button" type="submit">Check it</button></p>
    </form>
  </details>
</div>
<p class="muted">${plural(total, 'claim')}${pages > 1 ? `, page ${page} of ${pages}` : ''}.</p>
${rows.length ? html`<ol class="stories">${rows.map(c => html`<li class="story">
  <p class="story-title"><a href="${base}/claims/${c.id}">${c.claim}</a></p>
  <p class="nc-verdict">${rating(c)}${summaryOf(c) ? html` ${summaryOf(c)}` : ''}</p>
  <p class="muted">${day(c.human_at || c.checked_at || c.created_at)} · ${c.sources.length ? plural(c.sources.length, 'source') : 'No sources'}${c.reviews ? ` · ${plural(c.reviews, 'review')}` : ''}${c.human_verdict ? ` · Rated by ${c.human_by}` : ''}</p>
</li>`)}</ol>` : html`<p>${q || ratingFilter ? 'None here.' : 'Nothing checked yet. Paste a claim in the conversation, add one here, or connect the Chrome extension in Settings.'}</p>`}
${pages > 1 ? html`<p class="pager">${page > 1 ? html`<a href="${base}/claims${qs({ q, rating: ratingFilter, page: page - 1 })}">Newer</a>` : ''} ${page < pages ? html`<a href="${base}/claims${qs({ q, rating: ratingFilter, page: page + 1 })}">Older</a>` : ''}</p>` : ''}` })
}

// ---- one story
export function claim({ user, csrf, flash, project, c, reviews, changes, brief, canRate, error = '' }) {
  const base = project.path
  const post = c.post || {}
  return layout({ title: `${c.claim.slice(0, 60)} · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
<p class="crumb"><a href="${base}/claims">Stories</a></p>
${titleRow(c.claim, 'newscheck', '', 'page-title nc-claim')}
<p class="nc-verdict nc-big">${rating(c)}${summaryOf(c) ? html` ${summaryOf(c)}` : ''}</p>
${c.status === 'checking' && !c.human_verdict ? html`<p class="muted">Being checked now. It takes about half a minute; reload the page to see the answer.</p>` : ''}
${c.status === 'failed' && !c.human_verdict ? html`<form method="post" action="${base}/claims/${c.id}/again" class="inline">${csrfField(csrf)}<button class="button secondary small" type="submit">Check it again</button></form>` : ''}
${sourcesHtml(c.sources)}
<dl class="facts nc-facts">
  <dt>Checked</dt><dd>${c.checked_at ? when(c.checked_at) : 'Not yet'}${c.brief_id && brief ? html`, with the brief on <a href="${base}/briefs/${brief.id}">${brief.topic}</a>` : ''}</dd>
  <dt>Came</dt><dd>${CAME[c.came_from]}${c.added_by ? ` by ${c.added_by}` : ''}, ${day(c.created_at)}</dd>
  ${post.url ? html`<dt>Post</dt><dd>${ext(post.url)}${hostOf(post.url)}</a>${post.author ? ` by ${post.author}` : ''}</dd>` : ''}
  ${c.human_verdict ? html`<dt>The AI said</dt><dd>${c.verdict ? LABELS[c.verdict] : 'Nothing yet'}${c.summary ? html`<span class="sub">${c.summary}</span>` : ''}</dd>` : ''}
</dl>
${post.text ? html`<details class="story-text"><summary>The post</summary>${paras(post.text)}${post.quoted ? html`<p class="muted">Quoting: ${post.quoted}</p>` : ''}</details>` : ''}

${canRate ? html`<section class="block split" aria-labelledby="rate-h">
  <div><h2 id="rate-h">Your rating</h2><p class="muted">The rating a project owner sets is the one shown here and sent to the extension. The AI's rating is kept beside it.</p></div>
  <form method="post" action="${base}/claims/${c.id}/rating" novalidate>
    ${csrfField(csrf)}
    ${formError(error)}
    <fieldset class="nc-ratings"><legend class="visually-hidden">Rating</legend>
      ${VERDICTS.map(v => html`<label class="radio-line"><input type="radio" name="verdict" value="${v}"${ratingOf(c) === v ? html` checked` : ''}> ${LABELS[v]}</label>`)}
    </fieldset>
    <div class="field"><label for="f-reason">What the sources say, in one sentence</label><textarea id="f-reason" name="reason" rows="2" required maxlength="600">${c.human_summary || ''}</textarea></div>
    <p class="actions"><button class="button" type="submit">Set the rating</button></p>
  </form>
</section>` : ''}

<section class="block" aria-labelledby="rev-h">
  <h2 id="rev-h">Reviews</h2>
  ${reviews.length ? html`<ol class="stories">${reviews.map(r => html`<li class="story">
    <p class="muted">${r.by_kind === 'reader' ? 'A reader, through the extension' : r.by_name}, ${when(r.at)}${r.verdict ? ` · thinks: ${LABELS[r.verdict]}` : ''}</p>
    ${paras(r.note)}
    ${r.link ? html`<p>${ext(r.link)}${hostOf(r.link) || r.link}</a></p>` : ''}
  </li>`)}</ol>` : html`<p class="muted">No reviews yet.</p>`}
  <form method="post" action="${base}/claims/${c.id}/reviews" class="nc-review" novalidate>
    ${csrfField(csrf)}
    <div class="field"><label for="f-note">Add a review</label><textarea id="f-note" name="note" rows="3" required maxlength="2000"></textarea></div>
    <div class="field"><label for="f-link">A source <span class="muted">(optional)</span></label><input id="f-link" name="link" type="text" inputmode="url" maxlength="1000"></div>
    <div class="field"><label for="f-thinks">Your view <span class="muted">(optional)</span></label><select id="f-thinks" name="verdict"><option value="">No view</option>${VERDICTS.map(v => html`<option value="${v}">${LABELS[v]}</option>`)}</select></div>
    <p class="actions"><button class="button secondary" type="submit">Add the review</button></p>
  </form>
</section>
${changes.length ? html`<section class="block" aria-labelledby="ch-h">
  <h2 id="ch-h">Changes of the rating</h2>
  <ul class="rows compact">${changes.map(x => html`<li class="row"><span>${x.from_verdict ? LABELS[x.from_verdict] : 'None'} to ${LABELS[x.to_verdict]}, by ${x.by_name}<span class="sub">${when(x.at)}. ${x.reason}</span></span></li>`)}</ul>
</section>` : ''}` })
}

// ---- Known knowledge: the briefs
export function briefs({ user, csrf, flash, project, list, daily, canSet }) {
  const base = project.path
  return layout({ title: `Known knowledge · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('Known knowledge', 'newscheck')}
<p class="nc-lede">What reliable sources have established about a news story. A claim about a story with a brief is answered from the brief first, in a few seconds. Ask for a brief in the conversation, or have one written every morning for the ten stories trending on X.</p>
<section class="block split first" aria-labelledby="daily-h">
  <div><h2 id="daily-h">Every morning</h2>
    <p class="muted">${daily.on ? `On since ${day(daily.set_at)}, turned on by ${daily.by}, whose allowance it uses.${daily.last_day ? ` Last run for ${daily.last_day}.` : ''}` : `Off. When on, about ten briefs are written soon after ${HOUR}:${String(MINUTE).padStart(2, '0')} in the morning, Pacific time.`}</p></div>
  ${canSet ? html`<form method="post" action="${base}/briefs/daily">
    ${csrfField(csrf)}<input type="hidden" name="on" value="${daily.on ? '0' : '1'}">
    <p class="actions"><button class="button ${daily.on ? 'secondary' : ''}" type="submit">${daily.on ? 'Turn off' : 'Turn on'}</button></p>
  </form>` : html`<p class="muted">Only the project's owner can change this.</p>`}
</section>
${list.length ? html`<ol class="stories">${list.map(b => html`<li class="story">
  <p class="story-title"><a href="${base}/briefs/${b.id}">${b.topic}</a></p>
  ${b.story ? html`<p>${b.story}</p>` : ''}
  <p class="muted">${b.made_by === 'trending' ? `Trending on ${b.trended_on}` : 'Asked for'} · updated ${day(b.updated_at)} · ${plural(b.established.length, 'fact')}</p>
</li>`)}</ol>` : html`<p>No briefs yet.</p>`}` })
}

export function brief({ user, csrf, flash, project, b }) {
  const base = project.path
  return layout({ title: `${b.topic} · ${project.name}`, user, csrf, flash, nav: 'home', wide: true, body: html`
<p class="crumb"><a href="${base}/briefs">Known knowledge</a></p>
${titleRow(b.topic, 'newscheck')}
${b.story ? html`<p class="nc-lede">${b.story}</p>` : ''}
<p class="muted">${b.made_by === 'trending' ? `Trending on ${b.trended_on}` : 'Asked for'}, updated ${when(b.updated_at)}. Kept for two weeks after its last update.</p>
<section class="block" aria-labelledby="est-h">
  <h2 id="est-h">Established</h2>
  <ul class="nc-facts-list">${b.established.map(f => html`<li>${f.fact} <span class="muted">${[f.date, f.outlet].filter(Boolean).join(', ')}</span> ${ext(f.url)}${hostOf(f.url)}</a></li>`)}</ul>
</section>
${b.unknown.length ? html`<section class="block" aria-labelledby="unk-h"><h2 id="unk-h">Still unknown</h2><ul class="nc-facts-list">${b.unknown.map(u => html`<li>${u}</li>`)}</ul></section>` : ''}
${b.misleading.length ? html`<section class="block" aria-labelledby="mis-h"><h2 id="mis-h">Misleading versions going around</h2><ul class="nc-facts-list">${b.misleading.map(m => html`<li><strong>${m.version}</strong> ${m.sources_say} ${ext(m.url)}${m.outlet || hostOf(m.url)}</a></li>`)}</ul></section>` : ''}
<p class="muted">Also called: ${b.names.join(', ')}</p>` })
}

// ---- in the settings: the address and key for the Chrome extension (the owner sees it; members see that it exists)
export function extensionBlock({ project, csrf, key, newKey = '', address, isOwner }) {
  const base = project.path
  return html`<section class="block split" aria-labelledby="ext-h">
  <div><h2 id="ext-h">The Chrome extension</h2>
    <p class="muted">Calm Filter's extension can send the claims it sees to this project. Put this address and the key in its config.js (CALM_CHECK and CALM_KEY). Its checks use the allowance of the person who made the key.</p></div>
  <div>
    <dl class="facts">
      <dt>Address</dt><dd><code class="nc-code">${address}</code></dd>
      <dt>Key</dt><dd>${key ? `Ends in ${key.last4}, made by ${key.created_by_name} ${day(key.created_at)}${key.used_at ? `, last used ${when(key.used_at)}` : ', not used yet'}` : 'None yet'}</dd>
    </dl>
    ${newKey ? html`<p class="notice" role="status">The new key, shown only this once: <code class="nc-code">${newKey}</code></p>` : ''}
    ${isOwner ? html`<div class="nc-key-actions">
      <form method="post" action="${base}/settings/extension-key" class="inline"${key ? html` data-confirm="Make a new key? The old one stops working at once."` : ''}>${csrfField(csrf)}<button class="button secondary small" type="submit">${key ? 'Make a new key' : 'Make a key'}</button></form>
      ${key ? html`<form method="post" action="${base}/settings/extension-key/remove" class="inline" data-confirm="Remove the key? The extension stops working with this project.">${csrfField(csrf)}<button class="link-button danger" type="submit">Remove the key</button></form>` : ''}
    </div>` : html`<p class="muted">Only the project's owner can make a key.</p>`}
  </div>
</section>`
}
