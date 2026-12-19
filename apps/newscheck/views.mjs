// News Check's pages, as they were in the Workshop (lib/views/newscheck.mjs before Dec 18), now the project's own
// website: Stories (every claim checked), one story (reviews, the owner's rating), Known knowledge (the briefs), one
// brief, and the Extension page (the address and key for the Chrome extension). Anyone can read the stories and the
// briefs; editors and the owner add stories and reviews; only the owner rates, makes the key and turns on the morning
// briefs. The look is the Workshop's stylesheet (/static/site.css) and style.css here; no script.
import { html } from './html.mjs'
import { LABELS, VERDICTS, ratingOf, summaryOf } from './store.mjs'
import { HOUR, MINUTE } from './trending.mjs'

const DATE = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric' })
const DATETIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const day = iso => DATE.format(new Date(iso))
const when = iso => DATETIME.format(new Date(iso))
const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`
const paras = t => String(t || '').split(/\n{2,}/).filter(x => x.trim()).map(p => html`<p>${p.split('\n').map((l, i) => i ? [html`<br>`, l] : l)}</p>`)
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }
const ext = u => html`<a href="${u}" rel="noopener noreferrer" target="_blank">`
const CAME = { extension: 'From the Chrome extension', person: 'Added', assistant: 'From the conversation' }
const formError = msg => msg ? html`<p class="form-error" role="alert">${msg}</p>` : ''
const titleRow = (title, cls = 'page-title') => html`<div class="title-row"><h1 class="${cls}">${title}</h1></div>`
export const canEdit = v => v && (v.role === 'owner' || v.role === 'editor')
export const isOwner = v => v && v.role === 'owner'

// the page around every page: the project's name, its three pages, who is signed in
export function layout({ site, viewer, title, here, flash = '', body }) {
  const { base, name } = site
  const link = (href, label, key) => html`<a href="${base}${href}"${here === key ? html` aria-current="page"` : ''}>${label}</a>`
  return html`<!doctype html>
<html lang="en" data-theme="house">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title ? `${title} · ${name}` : name}</title>
<link rel="icon" href="/static/favicon.svg?v=3" type="image/svg+xml">
<link rel="stylesheet" href="/static/site.css">
<link rel="stylesheet" href="${base}/style.css">
</head>
<body>
<header class="l-top nc-top">
  <a class="word" href="${base}/">${name}</a>
  <nav aria-label="Main">${link('/', 'Stories', 'claims')}${link('/briefs', 'Known knowledge', 'briefs')}${viewer ? link('/extension', 'Extension', 'extension') : ''}${viewer ? html`<span class="muted">${viewer.name}</span>` : html`<a href="/signin">Sign in</a>`}</nav>
</header>
<main class="nc-main" id="main">
${flash ? html`<p class="notice" role="status">${flash}</p>` : ''}
${body}
</main>
</body>
</html>`.toString()
}

// the rating as words; "Checking" while the check runs, "The check did not work" when it failed
function rating(c) {
  const v = ratingOf(c)
  if (v) return html`<span class="rating rating-${v}">${LABELS[v]}</span>`
  return html`<span class="rating">${c.status === 'failed' ? 'The check did not work' : 'Checking'}</span>`
}
const sourcesHtml = list => list.length ? html`<ul class="nc-sources">${list.map(s => html`<li>${ext(s.url)}${s.title || hostOf(s.url)}</a> <span class="muted">${[s.outlet || hostOf(s.url), s.published].filter(Boolean).join(', ')}</span></li>`)}</ul>` : ''

// ---- Stories: every claim checked
export function claims({ site, viewer, flash, rows, total, q, ratingFilter, page, pages, error = '', values = {} }) {
  const base = site.base
  const qs = o => { const p = new URLSearchParams(); if (o.q) p.set('q', o.q); if (o.rating) p.set('rating', o.rating); if (o.page > 1) p.set('page', o.page); const s = p.toString(); return s ? `?${s}` : '' }
  const tab = (v, label) => html`<a href="${base}/${qs({ q, rating: v })}"${ratingFilter === v ? html` aria-current="page"` : ''}>${label}</a>`
  return layout({ site, viewer, flash, title: 'Stories', here: 'claims', body: html`
${titleRow('Stories')}
<nav class="tabs nc-tabs" aria-label="Which ratings">${tab('', 'All')}${VERDICTS.map(v => tab(v, LABELS[v]))}</nav>
<div class="nc-tools">
  <form method="get" action="${base}/" class="nc-search" role="search">
    ${ratingFilter ? html`<input type="hidden" name="rating" value="${ratingFilter}">` : ''}
    <label class="visually-hidden" for="f-q">Search the claims</label>
    <input id="f-q" type="search" name="q" value="${q}" placeholder="Search the claims">
    <button class="button secondary" type="submit">Search</button>
  </form>
  ${canEdit(viewer) ? html`<details class="nc-add"${error ? html` open` : ''}>
    <summary>Add a story</summary>
    <form method="post" action="${base}/claims" novalidate>
      ${formError(error)}
      <div class="field"><label for="f-claim">The claim</label><textarea id="f-claim" name="claim" rows="2" required maxlength="1000">${values.claim || ''}</textarea></div>
      <div class="field"><label for="f-url">Where it was posted <span class="muted">(optional)</span></label><input id="f-url" name="url" type="text" inputmode="url" value="${values.url || ''}" maxlength="1000"></div>
      <p class="actions"><button class="button" type="submit">Check it</button></p>
    </form>
  </details>` : ''}
