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

const parse = (s, d) => { try { return s ? JSON.parse(s) : d } catch { return d } }
const step = s => typeof s === 'string' ? { text: s } : { text: s.text, title: s.title, href: s.href }

// the pages of a project, as the site's sidebar lists them (lib/views.mjs rail)
function pagesOf(p) {
  const t = projects.TYPES[p.type]
  const list = p.type === 'reviewer' ? [['', 'The paper'], ['/library', 'Library']]
    : p.type === 'reporter' ? [['/editions', 'Editions'], ['/stories', 'Stories'], ['/brief', 'Brief']]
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
  for (const m of store.messages(cid)) {
    if (m.kind === 'said') {
      flush()
      if (agent && m.author === agent.name) items.push({ t: 'event', text: m.shown })
      else items.push({ t: 'person', id: m.id, who: m.author, text: m.shown, at: m.created_at })
      continue
    }
    if (m.kind === 'results') { steps.push(...parse(m.steps, []).map(step)); continue }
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
      types: Object.entries(projects.TYPES).map(([key, t]) => ({ key, label: t.label, what: t.what, ready: !!t.ready, conversation: !!agentFor(key) })),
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
