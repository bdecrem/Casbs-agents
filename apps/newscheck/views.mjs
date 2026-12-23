// Calm Filter's website (docs/NEWS-CHECK.md), with the look and the words of the site it replaces (hilma
// apps/calm-filter/server/lib/web.mjs, ola.cx/calm-filter): the landing page, which anyone can read; and for the
// project's members Stories (every claim checked), one story (reviews, the owner's rating), Known knowledge (the
// briefs), one brief, and the Extension page (the download, how to install it, the key). Editors and the owner add
// stories and reviews and correct briefs; only the owner rates, makes the key and turns on the morning briefs. People
// sign in with their Workshop account. The look is public/style.css; no script (the Workshop lets none through).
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
const link = (u, t) => /^https?:\/\//.test(u || '') ? html`<a href="${u}" rel="noopener noreferrer" target="_blank">${t || hostOf(u)}</a>` : (t || '')
const CAME = { extension: 'From the Chrome extension', person: 'Added', assistant: 'From the conversation' }
const formError = msg => msg ? html`<p class="notice" role="alert">${msg}</p>` : ''
export const canEdit = v => v && (v.role === 'owner' || v.role === 'editor')
export const isOwner = v => v && v.role === 'owner'
const word = v => html`<span class="r r-${v}">${LABELS[v]}</span>`
const madeBy = b => b.made_by === 'trending' ? `Trending on ${b.trended_on}` : 'Asked for'
const corrected = b => b.edited_at ? ` · corrected by ${b.edited_by}, ${when(b.edited_at)}` : ''
const signIn = (base, to) => `/signin?next=${encodeURIComponent(`${base}${to}`)}`

