// Every page, as small functions that return HTML. All values pass through the html tag, which escapes them.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { html, raw } from './html.mjs'
import { ORIGIN, INVITE_DAYS, MIN_PASSWORD } from './config.mjs'
import { here, lookOf, looks } from './look.mjs'
import { icon } from './icons.mjs'
import { lookChooser } from './views/look.mjs'
import { projectsOf, TYPES, websiteOf } from './projects.mjs'
import { markdown } from './research/markdown.mjs'
import { HELP } from './help.mjs'
const ADDRESS = ORIGIN.replace(/^https?:\/\//, '')     // the site's address as people write it, e.g. casbs.ola.cx

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
// a short hash of a static file, so a changed stylesheet or script is fetched again
const version = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(PUBLIC, f))).digest('hex').slice(0, 10)
const CSS = `/static/site.css?v=${version('site.css')}`
const JS = `/static/site.js?v=${version('site.js')}`

const SITE = 'The Workshop'     // the name people see (Luke, 2026-12-16); the repo and settings keep CASBS Agents
const DESCRIPTION = 'Research assistants for fellows of the Center for Advanced Study in the Behavioral Sciences, under one account.'

// ---- dates, in the Center's time zone
const DATE = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric' })
const DATETIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
export const day = iso => DATE.format(new Date(iso))
export const when = iso => DATETIME.format(new Date(iso))

// "Safari on a Mac", from a User-Agent string
function device(ua = '') {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  const os = /iPhone/.test(ua) ? 'an iPhone' : /iPad/.test(ua) ? 'an iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'a Mac'
    : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : ''
  if (browser && os) return `${browser} on ${os}`
  return browser || (os ? `A browser on ${os}` : 'Another browser or program')
}

// ---- the frame of every page. Signed in: the rail (the open project, you) on the left and the page beside it; a
// page may add a right pane (the conversation opens a source or an output there). Signed out: a top bar, the page,
// and a footer with the sky, the signed-out way to change the look. The look is set here, on <html>, from the account or the cookie (lib/look.mjs).
export function layout({ title, user, csrf, flash, body, wide = false, nav = '', bodyClass = '', full = false, noindex = false, paper = false, side = null, fill = false, panelOpen = false, welcome = false }) {
  const fullTitle = title ? `${title} · ${SITE}` : SITE
  const { look: chosen, path: here_, app } = here()
  // signed out, every page is in the House look (Bart, Dec 17: "The SIGNIN page needs to be in the HOUSE theme"); only
  // the old landing page (full) still turns through the looks with its sky
  const look = user || full ? chosen : 'house'
  const flashHtml = flash ? html`<p class="notice" role="status">${flash}</p>` : ''
  // an archive page asked for as the pane beside the conversation (?pane=1, the rail's links through site.js): only
  // the pane, which the script puts in place of the one on the page
  if (user && here().pane) return html`<!doctype html>
<html lang="en" data-theme="${look}"><head><meta charset="utf-8"><title>${fullTitle}</title><meta name="robots" content="noindex"></head><body>
<div class="desk"><aside class="side archive" aria-label="${title || SITE}">
  <div class="bar archive-bar"><span><a href="${here_}">Open as a page</a>${closeLink(here_.replace(/\/[^/]+$/, '') || '/', html` data-close-pane`)}</span></div>
  <div class="archive-body${paper ? ' paper' : ''}">${flashHtml}${body}</div>
</aside></div>
</body></html>`.toString()
  return html`<!doctype html>
<html lang="en" data-theme="${look}"${app ? html` data-app` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${fullTitle}</title>
<meta name="description" content="${DESCRIPTION}">${noindex ? html`
<meta name="robots" content="noindex">` : ''}
<meta name="theme-color" content="${welcome ? WELCOME_SKY : lookOf(look).themeColor}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE}">
<meta property="og:title" content="${title || SITE}">
<meta property="og:description" content="${DESCRIPTION}">
<meta property="og:url" content="${ORIGIN}/">
<meta property="og:image" content="${ORIGIN}/static/og.png?v=2">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${ORIGIN}/static/og.png?v=2">
<link rel="icon" href="/static/favicon.svg?v=3" type="image/svg+xml">
<link rel="icon" href="/static/favicon-32.png?v=3" type="image/png" sizes="32x32">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.png?v=3">
<link rel="manifest" href="/static/site.webmanifest">
<link rel="preload" href="/static/fonts/InstrumentSans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${CSS}">
<script src="${JS}" defer></script>
</head>
<body${bodyClass ? html` class="${bodyClass}"` : ''}>
${user ? html`<div class="desk${side ? ' has-side' : ''}${fill ? ' fill' : ''}${panelOpen ? ' panel-open' : ''}">
${rail(user, csrf, nav, here_, fill && panelOpen)}
${fill ? html`<main class="main convo" id="main">
${body}
</main>` : html`<main class="main${paper ? ' paper' : ''}" id="main"><div class="page${wide ? ' wide' : ''}">
${flashHtml}
${body}
</div></main>`}
${side || ''}
</div>` : welcome ? html`<header class="w-top"><nav aria-label="Main"><a href="/signin">Sign in</a></nav></header>
<main class="w-main" id="main">
${body}
</main>
<footer class="w-foot"><p>Made by Bart Decrem and Luke Miratrix, CASBS fellows 2026-27. Not an official CASBS or Stanford service.</p></footer>` : html`<header class="l-top">
  <a class="word" href="/">${SITE}</a>
  <nav aria-label="Main"><a href="/signin"${nav === 'signin' ? html` aria-current="page"` : ''}>Sign in</a><a class="btn" href="/signup"${nav === 'signup' ? html` aria-current="page"` : ''}>Create an account</a></nav>
</header>
<main class="${full ? 'l-main' : 'out-main'}" id="main">
${flashHtml}
${body}
</main>
<footer class="l-foot">
  <p>Made by Bart Decrem and Luke Miratrix, CASBS fellows 2026-27. Not an official CASBS or Stanford service.</p>
  ${full ? skyForm(csrf, look) : ''}
</footer>`}
</body>
</html>`.toString()
}

