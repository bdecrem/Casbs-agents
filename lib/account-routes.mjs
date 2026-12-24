// The landing page, the look, signing up, in and out, joining a project, password resets, and the Account page.
import { ORIGIN } from './config.mjs'
import { db } from './db.mjs'
import * as auth from './auth.mjs'
import * as invitations from './invitations.mjs'
import * as views from './views.mjs'
import * as projects from './projects.mjs'
import { closeStore } from './research/store.mjs'
import { HttpError, redirect, sessionCookie, clearSessionCookie, lookCookie } from './http.mjs'
import { isLook, LOOK_COOKIE } from './look.mjs'
import { log, STATUS_OK, wantsJson, sendJson, page, view, done } from './pages.mjs'

// a local path to return to after signing in, or ''
const safeNext = n => (typeof n === 'string' && /^\/(?!\/)[\w\-./]*$/.test(n) && n.length < 200 ? n : '')

// -- account
const accountPage = (ctx, status, extra = {}) => page(ctx, status, views.account({ ...view(ctx), sessions: auth.sessionsOf(ctx.user.id),
  currentSessionId: ctx.session.id, blockers: projects.ownedProjectsWithOthers(ctx.user.id),
  claude: { used: projects.usedThisMonth(ctx.user.id), limit: ctx.user.claude_limit, month: monthName() }, ...extra }))
const monthName = () => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'long' }).format(new Date())
function startSession(ctx, user) {
  const s = auth.createSession(user.id, { userAgent: ctx.req.headers['user-agent'], ip: ctx.ip })
  return { id: s.id, headers: { 'Set-Cookie': sessionCookie(s.token) } }
}

export function register({ route }) {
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
    const invitation = token ? invitations.invitationFor(token) : null
    if (token && !invitation) return page(ctx, 404, views.invitationGone(ctx))
    page(ctx, 200, views.signup({ csrf: ctx.csrf, invitation: invitation && { ...invitation, token } }))
  })
  route('POST', '/signup', async ctx => {
    if (ctx.user) return redirect(ctx.res, `/${ctx.user.handle}`)
    const f = ctx.form
    const invitation = f.invite ? invitations.invitationFor(f.invite) : null
    if (f.invite && !invitation) return page(ctx, 404, views.invitationGone(ctx))
    const p = auth.profileInput(f)
    const email = auth.normEmail(f.email)
    const errors = { ...p.errors }
    const emailError = auth.checkEmail(email)
    if (emailError) errors.email = emailError
    else if (invitation && email !== invitation.email) errors.email = `This invitation is for ${invitation.email}. Use that address.`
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
      if (invitations.accept(invitation, user)) { auth.setFlash(s.id, `You joined ${invitation.project_name}.`); return redirect(ctx.res, invitations.placeOf(invitation.project_id, user), s.headers) }
    }
    redirect(ctx.res, `/${user.handle}`, s.headers)
  })

  // -- joining a project through the link in an invitation's email
  route('GET', '/join/:token', ctx => {
    const inv = invitations.invitationFor(ctx.params.token)
    if (!inv) return page(ctx, 404, views.invitationGone(ctx))
    if (ctx.user && invitations.alreadyIn(inv, ctx.user)) return redirect(ctx.res, invitations.placeOf(inv.project_id, ctx.user))
    page(ctx, 200, views.join({ user: ctx.user, csrf: ctx.csrf, invitation: { ...inv, token: ctx.params.token }, wrongAddress: !!ctx.user && !invitations.fits(inv, ctx.user) }))
  })
  route('POST', '/join/:token', ctx => {
    const inv = invitations.invitationFor(ctx.params.token)
    if (!inv) return page(ctx, 404, views.invitationGone(ctx))
    if (!invitations.accept(inv, ctx.user)) return page(ctx, 403, views.join({ user: ctx.user, csrf: ctx.csrf, invitation: { ...inv, token: ctx.params.token }, wrongAddress: true }))
    done(ctx, invitations.placeOf(inv.project_id, ctx.user), `You joined ${inv.project_name}.`)
  }, { signedIn: true })
  // Teams are gone (Dec 23, 2026); the apps people have still open this address from their menu
  route('GET', '/teams', ctx => redirect(ctx.res, `/${ctx.user.handle}`), { signedIn: true })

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
    if (projects.ownedProjectsWithOthers(ctx.user.id).length) return accountPage(ctx, 409)
    const okPassword = auth.checkCurrentPassword(ctx.user, ctx.form.password)
    const okWords = String(ctx.form.confirm || '').trim().toLowerCase() === 'delete my account'
    if (!okPassword || !okWords) return accountPage(ctx, 422, { errors: { delete: !okPassword ? 'That is not your current password.' : 'Type delete my account to confirm.' } })
    for (const p of db.prepare('SELECT public_id FROM projects WHERE owner_id = ?').all(ctx.user.id)) closeStore(p.public_id)
    projects.deleteOwnedProjects(ctx.user.id)
    auth.deleteUser(ctx.user.id)
    log('account deleted', ctx.user.id)
    page(ctx, 200, views.message({ title: 'Your account is deleted', text: 'Your account and the projects where you were the only member are gone.', link: { href: '/', label: 'Go to the start page' } }),
      { 'Set-Cookie': clearSessionCookie() })
  }, { signedIn: true })
}
