// CASBS Agents: one sign-in for the agent apps CASBS fellows use, with accounts and teams. See README.md.
//   node server.mjs                              the web app on PORT (default 4810)
//   node server.mjs users                        list the accounts
//   node server.mjs reset-password <email>       print a one-time link to set a new password, valid for an hour
import http from 'node:http'
import crypto from 'node:crypto'
import { PORT, ORIGIN, INVITE_DAYS } from './lib/config.mjs'
import { migrate } from './lib/db.mjs'
import * as auth from './lib/auth.mjs'
import * as teams from './lib/teams.mjs'
import * as views from './lib/views.mjs'
import { HttpError, sendHtml, sendText, redirect, readCookies, readForm, sameOrigin, clientIp, sendStatic,
  SESSION_COOKIE, FORM_COOKIE, sessionCookie, clearSessionCookie, formCookie } from './lib/http.mjs'

const log = (...a) => console.log(new Date().toISOString().slice(0, 19), ...a)
migrate()

// ---- admin commands
const [cmd, arg] = process.argv.slice(2)
if (cmd === 'users') {
  const rows = auth.listUsers()
  for (const u of rows) console.log([u.email, u.name, u.fellowship_year || '-', u.status === 'active' ? '' : u.status, u.created_at.slice(0, 10)].filter(Boolean).join('\t'))
  console.log(`${rows.length} ${rows.length === 1 ? 'account' : 'accounts'}`)
  process.exit(0)
} else if (cmd === 'reset-password') {
  const user = arg && auth.userByEmail(arg)
  if (!user) { console.error(arg ? `No account with the email ${arg}.` : 'Usage: node server.mjs reset-password <email>'); process.exit(1) }
  console.log(`${ORIGIN}/reset/${auth.createReset(user.id)}`)
  console.log(`For ${user.name} <${user.email}>. Works once, for an hour.`)
  process.exit(0)
} else if (cmd) {
  console.error(`Unknown command "${cmd}". Commands: users, reset-password <email>`)
  process.exit(1)
}

// ---- routes
const routes = []
const route = (method, pattern, handler, { signedIn = false } = {}) =>
  routes.push({ method, re: new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), handler, signedIn })

// a local path to return to after signing in, or ''
const safeNext = n => (typeof n === 'string' && /^\/(?!\/)[\w\-./]*$/.test(n) && n.length < 200 ? n : '')
const STATUS_OK = 'active'

route('GET', '/', ctx => ctx.user ? redirect(ctx.res, '/home') : page(ctx, 200, views.landing()))
route('GET', '/b', ctx => page(ctx, 200, views.landingB()))   // direction B of the landing page, for comparison; see views.landingB

// -- sign up, sign in, sign out
route('GET', '/signup', ctx => {
  if (ctx.user) return redirect(ctx.res, '/home')
  const token = ctx.url.searchParams.get('invite')
  const invitation = token ? teams.invitationFor(token) : null
  if (token && !invitation) return page(ctx, 404, views.invitationGone(ctx))
  page(ctx, 200, views.signup({ csrf: ctx.csrf, invitation: invitation && { ...invitation, token } }))
})
route('POST', '/signup', async ctx => {
  if (ctx.user) return redirect(ctx.res, '/home')
  const f = ctx.form
  const invitation = f.invite ? teams.invitationFor(f.invite) : null
  if (f.invite && !invitation) return page(ctx, 404, views.invitationGone(ctx))
  const p = auth.profileInput(f)
  const email = auth.normEmail(f.email)
  const errors = { ...p.errors }
  const emailError = auth.checkEmail(email)
  if (emailError) errors.email = emailError
  else if (invitation?.email && email !== invitation.email) errors.email = `This invitation is for ${invitation.email}. Use that address.`
  else if (auth.userByEmail(email)) errors.email = 'There is already an account with this email. Sign in instead.'
  const pwError = auth.checkPassword(f.password)
  if (pwError) errors.password = pwError
  const again = () => page(ctx, 422, views.signup({ csrf: ctx.csrf, values: { ...f, email }, errors, invitation: invitation && { ...invitation, token: f.invite } }))
  if (Object.keys(errors).length) return again()
  // When CASBS affiliation is checked (phase 2), admissionFor() in lib/auth.mjs decides the new account's status.
  let user
  try { user = auth.createUser({ email, name: p.name, password: f.password, fellowship_year: p.fellowship_year, affiliation: p.affiliation, invitation }) }
  catch (e) { if (/UNIQUE/.test(e.message)) { errors.email = 'There is already an account with this email. Sign in instead.'; return again() } throw e }
  log('sign-up', user.id)
  const s = startSession(ctx, user)
  if (invitation && user.status === STATUS_OK) {
    const pid = teams.accept(invitation, user)
    if (pid) { auth.setFlash(s.id, `You joined ${invitation.team_name}.`); return redirect(ctx.res, `/teams/${pid}`, s.headers) }
  }
  redirect(ctx.res, '/home', s.headers)
})