// The signed-out pages' look switch, on its own line in the footer: one round button with a drawing of the sky that turns through three looks in
// the order of a day: Day (Light), Dusk (House), Night (Dark), then Day again. The drawing shows the look you are in;
// a press goes to the next one. Every state of the drawing is set by CSS from <html data-theme>, so the server draws
// the right one with no script; the button's value is the next look, so the form works without the script too.
// Any other look (one chosen on the Account page) is not on the sky: the drawing is the sun, the label names the look,
// and a press goes to Day. The form carries every look's browser colour for the script.
export const SKY = { light: 'Day', house: 'Dusk', dark: 'Night' }
export const SKY_NEXT = { light: 'house', house: 'dark', dark: 'light' }
const skyNext = look => SKY_NEXT[look] || 'light'
export const skyLabel = look => `${SKY[look] || lookOf(look).name}. Switch to ${SKY[skyNext(look)].toLowerCase()}.`
const skyForm = (csrf, look) => html`<form class="sky" method="post" action="/look" data-sky data-theme-colors="${JSON.stringify(Object.fromEntries(looks().map(l => [l.key, l.themeColor])))}">
  ${csrfField(csrf)}
  <button type="submit" name="look" value="${skyNext(look)}" aria-label="${skyLabel(look)}">
    <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true" focusable="false">
      <defs><mask id="sky-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
        <rect width="32" height="32" fill="#fff"/>
        <circle class="sky-bite" cx="21" cy="10.5" r="7" fill="#000"/>
        <rect class="sky-ground" x="0" y="20.6" width="32" height="12" fill="#000"/>
      </mask></defs>
      <g mask="url(#sky-mask)">
        <g class="sky-rays">${[0, 45, 90, 135, 180, 225, 270, 315].map(a => html`<line x1="16" y1="5.2" x2="16" y2="7.6" transform="rotate(${a} 16 16)"/>`)}</g>
        <circle class="sky-body" cx="16" cy="16" r="5.6"/>
      </g>
      <line class="sky-line" x1="5" y1="20.6" x2="27" y2="20.6"/>
      <path class="sky-star a" d="M24.5 19.2l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7z"/>
      <circle class="sky-star b" cx="9" cy="8.5" r=".9"/>
    </svg>
  </button>
</form>`

// The rail (Bart, Dec 17: "get rid of the popup to select a project ... instead list each of the projects ... the active
// project is open and, with a slight indent, and tighter linespacing ... shows the entries for library/output/notebook/
// settings - which all open in the right sidebar", and "the user should be able to LIVE in CONVERSATIONS and not miss
// anything. those other sections are more like archives"). Every project by name with the icon of its type, under a
// small underlined link to the page with all of them; the open one shows its archive pages under it, indented. A
// project's name opens its conversation; an archive page opens in the pane beside it (data-pane, site.js), or as its
// own page without the script. What belongs to the person (teams, account, the look, sign out) is in one menu behind
// their name at the bottom, a <details>, so it opens without the script.
const UPDOWN = () => icon('updown', { cls: 'i' })
const PLUS = () => icon('plus', { cls: 'i' })
// one thin line drawing per type of project, beside its name wherever projects are listed (lib/icons.mjs)
export const typeIcon = (type, size = 17) => icon(type, { cls: 'type-icon', size })
// 18 in the rail, as the apps' sidebar draws them (Bart, Dec 18: icons that "appear different in the House theme then on
// iPhone/macOS")
const titled = p => html`${typeIcon(p.type, 18)}<span class="name">${p.name}<span class="visually-hidden">, ${TYPES[p.type].label}</span></span>`
// a project's archive pages, in the order the rail lists them: [path under the project, label]
export function archivesOf(p) {
  const t = TYPES[p.type]
  if (p.type === 'reviewer') return [['/library', 'Library'], ['/settings', 'Settings']]
  if (p.type === 'reporter') return [['/editions', 'Editions'], ['/stories', 'Stories'], ['/brief', 'Brief'], ['/settings', 'Settings']]
  if (t.part) return [['/library', 'Library'], ['/outputs', 'Outputs'], ['/settings', 'Settings']]
  if (!t.ready) return [['/settings', 'Settings']]
  return [['/library', 'Library'], ['/outputs', 'Outputs'], ...(p.type === 'builder' ? [['/files', 'Files'], ['/runs', 'Runs'], ['/versions', 'Versions'], ['/downloads', 'Downloads']] : []),
    ['/decisions', 'Lab Notebook'], ['/settings', 'Settings']]
}
// which set of archive pages a project has, by name, so the script can unfold them under a project the moment it is
// clicked (site.js ARCHIVES lists the same sets)
const archiveKind = p => ['reviewer', 'reporter'].includes(p.type) ? p.type : TYPES[p.type].part ? 'part'
  : !TYPES[p.type].ready ? 'later' : p.type === 'builder' ? 'builder' : 'research'
