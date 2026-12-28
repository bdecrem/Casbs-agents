// The Reviewer's own buttons and downloads: its one paper, the paper's DOI, and a job for each step (lib/reviewer/citations.mjs).
import { BIB_TYPE, bibFilename } from '../bib.mjs'
import { takePaper, setPaperDoi, startRefs, startFetch, startCites, startChecks, refsBib, reviewResult, reviewCsv } from './citations.mjs'
import { addSamples } from './samples.mjs'
import { storeFor } from '../research/store.mjs'
import * as parts from '../research/parts.mjs'
import { HttpError, SECURITY_HEADERS } from '../http.mjs'
import { sendJson, finish } from '../pages.mjs'
import { projectOf, B } from '../access.mjs'
import { uploadOf } from '../research/library-routes.mjs'

// ---- the Reviewer (lib/reviewer/citations.mjs): its one paper, and the paper's DOI. Each button comes back to the page
// with ?at=<its stage>, so the page puts what the button answered under that button (lib/views/reviewer.mjs)
const reviewerOf = ctx => { const p = projectOf(ctx); if (p.type !== 'reviewer') throw new HttpError(404, 'not found'); return p }
async function paperIn(ctx, p, files) {
  const msg = await takePaper({ store: storeFor(p.public_id), files, by: ctx.user.name })
  finish(ctx, `${p.path}?at=paper`, msg || 'The paper is in. Next, list its references.')
}

export function register({ route }) {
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
  route('POST', `${B}/paper/doi`, ctx => { const p = reviewerOf(ctx); finish(ctx, `${p.path}?at=paper`, setPaperDoi(storeFor(p.public_id), ctx.form.doi, ctx.user.name)) }, { signedIn: true })
  route('POST', `${B}/refs`, ctx => {
    const p = reviewerOf(ctx)
    const j = startRefs({ store: storeFor(p.public_id), project: p, user: ctx.user })
    finish(ctx, `${p.path}?at=refs`, j.refused || 'Listing the references. This takes a minute or two.')
  }, { signedIn: true })
  route('POST', `${B}/fetch`, ctx => {
    const p = reviewerOf(ctx)
    const r = startFetch({ store: storeFor(p.public_id), project: p, user: ctx.user })
    finish(ctx, `${p.path}?at=fetch`, r.refused || 'Fetching the cited papers. Each site is asked slowly, so this can take a while.')
  }, { signedIn: true })
  route('POST', `${B}/cites`, ctx => {
    const p = reviewerOf(ctx)
    const j = startCites({ store: storeFor(p.public_id), project: p, user: ctx.user, after: ctx.form.after === '1' })
    finish(ctx, `${p.path}?at=cites`, j.refused || 'Finding the citing sentences.')
  }, { signedIn: true })
  route('POST', `${B}/checks`, ctx => {
    const p = reviewerOf(ctx)
    const j = startChecks({ store: storeFor(p.public_id), project: p, user: ctx.user })
    finish(ctx, `${p.path}?at=checks`, j.refused || 'Checking each citation against the cited paper.')
  }, { signedIn: true })
  // sample reviews, in the project's Settings (lib/reviewer/samples.mjs)
  route('POST', `${B}/samples`, async ctx => {
    const p = reviewerOf(ctx)
    finish(ctx, `${p.path}/settings`, await addSamples({ store: storeFor(p.public_id), files: (ctx.files || []).filter(f => f.field === 'files').map(f => ({ name: f.filename, data: f.data })), by: ctx.user.name }))
  }, { signedIn: true, upload: true })
  route('POST', `${B}/samples/remove`, ctx => {
    const p = reviewerOf(ctx)
    finish(ctx, `${p.path}/settings`, storeFor(p.public_id).removeReviewSample(ctx.form.id) ? 'The sample is removed.' : 'That sample is already gone.')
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
}
