// The conversation of a project, for every type: its page, sending, the live answer, what a person decides in it (sources, keys,
// the plan), and the Lab Notebook. Each type's own pages and buttons are in its own folder.
import { HELP, helpText } from '../help.mjs'
import * as projects from '../projects.mjs'
import { setFlash } from '../auth.mjs'
import * as rv from '../views/researcher.mjs'
import * as outv from '../views/outputs.mjs'
import * as reviewerv from '../views/reviewer.mjs'
import { reviewState as reviewStateOf } from '../reviewer/citations.mjs'
import { reportState } from '../reviewer/report.mjs'
import * as repv from '../views/reporter.mjs'
import * as reporterRoutes from '../reporter/routes.mjs'
import { storeFor } from './store.mjs'
import { isFailed } from '../work-line.mjs'
import { connected } from './claude.mjs'
import * as fideaux from '../fideaux.mjs'
import * as keys from '../keys.mjs'
import { HttpError, redirect, readCookies } from '../http.mjs'
import { log, sendJson, finish, plural, page, view, done } from '../pages.mjs'
import { projectOf, conversationOf, B } from '../access.mjs'
import { liveOf, startTurn, goOn, declineTable, ensureConversation } from './turns.mjs'
import { pageOf } from './library-routes.mjs'
import { jobsView } from './job-routes.mjs'

// what ?open= asks the conversation to show beside it; anything not in this project is ignored
function openOf(ctx, p, store) {
  const v = String(ctx.url.searchParams.get('open') || '')
  let m
  if ((m = /^doc:(\d+):(\d+)$/.exec(v))) {
    const d = store.document(m[1])
    return d ? { kind: 'doc', doc: d, ...pageOf(store, d, m[2]), quote: String(ctx.url.searchParams.get('q') || '').slice(0, 600) } : null
  }
  if ((m = /^help:([a-z]+)$/.exec(v))) {
    const text = helpText(m[1])
    return text === null ? null : { kind: 'help', title: HELP[m[1]], text }
  }
  if ((m = /^out:(\d+)$/.exec(v))) {
    const o = store.output(m[1])
    return o ? { kind: 'out', o, body: outv.outputPane(o, store, p.path) } : null
  }
  return null
}
const isSource = s => s.kind !== 'key' && !s.spec
function projectPage(ctx, p, conv, status = 200, extra = {}) {
  const store = storeFor(p.public_id)
  if (p.type === 'reporter') {
    const m = /^help:([a-z]+)$/.exec(String(ctx.url.searchParams.get('open') || ''))
    const help = m && helpText(m[1]) !== null ? { title: HELP[m[1]], text: helpText(m[1]) } : null
    return page(ctx, status, repv.conversation({ ...view(ctx), project: p, conv, messages: conv ? store.messages(conv.id) : [], proposals: conv ? store.proposals(conv.id) : [], ...reporterRoutes.designsIn(store, conv, p),
      connected: connected(), live: conv ? liveOf(`${p.public_id}:${conv.id}`) : null, working: reporterRoutes.workingOn(p, jobsView(p)), help, ...extra }))
  }
  if (conv) extra = { open: openOf(ctx, p, store), ...(p.type === 'designer' ? reporterRoutes.designsIn(store, conv) : {}), ...extra }
  // the overview beside the conversation is closed until the person opens it; the page's script keeps that in a cookie
  const panel = ctx.url.searchParams.get('open') === 'info' || readCookies(ctx.req)[PANEL_COOKIE] === 'open'
  page(ctx, status, rv.project({ ...view(ctx), project: p, setup: store.setup(), counts: store.counts(), conversations: store.conversations(), conv,
    messages: conv ? store.messages(conv.id) : [], proposals: conv ? store.proposals(conv.id) : [], store, connected: connected(),
    live: conv ? liveOf(`${p.public_id}:${conv.id}`) : null, jobs: jobsView(p), say: String(ctx.url.searchParams.get('say') || ''), panel, ...extra }))
}
const PANEL_COOKIE = 'casbs_agents_overview'
const reviewState = p => ({ ...reviewStateOf(storeFor(p.public_id), p), report: reportState(storeFor(p.public_id), p) })
async function sendHandler(ctx) {
  const p = projectOf(ctx)
  const text = String(ctx.form.text || '').replace(/\r/g, '').trim().slice(0, 20000)
  const cid = ensureConversation(ctx, p)
  const back = `${p.path}/chat/${cid}`
  if (!text) return finish(ctx, back, 'Write a message first.')
  if (!connected()) return finish(ctx, back, 'I am not connected on this server yet.')
  const refused = startTurn(p, ctx.user, cid, text)
  finish(ctx, `${back}#end`, refused)
}