route('GET', '/signin', ctx => {
  if (ctx.user) return redirect(ctx.res, safeNext(ctx.url.searchParams.get('next')) || '/home')
  page(ctx, 200, views.signin({ csrf: ctx.csrf, next: safeNext(ctx.url.searchParams.get('next')) }))
})
route('POST', '/signin', ctx => {
  const f = ctx.form
  const next = safeNext(f.next)
  const r = auth.signIn(f.email, f.password, ctx.ip)
  if (r.error) {
    const error = r.error === 'locked' ? 'Too many wrong tries. Wait ten minutes, then try again.'
      : 'That email and password do not match an account. Check both and try again.'
    return page(ctx, r.error === 'locked' ? 429 : 401, views.signin({ csrf: ctx.csrf, values: { email: f.email }, error, next }))
  }
  if (ctx.session) auth.endSession(ctx.session.id)
  const s = startSession(ctx, r.user)
  log('sign-in', r.user.id)
  redirect(ctx.res, next || '/home', s.headers)
})
route('POST', '/signout', ctx => {
  if (ctx.session) auth.endSession(ctx.session.id)
  redirect(ctx.res, '/', { 'Set-Cookie': clearSessionCookie() })
})

// -- password reset, by a link the admin command prints
route('GET', '/reset/:token', ctx => {
  const r = auth.resetFor(ctx.params.token)
  if (!r) return page(ctx, 404, views.resetGone())
  page(ctx, 200, views.reset({ token: ctx.params.token, csrf: ctx.csrf, email: auth.userById(r.user_id).email }))
})
route('POST', '/reset/:token', ctx => {
  const r = auth.resetFor(ctx.params.token)
  if (!r) return page(ctx, 404, views.resetGone())
  const user = auth.userById(r.user_id)
  const error = auth.checkPassword(ctx.form.password)
  if (error) return page(ctx, 422, views.reset({ token: ctx.params.token, csrf: ctx.csrf, email: user.email, error }))
  auth.useReset(r, ctx.form.password)
  log('password reset', user.id)
  const s = startSession(ctx, user)
  auth.setFlash(s.id, 'Your new password is set.')
  redirect(ctx.res, '/home', s.headers)
})

// -- home
route('GET', '/home', ctx => page(ctx, 200, views.home({ ...view(ctx), teams: teams.teamsOf(ctx.user.id) })), { signedIn: true })

// -- account
const accountPage = (ctx, status, extra = {}) => page(ctx, status, views.account({ ...view(ctx), sessions: auth.sessionsOf(ctx.user.id),
  currentSessionId: ctx.session.id, blockers: auth.ownedTeamsWithOthers(ctx.user.id), ...extra }))