// the projects whose conversation has the Overview beside it (question, plan, jobs, conversations): the same as
// `overview` in lib/api.mjs. It is the first of the open project's pages in the rail (Bart, Dec 18: "a PEER to
// Library/Outputs/Lab Notebook ... put it in the left sidebar, above Library"); site.js opens it beside the conversation
export const hasOverview = p => !!TYPES[p.type]?.ready && TYPES[p.type].agent !== false && p.type !== 'reporter'
function rail(user, csrf, nav, at, overviewOpen = false) {
  const mine = projectsOf(user.id), home = `/${user.handle}`
  const open = mine.find(p => at === p.path || at.startsWith(`${p.path}/`))
  const item = (href, label, on) => html`<a class="p" href="${href}"${on ? html` aria-current="page"` : ''}>${label}</a>`
  const listed = mine.slice(0, 12)
  if (open && !listed.includes(open)) listed[11] = open
  const whose = p => p.role === 'owner' ? '' : html`<span class="whose">${p.owner_name}</span>`
  const more = mine.length > listed.length ? html`<a class="p" href="${home}">All ${mine.length} projects</a>` : ''
  const fresh = html`<a class="p new" href="/new"${at === '/new' ? html` aria-current="page"` : ''}>${PLUS()}New project</a>`
  const overview = p => hasOverview(p) ? html`<a class="a" href="${p.path}?open=info" data-panel data-overview aria-controls="overview"${overviewOpen ? html` aria-current="page"` : ''}>Overview</a>` : ''
  const archives = p => html`<div class="archives" role="group" aria-label="${p.name}">${overview(p)}${site(p)}${archivesOf(p).map(([sub, label]) => {
    const href = `${p.path}${sub}`
    return html`<a class="a" data-pane="${href}?pane=1"${at.startsWith(href) ? html` aria-current="page"` : ''} href="${href}">${label}</a>`
  })}</div>`
  // a Builder project's own website (its network switch is on) opens in a tab of its own: it is not one of these pages
  const site = p => websiteOf(p) ? html`<a class="a" href="${websiteOf(p).path}" target="_blank" rel="noopener">Website</a>` : ''
  const proj = p => p === open
    ? html`<a class="p open" href="${p.path}"${at === p.path || at.startsWith(`${p.path}/chat`) ? html` aria-current="page"` : ''}>${titled(p)}${whose(p)}</a>${archives(p)}`
    : html`<a class="p" href="${p.path}" data-kind="${archiveKind(p)}"${websiteOf(p) ? html` data-site="${websiteOf(p).path}"` : ''}>${titled(p)}${whose(p)}</a>`
  return html`<aside class="rail${open ? ' in-project' : ''}" aria-label="Sidebar">
  <a class="word" href="${home}"><img class="mark" src="/static/icon-study.svg" alt="" width="24" height="24">Workshop</a>
  <nav class="rail-nav projects" aria-label="Projects">
    <a class="all" href="${home}"${at === home ? html` aria-current="page"` : ''}>Projects</a>
    ${listed.map(proj)}
    ${more}
    ${fresh}
  </nav>
  <details class="menu you" name="rail-menu">
    <summary><span class="name">${user.name}</span>${UPDOWN()}</summary>
    <div class="pop">
      ${item('/account', 'Account', nav === 'account')}
      ${item('/account#look', 'Look', false)}
      ${item('/teams', 'Teams', nav === 'teams')}
      ${user.is_owner ? item('/owners', 'Site admin', nav === 'owner') : ''}
      <hr>
      <form method="post" action="/signout">${csrfField(csrf)}<button class="p" type="submit">Sign out</button></form>
    </div>
  </details>
</aside>`
}

export const csrfField = token => token ? html`<input type="hidden" name="csrf" value="${token}">` : ''

// one labelled field, with its error under the label
export function field({ name, label, type = 'text', value = '', error = '', hint = '', autocomplete = '', required = false, attrs = '' }) {
  const id = `f-${name}`
  return html`<div class="field${error ? ' has-error' : ''}">
  <label for="${id}">${label}</label>
  ${hint ? html`<p class="hint" id="${id}-hint">${hint}</p>` : ''}
  <input id="${id}" name="${name}" type="${type}" value="${type === 'password' ? '' : value}"${autocomplete ? html` autocomplete="${autocomplete}"` : ''}${required ? html` required` : ''}${hint || error ? html` aria-describedby="${hint ? `${id}-hint ` : ''}${error ? `${id}-error` : ''}"` : ''}${error ? html` aria-invalid="true"` : ''}${attrs ? html` ${raw(attrs)}` : ''}>
  ${error ? html`<p class="field-error" id="${id}-error">${error}</p>` : ''}
</div>`
}
export const formError = msg => msg ? html`<p class="form-error" role="alert">${msg}</p>` : ''