</div>
<p class="muted">${plural(total, 'claim')}${pages > 1 ? `, page ${page} of ${pages}` : ''}.</p>
${rows.length ? html`<ol class="stories">${rows.map(c => html`<li class="story">
  <p class="story-title"><a href="${base}/claims/${c.id}">${c.claim}</a></p>
  <p class="nc-verdict">${rating(c)}${summaryOf(c) ? html` ${summaryOf(c)}` : ''}</p>
  <p class="muted">${day(c.human_at || c.checked_at || c.created_at)} · ${c.sources.length ? plural(c.sources.length, 'source') : 'No sources'}${c.reviews ? ` · ${plural(c.reviews, 'review')}` : ''}${c.human_verdict ? ` · Rated by ${c.human_by}` : ''}</p>
</li>`)}</ol>` : html`<p>${q || ratingFilter ? 'None here.' : 'Nothing checked yet.'}</p>`}
${pages > 1 ? html`<p class="pager">${page > 1 ? html`<a href="${base}/${qs({ q, rating: ratingFilter, page: page - 1 })}">Newer</a>` : ''} ${page < pages ? html`<a href="${base}/${qs({ q, rating: ratingFilter, page: page + 1 })}">Older</a>` : ''}</p>` : ''}` })
}

// ---- one story
export function claim({ site, viewer, flash, c, reviews, changes, brief, error = '' }) {
  const base = site.base
  const post = c.post || {}
  return layout({ site, viewer, flash, title: c.claim.slice(0, 60), here: 'claim', body: html`
<p class="crumb"><a href="${base}/">Stories</a></p>
${titleRow(c.claim, 'page-title nc-claim')}
<p class="nc-verdict nc-big">${rating(c)}${summaryOf(c) ? html` ${summaryOf(c)}` : ''}</p>
${c.status === 'checking' && !c.human_verdict ? html`<p class="muted">Being checked now. It takes about half a minute; reload the page to see the answer.</p>` : ''}
${c.status === 'failed' && !c.human_verdict && canEdit(viewer) ? html`<form method="post" action="${base}/claims/${c.id}/again" class="inline"><button class="button secondary small" type="submit">Check it again</button></form>` : ''}
${sourcesHtml(c.sources)}
<dl class="facts nc-facts">
  <dt>Checked</dt><dd>${c.checked_at ? when(c.checked_at) : 'Not yet'}${c.brief_id && brief ? html`, with the brief on <a href="${base}/briefs/${brief.id}">${brief.topic}</a>` : ''}</dd>
  <dt>Came</dt><dd>${CAME[c.came_from]}${c.added_by ? ` by ${c.added_by}` : ''}, ${day(c.created_at)}</dd>
  ${post.url ? html`<dt>Post</dt><dd>${ext(post.url)}${hostOf(post.url)}</a>${post.author ? ` by ${post.author}` : ''}</dd>` : ''}
  ${c.human_verdict ? html`<dt>The AI said</dt><dd>${c.verdict ? LABELS[c.verdict] : 'Nothing yet'}${c.summary ? html`<span class="sub">${c.summary}</span>` : ''}</dd>` : ''}
</dl>
${post.text ? html`<details class="story-text"><summary>The post</summary>${paras(post.text)}${post.quoted ? html`<p class="muted">Quoting: ${post.quoted}</p>` : ''}</details>` : ''}

${isOwner(viewer) ? html`<section class="block split" aria-labelledby="rate-h">
  <div><h2 id="rate-h">Your rating</h2><p class="muted">The rating a project owner sets is the one shown here and sent to the extension. The AI's rating is kept beside it.</p></div>
  <form method="post" action="${base}/claims/${c.id}/rating" novalidate>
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
  ${canEdit(viewer) ? html`<form method="post" action="${base}/claims/${c.id}/reviews" class="nc-review" novalidate>
    <div class="field"><label for="f-note">Add a review</label><textarea id="f-note" name="note" rows="3" required maxlength="2000"></textarea></div>
    <div class="field"><label for="f-link">A source <span class="muted">(optional)</span></label><input id="f-link" name="link" type="text" inputmode="url" maxlength="1000"></div>
    <div class="field"><label for="f-thinks">Your view <span class="muted">(optional)</span></label><select id="f-thinks" name="verdict"><option value="">No view</option>${VERDICTS.map(v => html`<option value="${v}">${LABELS[v]}</option>`)}</select></div>
    <p class="actions"><button class="button secondary" type="submit">Add the review</button></p>
  </form>` : ''}
</section>
${changes.length ? html`<section class="block" aria-labelledby="ch-h">
  <h2 id="ch-h">Changes of the rating</h2>
  <ul class="rows compact">${changes.map(x => html`<li class="row"><span>${x.from_verdict ? LABELS[x.from_verdict] : 'None'} to ${LABELS[x.to_verdict]}, by ${x.by_name}<span class="sub">${when(x.at)}. ${x.reason}</span></span></li>`)}</ul>
</section>` : ''}` })
}

