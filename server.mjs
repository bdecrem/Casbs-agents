// CASBS Agents: one sign-in for the agent apps CASBS fellows use, with accounts and teams. See README.md.
//   node server.mjs                              the web app on PORT (default 4810)
//   node server.mjs users                        list the accounts
//   node server.mjs reset-password <email>       print a one-time link to set a new password, valid for an hour
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { PORT, ORIGIN, INVITE_DAYS, FORM_UPLOAD_KB, APPROVAL_TOKENS } from './lib/config.mjs'
import { migrate, db } from './lib/db.mjs'
import * as auth from './lib/auth.mjs'
import * as teams from './lib/teams.mjs'
import * as views from './lib/views.mjs'
import { HELP, helpText } from './lib/help.mjs'
import * as projects from './lib/projects.mjs'
import * as rv from './lib/views/researcher.mjs'
import * as ov from './lib/views/owner.mjs'
import * as outv from './lib/views/outputs.mjs'
import * as reviewerv from './lib/views/reviewer.mjs'
import { BIB_TYPE, bibFilename } from './lib/bib.mjs'
import { reviewState as reviewStateOf, takePaper, setPaperDoi, startRefs, startFetch, startCites, startChecks, refsBib, reviewResult, reviewCsv, register as registerReviewer } from './lib/reviewer/citations.mjs'
import * as repv from './lib/views/reporter.mjs'
import * as builderv from './lib/views/builder.mjs'
import * as box from './lib/builder/box.mjs'
import * as boxRuns from './lib/builder/runs.mjs'
import * as reporterRoutes from './lib/reporter/routes.mjs'
import * as network from './lib/builder/network.mjs'
import { forward, PREFIX as SITE_PREFIX } from './lib/builder/forward.mjs'
import * as schedule from './lib/reporter/schedule.mjs'
import { csv as outputCsv, evaluate as evaluateOutput, xlsxOf } from './lib/research/outputs.mjs'
import { recipeSpec } from './lib/research/recipes.mjs'
import { XLSX_TYPE } from './lib/research/xlsx.mjs'
import { drawChart, shape as chartShape } from './lib/research/chart.mjs'
import { storeFor, closeStore } from './lib/research/store.mjs'
import { ingest } from './lib/research/ingest.mjs'
import { turn } from './lib/loop.mjs'
import { agentFor } from './lib/agents.mjs'
import { connected } from './lib/research/claude.mjs'
import { busy, answers, startAnswer, endAnswer } from './lib/research/busy.mjs'
import * as parts from './lib/research/parts.mjs'
import * as jobs from './lib/jobs.mjs'
import * as coding from './lib/coding/index.mjs'
import { runCollection } from './lib/research/collect.mjs'
import * as fideaux from './lib/fideaux.mjs'
import * as keys from './lib/keys.mjs'
import { runReading } from './lib/research/read.mjs'
import { runMaking } from './lib/research/make.mjs'
import { HttpError, sendHtml, sendText, redirect, readCookies, readForm, readMultipart, readRaw, sameOrigin, clientIp, sendStatic,
  SECURITY_HEADERS, SESSION_COOKIE, FORM_COOKIE, sessionCookie, clearSessionCookie, formCookie, lookCookie } from './lib/http.mjs'
import { isLook, lookFor, withRequest, LOOK_COOKIE, isApp } from './lib/look.mjs'
import { register as registerApi } from './lib/api.mjs'

class Moved extends Error { constructor(location, status) { super('moved'); this.location = location; this.status = status } }
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), ...a)
migrate()

// ---- admin commands
const [cmd, arg] = process.argv.slice(2)
if (cmd === 'users') {
  const rows = auth.listUsers()
  for (const u of rows) console.log([u.email, u.name, u.fellowship_year || '-', u.status === 'active' ? '' : u.status, u.created_at.slice(0, 10), projects.isOwner(u) ? 'owner' : ''].filter(Boolean).join('\t'))
  console.log(`${rows.length} ${rows.length === 1 ? 'account' : 'accounts'}`)
  process.exit(0)
} else if (cmd === 'reset-password') {
  const user = arg && auth.userByEmail(arg)
  if (!user) { console.error(arg ? `No account with the email ${arg}.` : 'Usage: node server.mjs reset-password <email>'); process.exit(1) }
  console.log(`${ORIGIN}/reset/${auth.createReset(user.id)}`)
  console.log(`For ${user.name} <${user.email}>. Works once, for an hour.`)
  process.exit(0)
} else if (cmd === 'make-project') {
  // a one-off project (TYPES with oneOff: never offered at New project), made in a person's account: it is theirs as if
  // they had started it. Prints where it is, never the email.
  const [type, email, name] = process.argv.slice(3)
  const user = email && auth.userByEmail(email), clean = projects.cleanName(name || '')
  if (!projects.TYPES[type]?.oneOff || !user || !clean) { console.error(!projects.TYPES[type]?.oneOff ? `Usage: node server.mjs make-project <type> <email> "<name>"; one-off types: ${Object.keys(projects.TYPES).filter(k => projects.TYPES[k].oneOff).join(', ')}` : !user ? 'No account with that email.' : 'Give the project a name.'); process.exit(1) }
  const p = projects.createProject(user.id, clean, type)
  storeFor(p.public_id)
  console.log(`Made ${p.name} (${projects.TYPES[type].label}) at ${ORIGIN}${p.path}`)
  process.exit(0)
} else if (cmd === 'install-app') {
  // an app from apps/ installed into a Builder project (Bart, Dec 18: News Check as a Builder project's own code): turns
  // the project's network switch on with that app, which the running server then copies into the project's computer
  // and keeps running (lib/builder/network.mjs). For a project of an owner of the site only.
  const [where, app] = process.argv.slice(3)
  const m = /^\/?([\w-]+)\/([\w-]+)$/.exec(where || '')
  const owner = m && auth.userByHandle(m[1])
  const p = owner && projects.projectsOf(owner.id).find(x => x.path === `/${m[1]}/${m[2]}`)
  const full = p && projects.projectByPid(p.public_id)
  if (!full || full.type !== 'builder' || !projects.isOwner(owner) || !network.appExists(app)) { console.error(!m || !app ? 'Usage: node server.mjs install-app <handle>/<project> <app>' : !full ? 'No such project.' : full.type !== 'builder' ? 'That project is not a Builder project.' : !projects.isOwner(owner) ? "The project's owner is not an owner of the site." : `There is no app ${app} in apps/.`); process.exit(1) }
  network.recordNetwork(full, true, null, app)
  console.log(`Installed ${app} in ${full.name}. The running server starts it within a minute; its site is ${ORIGIN}${SITE_PREFIX}${full.public_id}/`)
  process.exit(0)
} else if (cmd) {
  console.error(`Unknown command "${cmd}". Commands: users, reset-password <email>, make-project <type> <email> "<name>", install-app <handle>/<project> <app>`)
  process.exit(1)
}

