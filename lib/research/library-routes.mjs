// The library: uploads (whole and in parts), its page, and the reader.
import * as rv from '../views/researcher.mjs'
import { storeFor } from './store.mjs'
import { ingest } from './ingest.mjs'
import { connected } from './claude.mjs'
import * as parts from './parts.mjs'
import * as jobs from '../jobs.mjs'
import { HttpError, SECURITY_HEADERS } from '../http.mjs'
import { log, sendJson, finish, plural, page, view } from '../pages.mjs'
import { projectOf, B } from '../access.mjs'
import { startTurn, ensureConversation } from './turns.mjs'

// a source page, for the reader and for the pane beside the conversation
export function pageOf(store, d, n) {
  const all = store.pagesOf(d.id)
  n = Number(n) || (all[0]?.page ?? 1)
  const pg = all.find(x => x.page === n) || null
  const idx = all.findIndex(x => x.page === n)
  const total = d.kind !== 'table' ? d.pages : { prev: idx > 0 ? all[idx - 1].page : 0, next: idx >= 0 && idx < all.length - 1 ? all[idx + 1].page : 0 }
  return { page: n, total, text: pg ? pg.text : null }
}
// uploads: from the conversation (the assistant then reports on them) or from the library page. The page's script
// sends each file in parts (lib/research/parts.mjs) and then asks for them to be taken in; the plain form, without
// JavaScript, sends small files in one request.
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
export const uploadOf = (ctx, p) => { const u = parts.find(p.public_id, ctx.user.id, ctx.params.id); if (!u) throw new HttpError(404, 'not found'); return u }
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

export function register({ route }) {
  // a new upload in parts: { name, size } -> { id }
  route('POST', `${B}/uploads`, ctx => {
    const p = projectOf(ctx)
    try { sendJson(ctx, 200, parts.begin(p.public_id, ctx.user.id, ctx.form.name, ctx.form.size)) }
    catch (e) { if (e instanceof parts.PartError) return sendJson(ctx, e.status, { error: e.message }); throw e }
  }, { signedIn: true })
  // how much of an upload has arrived (to resume)
  route('GET', `${B}/uploads/:id`, ctx => { const p = projectOf(ctx); const u = uploadOf(ctx, p); sendJson(ctx, 200, { received: u.received, size: u.size }) }, { signedIn: true })
  // one part: the raw bytes, at ?offset=<bytes received so far>
  route('POST', `${B}/uploads/:id/part`, ctx => {
    const p = projectOf(ctx)
    const u = uploadOf(ctx, p)
    try { sendJson(ctx, 200, parts.add(p.public_id, u, ctx.url.searchParams.get('offset'), ctx.body)) }
    catch (e) { if (e instanceof parts.PartError) return sendJson(ctx, e.status, { error: e.message, ...e.extra }); throw e }
  }, { signedIn: true, raw: true })
  route('POST', `${B}/uploads/done`, ctx => finishUploads(ctx, false), { signedIn: true })
  route('POST', `${B}/chat/:cid/uploads/done`, ctx => finishUploads(ctx, true), { signedIn: true })
  route('POST', `${B}/uploads/done-chat`, ctx => finishUploads(ctx, true), { signedIn: true })
  route('POST', `${B}/upload`, ctx => uploadHandler(ctx, true), { signedIn: true, upload: true })
  route('POST', `${B}/chat/:cid/upload`, ctx => uploadHandler(ctx, true), { signedIn: true, upload: true })
  route('POST', `${B}/library/upload`, ctx => uploadHandler(ctx, false), { signedIn: true, upload: true })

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
}
