// A project's jobs: a page for each, its results as a CSV or a bibliography, and stopping one.
import * as rv from '../views/researcher.mjs'
import * as repv from '../views/reporter.mjs'
import { storeFor } from './store.mjs'
import * as jobs from '../jobs.mjs'
import * as coding from '../coding/index.mjs'
import * as fideaux from '../fideaux.mjs'
import { HttpError, SECURITY_HEADERS } from '../http.mjs'
import { page, view, done } from '../pages.mjs'
import { projectOf, B } from '../access.mjs'

// jobs: collections and reading jobs, with where each stands
const withLine = j => ['queued', 'running'].includes(j.status) ? { ...j, line: jobs.placeInLine(j) } : j
export const jobsView = p => jobs.jobsOf(p.id, 10).map(withLine)
const jobOf = (ctx, p) => { const j = jobs.jobOf(p.id, ctx.params.n); if (!j) throw new HttpError(404, 'not found'); return j }

export function register({ route }) {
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
}
