// A collection: fetch the files of the sources a member approved, and bring them into the library the same way as
// an upload. Our own code, not a model with a shell (the rules are in fetcher.mjs). For each address the agent gave:
// - a PDF, CSV or XLSX file is brought in;
// - a web page that lists such files is read for their links, and those files are collected (up to the job's limit;
//   the rest are counted in the report, not fetched);
// - any other web page is brought in as a document itself (its text, page by page).
// What could not be got is listed with the reason. A refusal by a site stops all work on that site.
import path from 'node:path'
import { politeFetcher, Refused, NotGot } from './fetcher.mjs'
import { ingest } from './ingest.mjs'
import { COLLECT_FILE_MB, COLLECT_TOTAL_MB } from '../config.mjs'

const FILE_EXT = /\.(pdf|csv|tsv|xlsx)$/i
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

// the links to files on a page, absolute, in page order, without repeats
export function fileLinks(html, base) {
  const out = new Set()
  for (const m of String(html).matchAll(/<a\b[^>]*\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
    const href = (m[2] ?? m[3] ?? m[4] ?? '').replace(/&amp;/g, '&').trim()
    let u
    try { u = new URL(href, base) } catch { continue }
    if (!['http:', 'https:'].includes(u.protocol)) continue
    u.hash = ''
    if (FILE_EXT.test(u.pathname)) out.add(u.href)
  }
  return [...out]
}

export function filenameFor(url, type) {
  const u = new URL(url)
  let name = decodeURIComponent(path.basename(u.pathname) || '').replace(/[^\w.\- ]+/g, '_').slice(0, 150) || u.hostname
  const ext = type === 'application/pdf' ? '.pdf' : type === 'text/csv' ? '.csv' : /spreadsheetml/.test(type) ? '.xlsx' : /html/.test(type) ? '.html' : ''
  if (ext && !name.toLowerCase().endsWith(ext) && !FILE_EXT.test(name)) name += ext
  return name
}

export async function runCollection({ job, store, update, stopped, log }) {
  const spec = JSON.parse(job.spec)
  const maxFiles = spec.max_files
  // sites that refused and what came in so far are read from the store, so a collection the server restarts keeps
  // to its limits and leaves refusing sites alone
  const fetcher = politeFetcher({ log, refused: store.refusedSites(job.id), onRefuse: (origin, why) => store.addRefusedSite(job.id, origin, why) })
  const sofar = store.jobTake(job.id)
  let bytes = sofar.bytes, added = sofar.docs, listed = 0, overLimit = 0
  const byName = 'Collected'
  for (;;) {
    if (stopped()) break
    const item = store.nextItem(job.id)
    if (!item) break
    const t0 = Date.now()
    const fail = (why, status = 'failed') => store.finishItem(item.id, status, why)
    // a source can be left out on the Sources page while its collection waits or runs: nothing more of it comes in,
    // not even a file whose request was already on its way, and the job's report says so
    const leftOut = () => item.proposal_id && store.proposal(item.proposal_id)?.status === 'declined'
    if (leftOut()) { fail('not fetched: the source was left out', 'skipped'); update(); continue }
    if (store.hasUrl(item.url)) { fail('already in the library', 'skipped'); update(); continue }
    if (added >= maxFiles) { fail(`not fetched: the collection was limited to ${plural(maxFiles, 'file')}`, 'skipped'); overLimit++; update(); continue }
    if (bytes > COLLECT_TOTAL_MB * 1e6) { fail(`not fetched: the collection reached its size limit of ${COLLECT_TOTAL_MB} MB`, 'skipped'); update(); continue }
    let r
    try { r = await fetcher.get(item.url, COLLECT_FILE_MB * 1e6) }
    catch (e) {
      if (e instanceof Refused) {
        // stop on this site: this item and every other one waiting there
        const origin = new URL(item.url).origin
        fail(e.message)
        for (const other of store.items(job.id)) if (other.status === 'waiting' && safeOrigin(other.url) === origin) store.finishItem(other.id, 'failed', e.message)
      } else if (e instanceof NotGot) fail(e.message)
      else throw e
      update(); continue
    }
    if (leftOut()) { fail('not kept: the source was left out while this was fetched', 'skipped'); update(); continue }
    bytes += r.body.length
    const isHtml = /html/.test(r.type) || (!r.type && /<html/i.test(r.body.subarray(0, 2000).toString()))
    if (isHtml && !item.label?.startsWith('listed on')) {
      const links = fileLinks(r.body.toString('utf8'), r.url).filter(l => !store.hasUrl(l))
      if (links.length) {
        const room = Math.max(0, maxFiles - added - store.items(job.id).filter(i => i.status === 'waiting').length)
        const take = links.slice(0, room)
        store.addItems(job.id, take.map(url => ({ url, proposal_id: item.proposal_id, label: `listed on ${r.url}`.slice(0, 500) })))
        listed += take.length
        overLimit += links.length - take.length
        store.finishItem(item.id, 'done', `a page listing ${plural(links.length, 'file')}${links.length > take.length ? `; ${take.length} fetched, the rest left for the limit` : ''}`, (Date.now() - t0) / 1000)
        update(); continue
      }
    }
    const res = await ingest(store, [{ filename: filenameFor(r.url, r.type), data: r.body, mime: r.type, url: r.url }], byName, { job_id: job.id })
    const d = res.details[0] || {}
    if (d.result === 'added') { added++; store.finishItem(item.id, 'done', d.status !== 'ok' && d.status ? (d.status === 'no_text' ? 'no readable text: probably a scan' : 'some pages have no readable text') : null, (Date.now() - t0) / 1000) }
    else if (d.result === 'duplicate') store.finishItem(item.id, 'skipped', `the same file is already in the library (${d.same_as})`)
    else store.finishItem(item.id, 'failed', d.why || 'it could not be read')
    update()
  }
  // the report, in plain words
  const items = store.items(job.id)
  const failed = items.filter(i => i.status === 'failed')
  const docs = store.db.prepare('SELECT kind, count(*) AS n, sum(pages) AS pages FROM documents WHERE job_id = ? GROUP BY kind').all(job.id)
  const parts = []
  parts.push(docs.length ? `It added ${docs.map(d => d.kind === 'pdf' ? `${plural(d.n, 'PDF')} (${plural(d.pages, 'page')})` : d.kind === 'web' ? plural(d.n, 'web page') : plural(d.n, 'spreadsheet')).join(', ')} to the library.` : 'It added nothing to the library.')
  if (listed) parts.push(`${plural(listed, 'file')} were found on pages that list them.`)
  if (overLimit) parts.push(`${plural(overLimit, 'more file was', 'more files were')} listed but not fetched, because the collection was limited to ${plural(maxFiles, 'file')}.`)
  const skippedDup = items.filter(i => i.status === 'skipped' && /already in the library/.test(i.reason || ''))
  if (skippedDup.length) parts.push(`${plural(skippedDup.length, 'address was', 'addresses were')} already in the library.`)
  if (failed.length) {
    const why = new Map()
    for (const f of failed) why.set(f.reason, (why.get(f.reason) || []).concat(f.url))
    parts.push(`Could not get ${plural(failed.length, 'address', 'addresses')}: ${[...why].map(([r, urls]) => `${urls.slice(0, 3).join(', ')}${urls.length > 3 ? ` and ${urls.length - 3} more` : ''} (${r})`).join('; ')}.`)
  }
  return parts.join(' ')
}
const safeOrigin = u => { try { return new URL(u).origin } catch { return '' } }