// ---- pages

// The landing page (Bart, 2026-12-17, from the design "Workshop landing page, first concept"): the app's icon, the
// name, one paragraph, one button to sign up (no line for the apps, Bart: "get rid of also on iphone"). One look of its own, the icon's night sky running
// down to the dark look's ground, whatever look is chosen; so no sky switch in its footer. Sign in is the only link at
// the top: one account opens the website and both apps.
const WELCOME_SKY = '#3a1806'
export const landing = () => layout({ welcome: true, bodyClass: 'is-welcome', body: html`
<div class="w-hero">
  <img class="w-icon" src="/static/icon-study.svg" alt="" width="152" height="152">
  <h1>Workshop</h1>
  <p>AI agents for CASBS fellows, running on the Mac Studio in Study 16. A researcher that works through your data, or finds the sources and gathers them. Plus a fact checker, a paper reviewer and a coder.</p>
  <a class="w-cta" href="/signup">Get access now</a>
</div>` })

// The landing page before that one, kept and still served at /landing/sources (git tag landing-sources): the
// question, and beside it the page of the source the answer comes from, the quote marked.
// One example per look (Bart, 2026-12-14: "when a user flips the theme on the landing page, the example changes"):
// all three are in the page, stacked in one grid cell so the frame keeps the height of the longest, and CSS shows the
// one for <html data-theme>. Every source, author and finding is made up. Dusk (the default) keeps the dockworkers,
// the example in og.png.
const DEMOS = {
  light: {
    question: 'Once parents’ schooling is controlled, does homework time still predict maths marks?',
    answer: 'Barely: the link falls by two thirds and could be chance.',
    source: 'Hájková and Brandt, “Homework and Family Schooling,” p. 418',
    folio: 'Homework and Family Schooling · 418',
    before: 'The panel follows 2,314 pupils at nineteen schools around Olomouc from 2009 to 2011. Weekly homework hours predict the spring mathematics mark, but ',
    quote: 'once parents’ schooling is entered, the coefficient on homework falls by two thirds and is no longer distinguishable from zero',
    after: ' (table 3).',
  },
  house: {
    question: 'What did dockworkers in Danzig earn next to farm hands?',
    answer: 'About twice as much in the shipping season.',
    source: 'Lindqvist, Harbour Towns, p. 142',
    folio: 'Harbour Towns · 142',
    before: 'The wage books of the Neufahrwasser quays survive for eleven of the years between 1891 and 1908. In the busy months ',
    quote: 'a docker in the season took home in one week what a farm hand earned in two',
    after: ', while in January many of the same men stood idle.',
  },
  dark: {
    question: 'Why did the Soutelo women stop selling cheese at the Tuesday market?',
    answer: 'The bus got them to town after the good places were taken.',
    source: 'Esteves, field notebook 7, p. 31',
    folio: 'Notebook 7 · 31',
    before: '9 March 1968. Asked why the women no longer carry their cheeses down to the Tuesday market, Dona Albertina said that since the cart track closed ',
    quote: 'by the time the bus gets in, the places by the fountain are taken, and nobody buys from a woman sitting on the ground',
    after: '. The others at the table agreed.',
  },
  blueprint: {
    question: 'Why did the Kessock yard go on lofting hulls by hand into the 1960s?',
    answer: 'A hull drawn full size on the loft floor cost less to correct than a plate cut wrong.',
    source: 'Ferrier, The Mould Loft, p. 77',
    folio: 'The Mould Loft · 77',
    before: 'The yard bought its first optical marking machine in 1958 and left it under a sheet for five years. The loftsmen’s foreman told the board that ',
    quote: 'a line wrong on the floor is rubbed out with a boot, and a line wrong in steel is a week and a plate',
    after: ', and the directors let the floor stand.',
  },
  night: {
    question: 'How late did the Varlow bakery start its ovens before the strike?',
    answer: 'At two in the morning, three hours before the law allowed.',
    source: 'Marrin, Bread at Night, p. 58',
    folio: 'Bread at Night · 58',
    before: 'The factory inspector came to Varlow Street four times in the winter of 1911 and never at the hour that mattered. The journeymen told him later that ',
    quote: 'the ovens were lit at two, the shutters stayed down until five, and the first loaves went out with the milk',
    after: ', which is why the fines were so small.',
  },
}
export const landingSources = ({ csrf } = {}) => layout({ full: true, csrf, noindex: true, bodyClass: 'is-landing', body: html`
<section class="l-hero"><h1>Ask your sources</h1><p>Bring your papers and books. Ask anything.</p></section>
<section class="shot" aria-label="An example: a question, the answer, and the page of the source it came from">${Object.entries(DEMOS).map(([look, d]) => html`<div class="shot-frame" data-look="${look}">
  <div><p class="q">${d.question}</p><p class="a">${d.answer}</p><p class="c">${d.source}</p></div>
  <div><p class="folio">${d.folio}</p><p>${d.before}<mark>${d.quote}</mark>${d.after}</p></div>
</div>`)}</section>` })