route('GET', '/account', ctx => accountPage(ctx, 200), { signedIn: true })
route('POST', '/account/profile', ctx => {
  const p = auth.profileInput(ctx.form)
  if (Object.keys(p.errors).length) return accountPage(ctx, 422, { errors: p.errors, values: ctx.form })
  auth.updateProfile(ctx.user.id, p)
  done(ctx, '/account', 'Profile saved.')
}, { signedIn: true })
route('POST', '/account/email', ctx => {
  const email = auth.normEmail(ctx.form.email)
  const errors = {}
  const e = auth.checkEmail(email)
  if (e) errors.email = e
  else if (email === ctx.user.email) errors.email = 'That is already your email.'
  else if (auth.userByEmail(email)) errors.email = 'Another account uses this email.'
  if (!auth.checkCurrentPassword(ctx.user, ctx.form.password)) errors.email_password = 'That is not your current password.'
  if (Object.keys(errors).length) return accountPage(ctx, 422, { errors, values: { email } })
  auth.updateEmail(ctx.user.id, email)
  done(ctx, '/account', `You now sign in with ${email}.`)
}, { signedIn: true })
route('POST', '/account/password', ctx => {
  const errors = {}
  if (!auth.checkCurrentPassword(ctx.user, ctx.form.current)) errors.current = 'That is not your current password.'
  const e = auth.checkPassword(ctx.form.password)
  if (e) errors.password = e
  if (Object.keys(errors).length) return accountPage(ctx, 422, { errors })
  auth.setPassword(ctx.user.id, ctx.form.password, ctx.session.id)
  done(ctx, '/account', 'Password changed. You are signed out everywhere else.')
}, { signedIn: true })
route('POST', '/account/sessions/end-others', ctx => {
  const n = auth.endOtherSessions(ctx.user.id, ctx.session.id)
  done(ctx, '/account', n ? 'Signed out everywhere else.' : 'You were signed in only here.')
}, { signedIn: true })
route('POST', '/account/delete', ctx => {
  if (auth.ownedTeamsWithOthers(ctx.user.id).length) return accountPage(ctx, 409)
  const okPassword = auth.checkCurrentPassword(ctx.user, ctx.form.password)
  const okWords = String(ctx.form.confirm || '').trim().toLowerCase() === 'delete my account'
  if (!okPassword || !okWords) return accountPage(ctx, 422, { errors: { delete: !okPassword ? 'That is not your current password.' : 'Type delete my account to confirm.' } })
  auth.deleteUser(ctx.user.id)
  log('account deleted', ctx.user.id)
  page(ctx, 200, views.message({ title: 'Your account is deleted', text: 'Your account and the teams where you were the only member are gone.', link: { href: '/', label: 'Go to the start page' } }),
    { 'Set-Cookie': clearSessionCookie() })
}, { signedIn: true })

// -- teams
route('GET', '/teams', ctx => page(ctx, 200, views.teams({ ...view(ctx), teams: teams.teamsOf(ctx.user.id) })), { signedIn: true })
route('POST', '/teams', ctx => {
  const name = teams.cleanTeamName(ctx.form.name)
  if (!name) return page(ctx, 422, views.teams({ ...view(ctx), teams: teams.teamsOf(ctx.user.id), error: 'Give the team a name.' }))
  const pid = teams.createTeam(ctx.user.id, name)
  done(ctx, `/teams/${pid}`, 'Team created.')
}, { signedIn: true })

const teamOf = (ctx, ownerOnly = false) => {
  const t = teams.teamFor(ctx.user.id, ctx.params.id)
  if (!t || (ownerOnly && t.role !== 'owner')) throw new HttpError(404, 'not found')
  return t
}
const teamPage = (ctx, status, t, extra = {}) => page(ctx, status, views.team({ ...view(ctx), team: t, members: teams.membersOf(t.id),
  invitations: t.role === 'owner' ? teams.openInvitations(t.id) : [], ...extra }))
