// News Check's own pages and buttons, registered by server.mjs like Reporter's (lib/reporter/routes.mjs). The
// conversation itself is the site's (server.mjs projectPage, lib/loop.mjs); the extension's address is lib/newscheck/
// api.mjs. Every page here is behind projectOf: a project's members only, News Check projects only (the ONLY map in
// server.mjs). A member adds stories and reviews; only the project's owner sets a rating, the morning briefs and the key.
import { HttpError } from '../http.mjs'
import { ORIGIN } from '../config.mjs'
import { storeFor } from '../research/store.mjs'
import * as F from './store.mjs'
import * as ncv from '../views/newscheck.mjs'
import { answerClaim, checkAgain, Refused } from './check.mjs'
import { makeKey, removeKey, keyOf } from './keys.mjs'
import * as trending from './trending.mjs'
import { dailyOf, setDaily } from './trending.mjs'
import { PREFIX, handle } from './api.mjs'
import { resume } from './check.mjs'

const PER_PAGE = 50
const str = (v, n) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n)
const okUrl = u => !u || /^https?:\/\/\S+$/.test(u)

/** The extension's part of the settings page. */
export const extension = (ctx, project, newKey = '') => ncv.extensionBlock({ project, csrf: ctx.csrf, key: keyOf(project), newKey, address: `${ORIGIN}${PREFIX}${project.public_id}`, isOwner: project.is_owner_of_project })

/** The extension's requests (lib/newscheck/api.mjs), answered before the site's own routes. */
export const isApi = url => url.pathname.startsWith(PREFIX)
export const api = handle
/** At start: the runner of the morning briefs, its timer, and the checks a restart cut off. */
export function start() { trending.register(); trending.start(); resume() }

