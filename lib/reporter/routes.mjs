// Reporter's routes, registered from server.mjs with its helpers (projectOf answers 404 to anyone outside the project,
// and to a route of another type). The conversation itself, its sending and its live answer are the routes every
// type shares; these are the pages and the buttons that are Reporter's own.
import crypto from 'node:crypto'
import { db, now } from '../db.mjs'
import { HttpError, sendHtml, SECURITY_HEADERS } from '../http.mjs'
import { storeFor } from '../research/store.mjs'
import { projectByPid } from '../projects.mjs'
import * as R from './store.mjs'
import { forFrame } from './email.mjs'
import { chooseConcept } from './concepts.mjs'
import { forReader } from './edition.mjs'
import * as V from './votes.mjs'
import { userById } from '../auth.mjs'
import { FILE_RE, logoPng } from './logo.mjs'
// the designs to choose from in a conversation and the one the design in force started from, for its page (lib/research/conversation-routes.mjs)
export const designsIn = (store, conv, p = null) => ({ rounds: conv ? R.roundsIn(store, conv.id) : [], inForce: R.conceptInForce(store),
  ...(p?.type === 'reporter' ? { where: Steps.whereNow(store, p), editions: new Map(R.editions(store).map(e => [e.n, e])), comes: e => S.goesOut(p, e) } : {}) })
import * as repv from '../views/reporter.mjs'
import { sendOne, mailReady, MailError } from '../mail.mjs'
import { MAIL_PER_HOUR } from '../config.mjs'
import * as S from './schedule.mjs'
import * as Steps from './steps.mjs'

// what is running in the background, in words, while a conversation waits for it: { text, href }, or null
export function workingOn(p, list) {
  const now = list.filter(j => ['waiting', 'queued', 'running'].includes(j.status)), j = now.find(x => x.kind === 'edition') || now[0]
  if (!j) return null
  const text = j.kind === 'edition' ? `Making ${j.title[0].toLowerCase()}${j.title.slice(1)}`
    : j.kind === 'stories' ? `Looking for stories in ${j.total} ${j.total === 1 ? 'source' : 'sources'}${j.done + j.failed ? `, ${j.done + j.failed} done` : ''}` : 'Working'
  return { text, href: `${p.path}/jobs/${j.n}` }
}

const PER_PAGE = 50
// the email inside a frame: its own inline styles and pictures, nothing else; no script runs (on an edition's page only
// the server's own, for the thumbs, by its nonce: votes.mjs), no
// form is sent, and only this site may frame it
const EMAIL_CSP = ["default-src 'none'", "style-src 'unsafe-inline'", "img-src 'self' https: data:", "frame-ancestors 'self'", "base-uri 'none'", "form-action 'none'", 'sandbox allow-popups allow-popups-to-escape-sandbox'].join('; ')

// a design's logo, for email programs and the app: /logo/<project id>.<token>.png, with no sign-in. Only the PNG the
// server made is ever sent; an unknown project or token is 404. Registered by server.mjs before the project routes.
export function logo(ctx) {
  const m = FILE_RE.exec(ctx.params.file || '')
  const p = m && projectByPid(m[1])
  const png = p && logoPng(storeFor(p.public_id), m[2])
  if (!png) throw new HttpError(404, 'not found')
  const body = Buffer.from(png)
  ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Security-Policy': "default-src 'none'", 'Content-Type': 'image/png', 'Content-Length': body.length,
    'Cache-Control': 'public, max-age=31536000, immutable', 'Cross-Origin-Resource-Policy': 'cross-origin' })
  ctx.res.end(ctx.req.method === 'HEAD' ? undefined : body)
}