route('GET', '/teams/:id', ctx => {
  const t = teamOf(ctx)
  const flash = ctx.flash
  // the invitation link just made arrives once, through the flash
  if (flash && typeof flash === 'object') return teamPage(ctx, 200, t, { flash: flash.text || '', newLink: flash.link })
  teamPage(ctx, 200, t)
}, { signedIn: true })
route('POST', '/teams/:id/rename', ctx => {
  const t = teamOf(ctx, true)
  const name = teams.cleanTeamName(ctx.form.name)
  if (!name) return teamPage(ctx, 422, t, { errors: { name: 'Give the team a name.' }, values: { name: '' } })
  teams.renameTeam(t.id, name)
  done(ctx, `/teams/${t.public_id}`, 'Team renamed.')
}, { signedIn: true })
route('POST', '/teams/:id/invitations', ctx => {
  const t = teamOf(ctx, true)
  const email = auth.normEmail(ctx.form.email)
  if (email) {
    const e = auth.checkEmail(email)
    if (e) return teamPage(ctx, 422, t, { errors: { email: e }, values: { email } })
  }
  const token = teams.createInvitation(t, ctx.user.id, email || null)
  auth.setFlash(ctx.session.id, { link: { url: `${ORIGIN}/join/${token}`, email: email || null, expires: new Date(Date.now() + INVITE_DAYS * 864e5).toISOString() } })
  redirect(ctx.res, `/teams/${t.public_id}#link-h`)
}, { signedIn: true })
route('POST', '/teams/:id/invitations/:inv/withdraw', ctx => {
  const t = teamOf(ctx, true)
  if (!teams.withdrawInvitation(t.id, Number(ctx.params.inv))) throw new HttpError(404, 'not found')
  done(ctx, `/teams/${t.public_id}`, 'Invitation withdrawn. The link no longer works.')
}, { signedIn: true })
route('POST', '/teams/:id/remove', ctx => {
  const t = teamOf(ctx, true)
  const who = teams.membersOf(t.id).find(m => m.id === Number(ctx.form.user))
  if (!who || !teams.removeMember(t, who.id)) throw new HttpError(404, 'not found')
  done(ctx, `/teams/${t.public_id}`, `${who.name} is no longer in the team.`)
}, { signedIn: true })
route('POST', '/teams/:id/handover', ctx => {
  const t = teamOf(ctx, true)
  const who = teams.membersOf(t.id).find(m => m.id === Number(ctx.form.user))
  if (!who || !teams.handOver(t, who.id)) throw new HttpError(404, 'not found')
  done(ctx, `/teams/${t.public_id}`, `${who.name} now owns the team. You are a member.`)
}, { signedIn: true })
route('POST', '/teams/:id/leave', ctx => {
  const t = teamOf(ctx)
  if (t.role === 'owner') return done(ctx, `/teams/${t.public_id}`, 'Make another member the owner before you leave.')
  teams.leave(t, ctx.user.id)
  done(ctx, '/teams', `You left ${t.name}.`)
}, { signedIn: true })
route('POST', '/teams/:id/delete', ctx => {
  const t = teamOf(ctx, true)
  if (teams.memberCount(t.id) > 1) return done(ctx, `/teams/${t.public_id}`, 'Remove the other members before you delete the team.')
  teams.deleteTeam(t.id)
  done(ctx, '/teams', `${t.name} is deleted.`)
}, { signedIn: true })

// -- joining a team through an invitation link
route('GET', '/join/:token', ctx => {
  const inv = teams.invitationFor(ctx.params.token)
  if (!inv) return page(ctx, 404, views.invitationGone(ctx))
  const invitation = { ...inv, token: ctx.params.token }
  const problem = ctx.user && (teams.alreadyIn(inv, ctx.user.id) ? 'member' : !teams.invitationFits(inv, ctx.user) ? 'email' : '')
  page(ctx, 200, views.join({ user: ctx.user, csrf: ctx.csrf, invitation, problem }))
})
route('POST', '/join/:token', ctx => {
  const inv = teams.invitationFor(ctx.params.token)
  if (!inv) return page(ctx, 404, views.invitationGone(ctx))
  if (teams.alreadyIn(inv, ctx.user.id)) return redirect(ctx.res, `/teams/${inv.team_pid}`)
  const pid = teams.accept(inv, ctx.user)
  if (!pid) return page(ctx, 403, views.join({ user: ctx.user, csrf: ctx.csrf, invitation: { ...inv, token: ctx.params.token }, problem: 'email' }))
  done(ctx, `/teams/${pid}`, `You joined ${inv.team_name}.`)
}, { signedIn: true })

