// Builder's own pages: the runs and the files of the project's computer.
import path from 'node:path'
import * as builderv from '../views/builder.mjs'
import * as box from './box.mjs'
import * as boxRuns from './runs.mjs'
import { storeFor } from '../research/store.mjs'
import { HttpError, SECURITY_HEADERS } from '../http.mjs'
import { log, page, view } from '../pages.mjs'
import { projectOf, B } from '../access.mjs'

// the computer is woken only when the project has used it; a project that never ran anything shows an empty folder
const boxUsed = store => boxRuns.runCount(store) > 0 || boxRuns.knownPaths(store).length > 0
const boxProblem = e => { if (e instanceof box.BoxError) return e.message; log('box', e?.stack || e); return "The project's computer could not be reached. Try again in a minute." }
const FILE_SHOWN = 1024 ** 2           // the most of a file shown as text on its page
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
    const name = path.posix.basename(f.path)
    ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Length': f.data.length, 'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename="${name.replace(/[^\w.\- ]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}` })
    ctx.res.end(f.data)
  }, { signedIn: true })
}
