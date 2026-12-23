// Builder's own pages: the runs and the files of the project's computer.
import path from 'node:path'
import * as builderv from '../views/builder.mjs'
import * as box from './box.mjs'
import * as boxRuns from './runs.mjs'
import * as history from './history.mjs'
import * as downloads from './downloads.mjs'
import { restartSite } from './network.mjs'
import { storeFor } from '../research/store.mjs'
import { ORIGIN } from '../config.mjs'
import { HttpError, SECURITY_HEADERS } from '../http.mjs'
import { log, page, view, done } from '../pages.mjs'
import { projectOf, ownerOfProject, B } from '../access.mjs'
import { projectByPid, roleOf } from '../projects.mjs'

// the computer is woken only when the project has used it; a project that never ran anything shows an empty folder
const boxUsed = store => boxRuns.runCount(store) > 0 || boxRuns.knownPaths(store).length > 0
const boxProblem = e => { if (e instanceof box.BoxError) return e.message; log('box', e?.stack || e); return "The project's computer could not be reached. Try again in a minute." }
const FILE_SHOWN = 1024 ** 2           // the most of a file shown as text on its page
const VERSIONS_SHOWN = 50
// a file sent to keep, never shown as a page of this site
function attach(ctx, name, data, headers = {}) {
  ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': /\.zip$/.test(name) ? 'application/zip' : 'application/octet-stream', 'Content-Length': data.length, 'Cache-Control': 'private, no-store', ...headers,
    'Content-Disposition': `attachment; filename="${name.replace(/[^\w.\- ]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}` })
  ctx.res.end(data)
}
const boxPathOf = ctx => { try { const rel = box.relPath(ctx.url.searchParams.get('path') || ''); if (rel) return rel } catch {} throw new HttpError(404, 'not found') }

export function register({ route }) {
  // -- Builder: the project's computer (lib/builder/). Its files are shown as escaped text or sent as attachments, never
  // as a page of this site; its own databases are never opened here.
  route('GET', `${B}/runs`, ctx => {
    const p = projectOf(ctx)
    page(ctx, 200, builderv.runs({ ...view(ctx), project: p, runs: boxRuns.runs(storeFor(p.public_id)) }))
  }, { signedIn: true })
  route('GET', `${B}/files`, async ctx => {
    const p = projectOf(ctx), store = storeFor(p.public_id)
    let files = [], problem = ''
    if (boxUsed(store)) try { files = await box.list(p.public_id) } catch (e) { problem = boxProblem(e) }
    page(ctx, 200, builderv.files({ ...view(ctx), project: p, files, made: boxRuns.madeMap(store), problem }))
  }, { signedIn: true })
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
    attach(ctx, path.posix.basename(f.path), f.data, { 'Content-Type': 'application/octet-stream' })
  }, { signedIn: true })

  // -- the versions of its code (history.mjs). Any member may go back to one: what is there now stays a version
  route('GET', `${B}/versions`, async ctx => {
    const p = projectOf(ctx), total = await history.count(p.public_id)
    const before = Math.min(total + 1, Math.max(1, Number(ctx.url.searchParams.get('before')) || total + 1))
    page(ctx, 200, builderv.versions({ ...view(ctx), project: p, total, versions: await history.list(p.public_id, { limit: VERSIONS_SHOWN, skip: total + 1 - before }) }))
  }, { signedIn: true })
  route('GET', `${B}/versions/all`, async ctx => {
    const p = projectOf(ctx), data = await history.bundle(p.public_id)
    if (!data) throw new HttpError(404, 'not found')
    attach(ctx, `${p.slug}.bundle`, data)
  }, { signedIn: true })
  route('GET', `${B}/versions/:n`, async ctx => {
    const p = projectOf(ctx), v = await history.version(p.public_id, ctx.params.n)
    if (!v) throw new HttpError(404, 'not found')
    page(ctx, 200, builderv.version({ ...view(ctx), project: p, v, newest: v.n === await history.count(p.public_id) }))
  }, { signedIn: true })
  route('GET', `${B}/versions/:n/download`, async ctx => {
    const p = projectOf(ctx), name = `${p.slug}-version-${Number(ctx.params.n)}`, data = await history.zipOf(p.public_id, ctx.params.n, name)
    if (!data) throw new HttpError(404, 'not found')
    attach(ctx, `${name}.zip`, data)
  }, { signedIn: true })
  route('POST', `${B}/versions/:n/restore`, async ctx => {
    const p = projectOf(ctx)
    if (!(await history.version(p.public_id, ctx.params.n))) throw new HttpError(404, 'not found')
    let r
    try { r = await goBack(p, ctx.params.n, { by: ctx.user.name }) } catch (e) { return done(ctx, `${p.path}/versions/${Number(ctx.params.n)}`, boxProblem(e)) }
    log('version restored', p.public_id, r.back_to)
    done(ctx, `${p.path}/versions`, r.version ? `The code is as it was in version ${r.back_to}.` : `The code is the same as in version ${r.back_to} already.`)
  }, { signedIn: true })

  // -- its downloads (downloads.mjs). Who may take one is the project's owner's to say
  route('GET', `${B}/downloads`, ctx => {
    const p = projectOf(ctx)
    page(ctx, 200, builderv.downloads({ ...view(ctx), project: p, list: downloads.list(storeFor(p.public_id)), addressOf: d => downloads.addressOf(p, d.slug), origin: ORIGIN }))
  }, { signedIn: true })
  route('POST', `${B}/downloads/:slug/(?<act>open|close|remove)`, ctx => {
    const p = ownerOfProject(ctx), store = storeFor(p.public_id), { slug, act } = ctx.params, d = downloads.list(store).find(x => x.slug === slug)
    if (!d) throw new HttpError(404, 'not found')
    log('download', p.public_id, slug, act)
    if (act === 'remove') { downloads.remove(store, slug); return done(ctx, `${p.path}/downloads`, `${d.name} is removed.`) }
    if (act === 'close') { downloads.close(store, slug); return done(ctx, `${p.path}/downloads`, `Only the project's members can download ${d.name} now.`) }
    const why = downloads.open(store, slug, ctx.form.version, ctx.user.name)
    if (why === null) throw new HttpError(404, 'not found')
    done(ctx, `${p.path}/downloads`, why || `Anyone with the address can download ${d.name} ${ctx.form.version} now.`)
  }, { signedIn: true })
}
/** The code (or some of it) as it was in a version, the project's server started again on it, and the others told. */
export async function goBack(project, n, { by, paths = null, cid = null }) {
  const r = await history.restore(project.public_id, n, { by, paths })
  if (r.version) {
    await restartSite(project)
    storeFor(project.public_id).noteChange('code', `${by} put ${paths?.length ? paths.join(', ') : 'the code'} back to how it was in version ${r.back_to}. What was there before is version ${r.version - 1}.`, cid)
  }
  return r
}
/** The one address of a download, for the members and, when its owner opened it, for anyone. */
export function registerDownload({ route }) {
  route('GET', '/download/:pid/:slug', ctx => {
    const p = projectByPid(ctx.params.pid)
    const f = p?.type === 'builder' && downloads.take(storeFor(p.public_id), ctx.params.slug, !!(ctx.user && roleOf(p.id, ctx.user.id)))
    if (!f) throw new HttpError(404, 'not found')
    attach(ctx, f.file, Buffer.from(f.data))
  })
}