route('GET', '/health', ctx => sendText(ctx.res, 200, 'ok'))
route('GET', '/robots.txt', ctx => sendText(ctx.res, 200, 'User-agent: *\nDisallow: /join/\nDisallow: /reset/\nDisallow: /teams\nDisallow: /account\n'))
route('GET', '/favicon.ico', ctx => sendStatic(ctx.req, ctx.res, 'favicon.ico') || page(ctx, 404, views.notFound(ctx)))
route('GET', '/static/(?<file>.+)', ctx => sendStatic(ctx.req, ctx.res, decodeURIComponent(ctx.params.file)) || page(ctx, 404, views.notFound(ctx)))

// ---- helpers for handlers
function page(ctx, status, htmlString, headers = {}) {
  const cookies = [...(ctx.setCookies || []), ...(headers['Set-Cookie'] ? [headers['Set-Cookie']] : [])]
  sendHtml(ctx.res, status, htmlString, { ...headers, ...(cookies.length ? { 'Set-Cookie': cookies } : {}) })
}
// the parts of a signed-in page every view takes
const view = ctx => ({ user: ctx.user, csrf: ctx.csrf, flash: typeof ctx.flash === 'string' ? ctx.flash : '' })
// after a successful POST: a message for the next page, then there
function done(ctx, location, message) {
  auth.setFlash(ctx.session.id, message)
  redirect(ctx.res, location)
}
function startSession(ctx, user) {
  const s = auth.createSession(user.id, { userAgent: ctx.req.headers['user-agent'], ip: ctx.ip })
  return { id: s.id, headers: { 'Set-Cookie': sessionCookie(s.token) } }
}

// ---- the server
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN)
  const method = req.method === 'HEAD' ? 'GET' : req.method
  const ctx = { req, res, url, ip: clientIp(req), params: {}, setCookies: [] }
  try {
    if (!['GET', 'POST'].includes(method)) return sendText(res, 405, 'Method not allowed', { Allow: 'GET, HEAD, POST' })
    // who is asking
    const cookies = readCookies(req)
    const found = auth.sessionFor(cookies[SESSION_COOKIE])
    if (found) {
      ctx.session = found.session
      ctx.user = found.user
      if (found.renewed) ctx.setCookies.push(sessionCookie(cookies[SESSION_COOKIE]))
    } else if (cookies[SESSION_COOKIE]) ctx.setCookies.push(clearSessionCookie())
    // the form token: the session's, or for a signed-out visitor one kept in its own cookie (double submit)
    if (ctx.session) ctx.csrf = ctx.session.csrf
    else if (/^[\w-]{43}$/.test(cookies[FORM_COOKIE] || '')) ctx.csrf = cookies[FORM_COOKIE]
    else if (method === 'GET') { ctx.csrf = auth.randomToken(); ctx.setCookies.push(formCookie(ctx.csrf)) }

    const r = routes.find(r => r.method === method && r.re.test(url.pathname))
    if (!r) return page(ctx, 404, views.notFound({ user: ctx.user, csrf: ctx.csrf }))
    ctx.params = url.pathname.match(r.re).groups || {}

    if (method === 'POST') {
      // every state change: from our own origin, with the form's token
      if (!sameOrigin(req)) { log('refused: origin', req.headers.origin || req.headers.referer || '(none)', url.pathname); return page(ctx, 403, views.refused()) }
      ctx.form = await readForm(req)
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
    if (e instanceof HttpError && e.status === 404) return page(ctx, 404, views.notFound({ user: ctx.user, csrf: ctx.csrf }))
    if (e instanceof HttpError) return page(ctx, e.status, views.message({ title: 'That did not work', text: e.message, user: ctx.user, csrf: ctx.csrf }))
    log('error', req.method, url.pathname, e?.stack || e)
    page(ctx, 500, views.serverError())
  }
})
function timingSafe(a, b) {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}
server.headersTimeout = 30e3
server.requestTimeout = 60e3
server.listen(PORT, () => log(`CASBS Agents on http://localhost:${PORT} (public address ${ORIGIN})`))