// ---- Known knowledge: the briefs
export function briefs({ site, viewer, flash, list, daily, error = '', values = {} }) {
  const base = site.base
  return layout({ site, viewer, flash, title: 'Known knowledge', here: 'briefs', body: html`
${titleRow('Known knowledge')}
<p class="nc-lede">What reliable sources have established about a news story. A claim about a story with a brief is answered from the brief first, in a few seconds.</p>
<section class="block split first" aria-labelledby="daily-h">
  <div><h2 id="daily-h">Every morning</h2>
    <p class="muted">${daily.on ? `On since ${day(daily.set_at)}, turned on by ${daily.by}, whose allowance it uses.${daily.last_day ? ` Last run for ${daily.last_day}.` : ''}` : `Off. When on, about ten briefs are written soon after ${HOUR}:${String(MINUTE).padStart(2, '0')} in the morning, Pacific time, on the stories trending on X.`}</p></div>
  ${isOwner(viewer) ? html`<form method="post" action="${base}/briefs/daily">
    <input type="hidden" name="on" value="${daily.on ? '0' : '1'}">
    <p class="actions"><button class="button ${daily.on ? 'secondary' : ''}" type="submit">${daily.on ? 'Turn off' : 'Turn on'}</button></p>
  </form>` : ''}
</section>
${canEdit(viewer) ? html`<section class="block split" aria-labelledby="ask-h">
  <div><h2 id="ask-h">A brief on one story</h2></div>
  <form method="post" action="${base}/briefs" novalidate>
    ${formError(error)}
    <div class="field"><label for="f-topic">The story</label><input id="f-topic" name="topic" type="text" required maxlength="200" value="${values.topic || ''}"></div>
    <p class="actions"><button class="button secondary" type="submit">Write the brief</button></p>
  </form>
</section>` : ''}
${list.length ? html`<ol class="stories">${list.map(b => html`<li class="story">
  <p class="story-title"><a href="${base}/briefs/${b.id}">${b.topic}</a></p>
  ${b.story ? html`<p>${b.story}</p>` : ''}
  <p class="muted">${b.made_by === 'trending' ? `Trending on ${b.trended_on}` : 'Asked for'} · updated ${day(b.updated_at)} · ${plural(b.established.length, 'fact')}</p>
</li>`)}</ol>` : html`<p>No briefs yet.</p>`}` })
}

export function brief({ site, viewer, flash, b }) {
  const base = site.base
  return layout({ site, viewer, flash, title: b.topic, here: 'brief', body: html`
<p class="crumb"><a href="${base}/briefs">Known knowledge</a></p>
${titleRow(b.topic)}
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

// ---- the address and key for the Chrome extension (members see it; the owner makes the key)
export function extension({ site, viewer, flash, key, newKey = '' }) {
  const base = site.base
  return layout({ site, viewer, flash, title: 'Extension', here: 'extension', body: html`
${titleRow('The Chrome extension')}
<section class="block split first" aria-labelledby="ext-h">
  <div><h2 id="ext-h">Address and key</h2>
    <p class="muted">Calm Filter's extension can send the claims it sees to this project. Put this address and the key in its config.js (CALM_CHECK and CALM_KEY). Its checks use the allowance of the person who made the key.</p></div>
  <div>
    <dl class="facts">
      <dt>Address</dt><dd><code class="nc-code">${site.address}</code></dd>
      <dt>Key</dt><dd>${key ? `Ends in ${key.last4}, made by ${key.created_by_name} ${day(key.created_at)}${key.used_at ? `, last used ${when(key.used_at)}` : ', not used yet'}` : 'None yet'}</dd>
    </dl>
    ${newKey ? html`<p class="notice" role="status">The new key, shown only this once: <code class="nc-code">${newKey}</code></p>` : ''}
    ${isOwner(viewer) ? html`<div class="nc-key-actions">
      <form method="post" action="${base}/extension/key" class="inline"><button class="button secondary small" type="submit">${key ? 'Make a new key' : 'Make a key'}</button></form>
      ${key ? html`<form method="post" action="${base}/extension/key/remove" class="inline"><button class="link-button danger" type="submit">Remove the key</button></form>` : ''}
    </div>` : html`<p class="muted">Only the project's owner can make a key.</p>`}
  </div>
</section>` })
}

export function notFound({ site, viewer }) {
  return layout({ site, viewer, title: 'Not found', body: html`${titleRow('Not found')}<p>There is nothing at this address.</p><p><a href="${site.base}/">Stories</a></p>` })
}
