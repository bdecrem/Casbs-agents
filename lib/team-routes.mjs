// Teams, their members and invitations, and joining one through its link.
import { ORIGIN, INVITE_DAYS } from './config.mjs'
import * as auth from './auth.mjs'
import * as teams from './teams.mjs'
import * as views from './views.mjs'
import { HttpError, redirect } from './http.mjs'
import { page, view, done } from './pages.mjs'

const teamOf = (ctx, ownerOnly = false) => {
  const t = teams.teamFor(ctx.user.id, ctx.params.id)
  if (!t || (ownerOnly && t.role !== 'owner')) throw new HttpError(404, 'not found')
  return t
}
const teamPage = (ctx, status, t, extra = {}) => page(ctx, status, views.team({ ...view(ctx), team: t, members: teams.membersOf(t.id),
  invitations: t.role === 'owner' ? teams.openInvitations(t.id) : [], ...extra }))

export function register({ route }) {
  // -- teams
  route('GET', '/teams', ctx => page(ctx, 200, views.teams({ ...view(ctx), teams: teams.teamsOf(ctx.user.id) })), { signedIn: true })
  route('POST', '/teams', ctx => {
    const name = teams.cleanTeamName(ctx.form.name)
    if (!name) return page(ctx, 422, views.teams({ ...view(ctx), teams: teams.teamsOf(ctx.user.id), error: 'Give the team a name.' }))
    const pid = teams.createTeam(ctx.user.id, name)
    done(ctx, `/teams/${pid}`, 'Team created.')
  }, { signedIn: true })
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
}
