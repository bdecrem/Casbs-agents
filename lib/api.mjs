// What the Workshop's own apps (iPhone and Mac, in bdecrem/hilma apps/workshop) read: the same data the pages show,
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
import { answerText, jobName, jobState } from './views/researcher.mjs'
import { LOOKS } from './look.mjs'
import { HttpError } from './http.mjs'
import { drawChart, shape as chartShape } from './research/chart.mjs'

const parse = (s, d) => { try { return s ? JSON.parse(s) : d } catch { return d } }
const step = s => typeof s === 'string' ? { text: s } : { text: s.text, title: s.title, href: s.href }

// the pages of a project, as the site's sidebar lists them (lib/views.mjs rail)
function pagesOf(p) {
  const t = projects.TYPES[p.type]
  const list = p.type === 'reviewer' ? [['', 'The paper'], ['/library', 'Library']]
    : p.type === 'reporter' ? [['/editions', 'Editions'], ['/stories', 'Stories'], ['/brief', 'Brief']]
    : p.type === 'builder' ? [['/library', 'Library'], ['/outputs', 'Outputs'], ['/files', 'Files'], ['/runs', 'Runs'], ['/decisions', 'Lab Notebook']]
    : t.ready ? [['/library', 'Library'], ['/outputs', 'Outputs'], ['/decisions', 'Lab Notebook']] : []
  return [...list, ['/settings', 'Settings']].map(([sub, label]) => ({ label, path: `${p.path}${sub}` }))
}

function projectFor(ctx) {
  const r = projects.resolveProject(ctx.user.id, ctx.params.person, ctx.params.project)
  if (!r || r.redirect) throw new HttpError(404, 'not found')
  return r.project
}

// a conversation, turn by turn, in the order the page shows it: what a person said, the steps the assistant took, what
// it answered, what the app reported, errors, and what it proposed (sources to approve, a key, a paper search)
function thread(store, p, cid) {
  const agent = agentFor(p.type)
  const proposals = store.proposals(cid)
  const byMessage = new Map()
  for (const x of proposals) { if (!byMessage.has(x.message_id)) byMessage.set(x.message_id, []); byMessage.get(x.message_id).push(x) }
  const items = []
  let steps = []
  const flush = () => { if (steps.length) items.push({ t: 'steps', steps }); steps = [] }
  // an output shows where it was last made or revised, as on the page (lib/views/researcher.mjs thread)
  const madeIn = s => typeof s === 'string' ? null : /^(Made|Revised) /.test(s.text) ? /\/outputs\/(\d+)$/.exec(s.href)?.[1] : null
  const madeBy = m => m.kind === 'said' && agent && m.author === agent.name ? /(?:The results are|:) output (\d+), /.exec(m.shown)?.[1] : null
  const messages = store.messages(cid), last = new Map()
  messages.forEach((m, i) => { const id = madeBy(m); if (id) last.set(id, i); for (const s of parse(m.steps, [])) if (madeIn(s)) last.set(madeIn(s), i) })
  for (const [i, m] of messages.entries()) {
    if (m.kind === 'said') {
      flush()
      if (agent && m.author === agent.name) {
        const by = madeBy(m), shown = by && last.get(by) === i ? made(store, p, by) : null
        items.push({ t: 'event', text: shown ? m.shown.replace(/ The results are output \d+, a table\./, '').replace(/: output \d+, /, ': ') : m.shown })
        if (shown) items.push(shown)
      } else items.push({ t: 'person', id: m.id, who: m.author, text: m.shown, at: m.created_at })
      continue
    }
    if (m.kind === 'results') {
      const done = parse(m.steps, []), shown = new Map()
      for (const s of done) { const id = madeIn(s); if (id && last.get(id) === i && !shown.has(id)) { const o = made(store, p, id); if (o) shown.set(id, o) } }
      steps.push(...done.filter(s => !shown.has(madeIn(s))).map(step))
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
    steps.push(...parse(m.steps, []).map(step))
    const text = answerText(parse(m.content, []))
    if (text) { flush(); items.push({ t: 'answer', text }) }
    const props = byMessage.get(m.id) || []
    if (props.length) { flush(); items.push({ t: 'proposals', list: props.map(proposal) }) }
  }
  flush()
  return items
}
// an output, as its preview in the conversation: a chart as the server's own SVG (wide, and narrow for a phone), the
// first rows of a table, the start of a document or page (lib/views/outputs.mjs preview)
const PREVIEW_ROWS = 5, PREVIEW_TEXT = 1800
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
  if (o.kind === 'table') {
    if (!o.result) return null
    return { ...head, columns: o.result.columns, rows: o.result.rows.slice(0, PREVIEW_ROWS).map(r => r.map(v => v === null ? '' : String(v))), more: Math.max(0, o.result.rows.length - PREVIEW_ROWS) }
  }
  let text = ''
  for (const part of String(o.spec?.markdown || '').split(/\n{2,}/)) { if (text.length > PREVIEW_TEXT) break; text += `${part}\n\n` }
  return { ...head, text: text.replace(/^\s*\{\{\s*(table|chart)\s+\d+\s*\}\}\s*$/gm, '').trim() }
}
function proposal(x) {
  const spec = parse(x.spec, null)
  const kind = x.kind === 'key' ? 'key' : spec ? 'search' : 'source'
  return {
    id: x.id, kind, title: x.title, status: x.status, decidedBy: x.decided_by, decidedAt: x.decided_at,
    about: [x.location, x.estimate, x.online === 'no' ? 'Not online' : x.online === 'partly' ? 'Partly online' : ''].filter(Boolean).join(' · '),
    why: x.why || '', area: x.area || '', links: parse(x.links, []).slice(0, 3),
    ...(kind === 'key' ? { service: spec.name, steps: spec.steps || [] } : {}),
  }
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
      types: Object.entries(projects.typesFor(u)).map(([key, t]) => ({ key, label: t.label, what: t.what, ready: !!t.ready, conversation: !!agentFor(key) })),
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
      conversations: [], jobs: [],
      question: setup.question, plan: setup.plan, planStatus: setup.planStatus, signedBy: setup.signedBy, signedAt: setup.signedAt,
    }
    if (out.project.conversation) {
      out.conversations = store.conversations().map(c => ({ id: c.id, title: c.title || 'New conversation', said: c.said, lastAt: c.last_at || c.created_at, answering: busy.has(`${p.public_id}:${c.id}`) }))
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
    sendJson(ctx, 200, {
      id: c.id, title: c.title || 'New conversation', path: `${p.path}/chat/${c.id}`,
      items: thread(store, p, c.id),
      live: live ? { by: live.by, parts: live.parts } : null,
      connected: connected(),
    })
  }, { signedIn: true })
}
