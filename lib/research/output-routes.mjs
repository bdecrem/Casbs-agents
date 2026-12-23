// Outputs: their pages, downloads, and running one again.
import * as outv from '../views/outputs.mjs'
import { csv as outputCsv, evaluate as evaluateOutput, xlsxOf } from './outputs.mjs'
import { recipeSpec } from './recipes.mjs'
import { XLSX_TYPE } from './xlsx.mjs'
import { drawChart, shape as chartShape } from './chart.mjs'
import { storeFor } from './store.mjs'
import { HttpError, SECURITY_HEADERS } from '../http.mjs'
import { log, page, view, done } from '../pages.mjs'
import { projectOf, B } from '../access.mjs'

const outputOf = (ctx, p, store) => { const o = /^\d+$/.test(ctx.params.n) ? store.output(ctx.params.n) : null; if (!o) throw new HttpError(404, 'not found'); return o }
function download(ctx, type, name, body) {
  const buf = Buffer.from(body)
  ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${name}"` })
  ctx.res.end(buf)
}
const fileName = (p, o, ext) => `${p.slug}-${o.kind}-${o.id}-${o.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'output'}.${ext}`

export function register({ route }) {
  // outputs: tables, charts, documents and pages the agent made (lib/research/outputs.mjs)
  route('GET', `${B}/outputs`, ctx => { const p = projectOf(ctx); page(ctx, 200, outv.list({ ...view(ctx), project: p, outputs: storeFor(p.public_id).outputs() })) }, { signedIn: true })
  route('GET', `${B}/outputs/:n`, ctx => {
    const p = projectOf(ctx)
    const store = storeFor(p.public_id)
    const o = outputOf(ctx, p, store)
    const conv = o.conversation_id ? store.conversation(o.conversation_id) : null
    const uses = o.kind === 'document' || o.kind === 'page' ? [...new Set([...o.spec.markdown.matchAll(/^\s*\{\{\s*(?:table|chart)\s+(\d+)\s*\}\}\s*$/gm)].map(m => Number(m[1])))].map(id => store.output(id)).filter(Boolean) : []
    const dir = ctx.url.searchParams.get('dir') === 'desc' ? 'desc' : 'asc'
    page(ctx, 200, outv.output({ ...view(ctx), project: p, o, store, conv, uses, sort: ctx.url.searchParams.get('sort'), dir }))
  }, { signedIn: true })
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
}