// the page around every page
export function layout({ site, viewer, title = '', here = '', flash = '', body, landing = false, refresh = 0 }) {
  const { base, address, name } = site
  const nav = (href, label, key) => html`<a href="${base}${href}"${here === key ? html` aria-current="page"` : ''}>${label}</a>`
  const desc = 'A Chrome extension for X and Bluesky that mutes inflammatory posts and marks news claims that do not hold up.'
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#eceff1">
<meta name="robots" content="noindex, nofollow">
${refresh ? html`<meta http-equiv="refresh" content="${refresh}">` : ''}
<title>${title ? `${title} · ${name}` : name}</title>
<meta name="description" content="${desc}">
<meta property="og:title" content="${title || name}">
<meta property="og:description" content="${desc}">
<meta property="og:type" content="website">
<meta property="og:url" content="${address}/">
<meta property="og:image" content="${address}/og.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${base}/icon.png">
<link rel="stylesheet" href="${base}/style.css">
</head>
<body>
<header class="top"><a class="brand" href="${base}/">${name}</a>
  <nav aria-label="Main">${viewer ? [nav('/claims', 'Stories', 'claims'), nav('/briefs', 'Known knowledge', 'briefs'), nav('/extension', 'Extension', 'extension')] : ''}</nav>
  <div class="acct">${viewer ? html`<span class="me">${viewer.name}</span>` : html`<a href="${signIn(base, '/claims')}">Sign in</a>`}</div></header>
<main id="main"${landing ? html` class="landing"` : ''}>
${flash ? html`<p class="notice ok" role="status">${flash}</p>` : ''}
${body}
</main>
</body>
</html>`.toString()
}

// ---- the landing page
export function landing({ site, viewer, flash, release }) {
  const base = site.base
  return layout({ site, viewer, flash, landing: true, body: html`
<h1>${site.name}</h1>
<p class="lead">A Chrome extension for X and Bluesky. It folds away posts written to make you angry, and it marks news claims that reliable sources contradict, have not reported, or report with missing context.</p>
<p class="actions"><a class="btn" href="${viewer ? `${base}/claims` : signIn(base, '/claims')}">${viewer ? 'See the stories' : 'Sign in'}</a></p>

<h2>What it does</h2>
<p>A post written to provoke (an insult, a pile-on, outrage bait) folds into one grey line: Muted, who posted it, and why. Show opens it. A post that reports bad news plainly is not muted. You can also list topics you would rather not see, and people whose own posts are never muted.</p>
<p>When a post states something as news that can be checked, a line under it says how the claim holds up: ${word('contradicted')}, ${word('unconfirmed')} or ${word('missing_context')}, with a few words. Click it for the sources. A claim that holds up gets no line.</p>

<h2>How it works</h2>
<ol class="steps">
<li>A fast model reads each post as it scrolls into view: the text, the post it quotes, the descriptions of its pictures and its link card. It says whether the post is inflammatory and picks out the claim it makes, if any.</li>
<li>If anyone has seen the same claim before, in any wording, the stored answer comes back at once.</li>
<li>A new claim is looked up on the web, in wire services, major outlets and fact-checkers. That takes about 15 seconds; meanwhile the post says Checking this claim.</li>
<li>Every morning a brief is written on each of the ten stories trending on X in the US: what is established, what is still unknown, and the misleading versions going around. A claim about one of those stories is answered from its brief when the brief settles it, in a few seconds.</li>
<li>People review the stories here. The project's editors add stories and reviews, and its owner can change a story's rating; from then on the extension shows that rating instead of the AI's.</li>
</ol>

<h2>The first test</h2>
<p>We ran 213 posts from a new account's For You feed on X through it.</p>
<table class="numbers">
<tr><td>Posts read</td><td>213</td></tr>
<tr><td>Muted</td><td>25</td></tr>
<tr><td>With a checkable claim</td><td>77</td></tr>
<tr class="sub"><td>${word('supported')}</td><td>31</td></tr>
<tr class="sub"><td>${word('unconfirmed')}</td><td>28</td></tr>
<tr class="sub"><td>${word('missing_context')}</td><td>12</td></tr>
<tr class="sub"><td>${word('contradicted')}</td><td>6</td></tr>
<tr><td>Time for a new check, median</td><td>15 s</td></tr>
<tr><td>9 in 10 new checks under</td><td>27 s</td></tr>
</table>

${install({ base, viewer, release })}` })
}
const install = ({ base, viewer, release }) => html`<h2 id="install">Install it</h2>
<ol class="steps">
<li>${viewer ? release ? html`<a href="${release.address}">Download the extension</a> <span class="quiet">(version ${release.version})</span>` : 'There is no download here yet' : html`<a href="${signIn(base, '/extension')}">Sign in to download the extension</a>`}.</li>
<li>Unzip it.</li>
<li>In Chrome, open <code>chrome://extensions</code>.</li>
<li>Turn on Developer mode, top right.</li>
<li>Click Load unpacked and pick the unzipped folder.</li>
<li>Open X or Bluesky. The extension's button in Chrome's toolbar has its settings.</li>
</ol>
<p class="quiet">The download carries the project's key, so keep it among the project's members.</p>`

/** What a visitor, or someone signed in who is not in the project, gets at a page for members. */
export function membersOnly({ site, to }) {
  return layout({ site, viewer: null, title: 'Sign in', body: html`
<h1>Sign in</h1>
<p class="lead small">The stories and briefs are for the project's members. Sign in with your Workshop account; if you are signed in already, ask the project's owner to add you.</p>
<p class="actions"><a class="btn" href="${signIn(site.base, to)}">Sign in</a></p>` })
}

// ---- Stories: every claim checked
export function claims({ site, viewer, flash, rows, total, q, ratingFilter, page, pages, error = '', values = {} }) {
  const base = site.base
  const at = n => { const p = new URLSearchParams({ ...(q && { q }), ...(ratingFilter && { rating: ratingFilter }), ...(n > 1 && { page: n }) }).toString(); return `${base}/claims${p ? `?${p}` : ''}` }
  return layout({ site, viewer, flash, title: 'Stories', here: 'claims', body: html`
<h1>Stories</h1>
<form class="filter" method="get" action="${base}/claims" role="search">
<input type="search" name="q" value="${q}" placeholder="Search the claims" aria-label="Search the claims">
<select name="rating" aria-label="Rating"><option value="">All ratings</option>${VERDICTS.map(v => html`<option value="${v}"${v === ratingFilter ? html` selected` : ''}>${LABELS[v]}</option>`)}</select>
<button class="btn quiet-btn">Search</button>
</form>
${canEdit(viewer) ? html`<details class="edit"${error ? html` open` : ''}><summary>Add a story</summary>
${formError(error)}
<form class="form" method="post" action="${base}/claims" novalidate>
<label>The claim<textarea name="claim" rows="3" maxlength="1000" required>${values.claim || ''}</textarea></label>
<label>Link to the post (optional)<input name="url" type="text" inputmode="url" value="${values.url || ''}" maxlength="1000"></label>
<button class="btn">Check it</button>
</form></details>` : ''}
${rows.length ? html`<p class="meta count">${plural(total, 'claim')}${pages > 1 ? `, page ${page} of ${pages}` : ''}</p>
<ol class="stories">${rows.map(c => html`<li><a href="${base}/claims/${c.id}">${c.claim}</a>
<p class="meta">${status(c)} · ${c.human_verdict ? c.human_by : 'AI'}${c.reviews ? ` · ${plural(c.reviews, 'review')}` : ''} · ${when(c.created_at)}</p></li>`)}</ol>` : html`<p class="empty">${q || ratingFilter ? 'No story matches.' : 'Nothing checked yet.'}</p>`}
${pages > 1 ? html`<p class="pager">${page > 1 ? html`<a href="${at(page - 1)}">Newer</a>` : ''}${page < pages ? html`<a href="${at(page + 1)}">Older</a>` : ''}</p>` : ''}` })
}
// the rating as words; "Checking" while the check runs
const status = c => ratingOf(c) ? word(ratingOf(c)) : c.status === 'failed' ? html`<span class="r r-failed">Could not be checked</span>` : html`<span class="r r-checking">Checking</span>`

// ---- one story
export function claim({ site, viewer, flash, c, reviews, changes, brief, error = '' }) {
  const base = site.base, post = c.post || {}
  const checking = c.status === 'checking' && !c.human_verdict
  return layout({ site, viewer, flash, title: c.claim.slice(0, 60), refresh: checking ? 5 : 0, body: html`
<p class="back"><a href="${base}/claims">Stories</a></p>
<h1 class="claim">${c.claim}</h1>
<p class="meta from">${post.url ? html`${link(post.url, post.author ? `The post by ${post.author}` : 'The post')} · ` : ''}${CAME[c.came_from]}${c.added_by ? ` by ${c.added_by}` : ''}, ${when(c.created_at)}</p>
<section class="rating-block">
<p class="rating-line">${checking ? html`<span class="spin" aria-hidden="true"></span>Checking this claim` : status(c)}</p>
${summaryOf(c) ? html`<p class="summary">${summaryOf(c)}</p>` : ''}
${c.human_verdict ? html`<p class="meta">Set by ${c.human_by}, ${when(c.human_at)}. The AI said ${c.verdict ? LABELS[c.verdict] : 'nothing'}${c.summary ? `: ${c.summary}` : '.'}</p>`
    : c.status === 'done' ? html`<p class="meta">Set by the AI, ${when(c.checked_at)}${brief ? html`, with the brief on <a href="${base}/briefs/${brief.id}">${brief.topic}</a>` : ''}.</p>` : ''}
${c.status === 'failed' && !c.human_verdict && canEdit(viewer) ? html`<form method="post" action="${base}/claims/${c.id}/again"><button class="btn quiet-btn">Check it again</button></form>` : ''}
${c.sources.length ? html`<ul class="sources">${c.sources.map(s => html`<li>${link(s.url, html`<b>${s.outlet || hostOf(s.url)}</b> ${s.title}`)}${s.published ? html` <span class="quiet">${s.published}</span>` : ''}</li>`)}</ul>` : ''}
</section>
${isOwner(viewer) ? html`<details class="edit"${error ? html` open` : ''}><summary>Change the rating</summary>
${formError(error)}
<form class="form" method="post" action="${base}/claims/${c.id}/rating" novalidate>
<fieldset class="choices"><legend>Your rating</legend>${VERDICTS.map(v => html`<label class="choice"><input type="radio" name="verdict" value="${v}"${ratingOf(c) === v ? html` checked` : ''}>${word(v)}</label>`)}</fieldset>
<label>What the sources say, in one sentence<input name="reason" maxlength="600" required value="${c.human_summary || ''}"></label>
<button class="btn">Save rating</button>
</form></details>` : ''}
${changes.length ? html`<h2>Changes of the rating</h2><ol class="history">${changes.map(x => html`<li>${x.from_verdict ? html`${word(x.from_verdict)} to ` : ''}${word(x.to_verdict)} by ${x.by_name}, ${when(x.at)}<p>${x.reason}</p></li>`)}</ol>` : ''}
<h2 id="reviews">Reviews</h2>
${reviews.length ? html`<ol class="reviews">${reviews.map(r => html`<li><p class="who"><b>${r.by_kind === 'reader' ? 'A reader, through the extension' : r.by_name}</b>${r.verdict ? html` · thinks: ${word(r.verdict)}` : ''} · ${when(r.at)}</p>${paras(r.note)}${r.link ? html`<p>${link(r.link)}</p>` : ''}</li>`)}</ol>` : html`<p class="empty">No reviews yet.</p>`}
${canEdit(viewer) ? html`<h2>Add a review</h2>
<form class="form" method="post" action="${base}/claims/${c.id}/reviews" novalidate>
<fieldset class="choices"><legend>What you think (optional)</legend>${VERDICTS.map(v => html`<label class="choice"><input type="radio" name="verdict" value="${v}">${word(v)}</label>`)}</fieldset>
<label>Note<textarea name="note" rows="3" maxlength="2000" required></textarea></label>
<label>Source (optional)<input name="link" type="text" inputmode="url" maxlength="1000"></label>
<button class="btn">Add review</button>
</form>` : ''}` })
}

// ---- Known knowledge: the briefs
export function briefs({ site, viewer, flash, list, daily, error = '', values = {} }) {
  const base = site.base
  return layout({ site, viewer, flash, title: 'Known knowledge', here: 'briefs', body: html`
<h1>Known knowledge</h1>
<p class="lead small">Briefs on the stories trending on X in the US, kept for two weeks. A claim about one of them is answered from its brief when the brief settles it.</p>
<div class="split"><p>${daily.on ? `Every morning: on since ${day(daily.set_at)}, on the allowance of ${daily.by}.${daily.last_day ? ` Last run for ${daily.last_day}.` : ''}` : `Every morning: off. When on, about ten briefs are written soon after ${HOUR}:${String(MINUTE).padStart(2, '0')}, Pacific time.`}</p>
${isOwner(viewer) ? html`<form method="post" action="${base}/briefs/daily"><input type="hidden" name="on" value="${daily.on ? '0' : '1'}"><button class="btn quiet-btn">${daily.on ? 'Turn off' : 'Turn on'}</button></form>` : ''}</div>
${canEdit(viewer) ? html`<details class="edit"${error ? html` open` : ''}><summary>Ask for a brief on a story</summary>
${formError(error)}
<form class="form" method="post" action="${base}/briefs" novalidate>
<label>The story<input name="topic" type="text" required maxlength="200" value="${values.topic || ''}"></label>
<button class="btn">Write the brief</button>
</form></details>` : ''}
${list.length ? html`<ol class="stories">${list.map(b => html`<li><a href="${base}/briefs/${b.id}">${b.topic}</a>${b.story ? html`<p>${b.story}</p>` : ''}
<p class="meta">${madeBy(b)} · written ${when(b.updated_at)}${corrected(b)} · ${plural(b.established.length, 'fact')}</p></li>`)}</ol>` : html`<p class="empty">No briefs yet.</p>`}` })
}

export function brief({ site, viewer, flash, b, error = '' }) {
  const base = site.base
  return layout({ site, viewer, flash, title: b.topic, body: html`
<p class="back"><a href="${base}/briefs">Known knowledge</a></p>
<h1>${b.topic}</h1>
${b.story ? html`<p class="lead small">${b.story}</p>` : ''}
<p class="meta">${madeBy(b)} · written ${when(b.updated_at)}${corrected(b)}</p>
${canEdit(viewer) ? html`<details class="edit"${error ? html` open` : ''}><summary>Correct this brief</summary>
${formError(error)}
<form class="form" method="post" action="${base}/briefs/${b.id}" novalidate>
<label>Story<input name="topic" value="${b.topic}" maxlength="120" required></label>
<label>What happened<textarea name="story" rows="2" maxlength="400">${b.story || ''}</textarea></label>
<label>Also called<span class="hint">One per line</span><textarea name="names" rows="4">${b.names.join('\n')}</textarea></label>
<label>Established<span class="hint">One per line: date | fact | outlet | link</span><textarea name="established" rows="8">${b.established.map(f => [f.date || '', f.fact, f.outlet || '', f.url || ''].join(' | ')).join('\n')}</textarea></label>
<label>Still unknown<span class="hint">One per line</span><textarea name="unknown" rows="4">${b.unknown.join('\n')}</textarea></label>
<label>Misleading versions<span class="hint">One per line: what is claimed | what reliable sources say | outlet | link</span><textarea name="misleading" rows="5">${b.misleading.map(m => [m.version, m.sources_say, m.outlet || '', m.url || ''].join(' | ')).join('\n')}</textarea></label>
<button class="btn">Save brief</button>
</form></details>` : ''}
<h2>Also called</h2>
<p>${b.names.join(' · ')}</p>
<h2>Established</h2>
<ol class="facts">${b.established.map(f => html`<li><span class="quiet">${f.date || ''}</span><p>${f.fact} ${link(f.url, f.outlet)}</p></li>`)}</ol>
<h2>Still unknown</h2>
${b.unknown.length ? html`<ul class="plain">${b.unknown.map(u => html`<li>${u}</li>`)}</ul>` : html`<p class="empty">Nothing listed.</p>`}
<h2>Misleading versions going around</h2>
${b.misleading.length ? html`<ul class="plain">${b.misleading.map(m => html`<li><p><b>${m.version}</b></p><p>${m.sources_say} ${link(m.url, m.outlet)}</p></li>`)}</ul>` : html`<p class="empty">None found.</p>`}` })
}

// ---- the extension: the download, how to install it, and for the owner its key
export function extension({ site, viewer, flash, key, release, newKey = '' }) {
  const base = site.base
  return layout({ site, viewer, flash, title: 'Extension', here: 'extension', body: html`
<h1>The Chrome extension</h1>
${install({ base, viewer, release })}
<h2>Address and key</h2>
${newKey ? html`<p class="notice ok" role="status">The new key, shown only this once: <code class="key">${newKey}</code></p>` : ''}
<p>The extension sends the claims it sees to <code class="key">${site.address}</code>.</p>
<p>${key ? `Its key ends in ${key.last4}, made by ${key.created_by_name} ${day(key.created_at)}${key.used_at ? `, last used ${when(key.used_at)}` : ', not used yet'}. The checks use that person's allowance.` : 'There is no key yet, so the extension gets no answers.'}</p>
${isOwner(viewer) ? html`${key ? html`<p class="quiet">A new key stops the checks in every extension already installed.</p>` : ''}
<div class="actions"><form method="post" action="${base}/extension/key"><button class="btn quiet-btn">${key ? 'Make a new key' : 'Make a key'}</button></form>
${key ? html`<form method="post" action="${base}/extension/key/remove"><button class="linkish">Remove the key</button></form>` : ''}</div>` : ''}` })
}

export function notFound({ site, viewer }) {
  return layout({ site, viewer, title: 'Not found', body: html`<h1>Not found</h1><p>There is nothing at this address. <a href="${site.base}/">${site.name}</a></p>` })
}
