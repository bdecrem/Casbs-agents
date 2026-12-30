// CASBS Agents: one sign-in for the agent apps CASBS fellows use, with accounts and projects. See README.md.
//   node server.mjs                              the web app on PORT (default 4810)
//   node server.mjs users                        list the accounts
//   node server.mjs reset-password <email>       print a one-time link to set a new password, valid for an hour
//   node server.mjs put-code | make-download | publish-page | code-repo   a Builder project's code, from outside (lib/builder/outside.mjs)
import http from 'node:http'
import crypto from 'node:crypto'
import { PORT, ORIGIN, FORM_UPLOAD_KB } from './lib/config.mjs'
import { migrate } from './lib/db.mjs'
import * as auth from './lib/auth.mjs'
import * as views from './lib/views.mjs'
import { helpText } from './lib/help.mjs'
import * as projects from './lib/projects.mjs'
import { register as registerReviewer } from './lib/reviewer/citations.mjs'
import { registerReport } from './lib/reviewer/report.mjs'
import * as box from './lib/builder/box.mjs'
import * as reporterRoutes from './lib/reporter/routes.mjs'
import * as network from './lib/builder/network.mjs'
import * as outside from './lib/builder/outside.mjs'
import * as publish from './lib/builder/publish.mjs'
import { forward, PREFIX as SITE_PREFIX } from './lib/builder/forward.mjs'
import * as schedule from './lib/reporter/schedule.mjs'
import { connected } from './lib/research/claude.mjs'
import * as parts from './lib/research/parts.mjs'
import * as jobs from './lib/jobs.mjs'
import * as coding from './lib/coding/index.mjs'
import { runCollection } from './lib/research/collect.mjs'
import * as fideaux from './lib/fideaux.mjs'
import { runReading } from './lib/research/read.mjs'
import { runMaking } from './lib/research/make.mjs'
import { HttpError, sendText, redirect, readCookies, readForm, readMultipart, readRaw, sameOrigin, clientIp, sendStatic, SECURITY_HEADERS, SESSION_COOKIE, FORM_COOKIE, sessionCookie, clearSessionCookie, formCookie } from './lib/http.mjs'
import { lookFor, withRequest, isApp } from './lib/look.mjs'
import * as notesRoutes from './lib/notes-routes.mjs'
import { register as registerApi } from './lib/api.mjs'
import { Moved, log, STATUS_OK, sendJson, finish, page, view, done } from './lib/pages.mjs'
import { projectOf, conversationOf, B } from './lib/access.mjs'
import { startTurn, goOn, declineTable } from './lib/research/turns.mjs'
import { runCommand } from './lib/commands.mjs'
import * as accountRoutes from './lib/account-routes.mjs'
import * as ownerRoutes from './lib/owner-routes.mjs'
import * as projectRoutes from './lib/project-routes.mjs'
import * as conversationRoutes from './lib/research/conversation-routes.mjs'
import * as libraryRoutes from './lib/research/library-routes.mjs'
import * as jobRoutes from './lib/research/job-routes.mjs'
import * as outputRoutes from './lib/research/output-routes.mjs'
import * as reviewerRoutes from './lib/reviewer/routes.mjs'
import * as builderRoutes from './lib/builder/routes.mjs'

migrate()
await runCommand()      // one of the commands above ends the process here; without one the site starts

// ---- routes. quiet: an open page or app asks this by itself, so it does not count as the person being active (auth.seen)
const routes = []
const route = (method, pattern, handler, { signedIn = false, upload = false, raw = false, quiet = false, long = false } = {}) =>
  routes.push({ method, re: new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), handler, signedIn, upload, raw, quiet, long })