export function signup({ values = {}, errors = {}, error = '', invitation = null, csrf }) {
  const locked = invitation?.email
  return layout({ title: 'Create an account', nav: 'signup', body: html`
<div class="form-page">
  <h1>Create an account</h1>
  ${invitation ? html`<p class="lede-small">You will join <strong>${invitation.team_name}</strong>, the team of ${invitation.owner_name}, once your account is made.</p>` : ''}
  ${formError(error)}
  <form method="post" action="/signup" novalidate>
    ${csrfField(csrf)}
    ${invitation ? html`<input type="hidden" name="invite" value="${invitation.token}">` : ''}
    ${field({ name: 'name', label: 'Name', value: values.name, error: errors.name, autocomplete: 'name', required: true })}
    ${field({ name: 'handle', label: 'Your name in addresses', value: values.handle, error: errors.handle, hint: `Your projects will be at ${ADDRESS}/<this name>. Lower-case letters, digits and hyphens. Leave it empty to use your first name.`,
      attrs: 'autocomplete="off" spellcheck="false" autocapitalize="none" data-handle-for="f-name"' })}
    ${field({ name: 'email', label: 'Email', type: 'email', value: locked || values.email, error: errors.email, autocomplete: 'email', required: true,
      hint: locked ? 'This invitation is for this address.' : '', attrs: locked ? 'readonly' : '' })}
    ${field({ name: 'password', label: 'Password', type: 'password', error: errors.password, autocomplete: 'new-password', required: true, hint: `At least ${MIN_PASSWORD} characters.` })}
    <fieldset class="optional">
      <legend>About your fellowship <span class="muted">(optional)</span></legend>
      <p class="hint">Accounts will later be checked against CASBS affiliation. Leave these empty if you are joining a fellow's team.</p>
      ${field({ name: 'fellowship_year', label: 'Your CASBS fellowship year', value: values.fellowship_year, error: errors.fellowship_year, hint: 'For example 2026-27.' })}
      ${field({ name: 'affiliation', label: 'Affiliation', value: values.affiliation, error: errors.affiliation, autocomplete: 'organization', hint: 'Your university or institution.' })}
    </fieldset>
    <p class="actions"><button class="button" type="submit">Create account</button></p>
  </form>
  <p class="muted">Already have an account? <a href="${invitation ? `/signin?next=/join/${invitation.token}` : '/signin'}">Sign in</a></p>
</div>` })
}

export function signin({ values = {}, error = '', next = '', csrf }) {
  return layout({ title: 'Sign in', nav: 'signin', body: html`
<div class="form-page">
  <h1>Sign in</h1>
  ${formError(error)}
  <form method="post" action="/signin" novalidate>
    ${csrfField(csrf)}
    ${next ? html`<input type="hidden" name="next" value="${next}">` : ''}
    ${field({ name: 'email', label: 'Email', type: 'email', value: values.email, autocomplete: 'username', required: true })}
    ${field({ name: 'password', label: 'Password', type: 'password', autocomplete: 'current-password', required: true })}
    <p class="actions"><button class="button" type="submit">Sign in</button></p>
  </form>
  <p class="muted">No account yet? <a href="/signup">Create one</a>. Forgot your password? Write to Bart Decrem, who can send you a link to set a new one.</p>
</div>` })
}

export function reset({ token, error = '', csrf, email }) {
  return layout({ title: 'Set a new password', body: html`
<div class="form-page">
  <h1>Set a new password</h1>
  <p class="lede-small">For ${email}. This signs you out everywhere else.</p>
  ${formError(error)}
  <form method="post" action="/reset/${token}" novalidate>
    ${csrfField(csrf)}
    ${field({ name: 'password', label: 'New password', type: 'password', autocomplete: 'new-password', required: true, hint: `At least ${MIN_PASSWORD} characters.` })}
    <p class="actions"><button class="button" type="submit">Set password and sign in</button></p>
  </form>
</div>` })
}

function teamRows(teams) {
  return html`<ul class="rows">${teams.map(t => html`<li class="row">
    <a class="row-title" href="/teams/${t.public_id}">${t.name}</a>
    <span class="muted">${t.role === 'owner' ? 'Owner' : 'Member'} · ${t.members} ${t.members === 1 ? 'member' : 'members'}</span>
  </li>`)}</ul>`
}

export function teams({ user, teams, csrf, flash, values = {}, error = '' }) {
  return layout({ title: 'Teams', user, csrf, flash, nav: 'teams', wide: true, body: html`
${titleRow('Teams', 'teams')}
<div class="two-col">
  <section aria-labelledby="yours-h">
    <h2 id="yours-h">Your teams</h2>
    ${teams.length ? teamRows(teams) : html`<p>You are not in a team yet.</p>`}
  </section>
  <section aria-labelledby="new-h" id="new">
    <h2 id="new-h">New team</h2>
    <p>You will be its owner. Invite people with a link; they need an account here, but no CASBS affiliation.</p>
    <form method="post" action="/teams" novalidate>
      ${csrfField(csrf)}
      ${field({ name: 'name', label: 'Team name', value: values.name, error, required: true })}
      <p class="actions"><button class="button" type="submit">Create team</button></p>
    </form>
  </section>
</div>` })
}

