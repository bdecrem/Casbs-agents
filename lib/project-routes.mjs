// A project as a thing people have: starting one, its settings, members, name and end, and a person's page.
import fs from 'node:fs'
import { ORIGIN } from './config.mjs'
import * as auth from './auth.mjs'
import * as projects from './projects.mjs'
import * as invitations from './invitations.mjs'
import { copyFor } from './reporter/schedule.mjs'
import * as rv from './views/researcher.mjs'
import * as network from './builder/network.mjs'
import { pageOf, takeDown } from './builder/publish.mjs'
import { storeFor, closeStore } from './research/store.mjs'
import * as keys from './keys.mjs'
import { HttpError, redirect, SECURITY_HEADERS } from './http.mjs'
import { Moved, log, page, view, done } from './pages.mjs'
import { ownerOnly, projectOf, ownerOfProject, B } from './access.mjs'

// -- the old addresses (before Dec 14): /p/<id>/... and /owner/... move permanently to the new ones, for the people
// who may see them; for anyone else they answer 404 like everything else they may not see
const OLD = [[/^$/, ''], [/^\/c\/(\d+)$/, '/chat/$1'], [/^\/library$/, '/library'], [/^\/docs\/(\d+)$/, '/library/$1'],
  [/^\/docs\/(\d+)\/file$/, '/library/$1/file'], [/^\/settings$/, '/settings'], [/^\/download$/, '/settings/download']]

// settings
function settingsPage(ctx, p, status = 200, extra = {}) {
  const fresh = { ...projects.projectById(p.id), role: p.role, is_owner_of_project: p.is_owner_of_project }
  const setBy = fresh.claude_set_by ? auth.userById(fresh.claude_set_by)?.name : null
  page(ctx, status, rv.settings({ ...view(ctx), project: fresh, members: projects.membersOf(p.id), pending: p.is_owner_of_project ? invitations.pending(p.id) : [],
    heirs: p.is_owner_of_project ? projects.heirsOf(fresh) : [], copy: p.type === 'reporter' ? copyFor(p.id, ctx.user.id) : null,
    canEdit: p.is_owner_of_project, canSetClaude: projects.isOwner(ctx.user), setBy, used: projects.projectUsedThisMonth(p.id), keys: keys.keysOf(p.id),
    network: fresh.type === 'builder' ? { ...network.networkOf(fresh), address: `${ORIGIN}${projects.websiteOf(fresh)?.path || ''}/` } : null, canSetNetwork: projects.isOwner(ctx.user),
    webPage: fresh.type === 'builder' ? pageOf(fresh) : null, samples: fresh.type === 'reviewer' ? storeFor(fresh.public_id).reviewSamples() : null, ...extra }))
}

// a person's page: their projects as far as you are in them
function personPage(ctx, owner) {
  const self = owner.id === ctx.user.id
  page(ctx, 200, rv.person({ ...view(ctx), owner, projects: self ? projects.projectsOf(owner.id) : projects.visibleProjectsOf(owner.id, ctx.user.id) }))
}

export function registerNew({ route }) {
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
    if (!Object.hasOwn(projects.typesFor(ctx.user), type)) throw new HttpError(404, 'not found')   // the parts: owners only
    if (!name) return page(ctx, 422, rv.newProject({ ...view(ctx), parts: projects.isOwner(ctx.user), values: { type }, error: 'Give the project a name.' }))
    const p = projects.createProject(ctx.user.id, name, type)
    storeFor(p.public_id)
    log('project created', p.public_id, type)
    redirect(ctx.res, p.path)
  }, { signedIn: true })
  route('GET', '/(?<to>home|projects)', ctx => redirect(ctx.res, `/${ctx.user.handle}`), { signedIn: true })
}

export function register({ route }) {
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
  // adding someone: an email with a link; pending until they accept (lib/invitations.mjs)
  route('POST', `${B}/members/invite`, async ctx => {
    const p = ownerOfProject(ctx)
    let to
    try { to = await invitations.invite(p, ctx.user, ctx.form.email, String(ctx.form.role || '')) }
    catch (e) {
      if (!(e instanceof invitations.InviteError)) throw e
      return settingsPage(ctx, p, 422, { errors: { email: e.message }, values: { email: ctx.form.email, role: ctx.form.role } })
    }
    log('invitation', p.public_id)
    done(ctx, `${p.path}/settings`, `An invitation is on its way to ${to}.`)
  }, { signedIn: true })
  route('POST', `${B}/members/withdraw`, ctx => {
    const p = ownerOfProject(ctx)
    if (!invitations.withdraw(p.id, Number(ctx.form.invitation))) throw new HttpError(404, 'not found')
    done(ctx, `${p.path}/settings`, 'The invitation is withdrawn. Its link no longer works.')
  }, { signedIn: true })
  route('POST', `${B}/transfer`, ctx => {
    const p = ownerOfProject(ctx)
    const stay = ctx.form.stay === '1'
    const r = projects.transfer(projects.projectById(p.id), Number(ctx.form.user), stay)
    if (!r) throw new HttpError(404, 'not found')
    const to = r.project.owner_name
    storeFor(p.public_id).addNote(`${ctx.user.name} transferred the project to ${to}, who is its owner now. ${ctx.user.name} ${stay ? 'is still a member' : 'left it'}.${r.editions ? ` The newsletter is emailed to ${to} from now on${stay ? `, with a copy to ${ctx.user.name}` : ''}.` : ''}`)
    log('project transferred', p.public_id, stay ? 'stayed' : 'left')
    if (!stay) return done(ctx, `/${ctx.user.handle}`, `${to} owns ${p.name} now. You left the project.`)
    done(ctx, `${r.project.path}/settings`, `${to} owns the project now. You are a member${r.editions ? ' and still get each edition by email' : ''}.`)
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
  // a Builder project's page on the web (lib/builder/publish.mjs): whoever may publish it, anyone in the project, may take it down
  route('POST', `${B}/settings/page`, async ctx => {
    const p = projectOf(ctx), r = p.type === 'builder' ? await takeDown(p, { by: ctx.user.name }) : null
    if (!r) throw new HttpError(404, 'not found')
    done(ctx, `${p.path}/settings`, r.done ? 'The page is off the web. Its address stops showing it within a few minutes.' : 'The page could not be taken off the web just now. The Workshop keeps trying, every minute.')
  }, { signedIn: true })
  route('POST', `${B}/members/remove`, ctx => {
    const p = ownerOfProject(ctx)
    const who = projects.membersOf(p.id).find(m => m.id === Number(ctx.form.user))
    if (!who || !projects.removeMember(p, who.id)) throw new HttpError(404, 'not found')
    done(ctx, `${p.path}/settings`, `${who.name} is no longer in the project.`)
  }, { signedIn: true })
  route('POST', `${B}/leave`, ctx => {
    const p = projectOf(ctx)
    if (p.is_owner_of_project) return done(ctx, `${p.path}/settings`, 'You own this project. Transfer it to someone else before you leave.')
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
}