// ---- routes
const routes = []
const route = (method, pattern, handler, { signedIn = false, upload = false, raw = false } = {}) =>
  routes.push({ method, re: new RegExp(`^${pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), handler, signedIn, upload, raw })

// a local path to return to after signing in, or ''
const safeNext = n => (typeof n === 'string' && /^\/(?!\/)[\w\-./]*$/.test(n) && n.length < 200 ? n : '')
const STATUS_OK = 'active'

route('GET', '/', ctx => ctx.user ? redirect(ctx.res, `/${ctx.user.handle}`) : page(ctx, 200, views.landing()))
// the landing page before 2026-12-17, kept to look at (views.landingSources)
route('GET', '/landing/sources', ctx => page(ctx, 200, views.landingSources({ csrf: ctx.csrf })))

// the look (one of LOOK_LIST in lib/look.mjs): on the account when signed in, else in a cookie. The page's script sends it with
// fetch and switches at once; without it the form is sent and the page it was on comes back in the new look.
route('POST', '/look', ctx => {
  const v = String(ctx.form.look || '')
  if (!isLook(v)) throw new HttpError(400, 'There is no such look.')
  if (ctx.user) db.prepare('UPDATE users SET theme = ? WHERE id = ?').run(v, ctx.user.id)
  else ctx.setCookies.push(lookCookie(LOOK_COOKIE, v))
  const headers = ctx.setCookies.length ? { 'Set-Cookie': ctx.setCookies } : {}
  if (wantsJson(ctx)) return sendJson(ctx, 200, { look: v })
  // back to the page the form was on (the Referer, when it is this site's)
  let back = '/'
  try { const r = new URL(String(ctx.req.headers.referer || ''), ORIGIN); if (r.origin === new URL(ORIGIN).origin) back = safeNext(r.pathname) || '/' } catch {}
  redirect(ctx.res, back, headers)
})

// -- sign up, sign in, sign out
route('GET', '/signup', ctx => {
  if (ctx.user) return redirect(ctx.res, `/${ctx.user.handle}`)
  const token = ctx.url.searchParams.get('invite')
  const invitation = token ? teams.invitationFor(token) : null
  if (token && !invitation) return page(ctx, 404, views.invitationGone(ctx))
  page(ctx, 200, views.signup({ csrf: ctx.csrf, invitation: invitation && { ...invitation, token } }))
})
route('POST', '/signup', async ctx => {
  if (ctx.user) return redirect(ctx.res, `/${ctx.user.handle}`)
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
  const handle = String(f.handle || '').trim() ? String(f.handle).trim().toLowerCase() : ''
  const he = handle ? auth.handleProblem(handle) : ''
  if (he) errors.handle = he
  const again = () => page(ctx, 422, views.signup({ csrf: ctx.csrf, values: { ...f, email }, errors, invitation: invitation && { ...invitation, token: f.invite } }))
  if (Object.keys(errors).length) return again()
  // When CASBS affiliation is checked (phase 2), admissionFor() in lib/auth.mjs decides the new account's status.
  let user
  try { user = auth.createUser({ email, name: p.name, password: f.password, fellowship_year: p.fellowship_year, affiliation: p.affiliation, handle: handle || null, invitation }) }
  catch (e) {
    if (/users\.handle|users_handle/.test(e.message)) { errors.handle = 'Someone else has that name. Choose another.'; return again() }
    if (/UNIQUE/.test(e.message)) { errors.email = 'There is already an account with this email. Sign in instead.'; return again() }
    throw e
  }
  log('sign-up', user.id)
  const s = startSession(ctx, user)
  if (invitation && user.status === STATUS_OK) {
    const pid = teams.accept(invitation, user)
    if (pid) { auth.setFlash(s.id, `You joined ${invitation.team_name}.`); return redirect(ctx.res, `/teams/${pid}`, s.headers) }
  }
  redirect(ctx.res, `/${user.handle}`, s.headers)
})

route('GET', '/signin', ctx => {
  if (ctx.user) return redirect(ctx.res, safeNext(ctx.url.searchParams.get('next')) || `/${ctx.user.handle}`)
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
  redirect(ctx.res, next || `/${r.user.handle}`, s.headers)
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
  redirect(ctx.res, `/${user.handle}`, s.headers)
})

// -- home

// -- account
const accountPage = (ctx, status, extra = {}) => page(ctx, status, views.account({ ...view(ctx), sessions: auth.sessionsOf(ctx.user.id),
  currentSessionId: ctx.session.id, blockers: [...auth.ownedTeamsWithOthers(ctx.user.id), ...projects.ownedProjectsWithOthers(ctx.user.id).map(p => ({ ...p, project: true }))],
  claude: { used: projects.usedThisMonth(ctx.user.id), limit: ctx.user.claude_limit, month: monthName() }, ...extra }))
const monthName = () => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'long' }).format(new Date())
route('GET', '/account', ctx => accountPage(ctx, 200), { signedIn: true })
route('POST', '/account/profile', ctx => {
  const p = auth.profileInput(ctx.form)
  const handle = String(ctx.form.handle ?? ctx.user.handle).trim().toLowerCase()
  const he = auth.handleProblem(handle, ctx.user.id)
  if (he) p.errors.handle = he
  if (Object.keys(p.errors).length) return accountPage(ctx, 422, { errors: p.errors, values: ctx.form })
  auth.updateProfile(ctx.user.id, p)
  auth.setHandle(ctx.user.id, handle)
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
  if (auth.ownedTeamsWithOthers(ctx.user.id).length || projects.ownedProjectsWithOthers(ctx.user.id).length) return accountPage(ctx, 409)
  const okPassword = auth.checkCurrentPassword(ctx.user, ctx.form.password)
  const okWords = String(ctx.form.confirm || '').trim().toLowerCase() === 'delete my account'
  if (!okPassword || !okWords) return accountPage(ctx, 422, { errors: { delete: !okPassword ? 'That is not your current password.' : 'Type delete my account to confirm.' } })
  for (const p of db.prepare('SELECT public_id FROM projects WHERE owner_id = ?').all(ctx.user.id)) closeStore(p.public_id)
  projects.deleteOwnedProjects(ctx.user.id)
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

// -- the old addresses (before Dec 14): /p/<id>/... and /owner/... move permanently to the new ones, for the people
// who may see them; for anyone else they answer 404 like everything else they may not see
const OLD = [[/^$/, ''], [/^\/c\/(\d+)$/, '/chat/$1'], [/^\/library$/, '/library'], [/^\/docs\/(\d+)$/, '/library/$1'],
  [/^\/docs\/(\d+)\/file$/, '/library/$1/file'], [/^\/settings$/, '/settings'], [/^\/download$/, '/settings/download']]
route('GET', '/p/:pid(?<rest>(?:/[^/]+)*)', ctx => {
  const p = projects.projectFor(ctx.user.id, ctx.params.pid)
  const m = p && OLD.find(([re]) => re.test(ctx.params.rest))
  if (!m) throw new HttpError(404, 'not found')
  throw new Moved(`${p.path}${ctx.params.rest.replace(m[0], m[1])}${ctx.url.search}`, 301)
}, { signedIn: true })
route('GET', '/owner(?<rest>/projects|/approvals)?', ctx => { ownerOnly(ctx); throw new Moved(`/owners${ctx.params.rest || ''}`, 301) }, { signedIn: true })
route('GET', '/new', ctx => page(ctx, 200, rv.newProject({ ...view(ctx), parts: projects.isOwner(ctx.user) })), { signedIn: true })
route('POST', '/new', ctx => {
  const name = projects.cleanName(ctx.form.name), type = String(ctx.form.type || '')
  if (!Object.hasOwn(projects.TYPES, type)) throw new HttpError(422, 'Choose a type of project.')
  if (!Object.hasOwn(projects.typesFor(ctx.user), type)) throw new HttpError(404, 'not found')   // the parts and Builder: owners only
  if (!name) return page(ctx, 422, rv.newProject({ ...view(ctx), parts: projects.isOwner(ctx.user), values: { type }, error: 'Give the project a name.' }))
  const p = projects.createProject(ctx.user.id, name, type)
  storeFor(p.public_id)
  log('project created', p.public_id, type)
  redirect(ctx.res, p.path)
}, { signedIn: true })
route('GET', '/(?<to>home|projects)', ctx => redirect(ctx.res, `/${ctx.user.handle}`), { signedIn: true })

// -- owners only (everyone else: 404)
const ownerOnly = ctx => { if (!projects.isOwner(ctx.user)) throw new HttpError(404, 'not found') }
const monthLong = () => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'long', year: 'numeric' }).format(new Date())
route('GET', '/owners', ctx => { ownerOnly(ctx); page(ctx, 200, ov.people({ ...view(ctx), people: projects.usersWithUse(), month: monthLong() })) }, { signedIn: true })
route('POST', '/owners/limit', ctx => {
  ownerOnly(ctx)
  const who = auth.userById(Number(ctx.form.user))
  if (!who) throw new HttpError(404, 'not found')
  const m = Number(String(ctx.form.millions || '').replace(/,/g, '').trim())
  if (!Number.isFinite(m) || m < 0 || m > 100000) return page(ctx, 422, ov.people({ ...view(ctx), people: projects.usersWithUse(), month: monthLong(), errors: { [who.id]: 'Write a number of millions, e.g. 100.' } }))
  projects.setLimit(who.id, Math.round(m * 1e6))
  log('limit', who.id, Math.round(m * 1e6))
  done(ctx, '/owners', `${who.name} now has ${m.toLocaleString('en-US')} million tokens a month.`)
}, { signedIn: true })
route('GET', '/owners/projects', ctx => { ownerOnly(ctx); page(ctx, 200, ov.projects({ ...view(ctx), projects: projects.allProjects(), month: monthLong() })) }, { signedIn: true })
route('POST', '/owners/projects/:pid/claude', ctx => {
  ownerOnly(ctx)
  const p = projects.projectByPid(ctx.params.pid)
  if (!p) throw new HttpError(404, 'not found')
  if (!projects.setClaude(p.id, ctx.form.model, ctx.form.effort, ctx.user.id)) throw new HttpError(422, 'Choose a model and an effort from the lists.')
  log('claude model', p.public_id, ctx.form.model, ctx.form.effort)
  done(ctx, '/owners/projects', `${p.name} now runs on ${projects.MODELS[ctx.form.model]} at ${projects.EFFORT_LABELS[ctx.form.effort].toLowerCase()} effort.`)
}, { signedIn: true })
// Docs: the plan's documents, newest first, listed in docs/plan/index.json and read on each visit (a commit changes
// them). An entry dated "git" is a working file that keeps changing: its date is its last commit.
const DOCS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'docs', 'plan')
const gitDates = new Map()
function lastChange(file) {
  if (!gitDates.has(file)) {
    let d = null
    try { d = execFileSync('git', ['log', '-1', '--format=%cs', '--', file], { cwd: DOCS_DIR, encoding: 'utf8' }).trim() || null } catch {}
    gitDates.set(file, d || new Date(fs.statSync(file).mtime).toISOString().slice(0, 10))
  }
  return gitDates.get(file)
}
const docFile = f => {
  const file = path.resolve(DOCS_DIR, f.file)
  if (!file.startsWith(path.dirname(DOCS_DIR) + path.sep) || !file.endsWith('.md')) throw new HttpError(404, 'not found')   // only docs/*.md
  return file
}
function readDocs() {
  const list = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'index.json'), 'utf8'))
    .map((d, i) => ({ ...d, i, live: d.date === 'git', date: d.date === 'git' ? lastChange(docFile(d.files[0])) : d.date }))
  return list.sort((a, b) => b.date.localeCompare(a.date) || a.i - b.i)
}
// "What is this?": the help for one kind of page; ?from= is the page it was opened from (a path on this site only)
route('GET', '/help/:key', ctx => {
  const key = ctx.params.key, text = helpText(key)
  if (text === null) throw new HttpError(404, 'not found')
  const from = String(ctx.url.searchParams.get('from') || '')
  // a browser drops tabs and line breaks from an address and reads \ as /, so "/\t/example.com" would leave the site
  page(ctx, 200, views.helpPage({ ...view(ctx), key, text, from: /^\/(?![\/\\])[^\s\\]*$/.test(from) ? from : '' }))
}, { signedIn: true })
route('GET', '/owners/docs', ctx => { ownerOnly(ctx); page(ctx, 200, ov.docs({ ...view(ctx), docs: readDocs() })) }, { signedIn: true })
route('GET', '/owners/docs/:doc', ctx => {
  ownerOnly(ctx)
  const doc = readDocs().find(d => d.name === ctx.params.doc)
  if (!doc) throw new HttpError(404, 'not found')
  const parts = doc.files.map((f, i) => ({ id: `part-${i + 1}`, label: f.label || doc.title, text: fs.readFileSync(docFile(f), 'utf8') }))
  page(ctx, 200, ov.doc({ ...view(ctx), doc, parts }))
}, { signedIn: true })
route('GET', '/owners/plan(?<rest>/[^/]+)?', ctx => { ownerOnly(ctx); throw new Moved(`/owners/docs${ctx.params.rest || ''}`, 301) }, { signedIn: true })
route('GET', '/owners/approvals', ctx => { ownerOnly(ctx); page(ctx, 200, ov.approvals({ ...view(ctx), waiting: projects.jobs('waiting'), decided: projects.jobs('decided'), size: APPROVAL_TOKENS })) }, { signedIn: true })
route('POST', '/owners/approvals/:id/(?<act>approve|decline)', ctx => {
  ownerOnly(ctx)
  const id = Number(ctx.params.id)
  if (!projects.decideJob(id, ctx.params.act === 'approve', ctx.user.id)) throw new HttpError(404, 'not found')
  if (ctx.params.act === 'approve') jobs.pump()
  else { db.prepare("UPDATE jobs SET report = 'An owner declined it, so it did not run.', finished_at = ? WHERE id = ?").run(new Date().toISOString(), id); jobs.tellConversation(jobs.jobById(id)) }
  done(ctx, '/owners/approvals', ctx.params.act === 'approve' ? 'Approved.' : 'Declined.')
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

// -- Researcher. A project lives at /<owner's handle>/<slug> (docs/RESEARCHER.md, "Addresses"); these routes are
// registered after every other route, so a word the site uses itself is never read as a person (lib/names.mjs).
// Anything about a project someone is not in answers 404, the same as a project that does not exist.

const WITHOUT_AGENT = new Set(['', 'settings', 'members', 'members/remove', 'leave', 'rename', 'delete'])
// a Reviewer project has no agent: its page of steps, the library, jobs, settings, and its own steps' addresses
const REVIEWER_PATHS = /^(|settings(\/[\w-]+)?|members|members\/remove|leave|rename|delete|keys\/[\w-]+|keys\/remove|library(\/[\w./-]*)?|uploads(\/[\w-]+(\/part)?)?|uploads\/done|jobs\/\d+(\/[\w.-]+)?|paper(\/[\w-]+)?|refs|refs\.bib|fetch|cites|checks|result\.csv)$/
// the parts of a project only some types have (a type, or a list of them) (the first word after the project's address); another type's project answers
// 404 there, as for a project that does not exist
// The parts an owner opens on their own (lib/parts.mjs) have the conversation, the Library, Jobs and Outputs, and
// approve their proposals at /sources; Fideaux's can take a key.
const PARTS = Object.keys(projects.TYPES).filter(k => projects.TYPES[k].part)
const RESEARCH = ['researcher', 'builder']     // the types with Researcher's library, outputs, notebook and steps
const ONLY = { library: [...RESEARCH, 'reviewer', ...PARTS], decisions: RESEARCH, outputs: [...RESEARCH, ...PARTS], uploads: [...RESEARCH, 'reviewer', ...PARTS], upload: [...RESEARCH, ...PARTS], keys: [...RESEARCH, 'reviewer', 'fideaux'],
  plan: RESEARCH, sources: [...RESEARCH, ...PARTS], editions: 'reporter', stories: 'reporter', brief: 'reporter', searches: 'reporter', designs: ['reporter', 'designer'], schedule: 'reporter', schedules: 'reporter', formats: 'reporter',
  paper: 'reviewer', refs: 'reviewer', 'refs.bib': 'reviewer', fetch: 'reviewer', cites: 'reviewer', checks: 'reviewer', 'result.csv': 'reviewer',
  files: 'builder', runs: 'builder' }
const onlyFor = rest => ONLY[rest[0]] || (rest[0] === 'chat' && rest[2] === 'sources' ? RESEARCH : rest[0] === 'chat' && ['upload', 'uploads'].includes(rest[2]) ? [...RESEARCH, ...PARTS] : rest.join('/') === 'settings/steps' ? RESEARCH : null)
// the project for a member at /:person/:project, or 404; at a former name, a permanent redirect to the current one
const projectOf = ctx => {
  const r = projects.resolveProject(ctx.user.id, ctx.params.person, ctx.params.project)
  if (!r) throw new HttpError(404, 'not found')
  if (r.redirect) {
    const rest = ctx.url.pathname.split('/').slice(3).join('/')
    throw new Moved(`${r.redirect}${rest ? `/${rest}` : ''}${ctx.url.search}`, ctx.req.method === 'POST' ? 308 : 301)
  }
  const p = r.project
  // a type whose agent is not built yet has its page and its settings, and nothing else
  const rest = ctx.url.pathname.split('/').slice(3)
  if (!projects.TYPES[p.type].ready && !WITHOUT_AGENT.has(rest.join('/'))) throw new HttpError(404, 'not found')
  const only = onlyFor(rest)
  if (only && ![].concat(only).includes(p.type)) throw new HttpError(404, 'not found')
  if (p.type === 'reviewer' && !REVIEWER_PATHS.test(rest.join('/'))) throw new HttpError(404, 'not found')
  p.is_owner_of_project = p.owner_id === ctx.user.id
  return p
}
const ownerOfProject = ctx => { const p = projectOf(ctx); if (!p.is_owner_of_project) throw new HttpError(404, 'not found'); return p }
const conversationOf = (store, cid) => { const c = store.conversation(cid); if (!c) throw new HttpError(404, 'not found'); return c }

const liveOf = key => answers.get(key) || (busy.has(key) ? { by: busy.get(key), parts: [] } : null)
// a source page, for the reader and for the pane beside the conversation
function pageOf(store, d, n) {
  const all = store.pagesOf(d.id)
  n = Number(n) || (all[0]?.page ?? 1)
  const pg = all.find(x => x.page === n) || null
  const idx = all.findIndex(x => x.page === n)
  const total = d.kind !== 'table' ? d.pages : { prev: idx > 0 ? all[idx - 1].page : 0, next: idx >= 0 && idx < all.length - 1 ? all[idx + 1].page : 0 }
  return { page: n, total, text: pg ? pg.text : null }
}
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
const reviewState = p => reviewStateOf(storeFor(p.public_id), p)
const B = '/:person/:project'
route('GET', B, ctx => {
  const p = projectOf(ctx)
  if (!projects.TYPES[p.type].ready) return page(ctx, 200, rv.notReady({ ...view(ctx), project: p }))
  if (p.type === 'reviewer') return page(ctx, 200, reviewerv.reviewerPage({ ...view(ctx), project: p, state: reviewState(p) }))
  const last = storeFor(p.public_id).conversations()[0]
  // the rail's Overview from another page (?open=info) opens it on the last conversation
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

// A turn of the conversation. The POST starts the answer and returns at once; the answer is written in the
// background into answers (lib/research/busy.mjs), and the page asks for it about once a second at
// /chat/<cid>/live (short requests, each answered at once). A reload in the middle of an answer, or a second member
// watching, uses the same path. Without JavaScript the page says the answer is being written; a reload shows it.
const wantsJson = ctx => String(ctx.req.headers.accept || '').includes('application/json')
function sendJson(ctx, status, obj) {
  const body = Buffer.from(JSON.stringify(obj))
  ctx.res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store',
    ...(ctx.setCookies?.length ? { 'Set-Cookie': ctx.setCookies } : {}) })
  ctx.res.end(body)
}
// after a POST from the page's script: the flash for the next page, and where to go
function finish(ctx, url, message) {
  if (!wantsJson(ctx)) return message ? done(ctx, url, message) : redirect(ctx.res, url)
  if (message) auth.setFlash(ctx.session.id, message)
  sendJson(ctx, 200, { url })
}
// starts an answer in the background; returns a reason when one is already being written
function startTurn(p, user, cid, text) {
  const key = `${p.public_id}:${cid}`
  if (busy.has(key)) return `I am still answering ${busy.get(key)}. Wait for that answer, then send yours.`
  const emit = startAnswer(key, user.name)
  turn({ agent: agentFor(p.type), store: storeFor(p.public_id), project: p, user, cid, text, emit })
    .catch(e => {
      log('turn failed', p.public_id, cid, e?.stack || e)
      // deleted while it was being answered: there is nowhere to say it, and opening its store would make its folder again
      if (!projects.projectById(p.id)) return
      try { storeFor(p.public_id).addMessage(cid, { role: 'assistant', kind: 'error', shown: 'Something went wrong while Claude was answering. Try again.', api: 0 }) } catch (e2) { log('turn failed, not said', p.public_id, cid, e2?.message || e2) }
    })
    .finally(() => endAnswer(key))
  return null
}
// approving is the go-ahead: once nothing else from the same turn waits for a yes, the assistant carries on by itself
// below (Bart, Dec 21). kind: a table's own kind, whose unticked rows were left out and do not wait.
function goOn(ctx, p, s, back, text, kind = null) {
  if (!s.conversation_id) return redirect(ctx.res, back)
  const end = `${p.path}/chat/${s.conversation_id}#end`
  if (!connected()) return redirect(ctx.res, end)
  const store = storeFor(p.public_id)
  const said = store.messages(s.conversation_id).filter(m => m.kind === 'said').map(m => m.id)
  const from = Math.max(0, ...said.filter(id => id < s.message_id)), to = Math.min(Infinity, ...said.filter(id => id > s.message_id))
  if (store.proposals(s.conversation_id).some(x => x.status === 'proposed' && !x.retired_at && x.message_id > from && x.message_id < to && (!kind || x.kind !== kind))) return redirect(ctx.res, end)
  finish(ctx, end, startTurn(p, ctx.user, s.conversation_id, text))
}
// Decline under a table: every row still open in it (the field "all")
function declineTable(ctx, p, c, mine) {
  const store = storeFor(p.public_id)
  const ids = new Set(String(ctx.form.all || '').split(',').map(Number))
  const gone = store.proposals(c.id).filter(s => ids.has(s.id) && mine(s) && s.status === 'proposed' && store.decideProposal(s.id, false, ctx.user.name))
  if (gone.length) store.addNote(`${ctx.user.name} declined the proposed ${gone[0].kind === 'search' ? 'search' : 'source'}${gone.length === 1 ? '' : gone[0].kind === 'search' ? 'es:' : 's:'} ${gone.map(s => `"${s.title}" (id ${s.id})`).join(', ')}.`)
  redirect(ctx.res, `${p.path}/chat/${c.id}#end`)
}
const ensureConversation = (ctx, p) => ctx.params.cid ? conversationOf(storeFor(p.public_id), ctx.params.cid).id : storeFor(p.public_id).newConversation(ctx.user.name)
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
route('POST', `${B}/send`, sendHandler, { signedIn: true })
route('POST', `${B}/chat/:cid/send`, sendHandler, { signedIn: true })
// the answer being written in a conversation, for the page to show as it grows
route('GET', `${B}/chat/:cid/live`, ctx => {
  const p = projectOf(ctx)
  const c = conversationOf(storeFor(p.public_id), ctx.params.cid)
  const a = liveOf(`${p.public_id}:${c.id}`)
  sendJson(ctx, 200, a ? { answering: true, by: a.by, parts: a.parts } : { answering: false, last: storeFor(p.public_id).messages(c.id).at(-1)?.id || 0, ...(p.type === 'reporter' ? { working: reporterRoutes.workingOn(p, jobsView(p))?.text || '' } : {}) })
}, { signedIn: true })

// uploads: from the conversation (the assistant then reports on them) or from the library page. The page's script
// sends each file in parts (lib/research/parts.mjs) and then asks for them to be taken in; the plain form, without
// JavaScript, sends small files in one request.
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
async function takeIn(ctx, p, files, fromChat) {
  const store = storeFor(p.public_id)
  const cid = fromChat ? ensureConversation(ctx, p) : null
  const back = fromChat ? `${p.path}/chat/${cid}` : `${p.path}/library`
  if (!files.length) return finish(ctx, back, 'Choose one or more files first.')
  const r = await ingest(store, files, ctx.user.name)
  log('upload', p.public_id, files.length)
  if (fromChat && connected()) return finish(ctx, `${back}#end`, startTurn(p, ctx.user, cid, `I added ${plural(files.length, 'file')} to the library: ${files.map(f => f.filename).join(', ').slice(0, 1500)}.`))
  finish(ctx, back, r.summary)
}
const uploadHandler = (ctx, fromChat) => takeIn(ctx, projectOf(ctx), (ctx.files || []).filter(f => f.field === 'files'), fromChat)
// a new upload in parts: { name, size } -> { id }
route('POST', `${B}/uploads`, ctx => {
  const p = projectOf(ctx)
  try { sendJson(ctx, 200, parts.begin(p.public_id, ctx.user.id, ctx.form.name, ctx.form.size)) }
  catch (e) { if (e instanceof parts.PartError) return sendJson(ctx, e.status, { error: e.message }); throw e }
}, { signedIn: true })
const uploadOf = (ctx, p) => { const u = parts.find(p.public_id, ctx.user.id, ctx.params.id); if (!u) throw new HttpError(404, 'not found'); return u }
// how much of an upload has arrived (to resume)
route('GET', `${B}/uploads/:id`, ctx => { const p = projectOf(ctx); const u = uploadOf(ctx, p); sendJson(ctx, 200, { received: u.received, size: u.size }) }, { signedIn: true })
// one part: the raw bytes, at ?offset=<bytes received so far>
route('POST', `${B}/uploads/:id/part`, ctx => {
  const p = projectOf(ctx)
  const u = uploadOf(ctx, p)
  try { sendJson(ctx, 200, parts.add(p.public_id, u, ctx.url.searchParams.get('offset'), ctx.body)) }
  catch (e) { if (e instanceof parts.PartError) return sendJson(ctx, e.status, { error: e.message, ...e.extra }); throw e }
}, { signedIn: true, raw: true })
// take the finished uploads in: ids=<id>,<id>; from the conversation (cid) or the library
async function finishUploads(ctx, fromChat) {
  const p = projectOf(ctx)
  const ups = String(ctx.form.ids || '').split(',').filter(Boolean).slice(0, 200).map(id => uploadOf({ ...ctx, params: { ...ctx.params, id } }, p))
  let files
  try { files = parts.take(p.public_id, ups) }
  catch (e) { if (e instanceof parts.PartError) return sendJson(ctx, e.status, { error: e.message }); throw e }
  try { await takeIn(ctx, p, files, fromChat) }
  finally { for (const u of ups) parts.remove(p.public_id, u.id) }
}
route('POST', `${B}/uploads/done`, ctx => finishUploads(ctx, false), { signedIn: true })
route('POST', `${B}/chat/:cid/uploads/done`, ctx => finishUploads(ctx, true), { signedIn: true })
route('POST', `${B}/uploads/done-chat`, ctx => finishUploads(ctx, true), { signedIn: true })
route('POST', `${B}/upload`, ctx => uploadHandler(ctx, true), { signedIn: true, upload: true })

// ---- the Reviewer (lib/reviewer/citations.mjs): its one paper, and the paper's DOI
const reviewerOf = ctx => { const p = projectOf(ctx); if (p.type !== 'reviewer') throw new HttpError(404, 'not found'); return p }
async function paperIn(ctx, p, files) {
  const msg = await takePaper({ store: storeFor(p.public_id), files, by: ctx.user.name })
  finish(ctx, p.path, msg || 'The paper is in. Next, list its references.')
}
route('POST', `${B}/paper`, ctx => { const p = reviewerOf(ctx); return paperIn(ctx, p, (ctx.files || []).filter(f => f.field === 'files')) }, { signedIn: true, upload: true })
route('POST', `${B}/paper/done`, async ctx => {
  const p = reviewerOf(ctx)
  const ups = String(ctx.form.ids || '').split(',').filter(Boolean).slice(0, 5).map(id => uploadOf({ ...ctx, params: { ...ctx.params, id } }, p))
  let files
  try { files = parts.take(p.public_id, ups) }
  catch (e) { if (e instanceof parts.PartError) return sendJson(ctx, e.status, { error: e.message }); throw e }
  try { await paperIn(ctx, p, files) }
  finally { for (const u of ups) parts.remove(p.public_id, u.id) }
}, { signedIn: true })
route('POST', `${B}/paper/doi`, ctx => { const p = reviewerOf(ctx); finish(ctx, p.path, setPaperDoi(storeFor(p.public_id), ctx.form.doi, ctx.user.name)) }, { signedIn: true })
route('POST', `${B}/refs`, ctx => {
  const p = reviewerOf(ctx)
  const j = startRefs({ store: storeFor(p.public_id), project: p, user: ctx.user })
  finish(ctx, p.path, j.refused || 'Listing the references. This takes a minute or two.')
}, { signedIn: true })
route('POST', `${B}/fetch`, ctx => {
  const p = reviewerOf(ctx)
  const r = startFetch({ store: storeFor(p.public_id), project: p, user: ctx.user })
  finish(ctx, p.path, r.refused || 'Fetching the cited papers. Each site is asked slowly, so this can take a while.')
}, { signedIn: true })
route('POST', `${B}/cites`, ctx => {
  const p = reviewerOf(ctx)
  const j = startCites({ store: storeFor(p.public_id), project: p, user: ctx.user, after: ctx.form.after === '1' })
  finish(ctx, p.path, j.refused || 'Finding the citing sentences.')
}, { signedIn: true })
route('POST', `${B}/checks`, ctx => {
  const p = reviewerOf(ctx)
  const j = startChecks({ store: storeFor(p.public_id), project: p, user: ctx.user })
  finish(ctx, p.path, j.refused || 'Checking each citation against the cited paper.')
}, { signedIn: true })
route('GET', `${B}/result.csv`, ctx => {
  const p = reviewerOf(ctx)
  const body = Buffer.from('\ufeff' + reviewCsv(reviewResult(storeFor(p.public_id))))
  ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${p.slug}-citations.csv"` })
  ctx.res.end(body)
}, { signedIn: true })
route('GET', `${B}/refs.bib`, ctx => {
  const p = reviewerOf(ctx)
  const store = storeFor(p.public_id)
  if (!store.reviewRefs().length) throw new HttpError(404, 'not found')
  const body = Buffer.from(refsBib(store))
  ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': BIB_TYPE, 'Content-Length': body.length, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${bibFilename(`${p.slug} references`)}"` })
  ctx.res.end(body)
}, { signedIn: true })
route('POST', `${B}/chat/:cid/upload`, ctx => uploadHandler(ctx, true), { signedIn: true, upload: true })
route('POST', `${B}/library/upload`, ctx => uploadHandler(ctx, false), { signedIn: true, upload: true })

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
  if (ctx.form.act === 'decline') return declineTable(ctx, p, c, s => s.kind !== 'key' && !s.spec)
  const ids = new Set(Object.keys(ctx.form).map(k => /^s(\d+)$/.exec(k)?.[1]).filter(Boolean).map(Number))
  const all = store.proposals(c.id).filter(s => s.kind !== 'key' && !s.spec && s.status === 'proposed')
  const done_ = all.filter(s => ids.has(s.id) && store.decideProposal(s.id, true, ctx.user.name))
  if (!done_.length) return done(ctx, back, 'Tick the sources you want first.')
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

// the library and the reader
route('GET', `${B}/library`, ctx => {
  const p = projectOf(ctx)
  const store = storeFor(p.public_id)
  const q = String(ctx.url.searchParams.get('q') || '').slice(0, 200)
  page(ctx, 200, rv.library({ ...view(ctx), project: p, docs: store.documents(), uploads: store.uploads(), q, results: q ? store.search(q, 50) : null, counts: store.counts(),
    jobNos: new Map(jobs.jobsOf(p.id, 1000).map(j => [j.id, `${j.kind === 'papers' ? 'paper search' : j.kind === 'fetchlist' ? 'fetching from a list' : j.kind === 'code' ? 'coding' : 'collection'} ${j.n}`])) }))
}, { signedIn: true })
route('GET', `${B}/library/:doc`, ctx => {
  const p = projectOf(ctx)
  const store = storeFor(p.public_id)
  const d = store.document(ctx.params.doc)
  if (!d) throw new HttpError(404, 'not found')
  const studies = store.db.prepare('SELECT sp.sheet_doc_id, sp.row, d.title AS sheet_title FROM study_papers sp JOIN documents d ON d.id = sp.sheet_doc_id WHERE sp.doc_id = ? ORDER BY sp.sheet_doc_id, sp.row').all(d.id)
  page(ctx, 200, rv.reader({ ...view(ctx), project: p, doc: d, ...pageOf(store, d, ctx.url.searchParams.get('page')), quote: String(ctx.url.searchParams.get('q') || '').slice(0, 600), studies }))
}, { signedIn: true })
route('GET', `${B}/library/:doc/file`, ctx => {
  const p = projectOf(ctx)
  const store = storeFor(p.public_id)
  const d = store.document(ctx.params.doc)
  const f = d?.file_id && store.file(d.file_id)
  if (!f) throw new HttpError(404, 'not found')
  ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Length': f.data.length, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${f.filename.replace(/[^\w.\- ]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.filename)}` })
  ctx.res.end(Buffer.from(f.data))
}, { signedIn: true })

// jobs: collections and reading jobs, with where each stands
const withLine = j => ['queued', 'running'].includes(j.status) ? { ...j, line: jobs.placeInLine(j) } : j
const jobsView = p => jobs.jobsOf(p.id, 10).map(withLine)
const jobOf = (ctx, p) => { const j = jobs.jobOf(p.id, ctx.params.n); if (!j) throw new HttpError(404, 'not found'); return j }
route('GET', `${B}/jobs/:n`, ctx => {
  const p = projectOf(ctx)
  const j = jobOf(ctx, p)
  const store = storeFor(p.public_id)
  page(ctx, 200, rv.job({ ...view(ctx), project: p, job: withLine(j), items: j.kind === 'papers' ? [] : store.items(j.id),
    results: j.kind === 'read' ? rv.readingResults(p.path, j, store.readings(j.id))
      : j.kind === 'papers' ? rv.paperResults(p.path, j, store.paperFinds(j.id))
      : j.kind === 'stories' ? repv.storyResults(fideaux.storyCounts(store, j), JSON.parse(j.spec))
      : j.kind === 'fetchlist' ? rv.fetchResults(p.path, j, store.fetchFinds(j.id), fideaux.FETCH_OUTCOME)
      : j.kind === 'code' ? rv.codingResults(p.path, j, coding.setOf(store, JSON.parse(j.spec).set), store.codingAnswers(JSON.parse(j.spec).set), coding.comparisonsOf(store, JSON.parse(j.spec).set)) : null }))
}, { signedIn: true })
route('GET', `${B}/jobs/:n/results.csv`, ctx => {
  const p = projectOf(ctx)
  const j = jobOf(ctx, p)
  if (!['read', 'papers', 'code', 'fetchlist'].includes(j.kind)) throw new HttpError(404, 'not found')
  const store = storeFor(p.public_id)
  const set = j.kind === 'code' ? coding.setOf(store, JSON.parse(j.spec).set) : null
  if (j.kind === 'code' && !set) throw new HttpError(404, 'not found')
  const body = Buffer.from('\ufeff' + (j.kind === 'read' ? rv.readingCsv(store.readings(j.id)) : j.kind === 'code' ? coding.codingCsv(store, set) : j.kind === 'fetchlist' ? fideaux.fetchCsv(store.fetchFinds(j.id)) : fideaux.papersCsv(store.paperFinds(j.id))))
  ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${p.slug}-${{ read: 'reading', code: 'coding', fetchlist: 'addresses' }[j.kind] || 'papers'}-${j.n}.csv"` })
  ctx.res.end(body)
}, { signedIn: true })
// a paper search's rows as a bibliography file (lib/bib.mjs through lib/fideaux.mjs)
route('GET', `${B}/jobs/:n/references.bib`, ctx => {
  const p = projectOf(ctx)
  const j = jobOf(ctx, p)
  if (j.kind !== 'papers') throw new HttpError(404, 'not found')
  const body = Buffer.from(fideaux.bibliography(storeFor(p.public_id), j))
  ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': fideaux.BIB_TYPE, 'Content-Length': body.length, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${p.slug}-papers-${j.n}.bib"` })
  ctx.res.end(body)
}, { signedIn: true })
route('POST', `${B}/jobs/:n/cancel`, ctx => {
  const p = projectOf(ctx)
  const j = jobOf(ctx, p)
  if (!jobs.cancelJob(j)) return done(ctx, `${p.path}/jobs/${j.n}`, 'This job has already ended.')
  storeFor(p.public_id).addNote(`${ctx.user.name} stopped ${rv.jobName(j).replace(/^\w/, c => c.toLowerCase())}.`)
  done(ctx, `${p.path}/jobs/${j.n}`, j.status === 'running' ? 'The job stops after the item it is on.' : 'The job is stopped.')
}, { signedIn: true })

// Reporter's own pages and buttons (lib/reporter/routes.mjs)
reporterRoutes.register({ route, B, projectOf, page, view: c => view(c), done, redirect, conversationOf, startTurn, connected: () => connected(), finish, goOn, declineTable })

// the decision log: read only. There is no route that changes or removes an entry (the table refuses it as well).
route('GET', `${B}/decisions`, ctx => { const p = projectOf(ctx); page(ctx, 200, rv.decisions({ ...view(ctx), project: p, decisions: storeFor(p.public_id).decisions() })) }, { signedIn: true })

// outputs: tables, charts, documents and pages the agent made (lib/research/outputs.mjs)
route('GET', `${B}/outputs`, ctx => { const p = projectOf(ctx); page(ctx, 200, outv.list({ ...view(ctx), project: p, outputs: storeFor(p.public_id).outputs() })) }, { signedIn: true })
// -- Builder: the project's computer (lib/builder/). Its files are shown as escaped text or sent as attachments, never
// as a page of this site; its own databases are never opened here.
route('GET', `${B}/runs`, ctx => {
  const p = projectOf(ctx)
  page(ctx, 200, builderv.runs({ ...view(ctx), project: p, runs: boxRuns.runs(storeFor(p.public_id)) }))
}, { signedIn: true })
// the computer is woken only when the project has used it; a project that never ran anything shows an empty folder
const boxUsed = store => boxRuns.runCount(store) > 0 || boxRuns.knownPaths(store).length > 0
const boxProblem = e => { if (e instanceof box.BoxError) return e.message; log('box', e?.stack || e); return "The project's computer could not be reached. Try again in a minute." }
route('GET', `${B}/files`, async ctx => {
  const p = projectOf(ctx), store = storeFor(p.public_id)
  let files = [], problem = ''
  if (boxUsed(store)) try { files = await box.list(p.public_id) } catch (e) { problem = boxProblem(e) }
  page(ctx, 200, builderv.files({ ...view(ctx), project: p, files, made: boxRuns.madeMap(store), problem }))
}, { signedIn: true })
const FILE_SHOWN = 1024 ** 2           // the most of a file shown as text on its page
const boxPathOf = ctx => { try { const rel = box.relPath(ctx.url.searchParams.get('path') || ''); if (rel) return rel } catch {} throw new HttpError(404, 'not found') }
route('GET', `${B}/files/view`, async ctx => {
  const p = projectOf(ctx), store = storeFor(p.public_id), rel = boxPathOf(ctx)
  if (!boxUsed(store)) throw new HttpError(404, 'not found')
  let f
  try { f = await box.read(p.public_id, rel, FILE_SHOWN) } catch (e) {
    if (e instanceof box.BoxError && /^There is no file/.test(e.message)) throw new HttpError(404, 'not found')
    return page(ctx, 200, builderv.file({ ...view(ctx), project: p, path: rel, size: 0, text: '', made: boxRuns.madeMap(store).get(rel), problem: boxProblem(e) }))
  }
  const binary = f.data.subarray(0, 8000).includes(0)
  page(ctx, 200, builderv.file({ ...view(ctx), project: p, path: f.path, size: f.size, text: binary ? null : f.data.toString('utf8'), made: boxRuns.madeMap(store).get(f.path) }))
}, { signedIn: true })
route('GET', `${B}/files/download`, async ctx => {
  const p = projectOf(ctx), store = storeFor(p.public_id), rel = boxPathOf(ctx)
  if (!boxUsed(store)) throw new HttpError(404, 'not found')
  let f
  try { f = await box.read(p.public_id, rel) } catch (e) {
    if (e instanceof box.BoxError && /^There is no file/.test(e.message)) throw new HttpError(404, 'not found')
    throw new HttpError(503, boxProblem(e))
  }
  if (f.data.length < f.size) throw new HttpError(413, `This file is larger than ${box.LIMITS.readBytes / 1024 ** 2} MB, the most the site sends at once.`)
  const name = path.posix.basename(f.path)
  ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Length': f.data.length, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${name.replace(/[^\w.\- ]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}` })
  ctx.res.end(f.data)
}, { signedIn: true })
const outputOf = (ctx, p, store) => { const o = /^\d+$/.test(ctx.params.n) ? store.output(ctx.params.n) : null; if (!o) throw new HttpError(404, 'not found'); return o }
route('GET', `${B}/outputs/:n`, ctx => {
  const p = projectOf(ctx)
  const store = storeFor(p.public_id)
  const o = outputOf(ctx, p, store)
  const conv = o.conversation_id ? store.conversation(o.conversation_id) : null
  const uses = o.kind === 'document' || o.kind === 'page' ? [...new Set([...o.spec.markdown.matchAll(/^\s*\{\{\s*(?:table|chart)\s+(\d+)\s*\}\}\s*$/gm)].map(m => Number(m[1])))].map(id => store.output(id)).filter(Boolean) : []
  const dir = ctx.url.searchParams.get('dir') === 'desc' ? 'desc' : 'asc'
  page(ctx, 200, outv.output({ ...view(ctx), project: p, o, store, conv, uses, sort: ctx.url.searchParams.get('sort'), dir }))
}, { signedIn: true })
function download(ctx, type, name, body) {
  const buf = Buffer.from(body)
  ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${name}"` })
  ctx.res.end(buf)
}
const fileName = (p, o, ext) => `${p.slug}-${o.kind}-${o.id}-${o.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'output'}.${ext}`
route('GET', `${B}/outputs/:n/data.csv`, ctx => {
  const p = projectOf(ctx)
  const o = outputOf(ctx, p, storeFor(p.public_id))
  if (!o.result || (o.kind !== 'table' && o.kind !== 'chart')) throw new HttpError(404, 'not found')
  download(ctx, 'text/csv; charset=utf-8', fileName(p, o, 'csv'), '\ufeff' + outputCsv(o.result.columns, o.result.rows))
}, { signedIn: true })
// a table or a spreadsheet as an Excel file (lib/research/xlsx.mjs); a spreadsheet is named after its title
route('GET', `${B}/outputs/:n/data.xlsx`, ctx => {
  const p = projectOf(ctx)
  const o = outputOf(ctx, p, storeFor(p.public_id))
  if (!o.result || (o.kind !== 'table' && o.kind !== 'workbook')) throw new HttpError(404, 'not found')
  const buf = xlsxOf(o)
  const name = o.kind === 'workbook' ? `${o.title.replace(/[\u0000-\u001f/\\:*?"<>|]+/g, ' ').trim().slice(0, 120) || 'spreadsheet'}.xlsx` : fileName(p, o, 'xlsx')
  ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': XLSX_TYPE, 'Content-Length': buf.length, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${name.replace(/[^\w.\- ,()']+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}` })
  ctx.res.end(buf)
}, { signedIn: true })
route('GET', `${B}/outputs/:n/chart.svg`, ctx => {
  const p = projectOf(ctx)
  const o = outputOf(ctx, p, storeFor(p.public_id))
  if (o.kind !== 'chart' || !o.result) throw new HttpError(404, 'not found')
  let svg
  try { svg = drawChart({ ...o.spec, title: o.title }, chartShape(o.spec, o.result.columns, o.result.rows)) } catch { throw new HttpError(404, 'not found') }
  download(ctx, 'image/svg+xml; charset=utf-8', fileName(p, o, 'svg'), `<?xml version="1.0" encoding="UTF-8"?>\n${svg}`)
}, { signedIn: true })
route('GET', `${B}/outputs/:n/document.md`, ctx => {
  const p = projectOf(ctx)
  const o = outputOf(ctx, p, storeFor(p.public_id))
  if (o.kind !== 'document' && o.kind !== 'page') throw new HttpError(404, 'not found')
  download(ctx, 'text/markdown; charset=utf-8', fileName(p, o, 'md'), `# ${o.title}\n\n${o.spec.markdown}\n`)
}, { signedIn: true })
route('POST', `${B}/outputs/:n/rerun`, async ctx => {
  const p = projectOf(ctx)
  const store = storeFor(p.public_id)
  const o = outputOf(ctx, p, store)
  if (o.kind !== 'table' && o.kind !== 'chart' && o.kind !== 'workbook') throw new HttpError(404, 'not found')
  // a spreadsheet from a recipe is made from the recipe again: its queries follow the library as it is now
  let spec = o.spec, r
  if (o.kind === 'workbook' && o.spec.recipe) { try { spec = await recipeSpec(store, o.spec.recipe) } catch (e) { r = { error: e.message } } }
  r ??= await evaluateOutput(store, o.kind, spec)
  if (r.error && !r.result) store.setOutputResult(o.id, o.result, r.error)          // keep the rows from the run before
  else if (JSON.stringify(spec) !== JSON.stringify(o.spec)) store.reviseOutput(o.id, { title: o.title, spec, result: r.result, error: r.error || null }, ctx.user.name)
  else store.setOutputResult(o.id, r.result, r.error || null)
  log('output rerun', p.public_id, o.id, r.error ? 'failed' : 'ok')
  done(ctx, `${p.path}/outputs/${o.id}`, r.error ? 'The query ran, but did not work. The reason is shown below.' : 'Ran it again on the library as it is now.')
}, { signedIn: true })