// Each part of the site registers its own routes. The first route that fits an address answers it, so the order counts:
// a project lives at /<person>/<project> (lib/access.mjs), and those routes come after every word the site uses itself.
accountRoutes.register({ route })
projectRoutes.registerNew({ route })
ownerRoutes.register({ route })
notesRoutes.register({ route })                  // developer mode: a site owner's notes for the developers
builderRoutes.registerDownload({ route })
// "What is this?": the help for one kind of page; ?from= is the page it was opened from (a path on this site only)
route('GET', '/help/:key', ctx => {
  const key = ctx.params.key, text = helpText(key)
  if (text === null) throw new HttpError(404, 'not found')
  const from = String(ctx.url.searchParams.get('from') || '')
  // a browser drops tabs and line breaks from an address and reads \ as /, so "/\t/example.com" would leave the site
  page(ctx, 200, views.helpPage({ ...view(ctx), key, text, from: /^\/(?![\/\\])[^\s\\]*$/.test(from) ? from : '' }))
}, { signedIn: true })

// the data the Workshop's own apps read (lib/api.mjs); before the /<person>/<project> addresses
registerApi({ route, sendJson })
route('GET', '/health', ctx => sendText(ctx.res, 200, 'ok'))
route('GET', '/robots.txt', ctx => sendText(ctx.res, 200, 'User-agent: *\nDisallow: /\nAllow: /$\nAllow: /signin\nAllow: /signup\n'))
route('GET', '/favicon.ico', ctx => sendStatic(ctx.req, ctx.res, 'favicon.ico') || page(ctx, 404, views.notFound(ctx)))
// phones ask for these at the top of the site, whatever the page's links say
for (const name of ['apple-touch-icon.png', 'apple-touch-icon-precomposed.png']) route('GET', `/${name}`, ctx => sendStatic(ctx.req, ctx.res, 'apple-touch-icon.png') || page(ctx, 404, views.notFound(ctx)))
reporterRoutes.voteRoutes({ route, page, redirect, sendJson })   // a thumb in a newsletter's email, public: votes.mjs
route('GET', '/logo/:file', reporterRoutes.logo)        // a Reporter design's logo, public: email programs fetch it
route('GET', '/static/(?<file>.+)', ctx => sendStatic(ctx.req, ctx.res, decodeURIComponent(ctx.params.file)) || page(ctx, 404, views.notFound(ctx)))

// -- a project: the conversation and what every type may have, then each type's own pages and buttons
conversationRoutes.register({ route })
libraryRoutes.register({ route })
jobRoutes.register({ route })
outputRoutes.register({ route })
reviewerRoutes.register({ route })
reporterRoutes.register({ route, B, projectOf, page, view, done, redirect, conversationOf, startTurn, connected, finish, goOn, declineTable })
builderRoutes.register({ route })
projectRoutes.register({ route })                // its settings and members, and last of all a person's page, /<person>