export function register({ route, B, projectOf, page, view, done, settingsPage }) {
  const claimOf = (store, id) => { const c = F.claim(store, id); if (!c) throw new HttpError(404, 'not found'); return c }
  const listPage = (ctx, p, status = 200, extra = {}) => {
    const q = str(ctx.url.searchParams.get('q'), 200), rating = String(ctx.url.searchParams.get('rating') || '')
    const ratingFilter = F.VERDICTS.includes(rating) ? rating : ''
    const n = Math.max(1, Number(ctx.url.searchParams.get('page')) || 1)
    const { rows, total } = F.listClaims(storeFor(p.public_id), { q, rating: ratingFilter, limit: PER_PAGE, offset: (n - 1) * PER_PAGE })
    page(ctx, status, ncv.claims({ ...view(ctx), project: p, rows, total, q, ratingFilter, page: n, pages: Math.max(1, Math.ceil(total / PER_PAGE)), ...extra }))
  }
  const claimPage = (ctx, p, c, status = 200, extra = {}) => {
    const store = storeFor(p.public_id)
    page(ctx, status, ncv.claim({ ...view(ctx), project: p, c, reviews: F.reviews(store, c.id), changes: F.ratingChanges(store, c.id), brief: c.brief_id ? F.brief(store, c.brief_id) : null, canRate: p.is_owner_of_project, ...extra }))
  }

  route('GET', `${B}/claims`, ctx => listPage(ctx, projectOf(ctx)), { signedIn: true })
  // a story added by hand: checked the same way as the extension's
  route('POST', `${B}/claims`, async ctx => {
    const p = projectOf(ctx)
    const claim = str(ctx.form.claim, 1001), url = str(ctx.form.url, 1000)
    const again = error => listPage(ctx, p, 400, { error, values: { claim, url } })
    if (!claim) return again('Write the claim.')
    if (claim.length > 1000) return again('Keep the claim under 1,000 characters.')
    if (!okUrl(url)) return again('The address of the post should start with http:// or https://.')
    let c
    try { c = await answerClaim({ project: p, user: ctx.user, claim, post: url ? { url } : {}, cameFrom: 'person', addedBy: ctx.user.name }) }
    catch (e) { if (e instanceof Refused) return again(e.message); throw e }
    done(ctx, `${p.path}/claims/${c.id}`, c.status === 'checking' ? 'Checking it now. It takes about half a minute.' : 'Checked.')
  }, { signedIn: true })
  route('GET', `${B}/claims/:id`, ctx => {
    const p = projectOf(ctx)
    if (!/^\d+$/.test(ctx.params.id)) throw new HttpError(404, 'not found')
    claimPage(ctx, p, claimOf(storeFor(p.public_id), ctx.params.id))
  }, { signedIn: true })
  route('POST', `${B}/claims/:id/reviews`, ctx => {
    const p = projectOf(ctx), store = storeFor(p.public_id), c = claimOf(store, ctx.params.id)
    const note = str(ctx.form.note, 2000), link = str(ctx.form.link, 1000), verdict = F.VERDICTS.includes(ctx.form.verdict) ? ctx.form.verdict : null
    if (!note) return done(ctx, `${p.path}/claims/${c.id}#rev-h`, 'Write the review first.')
    if (!okUrl(link)) return done(ctx, `${p.path}/claims/${c.id}#rev-h`, 'The source should be an address starting with http:// or https://.')
    F.addReview(store, c.id, { kind: 'person', by: ctx.user.name, verdict, note, link: link || null })
    done(ctx, `${p.path}/claims/${c.id}#rev-h`, 'Review added.')
  }, { signedIn: true })
  // the project owner's rating: shown and returned in place of the AI's, which is kept
  route('POST', `${B}/claims/:id/rating`, ctx => {
    const p = projectOf(ctx)
    if (!p.is_owner_of_project) throw new HttpError(404, 'not found')
    const store = storeFor(p.public_id), c = claimOf(store, ctx.params.id)
    const verdict = ctx.form.verdict, reason = str(ctx.form.reason, 600)
    if (!F.VERDICTS.includes(verdict)) return claimPage(ctx, p, c, 400, { error: 'Choose a rating.' })
    if (!reason) return claimPage(ctx, p, c, 400, { error: 'Say in one sentence what the sources say.' })
    F.setRating(store, c.id, { verdict, reason, by: ctx.user.name })
    done(ctx, `${p.path}/claims/${c.id}`, `Rated ${F.LABELS[verdict]}.`)
  }, { signedIn: true })
  route('POST', `${B}/claims/:id/again`, ctx => {
    const p = projectOf(ctx), store = storeFor(p.public_id), c = claimOf(store, ctx.params.id)
    done(ctx, `${p.path}/claims/${c.id}`, checkAgain(p, ctx.user, c.id) ? 'Checking it again.' : 'It is not waiting for a new check.')
  }, { signedIn: true })

  route('GET', `${B}/briefs`, ctx => {
    const p = projectOf(ctx)
    page(ctx, 200, ncv.briefs({ ...view(ctx), project: p, list: F.briefs(storeFor(p.public_id)), daily: dailyOf(p), canSet: p.is_owner_of_project }))
  }, { signedIn: true })
  route('GET', `${B}/briefs/:id`, ctx => {
    const p = projectOf(ctx)
    const b = /^\d+$/.test(ctx.params.id) && F.brief(storeFor(p.public_id), ctx.params.id)
    if (!b) throw new HttpError(404, 'not found')
    page(ctx, 200, ncv.brief({ ...view(ctx), project: p, b }))
  }, { signedIn: true })
  route('POST', `${B}/briefs/daily`, ctx => {
    const p = projectOf(ctx)
    if (!p.is_owner_of_project) throw new HttpError(404, 'not found')
    const on = ctx.form.on === '1'
    setDaily(p, ctx.user, on)
    done(ctx, `${p.path}/briefs`, on ? 'Briefs will be written every morning.' : 'The morning briefs are off.')
  }, { signedIn: true })

  // the extension's key: made by the project's owner, shown once, in the answer to this POST
  route('POST', `${B}/settings/extension-key`, ctx => {
    const p = projectOf(ctx)
    if (p.type !== 'newscheck' || !p.is_owner_of_project) throw new HttpError(404, 'not found')
    settingsPage(ctx, p, 200, { newKey: makeKey(p, ctx.user.id) })
  }, { signedIn: true })
  route('POST', `${B}/settings/extension-key/remove`, ctx => {
    const p = projectOf(ctx)
    if (p.type !== 'newscheck' || !p.is_owner_of_project) throw new HttpError(404, 'not found')
    done(ctx, `${p.path}/settings`, removeKey(p) ? 'The key is removed.' : 'There was no key.')
  }, { signedIn: true })
}