export function team({ user, team, members, invitations, newLink, csrf, flash, errors = {}, values = {} }) {
  const owner = team.role === 'owner'
  const base = `/teams/${team.public_id}`
  const others = members.filter(m => m.id !== user.id)
  return layout({ title: team.name, user, csrf, flash, nav: 'teams', wide: true, body: html`
<div class="team-page">
<p class="crumb"><a href="/teams">Teams</a></p>
${titleRow(team.name, 'team')}
<p class="muted subtitle">${owner ? 'You own this team.' : 'You are a member of this team.'} ${members.length} ${members.length === 1 ? 'member' : 'members'}.</p>

${newLink ? html`<section class="new-link" aria-labelledby="link-h">
  <h2 id="link-h">Your invitation link</h2>
  <p>${newLink.email ? html`Send it to ${newLink.email}; only that address can use it.` : 'Send it to the person you are inviting.'} It works once, until ${day(newLink.expires)}. Copy it now: it is not shown again.</p>
  <div class="copy-row">
    <input id="invite-link" type="text" readonly value="${newLink.url}" aria-label="Invitation link">
    <button class="button secondary" type="button" data-copy="invite-link" hidden>Copy link</button>
  </div>
</section>` : ''}

<section class="block" aria-labelledby="members-h">
  <h2 id="members-h">Members</h2>
  <table class="members">
    <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Role</th>${owner ? html`<th scope="col"><span class="visually-hidden">Actions</span></th>` : ''}</tr></thead>
    <tbody>${members.map(m => html`<tr>
      <td data-label="Name">${m.name}${m.id === user.id ? html` <span class="muted">(you)</span>` : ''}${m.affiliation ? html`<span class="sub">${m.affiliation}</span>` : ''}</td>
      <td data-label="Email" class="email">${m.email}</td>
      <td data-label="Role">${m.role === 'owner' ? 'Owner' : 'Member'}</td>
      ${owner ? html`<td class="actions-cell">${m.role === 'member' ? html`
        <form method="post" action="${base}/handover" class="inline" data-confirm="Make ${m.name} the owner of ${team.name}? You will stay on as a member.">${csrfField(csrf)}<input type="hidden" name="user" value="${m.id}"><button class="link-button" type="submit">Make owner</button></form>
        <form method="post" action="${base}/remove" class="inline" data-confirm="Remove ${m.name} from ${team.name}?">${csrfField(csrf)}<input type="hidden" name="user" value="${m.id}"><button class="link-button danger" type="submit">Remove</button></form>` : ''}</td>` : ''}
    </tr>`)}</tbody>
  </table>
  ${!owner ? html`<form method="post" action="${base}/leave" data-confirm="Leave ${team.name}?">${csrfField(csrf)}<p class="actions"><button class="button secondary" type="submit">Leave team</button></p></form>` : ''}
</section>

${owner ? html`
<section class="block split" aria-labelledby="invite-h">
  <div>
    <h2 id="invite-h">Invite someone</h2>
    <p class="muted">A link works once and for ${INVITE_DAYS} days. This site sends no email: you send the link yourself.</p>
  </div>
  <div>
    <form method="post" action="${base}/invitations" novalidate>
      ${csrfField(csrf)}
      ${field({ name: 'email', label: 'Their email (optional)', type: 'email', value: values.email, error: errors.email, hint: 'With an address, only that person can use the link.' })}
      <p class="actions"><button class="button" type="submit">Make an invitation link</button></p>
    </form>
    ${invitations.length ? html`<h3 class="small-h">Open invitations</h3>
    <ul class="rows compact">${invitations.map(i => html`<li class="row">
      <span>${i.email ? html`For ${i.email}` : 'For anyone with the link'}<span class="sub">Made ${day(i.created_at)}${i.by_name ? html` by ${i.by_name}` : ''}, works until ${day(i.expires_at)}</span></span>
      <form method="post" action="${base}/invitations/${i.id}/withdraw" class="inline">${csrfField(csrf)}<button class="link-button" type="submit">Withdraw</button></form>
    </li>`)}</ul>` : ''}
  </div>
</section>

<section class="block split" aria-labelledby="rename-h">
  <div><h2 id="rename-h">Team name</h2></div>
  <div>
    <form method="post" action="${base}/rename" novalidate>
      ${csrfField(csrf)}
      ${field({ name: 'name', label: 'Name', value: values.name ?? team.name, error: errors.name, required: true })}
      <p class="actions"><button class="button secondary" type="submit">Rename team</button></p>
    </form>
  </div>
</section>

${others.length === 0 ? html`<section class="block split" aria-labelledby="delete-h">
  <div><h2 id="delete-h">Delete team</h2></div>
  <div>
    <p>You are its only member. Deleting it cannot be undone.</p>
    <form method="post" action="${base}/delete" data-confirm="Delete ${team.name}? This cannot be undone.">${csrfField(csrf)}<p class="actions"><button class="button danger" type="submit">Delete team</button></p></form>
  </div>
</section>` : html`<p class="muted block-note">To leave this team, first make another member its owner.</p>`}
` : ''}
</div>` })
}