// settings
function settingsPage(ctx, p, status = 200, extra = {}) {
  const fresh = { ...projects.projectById(p.id), role: p.role, is_owner_of_project: p.is_owner_of_project }
  const setBy = fresh.claude_set_by ? auth.userById(fresh.claude_set_by)?.name : null
  page(ctx, status, rv.settings({ ...view(ctx), project: fresh, members: projects.membersOf(p.id), candidates: p.is_owner_of_project ? projects.candidatesFor(fresh) : [],
    canEdit: p.is_owner_of_project, canSetClaude: projects.isOwner(ctx.user), setBy, used: projects.projectUsedThisMonth(p.id), keys: keys.keysOf(p.id),
    network: fresh.type === 'builder' ? { ...network.networkOf(fresh), address: `${ORIGIN}${SITE_PREFIX}${fresh.public_id}/` } : null, canSetNetwork: projects.isOwner(ctx.user), ...extra }))
}
route('GET', `${B}/settings`, ctx => settingsPage(ctx, projectOf(ctx)), { signedIn: true })
route('POST', `${B}/settings/steps`, ctx => {
  const p = ownerOfProject(ctx)
  if (!projects.setSteps(p.id, ctx.form)) return done(ctx, `${p.path}/settings`, 'Choose a model for every step.')
  done(ctx, `${p.path}/settings`, 'Saved.')
}, { signedIn: true })
route('POST', `${B}/settings/claude`, ctx => {
  const p = projectOf(ctx)
  if (!projects.isOwner(ctx.user)) throw new HttpError(404, 'not found')
  if (!projects.setClaude(p.id, ctx.form.model, ctx.form.effort, ctx.user.id)) throw new HttpError(422, 'Choose a model and an effort from the lists.')
  log('claude model', p.public_id, ctx.form.model, ctx.form.effort)
  done(ctx, `${p.path}/settings`, 'Saved.')
}, { signedIn: true })
route('POST', `${B}/members`, ctx => {
  const p = ownerOfProject(ctx)
  const id = Number(ctx.form.user)
  if (!projects.addMember(projects.projectById(p.id), id)) throw new HttpError(404, 'not found')
  done(ctx, `${p.path}/settings`, `${auth.userById(id).name} is now in the project.`)
}, { signedIn: true })
// a member's role below the owner: member or editor (Bart, Dec 18: "Add an editor role"), by the project's owner
route('POST', `${B}/members/role`, ctx => {
  const p = ownerOfProject(ctx)
  const who = projects.membersOf(p.id).find(m => m.id === Number(ctx.form.user))
  if (!who || !projects.setRole(p, who.id, ctx.form.role)) throw new HttpError(404, 'not found')
  done(ctx, `${p.path}/settings`, ctx.form.role === 'editor' ? `${who.name} is now an editor.` : `${who.name} is now a member.`)
}, { signedIn: true })
// Builder's network switch (lib/builder/network.mjs): an owner of the site only, never a project member or the agent
route('POST', `${B}/settings/network`, async ctx => {
  const p = projectOf(ctx)
  if (p.type !== 'builder' || !projects.isOwner(ctx.user)) throw new HttpError(404, 'not found')
  const on = ctx.form.on === '1'
  await network.setNetwork(projects.projectById(p.id), on, ctx.user.id)
  log('network', p.public_id, on ? 'on' : 'off')
  done(ctx, `${p.path}/settings`, on ? "The project's computer can reach the internet, and its site is open." : "The project's computer is sealed again.")
}, { signedIn: true })
route('POST', `${B}/members/remove`, ctx => {
  const p = ownerOfProject(ctx)
  const who = projects.membersOf(p.id).find(m => m.id === Number(ctx.form.user))
  if (!who || !projects.removeMember(p, who.id)) throw new HttpError(404, 'not found')
  done(ctx, `${p.path}/settings`, `${who.name} is no longer in the project.`)
}, { signedIn: true })
route('POST', `${B}/leave`, ctx => {
  const p = projectOf(ctx)
  if (p.is_owner_of_project) return done(ctx, `${p.path}/settings`, 'You own this project. Delete it instead.')
  projects.removeMember(p, ctx.user.id)
  done(ctx, `/${ctx.user.handle}`, `You left ${p.name}.`)
}, { signedIn: true })
route('POST', `${B}/rename`, ctx => {
  const p = ownerOfProject(ctx)
  const name = projects.cleanName(ctx.form.name)
  const slug = String(ctx.form.slug ?? p.slug).trim().toLowerCase()
  const errors = {}
  if (!name) errors.name = 'Give the project a name.'
  const se = projects.slugProblem(p, slug)
  if (se) errors.slug = se
  if (Object.keys(errors).length) return settingsPage(ctx, p, 422, { errors, values: { name: ctx.form.name, slug } })
  projects.renameProject(p.id, name)
  projects.setSlug(p, slug)
  done(ctx, `/${p.owner_handle}/${slug}/settings`, 'Saved.')
}, { signedIn: true })
route('POST', `${B}/delete`, ctx => {
  const p = ownerOfProject(ctx)
  if (String(ctx.form.confirm || '').trim() !== p.name) return settingsPage(ctx, p, 422, { errors: { delete: `Type ${p.name} exactly to confirm.` } })
  closeStore(p.public_id)
  projects.deleteProject(p)
  log('project deleted', p.public_id)
  done(ctx, `/${ctx.user.handle}`, `${p.name} is deleted.`)
}, { signedIn: true })
route('GET', `${B}/settings/download`, ctx => {
  const p = ownerOfProject(ctx)
  const file = storeFor(p.public_id).snapshot()
  const size = fs.statSync(file).size
  const name = `${p.slug}-${new Date().toISOString().slice(0, 10)}.db`
  ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/vnd.sqlite3', 'Content-Length': size, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${name}"` })
  const rs = fs.createReadStream(file)
  rs.pipe(ctx.res)
  const clean = () => fs.rm(file, { force: true }, () => {})
  rs.on('close', clean); ctx.res.on('close', clean)
  log('download', p.public_id, size)
}, { signedIn: true })