// ---- the server
const server = http.createServer((req, res) => { const r = { path: '/', look: lookFor(null, {}) }; return withRequest(r, () => handle(req, res, r)) })
async function handle(req, res, here) {
  const url = new URL(req.url, ORIGIN)
  here.path = url.pathname
  here.app = isApp(req)
  here.pane = req.method !== 'POST' && url.searchParams.get('pane') === '1'
  const method = req.method === 'HEAD' ? 'GET' : req.method
  const ctx = { req, res, url, ip: clientIp(req), params: {}, setCookies: [] }
  // a Builder project's own site (lib/builder/forward.mjs): forwarded to its computer with no cookie and no form token
  if (url.pathname.startsWith(SITE_PREFIX)) {
    const found = auth.sessionFor(readCookies(req)[SESSION_COOKIE])
    if (found && req.headers['sec-fetch-dest'] === 'document') auth.seen(found.user)
    try { if (forward(req, res, url, found && found.user.status === STATUS_OK ? found.user : null)) return } catch (e) { log('error', 'forward', url.pathname, e?.stack || e); if (!res.headersSent) return sendText(res, 500, 'Something went wrong.') }
  }
  try {
    if (!['GET', 'POST'].includes(method)) return sendText(res, 405, 'Method not allowed', { Allow: 'GET, HEAD, POST' })
    // who is asking
    const cookies = readCookies(req)
    const found = auth.sessionFor(cookies[SESSION_COOKIE])
    if (found) {
      ctx.session = found.session
      ctx.user = found.user
      ctx.user.is_owner = projects.isOwner(found.user)
      here.dev = ctx.user.is_owner && !!ctx.user.dev_mode      // developer mode: pages get the link that takes a note (lib/notes.mjs)
      if (found.renewed) ctx.setCookies.push(sessionCookie(cookies[SESSION_COOKIE]))
    } else if (cookies[SESSION_COOKIE]) ctx.setCookies.push(clearSessionCookie())
    // the form token: the session's, or for a signed-out visitor one kept in its own cookie (double submit)
    here.look = lookFor(ctx.user, cookies)
    here.user = ctx.user || null
    if (ctx.session) ctx.csrf = ctx.session.csrf
    else if (/^[\w-]{43}$/.test(cookies[FORM_COOKIE] || '')) ctx.csrf = cookies[FORM_COOKIE]
    else if (method === 'GET') { ctx.csrf = auth.randomToken(); ctx.setCookies.push(formCookie(ctx.csrf)) }

    const r = routes.find(r => r.method === method && r.re.test(url.pathname))
    if (!r) return page(ctx, 404, views.notFound({ user: ctx.user, csrf: ctx.csrf }))
    ctx.params = url.pathname.match(r.re).groups || {}
    if (ctx.user && !r.quiet) auth.seen(ctx.user)

    if (method === 'POST') {
      // every state change: from our own origin, with the form's token
      if (!sameOrigin(req)) { log('refused: origin', req.headers.origin || req.headers.referer || '(none)', url.pathname); return page(ctx, 403, views.refused()) }
      if (r.upload) { const m = await readMultipart(req, FORM_UPLOAD_KB * 1024); ctx.form = m.fields; ctx.files = m.files }
      else if (r.raw) { ctx.body = await readRaw(req, parts.PART_MAX); ctx.form = { csrf: String(req.headers['x-csrf-token'] || '') } }
      else ctx.form = await readForm(req, { long: r.long })
      const sent = String(ctx.form.csrf || '')
      if (!ctx.csrf || sent.length !== ctx.csrf.length || !timingSafe(sent, ctx.csrf)) { log('refused: form token', url.pathname); return page(ctx, 403, views.refused()) }
    }
    if (r.signedIn) {
      if (!ctx.user) {
        if (method === 'GET') return redirect(res, `/signin?next=${encodeURIComponent(url.pathname)}`, ctx.setCookies.length ? { 'Set-Cookie': ctx.setCookies } : {})
        return page(ctx, 403, views.refused())
      }
      if (ctx.user.status !== STATUS_OK) return page(ctx, 403, views.pending(ctx))
    }
    if (ctx.session && method === 'GET') ctx.flash = auth.takeFlash(ctx.session)
    await r.handler(ctx)
  } catch (e) {
    if (res.headersSent) return res.end()
    if (e instanceof Moved) { res.writeHead(e.status, { ...SECURITY_HEADERS, Location: e.location, 'Cache-Control': 'no-store' }); return res.end() }
    if (e instanceof HttpError && e.status === 404) return page(ctx, 404, views.notFound({ user: ctx.user, csrf: ctx.csrf }))
    if (e instanceof HttpError) return page(ctx, e.status, views.message({ title: 'That did not work', text: e.message, user: ctx.user, csrf: ctx.csrf }))
    log('error', req.method, url.pathname, e?.stack || e)
    page(ctx, 500, views.serverError())
  }
}
function timingSafe(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}
server.headersTimeout = 30e3
server.requestTimeout = 15 * 60e3     // an upload of many PDFs can take minutes
jobs.registerRunner('collect', runCollection)
fideaux.register()
coding.register()
registerReviewer()
registerReport()
setInterval(() => { const n = parts.sweep(); if (n) log('uploads swept', n) }, 3600e3).unref()
parts.sweep()
jobs.registerRunner('read', runReading)
jobs.registerRunner('make', runMaking)
schedule.register()
server.listen(PORT, () => { log(`The Workshop on http://localhost:${PORT} (public address ${ORIGIN})`); jobs.startJobs(); box.startSleeper(); schedule.start(); network.start(); outside.start(); publish.start() })
