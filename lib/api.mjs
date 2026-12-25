// What the Workshop's own apps (iPhone and Mac, in native/) read: the same data the pages show,
// as JSON, for the person signed in. Reads only. Every change still goes through the site's own forms (POST with the
// session's CSRF token, which /api/me hands the app), so who may do what stays decided in one place.
// The apps sign in with the site's own form and keep its session cookie; nothing here makes or checks a session.
// A project that is not the person's answers 404 here as everywhere.
import * as projects from './projects.mjs'
import { storeFor } from './research/store.mjs'
import { agentFor } from './agents.mjs'
import { connected } from './research/claude.mjs'
import { busy, answers } from './research/busy.mjs'
import * as jobs from './jobs.mjs'
import { answerText, jobName, jobState, planAt, sourceStates, sourcesCount, collectText, paperSpecHtml, codingSpecHtml, SAY, waitingFor, isGoAhead, allDeclined, INSTEAD } from './views/researcher.mjs'
import { day } from './views.mjs'
import { planBlocks } from './research/markdown.mjs'
import { STORY_SERVICES } from './fideaux.mjs'
import * as R from './reporter/store.mjs'
import { newestShown, editionIn, sourceKind } from './views/reporter.mjs'
import { drawnOn } from './views/designs.mjs'
import { comparisonData } from './coding/view.mjs'
import { workingOn } from './reporter/routes.mjs'
import { goesOut, recipientOf } from './reporter/schedule.mjs'
import { longDay } from './reporter/email.mjs'
import { whereNow } from './reporter/steps.mjs'
import { workLine, narrated, worthALine, eventOf } from './work-line.mjs'
import { GREETING } from './reporter/agent.mjs'
import { LOOKS, lookOptions } from './look.mjs'
import { HttpError } from './http.mjs'
import { Moved } from './pages.mjs'
import { drawChart, shape as chartShape } from './research/chart.mjs'

const parse = (s, d) => { try { return s ? JSON.parse(s) : d } catch { return d } }
const step = s => typeof s === 'string' ? { text: s } : { text: s.text, title: s.title, href: s.href, ...(s.round ? { round: s.round } : {}) }

// the pages of a project, as the site's sidebar lists them (lib/views.mjs rail)
function pagesOf(p) {
  const t = projects.TYPES[p.type]
  const list = p.type === 'reviewer' ? [['', 'The paper'], ['/library', 'Library']]
    : p.type === 'reporter' ? [['/editions', 'Editions'], ['/stories', 'Stories'], ['/brief', 'Brief']]
    : p.type === 'builder' ? [['/library', 'Library'], ['/outputs', 'Outputs'], ['/files', 'Files'], ['/runs', 'Runs'], ['/versions', 'Versions'], ['/downloads', 'Downloads'], ['/decisions', 'Lab Notebook']]
    : t.part ? [['/library', 'Library'], ['/outputs', 'Outputs']]
    : t.ready ? [['/library', 'Library'], ['/outputs', 'Outputs'], ['/decisions', 'Lab Notebook']] : []
  return [...list, ['/settings', 'Settings']].map(([sub, label]) => ({ label, path: `${p.path}${sub}` }))
}

function projectFor(ctx) {
  const r = projects.resolveProject(ctx.user.id, ctx.params.person, ctx.params.project)
  if (!r) throw new HttpError(404, 'not found')
  // renamed, or given to a new owner, while an app has it open: the same thing at the address it has now, as for a page
  if (r.redirect) throw new Moved(`/api/p${r.redirect}${ctx.url.pathname.split('/').slice(5).map(x => `/${x}`).join('')}`, 301)
  return r.project
}