// a person's page: their projects as far as you are in them
function personPage(ctx, owner) {
  const self = owner.id === ctx.user.id
  page(ctx, 200, rv.person({ ...view(ctx), owner, projects: self ? projects.projectsOf(owner.id) : projects.visibleProjectsOf(owner.id, ctx.user.id) }))
}
route('GET', '/:person', ctx => {
  const h = ctx.params.person
  if (h === ctx.user.handle) return personPage(ctx, ctx.user)
  const owner = auth.userByHandle(h)
  const visible = o => o && (o.id === ctx.user.id || projects.visibleProjectsOf(o.id, ctx.user.id).length > 0)
  if (owner) { if (!visible(owner)) throw new HttpError(404, 'not found'); return personPage(ctx, owner) }
  const moved = auth.userByFormerHandle(h)
  if (!visible(moved)) throw new HttpError(404, 'not found')
  throw new Moved(`/${moved.handle}`, 301)
}, { signedIn: true })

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

    if (method === 'POST') {
      // every state change: from our own origin, with the form's token
      if (!sameOrigin(req)) { log('refused: origin', req.headers.origin || req.headers.referer || '(none)', url.pathname); return page(ctx, 403, views.refused()) }
      if (r.upload) { const m = await readMultipart(req, FORM_UPLOAD_KB * 1024); ctx.form = m.fields; ctx.files = m.files }
      else if (r.raw) { ctx.body = await readRaw(req, parts.PART_MAX); ctx.form = { csrf: String(req.headers['x-csrf-token'] || '') } }
      else ctx.form = await readForm(req)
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
setInterval(() => { const n = parts.sweep(); if (n) log('uploads swept', n) }, 3600e3).unref()
parts.sweep()
jobs.registerRunner('read', runReading)
jobs.registerRunner('make', runMaking)
schedule.register()
server.listen(PORT, () => { log(`The Workshop on http://localhost:${PORT} (public address ${ORIGIN})`); jobs.startJobs(); box.startSleeper(); schedule.start(); network.start() })