// a thumb in an email: /vote/<signed address>, with no sign-in (votes.mjs). GET shows the vote there is, or with ?v= the
// form that saves one; POST saves it. page is lib/pages.mjs's.
export function voteRoutes({ route, page, redirect, sendJson }) {
  const voteFor = ctx => {
    const m = V.REF_RE.exec(ctx.params.ref || '')
    const p = m && projectByPid(m[1])
    const store = p && p.type === 'reporter' && storeFor(p.public_id)
    const r = store && V.readRef(store, ctx.params.ref)
    const story = r && store.story(r.story), user = r && userById(r.user)
    if (!story || !user) throw new HttpError(404, 'not found')
    const e = R.edition(store, r.n)
    return { ref: ctx.params.ref, store, r, story, user, picture: V.topPicture(e?.html), headline: e?.content.sections.flatMap(s => s.items).find(i => i.story === story.id)?.headline || story.title, newsletter: R.nameOf(store) || p.name }
  }
  route('GET', '/vote/:ref', ctx => {
    const v = voteFor(ctx), asked = ctx.url.searchParams.get('v')
    page(ctx, 200, repv.vote({ ...v, user: ctx.user, csrf: ctx.csrf, mine: V.voteOf(v.store, v.story.id, v.user.id), asked: V.VOTES.includes(asked) ? asked : null }))
  })
  route('POST', '/vote/:ref', ctx => {
    const v = voteFor(ctx), { vote } = ctx.form, reason = ctx.form.reason || null
    if (![...V.VOTES, 'none'].includes(vote) || (reason && !Object.hasOwn(V.REASONS, reason))) throw new HttpError(400, 'That is not a vote.')
    V.saveVote(v.store, { n: v.r.n, story: v.story.id, user: v.user.id, name: v.user.name, vote, reason })
    if (/application\/json/.test(ctx.req.headers.accept || '')) return sendJson(ctx, 200, { ref: v.ref, vote, reason: vote === 'down' ? reason : null })
    redirect(ctx.res, `/vote/${v.ref}`)
  })
}

const mailedSince = (userId, iso) => db.prepare("SELECT count(*) AS n FROM mail_sent WHERE user_id = ? AND kind = 'edition' AND sent_at > ?").get(userId, iso).n