// a conversation, turn by turn, in the order the page shows it: what a person said, the steps the assistant took, what
// it answered, what the app reported, errors, and what it proposed (sources to approve, a key, a paper search)
const draftLine = (p, e) => `${e.status === 'final' ? 'Final.' : `A draft for ${longDay(e.date)}.`}${goesOut(p, e) ? ` ${goesOut(p, e)}` : ''}`
function thread(store, p, cid, me) {
  const agent = agentFor(p.type)
  const proposals = store.proposals(cid)
  const byMessage = new Map()
  for (const x of proposals) { if (!byMessage.has(x.message_id)) byMessage.set(x.message_id, []); byMessage.get(x.message_id).push(x) }
  // Researcher: what collecting did with each source; Reporter and Designer: the designs to choose from, shown after the steps
  // that made them, and the one the design in force started from (lib/views/reporter.mjs threadHtml)
  const states = p.type === 'reporter' ? new Map() : sourceStates(store.collectedItems(cid), jobs.jobsOf(p.id, 10))
  const drawsDesigns = ['reporter', 'designer'].includes(p.type)     // the types whose agent has the Designer's tools
  const rounds = new Map(drawsDesigns ? R.roundsIn(store, cid).map(r => [r.id, r]) : [])
  const inForce = drawsDesigns ? R.conceptInForce(store) : null
  const items = [], asides = p.type === 'reporter' ? narrated(store.messages(cid)) : new Set()
  const setup = p.type === 'reporter' && /^Step /.test(whereNow(store, p)?.text || '')
  let steps = [], drawn = [], asks = [], draft = null, newest = null
  // what waits for a yes comes last in its turn, as on the page
  const flushAsks = () => {
    if (asks.length) {
      const sources = asks.filter(x => x.kind !== 'key' && !x.spec)
      const ready = sources.filter(x => x.status === 'approved' && x.links && !states.has(x.id)).length
      items.push({ t: 'proposals', list: asks.map(x => proposal(x, p, states, me, setup)), ...(sources.length ? { count: sourcesCount(sources, states), ready, collect: ready ? collectText(ready) : null } : {}) })
    }
    for (const { round, pick } of drawn) if (rounds.has(round)) { items.push({ ...designs(p, rounds.get(round), inForce), open: newest === `r${round}`, pick: pick || '' }); rounds.delete(round) }
    if (draft) items.push({ t: 'draft', n: draft.n, status: draft.status, path: `${p.path}/editions/${draft.n}`, email: `${p.path}/editions/${draft.n}/email`, version: draft.version, line: draftLine(p, draft) })
    asks = []; drawn = []; draft = null
  }
  const flush = () => {
    const list = p.type === 'reporter' ? worthALine(steps) : steps
    if (list.length) items.push({ t: 'steps', steps: list.map(s => s.said ? { text: s.said } : s), line: workLine(p.type === 'reporter' ? list : list.filter(s => !s.href)), whole: p.type === 'reporter' })
    steps = []
  }
  const take = list => { for (const s of list) if (s && s.round) drawn.push(s); return list.map(step) }
  // an output shows where it was last made or revised, as on the page (lib/views/researcher.mjs thread)
  const madeIn = s => typeof s === 'string' ? null : /^(Made|Revised) /.test(s.text) ? /\/outputs\/(\d+)$/.exec(s.href)?.[1] : null
  const madeBy = m => m.kind === 'said' && agent && m.author === agent.name ? /(?:The results are|:) output (\d+), /.exec(m.shown)?.[1] : null
  const messages = store.messages(cid), last = new Map()
  const editions = new Map(p.type === 'reporter' ? R.editions(store).map(e => [e.n, e]) : []), all = new Set(rounds.keys())
  newest = newestShown(messages, n => editions.has(n), id => all.has(id))
  messages.forEach((m, i) => { const id = madeBy(m); if (id) last.set(id, i); for (const s of parse(m.steps, [])) if (madeIn(s)) last.set(madeIn(s), i) })
  for (const [i, m] of messages.entries()) {
    if (m.kind === 'said') {
      flush(); flushAsks()
      if (newest === `e${m.id}`) draft = editions.get(Number(editionIn(m)))
      if (isGoAhead(m)) continue
      if (agent && m.author === agent.name) {
        const by = madeBy(m), shown = by && last.get(by) === i ? made(store, p, by) : null
        const own = p.type === 'reporter' ? eventOf(m, p.path) : null
        items.push({ t: 'event', text: shown ? m.shown.replace(/ The results are output \d+, a table\./, '').replace(/: output \d+, /, ': ') : own ? own.text : m.shown,
          ...(own?.href ? { href: own.href, linkText: own.text } : {}) })
        if (shown) items.push(shown)
      } else items.push({ t: 'person', id: m.id, who: m.author, text: m.shown, at: m.created_at })
      continue
    }
    if (newest === `e${m.id}`) draft = editions.get(Number(editionIn(m)))
    if (m.kind === 'results') {
      const done = parse(m.steps, []), shown = new Map()
      for (const s of done) { const id = madeIn(s); if (id && last.get(id) === i && !shown.has(id)) { const o = made(store, p, id); if (o) shown.set(id, o) } }
      steps.push(...take(done.filter(s => !shown.has(madeIn(s)))))
      if (shown.size) { flush(); items.push(...shown.values()) }
      continue
    }
    if (m.kind === 'error') {
      flush()
      const partial = m.content ? answerText(parse(m.content, [])) : ''
      if (partial) items.push({ t: 'answer', text: partial })
      items.push({ t: 'error', text: m.shown })
      continue
    }
    steps.push(...take(parse(m.steps, [])))
    const text = answerText(parse(m.content, []))
    if (text && asides.has(m.id)) steps.push({ said: text })
    else if (text) { flush(); items.push({ t: 'answer', text }) }
    asks.push(...(byMessage.get(m.id) || []))
  }
  flush()
  const declined = allDeclined(asks) && !busy.has(`${p.public_id}:${cid}`)
  flushAsks()
  if (declined) items.push({ t: 'answer', text: INSTEAD })
  return items
}
// an output, as its preview in the conversation: a chart as the server's own SVG (wide, and narrow for a phone), the
// first rows of a table, a comparison's counts and first points, the start of a document or page with the charts and
// tables placed in it (lib/views/outputs.mjs preview)
const PREVIEW_ROWS = 5, PREVIEW_POINTS = 12, PREVIEW_TEXT = 1800
const PLACED = /^\s*\{\{\s*(table|chart)\s+(\d+)\s*\}\}\s*$/
// a document's start in pieces, { text } and { made }, when an output is placed in it; apps before build 13 show `text`
function pieces(store, p, text) {
  const out = []
  let words = []
  const put = () => { const t = words.join('\n').trim(); if (t) out.push({ text: t }); words = [] }
  for (const l of text.split('\n')) {
    const at = PLACED.exec(l)
    if (!at) { words.push(l); continue }
    const m = store.output(Number(at[2]))?.kind === at[1] ? made(store, p, at[2]) : null
    if (m) { put(); out.push({ made: m }) }
  }
  put()
  return out.some(x => x.made) ? { parts: out } : {}
}
function made(store, p, id) {
  const o = store.output(Number(id))
  if (!o) return null
  const head = { t: 'made', id: o.id, kind: o.kind, title: o.title, path: `${p.path}/outputs/${o.id}` }
  if (o.kind === 'chart') {
    if (!o.result) return null
    try {
      const spec = { ...o.spec, title: o.title }, data = chartShape(o.spec, o.result.columns, o.result.rows)
      return { ...head, svg: drawChart(spec, data), svgNarrow: drawChart(spec, data, { narrow: true }), note: o.spec.note || '' }
    } catch { return null }
  }
  // a spreadsheet: its tabs, and in text (what apps that know only tables, charts and documents show) one line a tab
  if (o.kind === 'workbook') {
    if (!o.result) return null
    const tabs = o.result.tabs.map(t => ({ name: t.name, rows: t.rows.length }))
    if (o.spec.about) tabs.push({ name: o.spec.about_name || 'About', rows: 0 })
    return { ...head, tabs, download: `${p.path}/outputs/${o.id}/data.xlsx`,
      text: tabs.map(t => `- ${t.name}${t.rows ? `, ${t.rows.toLocaleString('en-US')} ${t.rows === 1 ? 'row' : 'rows'}` : ''}`).join('\n') }
  }
  if (o.kind === 'table') {
    if (!o.result) return null
    return { ...head, columns: o.result.columns, rows: o.result.rows.slice(0, PREVIEW_ROWS).map(r => r.map(v => v === null ? '' : String(v))), more: Math.max(0, o.result.rows.length - PREVIEW_ROWS),
      ...(o.spec.comparison ? { comparison: comparisonData(o.result, PREVIEW_POINTS) } : {}) }
  }
  let text = ''
  for (const part of String(o.spec?.markdown || '').split(/\n{2,}/)) { if (text.length > PREVIEW_TEXT) break; text += `${part}\n\n` }
  return { ...head, text: text.split('\n').filter(l => !PLACED.test(l)).join('\n').trim(), ...pieces(store, p, text) }
}
// a proposal, with what the page shows of it: a source's state after collecting; a paper search's plan in words; a
// story search's label, service and query; a key's service, steps and page; who decided and when, in the page's words;
// and where Approve and Decline post (decide + "/approve" or "/decline")
// a proposal's description from the page, as plain words: a paragraph or a line of a list per line
const words = h => h.toString().replace(/\s+/g, ' ').replace(/<li[^>]*>/g, '\n• ').replace(/<span class="sub">/g, ', ').replace(/<\/(p|ul|blockquote)>/g, '\n').replace(/<[^>]+>/g, '')
  .split('\n').map(l => l.trim()).filter(Boolean).join('\n').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
