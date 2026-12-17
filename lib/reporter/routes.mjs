// Reporter's routes, registered from server.mjs with its helpers (projectOf answers 404 to anyone outside the project,
// and to a route of another type). The conversation itself, its sending and its live answer are the routes every
// type shares; these are the pages and the buttons that are Reporter's own.
import { db, now } from '../db.mjs'
import { HttpError, sendHtml } from '../http.mjs'
import { storeFor } from '../research/store.mjs'
import * as R from './store.mjs'
import { forFrame } from './email.mjs'
import * as repv from '../views/reporter.mjs'
import { sendOne, mailReady, MailError } from '../mail.mjs'
import { MAIL_PER_HOUR } from '../config.mjs'

const PER_PAGE = 50
// the email inside the edition page's frame: its own inline styles and pictures, nothing else; no script runs, no
// form is sent, and only this site may frame it
const EMAIL_CSP = ["default-src 'none'", "style-src 'unsafe-inline'", 'img-src https: data:', "frame-ancestors 'self'", "base-uri 'none'", "form-action 'none'", 'sandbox allow-popups allow-popups-to-escape-sandbox'].join('; ')

const mailedSince = (userId, iso) => db.prepare('SELECT count(*) AS n FROM mail_sent WHERE user_id = ? AND sent_at > ?').get(userId, iso).n

export function register({ route, B, projectOf, page, view, done, redirect, conversationOf }) {
  const editionOf = (ctx, store) => { const e = /^\d+$/.test(ctx.params.n) ? R.edition(store, ctx.params.n) : null; if (!e) throw new HttpError(404, 'not found'); return e }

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
    redirect(ctx.res, back)
  }, { signedIn: true })

  route('GET', `${B}/editions`, ctx => {
    const p = projectOf(ctx)
    page(ctx, 200, repv.editions({ ...view(ctx), project: p, list: R.editions(storeFor(p.public_id)) }))
  }, { signedIn: true })
  route('GET', `${B}/editions/:n`, ctx => {
    const p = projectOf(ctx)
    page(ctx, 200, repv.edition({ ...view(ctx), project: p, e: editionOf(ctx, storeFor(p.public_id)), mail: mailReady() }))
  }, { signedIn: true })
  // the email itself, for the frame on the edition's page
  route('GET', `${B}/editions/:n/email`, ctx => {
    const p = projectOf(ctx)
    const e = editionOf(ctx, storeFor(p.public_id))
    sendHtml(ctx.res, 200, forFrame(e.html), { 'Content-Security-Policy': EMAIL_CSP, 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer' })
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
      await sendOne({ to: ctx.user.email, fromName: R.nameOf(store) || 'Reporter', subject: e.subject, html: e.html, text: e.text })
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
    page(ctx, 200, repv.stories({ ...view(ctx), project: p, rows, total, used, page: pg, pages, usedIn }))
  }, { signedIn: true })

  route('GET', `${B}/brief`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    page(ctx, 200, repv.brief({ ...view(ctx), project: p, parts: R.brief(store), searches: R.searches(store) }))
  }, { signedIn: true })
}