export function register({ route, B, projectOf, page, view, done, redirect, conversationOf, startTurn, connected, finish, goOn, declineTable }) {
  const editionOf = (ctx, store) => { const e = /^\d+$/.test(ctx.params.n) ? R.edition(store, ctx.params.n) : null; if (!e) throw new HttpError(404, 'not found'); return e }

  // a source taking another's place in a newsletter that already comes out is used at its next edition; no search starts now
  const runs = p => S.scheduleOf(p.id)?.status === 'active' && Steps.settled(storeFor(p.public_id), p)
  const inPlace = (fresh, old) => `I approved ${fresh.map(l => `"${l}"`).join(', ')} in place of ${old.map(l => `"${l}"`).join(', ')}. Use ${fresh.length === 1 ? 'it' : 'them'} from the next edition.`

  // a proposed search: any member decides. Approving one that replaces another retires the other.
  route('POST', `${B}/searches/:sid/(?<act>approve|decline)`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const s = R.search(store, ctx.params.sid)
    if (!s) throw new HttpError(404, 'not found')
    const approve = ctx.params.act === 'approve'
    const back = s.conversation_id ? `${p.path}/chat/${s.conversation_id}#search-${s.id}` : p.path
    if (!store.decideProposal(s.id, approve, ctx.user.name)) return done(ctx, back, `${s.spec.label} was already ${s.state}.`)
    const old = approve && s.spec.replaces ? R.search(store, s.spec.replaces) : null
    if (old && R.retireSearch(store, old.id, ctx.user.name)) store.addNote(`${ctx.user.name} approved the search "${s.spec.label}" (id ${s.id}); it replaces "${old.spec.label}" (id ${old.id}), which is retired.`)
    else store.addNote(`${ctx.user.name} ${approve ? 'approved' : 'declined'} the proposed search "${s.spec.label}" (id ${s.id}).`)
    if (!approve) return redirect(ctx.res, back)
    goOn(ctx, p, s, back, old && runs(p) ? inPlace([s.spec.label], [old.spec.label]) : `I approved the search "${s.spec.label}". Go ahead.`)
  }, { signedIn: true })

  // the searches ticked in a conversation's table (fields s<id>=1), approved together; approving is also the go-ahead:
  // the person's message saying which searches were approved goes into the conversation and the agent answers it
  // (Bart, Dec 17: approving "does not seem to initiate an action")
  route('POST', `${B}/chat/:cid/searches`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const c = conversationOf(store, ctx.params.cid)
    const table = /^\d+$/.test(ctx.form.table || '') ? `#searches-${ctx.form.table}` : ''
    const back = `${p.path}/chat/${c.id}${table}`
    if (ctx.form.act === 'decline') return declineTable(ctx, p, c, s => s.kind === 'search')
    const ids = Object.keys(ctx.form).map(k => /^s(\d+)$/.exec(k)?.[1]).filter(Boolean)
    const approved = [], replaced = []
    let last = null
    for (const id of ids) {
      const s = R.search(store, id)
      if (!s || s.conversation_id !== c.id || !store.decideProposal(s.id, true, ctx.user.name)) continue
      const old = s.spec.replaces ? R.search(store, s.spec.replaces) : null
      if (old && R.retireSearch(store, old.id, ctx.user.name)) store.addNote(`${ctx.user.name} approved the search "${s.spec.label}" (id ${s.id}); it replaces "${old.spec.label}" (id ${old.id}), which is retired.`)
      else store.addNote(`${ctx.user.name} approved the proposed search "${s.spec.label}" (id ${s.id}).`)
      if (old) replaced.push(old.spec.label)
      approved.push(s.spec.label)
      last = s
    }
    if (!approved.length) return done(ctx, back, 'Tick the sources you want first.')
    const text = replaced.length === approved.length && runs(p) ? inPlace(approved, replaced) : approved.length === 1 ? `I approved the search "${approved[0]}". Go ahead.` : `I approved ${approved.length} searches: ${approved.map(l => `"${l}"`).join(', ')}. Go ahead.`
    goOn(ctx, p, last, back, text, 'search')
  }, { signedIn: true })

  // a proposed schedule: any member decides. Approving sets it, in the zone the agent named or else the one the
  // approver's browser gives (the form's tz, filled in by site.js); the first approver gets each edition by email.
  route('POST', `${B}/schedules/:sid/(?<act>approve|decline)`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const prop = S.scheduleProposal(store, ctx.params.sid)
    if (!prop) throw new HttpError(404, 'not found')
    const back = prop.conversation_id ? `${p.path}/chat/${prop.conversation_id}#schedule-${prop.id}` : p.path
    if (prop.status !== 'proposed') return done(ctx, back, `That schedule was already ${prop.status}.`)
    if (ctx.params.act === 'decline') {
      store.decideProposal(prop.id, false, ctx.user.name)
      store.addNote(`${ctx.user.name} declined the proposed schedule (${prop.title.toLowerCase()}).`)
      return redirect(ctx.res, back)
    }
    const tz = String(ctx.form?.tz || '').trim()
    if (!prop.spec.tz && !S.isZone(tz)) return done(ctx, back, 'I could not tell your time zone from this browser. Tell me in the conversation where you are, and I will propose the schedule again with it.')
    store.decideProposal(prop.id, true, ctx.user.name)
    S.setSchedule({ store, project: p, user: ctx.user, proposal: prop, tz })
    goOn(ctx, p, prop, back, 'I approved the schedule. Go ahead.')
  }, { signedIn: true })
  // a proposed format: any member decides; approved, it is the brief's mix and writing rules
  route('POST', `${B}/formats/:fid/(?<act>approve|decline)`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const f = Steps.formatProposal(store, ctx.params.fid)
    if (!f) throw new HttpError(404, 'not found')
    const back = f.conversation_id ? `${p.path}/chat/${f.conversation_id}#format-${f.id}` : p.path
    if (f.status !== 'proposed') return done(ctx, back, `That format was already ${f.status}.`)
    if (ctx.params.act === 'approve') { Steps.approveFormat(store, f, ctx.user.name); return goOn(ctx, p, f, back, 'I approved the format. Go ahead.') }
    else { store.decideProposal(f.id, false, ctx.user.name); store.addNote(`${ctx.user.name} declined the proposed format.`) }
    redirect(ctx.res, back)
  }, { signedIn: true })
  // the schedule on the Editions page: pause, resume, stop, or other days and hour (any member)
  route('POST', `${B}/schedule/(?<act>pause|resume|stop|change)`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const back = `${p.path}/editions`
    const days = ctx.params.act === 'change' ? S.DAY_NAMES.map((d, i) => ctx.form?.[`d${i}`] ? i : -1).filter(i => i >= 0) : null
    try { S.changeSchedule({ store, project: p, by: ctx.user.name, act: ctx.params.act, days, time: String(ctx.form?.time || '') }) }
    catch (e) { return done(ctx, back, `${e.message[0].toUpperCase()}${e.message.slice(1)}.`) }
    done(ctx, back, ctx.params.act === 'stop' ? 'The schedule is stopped. No edition comes on its own.' : S.view(p).line)
  }, { signedIn: true })

  // "Email me a copy" in the newsletter's Settings: each scheduled edition, for the member who asks (never for someone else)
  route('POST', `${B}/settings/copy`, ctx => {
    const p = projectOf(ctx)
    const on = ctx.form.on === '1'
    S.setCopy(p.id, ctx.user.id, on)
    done(ctx, `${p.path}/settings`, on ? `Each edition will be emailed to you at ${ctx.user.email}.` : 'You will no longer get the editions by email.')
  }, { signedIn: true })

  route('GET', `${B}/editions`, ctx => {
    const p = projectOf(ctx)
    page(ctx, 200, repv.editions({ ...view(ctx), project: p, list: R.editions(storeFor(p.public_id)), schedule: S.view(p), comes: e => S.goesOut(p, e) }))
  }, { signedIn: true })
  route('GET', `${B}/editions/:n`, ctx => {
    const p = projectOf(ctx)
    const e = editionOf(ctx, storeFor(p.public_id))
    page(ctx, 200, repv.edition({ ...view(ctx), project: p, e, mail: mailReady(), comes: S.goesOut(p, e) }))
  }, { signedIn: true })
  // the email itself, for the frame on the edition's page
  route('GET', `${B}/editions/:n/email`, ctx => {
    const p = projectOf(ctx)
    const e = editionOf(ctx, storeFor(p.public_id))
    const nonce = crypto.randomBytes(16).toString('base64')
    const body = forFrame(forReader(storeFor(p.public_id), p, e, ctx.user.id)).replace('</body>', () => `<script nonce="${nonce}">${V.FRAME_SCRIPT}</script></body>`)
    sendHtml(ctx.res, 200, body, { 'Content-Security-Policy': `${EMAIL_CSP} allow-scripts; script-src 'nonce-${nonce}'`, 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer' })
  }, { signedIn: true })
  // "Email it to me": to the signed-in person's own address, and nobody else
  route('POST', `${B}/editions/:n/send`, async ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const e = editionOf(ctx, store)
    const back = `${p.path}/editions/${e.n}`
    if (!mailReady()) return done(ctx, back, 'Email is not set up on this server yet.')
    if (mailedSince(ctx.user.id, new Date(Date.now() - 3600e3).toISOString()) >= MAIL_PER_HOUR) return done(ctx, back, `You have emailed yourself ${MAIL_PER_HOUR} editions in the last hour, the most there can be. Try again later.`)
    try {
      await sendOne({ to: ctx.user.email, fromName: R.nameOf(store) || 'Reporter', subject: e.subject, html: forReader(store, p, e, ctx.user.id, true), text: e.text })
    } catch (err) {
      if (err instanceof MailError) return done(ctx, back, err.message)
      throw err
    }
    db.prepare('INSERT INTO mail_sent (user_id, sent_at) VALUES (?,?)').run(ctx.user.id, now())
    done(ctx, back, `Sent to ${ctx.user.email}.`)
  }, { signedIn: true })
  // "Mark as final": its stories count as used from now on. No undo.
  route('POST', `${B}/editions/:n/final`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const e = editionOf(ctx, store)
    const back = `${p.path}/editions/${e.n}`
    if (!R.markFinal(store, e.n, ctx.user.name)) return done(ctx, back, `Edition ${e.n} is already final.`)
    const n = store.db.prepare('SELECT count(*) AS n FROM edition_stories WHERE edition_id = ?').get(e.id).n
    store.addNote(`${ctx.user.name} marked edition ${e.n} (${e.date}) as final; its ${n} ${n === 1 ? 'story counts' : 'stories count'} as used from now on.`)
    done(ctx, back, `Edition ${e.n} is final.`)
  }, { signedIn: true })

  // the five designs to choose from: one at full size, its email for the frames, and the button to use one (any member)
  const conceptOf = (ctx, store) => { const c = /^\d+$/.test(ctx.params.id) ? R.concept(store, ctx.params.id) : null; if (!c) throw new HttpError(404, 'not found'); return c }
  route('GET', `${B}/designs/:id`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const c = conceptOf(ctx, store)
    page(ctx, 200, repv.concept({ ...view(ctx), project: p, c, round: R.round(store, c.round_id), others: R.conceptsOf(store, c.round_id), inForce: R.conceptInForce(store) }))
  }, { signedIn: true })
  route('GET', `${B}/designs/:id/email`, ctx => {
    const p = projectOf(ctx)
    const c = conceptOf(ctx, storeFor(p.public_id))
    sendHtml(ctx.res, 200, forFrame(c.html), { 'Content-Security-Policy': EMAIL_CSP, 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer' })
  }, { signedIn: true })
  route('POST', `${B}/designs/:id/choose`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const asked = conceptOf(ctx, store)
    // the one marked in the form: Enter on a picture sends the form with its first button
    const marked = R.conceptsOf(store, asked.round_id).find(x => String(x.id) === ctx.form.design)
    const c = marked ? R.concept(store, marked.id) : asked
    const round = R.round(store, c.round_id)
    const r = chooseConcept({ store, project: p, user: ctx.user, c })
    const back = round.conversation_id ? `${p.path}/chat/${round.conversation_id}#designs-${round.id}` : `${p.path}/designs/${c.id}`
    if (p.type !== 'reporter' || !round.conversation_id) return done(ctx, back, `${c.name} is the design now.`)
    // a draft there is comes back in the new design, below; nothing for the assistant to do
    if (r.redrawn) {
      store.addMessage(round.conversation_id, { role: 'user', kind: 'said', author: 'Reporter', shown: `Edition ${r.redrawn} is now in the design ${c.name}.`, api: 0 })
      return redirect(ctx.res, `${p.path}/chat/${round.conversation_id}#draft-${r.redrawn}`)
    }
    if (R.editions(store).length) return done(ctx, back, `${c.name} is the design now.`)
    // before the first draft the assistant asks whether they want anything changed in it
    store.addNote(S.designChosenNote(p, store))
    goOn(ctx, p, { conversation_id: round.conversation_id, message_id: Infinity }, back, `I chose the design "${c.name}". Go ahead.`)
  }, { signedIn: true })

  route('GET', `${B}/stories`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const used = ['used', 'unused'].includes(ctx.url.searchParams.get('used')) ? ctx.url.searchParams.get('used') : ''
    const count = R.listStories(store, { used: used || null, limit: 0 }).total
    const pages = Math.max(1, Math.ceil(count / PER_PAGE))
    const pg = Math.min(pages, Math.max(1, Number(ctx.url.searchParams.get('page')) || 1))
    const { rows, total } = R.listStories(store, { used: used || null, limit: PER_PAGE, offset: (pg - 1) * PER_PAGE })
    const usedIn = new Map(rows.map(s => {
      const r = store.db.prepare(`SELECT e.n FROM edition_stories es JOIN editions e ON e.id = es.edition_id WHERE e.status = 'final' AND es.story_id = ? ORDER BY e.n LIMIT 1`).get(s.id)
      return [s.id, r ? { n: r.n } : s.sent_before ? { n: null } : null]
    }))
    page(ctx, 200, repv.stories({ ...view(ctx), project: p, votesOn: id => V.votesOn(store, id), rows, total, used, page: pg, pages, usedIn }))
  }, { signedIn: true })

  route('GET', `${B}/brief`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    page(ctx, 200, repv.brief({ ...view(ctx), project: p, parts: R.brief(store), searches: R.searches(store), votes: V.tally(store), schedule: S.view(p), steps: R.editions(store).some(e => e.status === 'final') ? [] : Steps.stepsOf(store, p) }))
  }, { signedIn: true })
}