export function join({ user, invitation, problem, csrf }) {
  const t = invitation
  let body
  if (!user) body = html`
  <h1>Join ${t.team_name}</h1>
  <p class="lede-small">${t.owner_name} invited you to their team on ${SITE}.${t.email ? html` The invitation is for ${t.email}.` : ''}</p>
  <p class="actions"><a class="button" href="/signup?invite=${t.token}">Create an account and join</a> <a class="button secondary" href="/signin?next=/join/${t.token}">Sign in to join</a></p>`
  else if (problem === 'member') body = html`
  <h1>You are already in ${t.team_name}</h1>
  <p class="actions"><a class="button" href="/teams/${t.team_pid}">Go to the team</a></p>`
  else if (problem === 'email') body = html`
  <h1>This invitation is for another address</h1>
  <p>It was made for ${t.email}, and you are signed in as ${user.email}. Sign out and sign in with that address, or ask ${t.owner_name} for a link for ${user.email}.</p>`
  else body = html`
  <h1>Join ${t.team_name}</h1>
  <p class="lede-small">${t.owner_name} invited you to their team. You will join as ${user.name} (${user.email}).</p>
  <form method="post" action="/join/${t.token}">${csrfField(csrf)}<p class="actions"><button class="button" type="submit">Join team</button></p></form>`
  return layout({ title: `Join ${t.team_name}`, user, csrf, body: html`<div class="form-page">${body}</div>` })
}

export function account({ user, sessions, currentSessionId, csrf, flash, errors = {}, values = {}, blockers = [], claude = null }) {
  const v = { name: user.name, handle: user.handle, fellowship_year: user.fellowship_year || '', affiliation: user.affiliation || '', ...values }
  const others = sessions.filter(s => s.id !== currentSessionId)
  return layout({ title: 'Account', user, csrf, flash, nav: 'account', wide: true, body: html`
${titleRow('Account', 'account')}

<section class="block split first" aria-labelledby="profile-h">
  <div><h2 id="profile-h">Profile</h2><p class="muted">Team members see your name, email and affiliation.</p></div>
  <form method="post" action="/account/profile" novalidate>
    ${csrfField(csrf)}
    ${formError(errors.profile)}
    ${field({ name: 'name', label: 'Name', value: v.name, error: errors.name, autocomplete: 'name', required: true })}
    ${field({ name: 'handle', label: 'Your name in addresses', value: v.handle, error: errors.handle, required: true, hint: `Your projects are at ${ADDRESS}/${user.handle}. After a change, links with the old name still lead to them.`, attrs: 'autocomplete="off" spellcheck="false" autocapitalize="none"' })}
    ${field({ name: 'fellowship_year', label: 'CASBS fellowship year (optional)', value: v.fellowship_year, error: errors.fellowship_year, hint: 'For example 2026-27.' })}
    ${field({ name: 'affiliation', label: 'Affiliation (optional)', value: v.affiliation, error: errors.affiliation, autocomplete: 'organization' })}
    <p class="actions"><button class="button" type="submit">Save profile</button></p>
  </form>
</section>

<section class="block split" aria-labelledby="look-h" id="look">
  <div><h2 id="look-h">Look</h2></div>
  ${lookChooser({ csrf, look: here().look, labelledBy: 'look-h' })}
</section>

${claude ? html`<section class="block split" aria-labelledby="claude-h">
  <div><h2 id="claude-h">Claude this month</h2><p class="muted">Researcher's assistant runs on Claude. Bart Decrem pays for it; each person has a monthly allowance, counted in tokens (pieces of words read and written).</p></div>
  <div>
    <p class="use-figure"><strong>${tokens(claude.used)}</strong> of ${tokens(claude.limit)} tokens used in ${claude.month}.</p>
    ${meter(claude.used, claude.limit)}
    <p class="muted">The allowance starts again on the 1st. To have it raised, ask Bart Decrem or Luke Miratrix.</p>
  </div>
</section>` : ''}

<section class="block split" aria-labelledby="email-h">
  <div><h2 id="email-h">Email</h2><p class="muted">You sign in with ${user.email}.</p></div>
  <form method="post" action="/account/email" novalidate>
    ${csrfField(csrf)}
    ${field({ name: 'email', label: 'New email', type: 'email', value: values.email, error: errors.email, autocomplete: 'email', required: true })}
    ${field({ name: 'password', label: 'Current password', type: 'password', error: errors.email_password, autocomplete: 'current-password', required: true })}
    <p class="actions"><button class="button secondary" type="submit">Change email</button></p>
  </form>
</section>

<section class="block split" aria-labelledby="password-h">
  <div><h2 id="password-h">Password</h2><p class="muted">Changing it signs you out everywhere else.</p></div>
  <form method="post" action="/account/password" novalidate>
    ${csrfField(csrf)}
    ${field({ name: 'current', label: 'Current password', type: 'password', error: errors.current, autocomplete: 'current-password', required: true })}
    ${field({ name: 'password', label: 'New password', type: 'password', error: errors.password, autocomplete: 'new-password', required: true, hint: `At least ${MIN_PASSWORD} characters.` })}
    <p class="actions"><button class="button secondary" type="submit">Change password</button></p>
  </form>
</section>

<section class="block split" aria-labelledby="sessions-h">
  <div><h2 id="sessions-h">Where you are signed in</h2></div>
  <div>
    <ul class="rows compact">${sessions.map(s => html`<li class="row">
      <span>${device(s.user_agent)}${s.id === currentSessionId ? html` <span class="muted">(this browser)</span>` : ''}<span class="sub">Signed in ${day(s.created_at)}, last used ${when(s.last_used_at)}</span></span>
    </li>`)}</ul>
    ${others.length ? html`<form method="post" action="/account/sessions/end-others">${csrfField(csrf)}<p class="actions"><button class="button secondary" type="submit">Sign out everywhere else</button></p></form>`
      : html`<p class="muted">You are signed in only here.</p>`}
  </div>
</section>

<section class="block split" aria-labelledby="delete-h" id="delete">
  <div><h2 id="delete-h">Delete account</h2><p class="muted">This removes your account, the teams where you are the only member, and the projects where you are the only member. It cannot be undone.</p></div>
  <div>
    ${blockers.length ? html`<p>${blockers.some(b => b.project) ? 'First remove the other members of these teams and projects, or make someone else the owner of the teams:' : html`First make someone else the owner of ${blockers.length === 1 ? 'this team' : 'these teams'}, or remove the other members:`}</p>
    <ul class="plain">${blockers.map(t => html`<li><a href="${t.project ? `${t.path}/settings` : `/teams/${t.public_id}`}">${t.name}</a></li>`)}</ul>` : html`
    <form method="post" action="/account/delete" novalidate>
      ${csrfField(csrf)}
      ${formError(errors.delete)}
      ${field({ name: 'password', label: 'Current password', type: 'password', autocomplete: 'current-password', required: true })}
      ${field({ name: 'confirm', label: 'Type delete my account', value: '', required: true, attrs: 'autocomplete="off" spellcheck="false"' })}
      <p class="actions"><button class="button danger" type="submit">Delete account</button></p>
    </form>`}
  </div>
</section>` })
}

