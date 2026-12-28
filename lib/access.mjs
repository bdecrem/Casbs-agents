// Who may open what under /<person>/<project>. Every route of a project starts with projectOf (or ownerOfProject), which
// answers 404 to anyone outside the project and to a part another type of project has. A new route under a project that
// belongs to one type goes in ONLY.
import * as projects from './projects.mjs'
import { HttpError } from './http.mjs'
import { Moved } from './pages.mjs'

// -- owners only (everyone else: 404)
export const ownerOnly = ctx => { if (!projects.isOwner(ctx.user)) throw new HttpError(404, 'not found') }

// -- a project. It lives at /<owner's handle>/<slug> (docs/RESEARCHER.md, "Addresses"); its routes are
// registered after every other route (server.mjs), so a word the site uses itself is never read as a person (lib/names.mjs).
// Anything about a project someone is not in answers 404, the same as a project that does not exist.

const WITHOUT_AGENT = new Set(['', 'settings', 'members/invite', 'members/withdraw', 'members/role', 'members/remove', 'transfer', 'leave', 'rename', 'delete'])
// a Reviewer project has no agent: its page of steps, the library, jobs, settings, and its own steps' addresses
const REVIEWER_PATHS = /^(|settings(\/[\w-]+)?|members\/(invite|withdraw|role|remove)|transfer|leave|rename|delete|keys\/[\w-]+|keys\/remove|library(\/[\w./-]*)?|uploads(\/[\w-]+(\/part)?)?|uploads\/done|jobs\/\d+(\/[\w.-]+)?|paper(\/[\w-]+)?|refs|refs\.bib|fetch|cites|checks|result\.csv|review(\/[\w.-]+)?|samples(\/(remove|done))?)$/
// the parts of a project only some types have (a type, or a list of them) (the first word after the project's address); another type's project answers
// 404 there, as for a project that does not exist
// The parts an owner opens on their own (lib/parts.mjs) have the conversation, the Library, Jobs and Outputs, and
// approve their proposals at /sources; Fideaux's can take a key.
const PARTS = Object.keys(projects.TYPES).filter(k => projects.TYPES[k].part)
const RESEARCH = ['researcher', 'builder']     // the types with Researcher's library, outputs, notebook and steps
const ONLY = { library: [...RESEARCH, 'reviewer', ...PARTS], decisions: RESEARCH, outputs: [...RESEARCH, ...PARTS], uploads: [...RESEARCH, 'reviewer', ...PARTS], upload: [...RESEARCH, ...PARTS], keys: [...RESEARCH, 'reviewer', 'fideaux'],
  plan: RESEARCH, sources: [...RESEARCH, ...PARTS], editions: 'reporter', stories: 'reporter', brief: 'reporter', searches: 'reporter', designs: ['reporter', 'designer'], schedule: 'reporter', schedules: 'reporter', formats: 'reporter',
  paper: 'reviewer', refs: 'reviewer', 'refs.bib': 'reviewer', fetch: 'reviewer', cites: 'reviewer', checks: 'reviewer', 'result.csv': 'reviewer', review: 'reviewer', samples: 'reviewer',
  files: 'builder', runs: 'builder', versions: 'builder', downloads: 'builder' }
const onlyFor = rest => ONLY[rest[0]] || (rest[0] === 'chat' && rest[2] === 'sources' ? RESEARCH : rest[0] === 'chat' && ['upload', 'uploads'].includes(rest[2]) ? [...RESEARCH, ...PARTS] : rest.join('/') === 'settings/steps' ? RESEARCH : rest.join('/') === 'settings/copy' ? 'reporter' : null)
// the project for a member at /:person/:project, or 404; at a former name, a permanent redirect to the current one
export const projectOf = ctx => {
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
export const ownerOfProject = ctx => { const p = projectOf(ctx); if (!p.is_owner_of_project) throw new HttpError(404, 'not found'); return p }
export const conversationOf = (store, cid) => { const c = store.conversation(cid); if (!c) throw new HttpError(404, 'not found'); return c }
export const B = '/:person/:project'      // the address of a project, at the start of its routes