export function register({ route }) {
  route('GET', B, ctx => {
    const p = projectOf(ctx)
    if (!projects.TYPES[p.type].ready) return page(ctx, 200, rv.notReady({ ...view(ctx), project: p }))
    if (p.type === 'reviewer') return page(ctx, 200, reviewerv.reviewerPage({ ...view(ctx), project: p, state: reviewState(p), at: ctx.url.searchParams.get('at') || '' }))
    const last = storeFor(p.public_id).conversations()[0]
    // the rail's Overview from another page (?open=info) opens it on the last conversation
    if (last && ctx.flash) setFlash(ctx.session.id, ctx.flash)      // a message for this page ("You joined ...") goes along
    if (last) return redirect(ctx.res, `${p.path}/chat/${last.id}${ctx.url.searchParams.get('open') === 'info' ? '?open=info' : ''}`)
    projectPage(ctx, p, null)
  }, { signedIn: true })
  route('GET', `${B}/chat/:cid`, ctx => {
    const p = projectOf(ctx)
    projectPage(ctx, p, conversationOf(storeFor(p.public_id), ctx.params.cid))
  }, { signedIn: true })
  route('POST', `${B}/chat`, ctx => {
    const p = projectOf(ctx)
    const cid = storeFor(p.public_id).newConversation(ctx.user.name)
    redirect(ctx.res, `${p.path}/chat/${cid}`)
  }, { signedIn: true })
  route('POST', `${B}/send`, sendHandler, { signedIn: true })
  route('POST', `${B}/chat/:cid/send`, sendHandler, { signedIn: true })
  // the answer being written in a conversation, for the page to show as it grows
  route('GET', `${B}/chat/:cid/live`, ctx => {
    const p = projectOf(ctx)
    const c = conversationOf(storeFor(p.public_id), ctx.params.cid)
    const a = liveOf(`${p.public_id}:${c.id}`)
    sendJson(ctx, 200, a ? { answering: true, by: a.by, parts: a.parts.map(x => x.t === 'step' && isFailed(x.d) ? { ...x, f: 1 } : x) } : { answering: false, last: storeFor(p.public_id).messages(c.id).at(-1)?.id || 0, ...(p.type === 'reporter' ? { working: reporterRoutes.workingOn(p, jobsView(p))?.text || '' } : {}) })
  }, { signedIn: true, quiet: true })

  // proposed sources and the plan: any member decides
  route('POST', `${B}/sources/:sid/(?<act>approve|decline)`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const s = store.proposal(ctx.params.sid)
    if (!s) throw new HttpError(404, 'not found')
    const approve = ctx.params.act === 'approve'
    if (approve && s.kind === 'key') throw new HttpError(404, 'not found')     // a key is added with its own form
    if (approve && s.kind === 'fetch') throw new HttpError(404, 'not found')   // a list of addresses is approved site by site
    const back = s.conversation_id ? `${p.path}/chat/${s.conversation_id}#source-${s.id}` : p.path
    if (!store.decideProposal(s.id, approve, ctx.user.name)) return done(ctx, back, `${s.title} was already ${s.status}.`)
    if (isSource(s)) store.logSources({ by: ctx.user.name, [approve ? 'took' : 'left']: [{ title: s.title, was: 'proposed' }], cid: s.conversation_id })
    store.addNote(`${ctx.user.name} ${approve ? 'approved' : 'declined'} the proposed source "${s.title}" (id ${s.id}).`)
    if (!approve) return redirect(ctx.res, back)
    goOn(ctx, p, s, back, `I approved "${s.title}". Go ahead.`)
  }, { signedIn: true })
  // a list of addresses, approved site by site: the ticked sites (fields site<k>=<origin>); none ticked changes nothing
  route('POST', `${B}/sources/:sid/sites`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const s = store.proposal(ctx.params.sid)
    if (!s || s.kind !== 'fetch') throw new HttpError(404, 'not found')
    const back = s.conversation_id ? `${p.path}/chat/${s.conversation_id}#source-${s.id}` : p.path
    if (s.status !== 'proposed') return done(ctx, back, `${s.title} was already ${s.status}.`)
    const picked = Object.entries(ctx.form).filter(([k]) => /^site\d+$/.test(k)).map(([, v]) => String(v))
    const r = fideaux.approveSites({ store, proposal: s.id, sites: picked, by: ctx.user.name })
    if (!r.approved.length) return done(ctx, back, 'Tick the sites you want first.')
    store.addNote(`${ctx.user.name} approved ${r.approved.length} of the sites of "${s.title}" (id ${s.id}): ${r.approved.join(', ')}${r.left.length ? `; not approved: ${r.left.join(', ')}` : ''}.`)
    goOn(ctx, p, s, back, `I approved ${plural(r.approved.length, 'site')} of "${s.title}". Go ahead.`)
  }, { signedIn: true })
  // the sources ticked in a conversation's table, approved together (fields s<id>=1); what was left is told to the agent
  route('POST', `${B}/chat/:cid/sources`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const c = conversationOf(store, ctx.params.cid)
    const table = /^\d+$/.test(ctx.form.table || '') ? `#sources-${ctx.form.table}` : ''
    const back = `${p.path}/chat/${c.id}${table}`
    if (ctx.form.act === 'decline') return declineTable(ctx, p, c, isSource, (st, gone) => st.logSources({ by: ctx.user.name, left: gone.map(s => ({ title: s.title, was: 'proposed' })), cid: c.id }))
    const ids = new Set(Object.keys(ctx.form).map(k => /^s(\d+)$/.exec(k)?.[1]).filter(Boolean).map(Number))
    const all = store.proposals(c.id).filter(s => s.kind !== 'key' && !s.spec && s.status === 'proposed')
    const done_ = all.filter(s => ids.has(s.id) && store.decideProposal(s.id, true, ctx.user.name))
    if (!done_.length) return done(ctx, back, 'Tick the sources you want first.')
    store.logSources({ by: ctx.user.name, took: done_.map(s => ({ title: s.title, was: 'proposed' })), cid: c.id })
    const name = s => `"${s.title}" (id ${s.id})`
    const left = all.filter(s => !ids.has(s.id))
    store.addNote(`${ctx.user.name} approved ${done_.length === 1 ? 'the proposed source' : `${done_.length} proposed sources:`} ${done_.map(name).join(', ')}.${left.length ? ` Not approved so far: ${left.map(name).join(', ')}.` : ''}`)
    // approving is also the go-ahead (Bart, Dec 17: when you show a table to approve, "what simple UI signals to the
    // model/app that we need to move forward, and is clear to the user too?"): the person's message to collect them goes
    // into the conversation and the agent answers it
    if (!connected()) return redirect(ctx.res, back)
    finish(ctx, `${p.path}/chat/${c.id}#end`, startTurn(p, ctx.user, c.id, rv.collectText(done_.length)))
  }, { signedIn: true })
  // a key the agent asked for (ask_for_key): kept in the accounts database, never shown again but for its last four
  // characters, never logged, never sent to the model (its note says only that a key was added)
  route('POST', `${B}/keys/(?<sid>\\d+)`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const s = store.proposal(ctx.params.sid)
    if (!s || s.kind !== 'key') throw new HttpError(404, 'not found')
    const back = s.conversation_id ? `${p.path}/chat/${s.conversation_id}#source-${s.id}` : p.path
    const spec = JSON.parse(s.spec)
    const key = String(ctx.form.key || '').trim()
    const problem = keys.keyProblem(key)
    if (problem) return done(ctx, back, problem)
    if (s.status !== 'proposed') return done(ctx, back, 'This was already answered. The project\'s settings show its keys.')
    keys.setKey(p.id, spec.service, spec.name, key, ctx.user.id)
    store.decideProposal(s.id, true, ctx.user.name)
    store.addNote(`${ctx.user.name} added a key for ${spec.name} (asked for in "${s.title}", id ${s.id}). You never see keys.`)
    log('key added', p.public_id, spec.service)
    done(ctx, back, `The ${spec.name} key is saved.`)
  }, { signedIn: true })
  route('POST', `${B}/keys/remove`, ctx => {
    const p = projectOf(ctx)
    const service = String(ctx.form.service || '')
    const had = keys.keysOf(p.id).find(k => k.service === service)
    if (!had || !keys.removeKey(p.id, service)) return done(ctx, `${p.path}/settings`, 'That key is already gone.')
    storeFor(p.public_id).addNote(`${ctx.user.name} removed the project's key for ${had.name}.`)
    log('key removed', p.public_id, service)
    done(ctx, `${p.path}/settings`, `The ${had.name} key is removed.`)
  }, { signedIn: true })
  route('POST', `${B}/plan/sign`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const back = /^\/chat\/\d+$/.test(String(ctx.form.back || '').slice(p.path.length)) && ctx.form.back.startsWith(p.path) ? ctx.form.back : p.path
    if (!store.setup().plan) throw new HttpError(404, 'not found')
    const cid = Number(back.slice(p.path.length).match(/^\/chat\/(\d+)$/)?.[1]) || null
    store.signPlan(ctx.user.name, { conversation_id: cid && store.conversation(cid) ? cid : null })
    store.addNote(`${ctx.user.name} approved the plan.`)
    // the work goes on from here by itself, unless sources are already waiting for the person
    const waits = cid && store.proposals(cid).some(s => s.kind !== 'key' && !s.spec && s.status === 'proposed')
    if (cid && connected() && !waits && store.conversation(cid)) return finish(ctx, `${back}#end`, startTurn(p, ctx.user, cid, 'I approve the plan. Go ahead.'))
    done(ctx, back, 'The plan is approved.')
  }, { signedIn: true })

  // ---- the Sources page: every source of the project in one list, whatever conversation proposed it (Luke, Dec 29,
  // 2026: "the tables of sources in the chat stream can get lost and sometimes disappear"). Any member takes sources in or
  // leaves them out, also ones already decided; each press that changes something is one Lab Notebook entry and a note to
  // the assistant. Collecting is still started from a conversation.
  const SHOW = { 'to-decide': 'proposed', in: 'approved', out: 'declined' }
  const SOURCES_IN = ['researcher', 'builder']      // the parts on their own approve at this address but have no such page
  route('GET', `${B}/sources`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    if (!SOURCES_IN.includes(p.type)) throw new HttpError(404, 'not found')
    const show = Object.hasOwn(SHOW, ctx.url.searchParams.get('show') || '') ? ctx.url.searchParams.get('show') : ''
    page(ctx, 200, rv.sources({ ...view(ctx), project: p, list: store.sources(), show, states: rv.sourceStates(store.allCollectedItems(), jobsView(p)),
      conversations: new Map(store.conversations().map(c => [c.id, c.title || 'The conversation'])) }))
  }, { signedIn: true })
  route('POST', `${B}/sources`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    if (!SOURCES_IN.includes(p.type)) throw new HttpError(404, 'not found')
    const show = Object.hasOwn(SHOW, String(ctx.form.show || '')) ? `?show=${ctx.form.show}` : ''
    const back = `${p.path}/sources${show}`
    if (!['in', 'out'].includes(ctx.form.act)) throw new HttpError(404, 'not found')
    const approve = ctx.form.act === 'in'
    const ids = new Set(Object.keys(ctx.form).map(k => /^s(\d+)$/.exec(k)?.[1]).filter(Boolean).map(Number))
    const ticked = store.sources().filter(s => ids.has(s.id))
    if (!ticked.length) return done(ctx, back, 'Tick the sources first.')
    const changed = store.tx(() => {
      const list = ticked.map(s => ({ ...s, was: store.setSourceDecision(s.id, approve, ctx.user.name) })).filter(s => s.was)
      store.logSources({ by: ctx.user.name, [approve ? 'took' : 'left']: list, cid: null })
      return list
    })
    if (!changed.length) return done(ctx, back, `Nothing changed: ${ticked.length === 1 ? 'that source was' : 'those sources were'} already ${approve ? 'in' : 'out'}.`)
    const name = s => `"${s.title}" (id ${s.id})`
    store.addNote(approve ? `${ctx.user.name} took in ${changed.length === 1 ? 'the source' : `${changed.length} sources:`} ${changed.map(name).join(', ')} on the Sources page: ${changed.length === 1 ? 'it is' : 'they are'} approved now and can be collected when the person asks.`
      : `${ctx.user.name} left out ${changed.length === 1 ? 'the source' : `${changed.length} sources:`} ${changed.map(name).join(', ')} on the Sources page: do not collect ${changed.length === 1 ? 'it' : 'them'}. What was already collected stays in the library.`)
    done(ctx, back, `${plural(changed.length, 'source')} ${approve ? 'taken in' : 'left out'}. It is in the Lab Notebook.`)
  }, { signedIn: true })

  // the decision log: read only. There is no route that changes or removes an entry (the table refuses it as well).
  route('GET', `${B}/decisions`, ctx => { const p = projectOf(ctx); page(ctx, 200, rv.decisions({ ...view(ctx), project: p, decisions: storeFor(p.public_id).decisions() })) }, { signedIn: true })
}