// token counts as people read them: 1.2 million, 34,000
export function tokens(n) {
  n = Number(n) || 0
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('en-US', { maximumFractionDigits: n >= 1e7 ? 0 : 1 })} million`
  return n.toLocaleString('en-US')
}
// a bar for use against a limit; <meter> is drawn by the browser and read out by screen readers
export const meter = (used, limit) => html`<meter class="use-meter" min="0" max="${limit}" low="${Math.round(limit * 0.8)}" high="${Math.round(limit * 0.95)}" optimum="0" value="${Math.min(used, limit)}">${Math.round(100 * used / Math.max(1, limit))}%</meter>`

// ---- "What is this?" (Luke, 2026-12-16): a link at the right of a page's title to a short help page for that kind
// of page (lib/help.mjs). It remembers the page it came from, for the way back. In a conversation it opens in the pane.
// Since Dec 18 it is a circled question mark (Bart: "just the question mark, as an icon ... about the same prominence as
// the current ? in 'What is this?' but with a circle around it"), named for screen readers by its label
export const helpLink = (key, pane = '') => html`<a class="help-link icon-button" href="/help/${key}?from=${encodeURIComponent(here().path)}"${pane ? html` data-pane="${pane}"` : ''} aria-label="What is this?">${icon('help')}</a>`
// Close on a pane or panel: an X in the same hand as the help icon (Bart, Dec 18), named Close for screen readers
export const closeLink = (href, attrs = '') => html`<a class="close icon-button" href="${href}"${attrs} aria-label="Close">${icon('close')}</a>`
export const titleRow = (title, key, extra = '', cls = 'page-title') => html`<div class="title-row"><h1 class="${cls}">${title}</h1><span class="title-side">${helpLink(key)}${extra}</span></div>`
export function helpPage({ user, csrf, key, text, from }) {
  return layout({ title: HELP[key], user, csrf, nav: '', wide: true, body: html`
${from ? html`<p class="crumb"><a href="${from}">Back</a></p>` : ''}
<h1 class="page-title">${HELP[key]}</h1>
<article class="doc help-doc">${markdown(text, { doc: true })}</article>` })
}

export function message({ title, text, user = null, csrf = null, link = null }) {
  return layout({ title, user, csrf, body: html`<div class="form-page">
  <h1>${title}</h1>
  <p>${text}</p>
  ${link ? html`<p class="actions"><a class="button secondary" href="${link.href}">${link.label}</a></p>` : ''}
</div>` })
}
export const notFound = ({ user, csrf } = {}) => message({ title: 'Page not found', user, csrf,
  text: 'There is nothing at this address. The link may be mistyped, or it is for a team or project you are not in.', link: { href: '/', label: 'Go to the start page' } })
export const invitationGone = ({ user, csrf } = {}) => message({ title: 'This invitation link does not work', user, csrf,
  text: 'It has been used, withdrawn or has expired, or it was copied incompletely. Ask the person who sent it for a new one.', link: { href: '/', label: 'Go to the start page' } })
export const resetGone = () => message({ title: 'This link does not work',
  text: 'A link to set a new password works once and for an hour. Ask Bart Decrem for a new one.', link: { href: '/signin', label: 'Go to sign in' } })
export const refused = () => message({ title: 'That form could not be sent',
  text: 'It did not come from this site, or the page was open too long. Go back, reload the page and try again.', link: { href: '/', label: 'Go to the start page' } })
export const serverError = () => message({ title: 'Something went wrong',
  text: 'The server could not finish this. Try again in a minute.', link: { href: '/', label: 'Go to the start page' } })
export const pending = ({ user, csrf }) => message({ title: 'Your account is waiting', user, csrf,
  text: 'Your account has been made and is waiting to be let in. You can sign in again once it is.' })