// a proposed list of addresses (fetchAskHtml): its sites, approved together by their boxes on their own address
const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`
const listOf = (s, x, p) => ({
  detail: `${plural(s.addresses.length, 'address', 'addresses')}${s.from ? ` from ${s.from}` : ''}, on ${plural(s.sites.length, 'site')}. Each address is fetched once, keeping the site's robots rules; nothing else on the site is read.${s.invalid_count ? ` ${plural(s.invalid_count, 'entry is', 'entries are')} not a web address and will be listed as such.` : ''}`,
  sites: s.sites.map((o, k) => ({ field: `site${k}`, origin: o.origin, count: `${plural(o.count, 'address', 'addresses')}${x.status === 'approved' && !s.approved_sites.includes(o.origin) ? ', not approved' : ''}` })),
  decideSites: `${p.path}/sources/${x.id}/sites`,
  ...(x.status === 'approved' ? { decided: `${plural(s.approved_sites.length, 'site')} approved by ${x.decided_by}, ${day(x.decided_at)}` } : {}),
})
function proposal(x, p, states = new Map(), me = null, setup = false) {
  const spec = parse(x.spec, null)
  const kind = x.kind === 'key' ? 'key' : x.kind === 'schedule' ? 'schedule' : x.kind === 'format' ? 'format' : spec ? 'search' : 'source'
  const stories = kind === 'search' && x.kind === 'search' && !!spec.service
  const by = x.decided_by, on = x.decided_at ? day(x.decided_at) : ''
  const decided = x.retired_at ? `Retired by ${x.retired_by}, ${day(x.retired_at)}`
    : x.status === 'proposed' ? ''
    : kind === 'key' ? (x.status === 'approved' ? `Key added by ${by}, ${on}` : `Not now, said ${by}, ${on}`)
    : `${x.status === 'approved' ? 'Approved' : 'Declined'} by ${by}, ${on}`
  const st = kind === 'source' ? states.get(x.id) : null
  const online = x.online === 'yes' ? 'Online' : x.online === 'partly' ? 'Partly online' : x.online === 'no' ? 'Not online' : ''
  return {
    id: x.id, kind, title: x.title, status: x.status, decidedBy: x.decided_by, decidedAt: x.decided_at,
    about: [x.location, x.estimate, x.online === 'no' ? 'Not online' : x.online === 'partly' ? 'Partly online' : ''].filter(Boolean).join(' · '),
    why: x.why || '', area: x.area || '', links: parse(x.links, []).slice(0, 3),
    ...(kind === 'key' ? { service: spec.name, steps: spec.steps || [], unlocks: spec.unlocks || '', use: spec.use || 'The app keeps the key, but does not use it yet.', link: spec.link || '' } : {}),
    decided, retired: !!x.retired_at,
    decide: `${p.path}/${kind === 'schedule' ? 'schedules' : kind === 'format' ? 'formats' : stories ? 'searches' : 'sources'}/${x.id}`,
    ...(kind === 'source' ? { state: st?.say || (x.status === 'approved' ? 'Approved' : x.status === 'declined' ? 'Declined' : ''), stateWhy: st?.why || '', missed: !!st?.missed } : {}),
    // a schedule without a time zone of its own takes the device's, which the app names after the title
    ...(kind === 'schedule' && x.status === 'proposed' ? { takesZone: !spec.tz, detail: me ? `Each edition is emailed to ${(gets => gets && gets.id !== me.id ? gets.name : `you at ${me.email}`)(recipientOf(p.id))}.${setup ? ' The first one comes once we have settled the rest.' : ''}` : '' } : {}),
    // a format shows what it says, as on the site: how many stories and what is featured, then how it is written
    ...(kind === 'format' ? { detail: [spec?.mix, spec?.writing].filter(Boolean).join('\n\n') } : {}),
    ...(stories ? { label: spec.label, serviceName: STORY_SERVICES[spec.service]?.name || spec.service, kindWords: sourceKind(spec), query: spec.query ?? spec.url ?? '', replaces: spec.replaces ?? null } : {}),
    ...(kind === 'search' && !stories ? { ...(x.kind === 'coding' ? { detail: words(codingSpecHtml(spec)) } : x.kind === 'fetch' ? listOf(spec, x, p) : { detail: words(paperSpecHtml(spec)) }),
      lines: ['coding', 'fetch'].includes(x.kind) ? [] : [[x.kind, x.location].filter(Boolean).join(' · '), [x.estimate, online].filter(Boolean).join(' · ')].filter(Boolean) } : {}),
  }
}
// a round of designs to choose from, as the conversation shows it (lib/views/reporter.mjs conceptsHtml)
function designs(p, r, inForce) {
  return { t: 'designs', round: r.id, note: drawnOn(r), list: r.concepts.map(c => ({ id: c.id, name: c.name, line: c.line, chosen: c.id === inForce, chosenBy: c.chosen_by || '',
    path: `${p.path}/designs/${c.id}`, email: `${p.path}/designs/${c.id}/email`, choose: `${p.path}/designs/${c.id}/choose` })) }
}

export function register({ route, sendJson }) {
  // who is signed in, the form token, the types of project and their projects; signed out, the form token for /signin
  route('GET', '/api/me', ctx => {
    if (!ctx.user) return sendJson(ctx, 200, { signedIn: false, csrf: ctx.csrf })
    const u = ctx.user
    sendJson(ctx, 200, {
      signedIn: true, csrf: ctx.csrf, connected: connected(),
      user: { name: u.name, handle: u.handle, email: u.email, look: Object.hasOwn(LOOKS, u.theme) ? u.theme : 'house', owner: !!u.is_owner },
      looks: LOOKS,
      lookList: lookOptions(),
      types: Object.entries(projects.typesFor(u)).map(([key, t]) => ({ key, label: t.label, what: t.what, ready: !!t.ready, conversation: !!agentFor(key), part: !!t.part })),
      projects: projects.projectsOf(u.id).map(p => ({ id: p.public_id, name: p.name, type: p.type, path: p.path, owner: p.owner_name, mine: p.role === 'owner', members: p.members, createdAt: p.created_at })),
    })
  }, { signedIn: false })

  // a project: its conversations, question and plan, jobs, counts and pages
  route('GET', '/api/p/:person/:project', ctx => {
    const p = projectFor(ctx)
    const t = projects.TYPES[p.type]
    const store = storeFor(p.public_id)
    const setup = store.setup()
    const out = {
      project: { id: p.public_id, name: p.name, type: p.type, typeLabel: t.label, path: p.path, ready: !!t.ready, conversation: !!t.ready && !!agentFor(p.type), mine: p.owner_id === ctx.user.id },
      pages: pagesOf(p),
      // a Builder project's website, the one its computer runs or its page on the web: the sidebar's Website, which opens in the browser
      website: projects.siteLinkOf(p),
      conversations: [], jobs: [],
      question: setup.question, plan: setup.plan, planStatus: setup.planStatus, signedBy: setup.signedBy, signedAt: setup.signedAt,
    }
    // the overview beside the conversation (question, plan, jobs, conversations): Researcher's page has it, Reporter's not
    out.overview = out.project.conversation && p.type !== 'reporter'
    out.help = p.type === 'reporter' ? 'newsletter' : 'conversation'
    if (p.type === 'reporter') out.greeting = GREETING
    // the plan's lines the assistant named as steps, by their text, with done, here or todo; and which step it is at
    const blocks = setup.plan && setup.planProgress ? planBlocks(setup.plan) : []
    out.planSteps = setup.planProgress ? setup.planProgress.filter(x => blocks[x.block]).map(x => ({ text: blocks[x.block].text, rank: blocks[x.block].rank, state: x.state })) : []
    const { at, of } = planAt(setup)
    out.step = at >= 0 ? { at: at + 1, of } : null
    out.say = SAY
    if (out.project.conversation) {
      out.conversations = store.conversations().map(c => ({ id: c.id, title: c.title || 'New conversation', said: c.said, lastAt: c.last_at || c.created_at, answering: busy.has(`${p.public_id}:${c.id}`), startedBy: c.started_by || '' }))
      out.jobs = jobs.jobsOf(p.id, 10).map(j => ({ n: j.n, name: jobName(j), state: jobState(['queued', 'running'].includes(j.status) ? { ...j, line: jobs.placeInLine(j) } : j), status: j.status, path: `${p.path}/jobs/${j.n}` }))
    }
    sendJson(ctx, 200, out)
  }, { signedIn: true })

  // one conversation, and the answer being written in it now (the same as /chat/<cid>/live)
  route('GET', '/api/p/:person/:project/chat/:cid', ctx => {
    const p = projectFor(ctx)
    if (!agentFor(p.type) || !projects.TYPES[p.type].ready) throw new HttpError(404, 'not found')
    const store = storeFor(p.public_id)
    const c = store.conversation(ctx.params.cid)
    if (!c) throw new HttpError(404, 'not found')
    const key = `${p.public_id}:${c.id}`
    const live = answers.get(key) || (busy.has(key) ? { by: busy.get(key), parts: [] } : null)
    const recent = jobs.jobsOf(p.id, 10), asks = waitingFor(store.proposals(c.id), live, store.messages(c.id))
    sendJson(ctx, 200, {
      id: c.id, title: p.type === 'reporter' ? p.name : c.title || 'New conversation', path: `${p.path}/chat/${c.id}`,
      items: thread(store, p, c.id, ctx.user),
      // sources still waiting for a decision: the plan's button then says "Approve plan", not "Approve and start"
      waiting: store.proposals(c.id).some(x => x.kind !== 'key' && !x.spec && x.status === 'proposed'),
      // the line over the message box while an older ask is still open, and the proposal it goes to
      asks: asks ? { text: asks.text, id: asks.id } : null,
      live: live ? { by: live.by, parts: live.parts } : null,
      // a job is running: its report comes here when it ends, so the app looks again every few seconds (the site's data-watch)
      watch: !live && recent.some(j => ['waiting', 'queued', 'running'].includes(j.status)),
      // Reporter: the step the newsletter is at, or its next edition, and what runs in the background: { text, href }
      ...(p.type === 'reporter' ? { where: whereNow(store, p), working: live ? null : workingOn(p, recent) } : {}),
      connected: connected(),
    })
  }, { signedIn: true, quiet: true })
}
