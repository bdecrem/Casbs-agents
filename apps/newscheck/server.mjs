// News Check: the check server for the Calm Filter Chrome extension and its website, as a Builder project's own code
// (Bart, Dec 18: "Move News Check's check server out of the main Workshop server ... into a Builder project's sealed
// box, with its website living alongside it as part of that project's code"). The Workshop copies this folder into the
// project's computer (/work/newscheck) and keeps it running (lib/builder/network.mjs); people and the extension reach it
// at https://<workshop>/site/<project id>/, which the Workshop forwards here (lib/builder/forward.mjs). Runs on the
// computer's Node (18), with nothing but Node.
//
// What the Workshop tells it with each request (and nothing else: no cookie, no secret):
//   x-workshop-base     /site/<project id>, the start of every address here
//   x-workshop-address  the same as a full address, for the extension
//   x-workshop-project  the project's name (URI-encoded)
//   x-workshop-user, -name, -role  the signed-in member of the project and their role (owner, editor or member);
//                       absent for a visitor, the extension, and any form not sent from the Workshop's own pages
//
// The extension's contract (Calm Filter's check server, hilma apps/calm-filter/server/server.mjs), every request with
// the project's key in x-calm-key (or Authorization: Bearer); answers allow any origin:
//   POST /check     { claim, post: { url, author, text, quoted, time } } -> the finished claim, or { id, status: "checking" }
//   GET  /check/:id -> the claim as it stands
//   POST /score     { posts: [{ id, author, text, quoted, images, link }], topics } -> { verdicts: [...] } (score.mjs)
//   POST /feedback  { id, note } -> { ok: true }   (a reader's "Wrong? Tell us", kept as a review on the story)
//   GET  /stats     -> { claims: { verdict: count } }
//   GET  /health    -> { ok: true }   (no key)
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as F from './store.mjs'
import * as V from './views.mjs'
import { answerClaim, checkAgain, resume, Refused } from './check.mjs'
import { scorePosts, batchOf, MAX_POSTS } from './score.mjs'
import { makeKey, removeKey, keyOf, keyUser } from './keys.mjs'
import * as trending from './trending.mjs'
import { writeBrief } from './model.mjs'
import { allowance } from './door.mjs'

const DIR = path.dirname(fileURLToPath(import.meta.url))
// the website's look, pictures and fonts, by address
const FILES = Object.fromEntries([['style.css', 'text/css; charset=utf-8', 300], ['og.png', 'image/png', 86400], ['icon.png', 'image/png', 86400], ['inter.woff2', 'font/woff2', 86400 * 30], ['inter-tight.woff2', 'font/woff2', 86400 * 30]]
  .map(([name, type, age]) => [`/${name}`, { type, age, data: fs.readFileSync(path.join(DIR, 'public', name)) }]))
const PER_PAGE = 50, CLAIM_MAX = 1000, BODY_MAX = 64 * 1024, SCORE_BODY_MAX = 1024 ** 2
const EXTENSION = 'calm-filter-for-chrome'          // the download's name in its address: "Calm Filter for Chrome"
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type, x-calm-key, authorization', 'Access-Control-Max-Age': '600' }
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), ...a)
const str = (v, n) => typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, n) : ''
const okUrl = u => !u || /^https?:\/\/\S+$/.test(u)
// the notices after a form, by a fixed word in the address (never words from the address itself)
const NOTICES = {
  checking: 'Checking it now. It takes about half a minute.', checked: 'Checked.', again: 'Checking it again.', notwaiting: 'It is not waiting for a new check.',
  review: 'Review added.', noreview: 'Write the review first.', badlink: 'The source should be an address starting with http:// or https://.',
  rated: 'The rating is set.', dailyon: 'Briefs will be written every morning.', dailyoff: 'The morning briefs are off.',
  brief: 'The brief is saved.', writing: 'Writing the brief. It takes a few minutes; reload this page to see it.', keyremoved: 'The key is removed.', nokey: 'There was no key.',
}

class NotFound extends Error {}
class MembersOnly extends Error {}
function siteOf(req) {
  const h = req.headers
  const base = String(h['x-workshop-base'] || '')
  let name = 'News Check'
  try { name = decodeURIComponent(String(h['x-workshop-project'] || '')) || name } catch {}
  return { base, address: String(h['x-workshop-address'] || base), name }
}
function viewerOf(req) {
  const h = req.headers, id = Number(h['x-workshop-user'])
  if (!Number.isInteger(id) || id <= 0 || !['owner', 'editor', 'member'].includes(h['x-workshop-role'])) return null
  let name = ''
  try { name = decodeURIComponent(String(h['x-workshop-name'] || '')) } catch {}
  return { id, name: name || 'A member', role: h['x-workshop-role'] }
}
// what the visitor may download of what the project offers (the Workshop's Downloads, lib/builder/downloads.mjs): the extension
function extensionOf(req) {
  try { return JSON.parse(decodeURIComponent(String(req.headers['x-workshop-downloads'] || '[]'))).find(d => d.slug === EXTENSION) || null } catch { return null }
}
async function readBody(req, max = BODY_MAX) {
  if (Number(req.headers['content-length'] || 0) > max) return null
  let size = 0; const chunks = []
  for await (const c of req) { size += c.length; if (size > max) return null; chunks.push(c) }
  const text = Buffer.concat(chunks).toString('utf8')
  if (/json/.test(req.headers['content-type'] || '')) { try { const v = JSON.parse(text || '{}'); return v && typeof v === 'object' ? v : null } catch { return null } }
  return Object.fromEntries(new URLSearchParams(text))
}
const sendJson = (res, status, obj) => { const b = Buffer.from(JSON.stringify(obj)); res.writeHead(status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' }); res.end(b) }
const sendPage = (res, status, page) => { const b = Buffer.from(page); res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' }); res.end(b) }
const redirect = (res, to) => { res.writeHead(303, { Location: to, 'Cache-Control': 'no-store' }); res.end() }

// ---- the extension's requests
async function api(req, res, sub, method) {
  if (sub === '/health' && method === 'GET') return sendJson(res, 200, { ok: true })
  const auth = String(req.headers.authorization || '')
  const who = await keyUser(String(req.headers['x-calm-key'] || (auth.startsWith('Bearer ') ? auth.slice(7) : '')))
  if (!who) return sendJson(res, 401, { error: 'unauthorized' })
  if (sub === '/check' && method === 'POST') {
    const b = await readBody(req)
    if (!b) return sendJson(res, 400, { error: 'send JSON' })
    const claim = str(b.claim, CLAIM_MAX + 1)
    if (!claim) return sendJson(res, 400, { error: 'claim required' })
    if (claim.length > CLAIM_MAX) return sendJson(res, 400, { error: 'claim too long' })
    const p = b.post && typeof b.post === 'object' ? b.post : {}
    const post = { url: str(p.url, 1000), author: str(p.author, 200), text: str(p.text, 4000), quoted: str(p.quoted, 4000), time: str(p.time, 60) }
    try {
      const r = F.record(await answerClaim({ who, claim, post, cameFrom: 'extension' }))
      return sendJson(res, 200, r.status === 'checking' ? { id: r.id, status: 'checking' } : r)
    } catch (e) {
      if (e instanceof Refused) return sendJson(res, 429, { error: 'the allowance for this month is used up' })
      throw e
    }
  }
  if (sub === '/score' && method === 'POST') {
    const b = batchOf(await readBody(req, SCORE_BODY_MAX))
    if (!b) return sendJson(res, 400, { error: `send { posts: [...] }, at most ${MAX_POSTS}` })
    if (b.posts.length && await allowance(who)) return sendJson(res, 429, { error: 'the allowance for this month is used up' })
    try { return sendJson(res, 200, { verdicts: await scorePosts(b.posts, b.topics, who) }) }
    catch (e) { log('scoring failed', e?.message || e); return sendJson(res, 502, { error: 'scoring failed' }) }
  }
  const m = /^\/check\/([\w-]{1,80})$/.exec(sub)
  if (m && method === 'GET') { const c = await F.claimByUid(m[1]); return c ? sendJson(res, 200, F.record(c)) : sendJson(res, 404, { error: 'not found' }) }
  if (sub === '/feedback' && method === 'POST') {
    const b = await readBody(req)
    if (!b) return sendJson(res, 400, { error: 'send JSON' })
    const c = await F.claimByUid(str(b.id, 80))
    if (!c) return sendJson(res, 404, { error: 'not found' })
    const note = str(b.note, 2000)
    if (!note) return sendJson(res, 400, { error: 'note required' })
    await F.addReview(c.id, { kind: 'reader', note })
    return sendJson(res, 200, { ok: true })
  }
  if (sub === '/stats' && method === 'GET') return sendJson(res, 200, { claims: await F.counts() })
  return sendJson(res, 405, { error: 'method not allowed' })
}

// ---- the website. The landing page is for anyone; every other page is for the project's members (as it was for people
// with an account on ola.cx/calm-filter)
const httpUrl = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : '' } catch { return '' } }
const linesOf = (v, n) => str(v, 60_000).split('\n').map(l => l.trim()).filter(Boolean).slice(0, n)
const cells = l => l.split('|').map(c => c.trim())
async function site(req, res, sub, method, url) {
  const s = siteOf(req), viewer = viewerOf(req)
  const flash = NOTICES[url.searchParams.get('m')] || ''
  const ctx = { site: s, viewer, flash }
  const listPage = async (status = 200, extra = {}) => {
    const q = str(url.searchParams.get('q'), 200), rating = String(url.searchParams.get('rating') || '')
    const ratingFilter = F.VERDICTS.includes(rating) ? rating : ''
    const n = Math.max(1, Number(url.searchParams.get('page')) || 1)
    const { rows, total } = await F.listClaims({ q, rating: ratingFilter, limit: PER_PAGE, offset: (n - 1) * PER_PAGE })
    sendPage(res, status, V.claims({ ...ctx, rows, total, q, ratingFilter, page: n, pages: Math.max(1, Math.ceil(total / PER_PAGE)), ...extra }))
  }
  const claimOf = async id => { const c = /^\d+$/.test(id) ? await F.claim(id) : await F.claimByUid(id); if (!c) throw new NotFound(); return c }
  const claimPage = async (c, status = 200, extra = {}) => sendPage(res, status, V.claim({ ...ctx, c, reviews: await F.reviews(c.id), changes: await F.ratingChanges(c.id), brief: c.brief_id ? await F.brief(c.brief_id) : null, ...extra }))
  const need = ok => { if (!ok) throw new NotFound() }
  let m

  if (method === 'GET' && FILES[sub]) { const f = FILES[sub]; res.writeHead(200, { 'Content-Type': f.type, 'Content-Length': f.data.length, 'Cache-Control': `max-age=${f.age}` }); return res.end(f.data) }
  if (method === 'GET' && (sub === '/' || sub === '')) return sendPage(res, 200, V.landing({ ...ctx, release: extensionOf(req) }))
  if (method === 'GET' && !viewer) throw new MembersOnly()
  if (method === 'GET' && sub === '/claims') return listPage()
  if (method === 'POST' && sub === '/claims') {
    need(V.canEdit(viewer))
    const b = await readBody(req) || {}
    const claim = str(b.claim, CLAIM_MAX + 1), link = str(b.url, 1000)
    const again = error => listPage(400, { error, values: { claim, url: link } })
    if (!claim) return again('Write the claim.')
    if (claim.length > CLAIM_MAX) return again('Keep the claim under 1,000 characters.')
    if (!okUrl(link)) return again('The address of the post should start with http:// or https://.')
    let c
    try { c = await answerClaim({ who: viewer.id, claim, post: link ? { url: link } : {}, cameFrom: 'person', addedBy: viewer.name }) }
    catch (e) { if (e instanceof Refused) return again(e.message); throw e }
    return redirect(res, `${s.base}/claims/${c.id}?m=${c.status === 'checking' ? 'checking' : 'checked'}`)
  }
  if ((m = /^\/claims\/([^/]+)$/.exec(sub)) && method === 'GET') return claimPage(await claimOf(m[1]))
  if ((m = /^\/claims\/([^/]+)\/(reviews|rating|again)$/.exec(sub)) && method === 'POST') {
    need(m[2] === 'rating' ? V.isOwner(viewer) : V.canEdit(viewer))
    const c = await claimOf(m[1]), b = await readBody(req) || {}
    const at = `${s.base}/claims/${c.id}`
    if (m[2] === 'reviews') {
      const note = str(b.note, 2000), link = str(b.link, 1000), verdict = F.VERDICTS.includes(b.verdict) ? b.verdict : null
      if (!note) return redirect(res, `${at}?m=noreview#reviews`)
      if (!okUrl(link)) return redirect(res, `${at}?m=badlink#reviews`)
      await F.addReview(c.id, { kind: 'person', by: viewer.name, verdict, note, link: link || null })
      return redirect(res, `${at}?m=review#reviews`)
    }
    if (m[2] === 'rating') {
      const verdict = b.verdict, reason = str(b.reason, 600)
      if (!F.VERDICTS.includes(verdict)) return claimPage(c, 400, { error: 'Choose a rating.' })
      if (!reason) return claimPage(c, 400, { error: 'Say in one sentence what the sources say.' })
      await F.setRating(c.id, { verdict, reason, by: viewer.name })
      return redirect(res, `${at}?m=rated`)
    }
    return redirect(res, `${at}?m=${await checkAgain(c.id, viewer.id) ? 'again' : 'notwaiting'}`)
  }

  const briefsPage = async (status = 200, extra = {}) => sendPage(res, status, V.briefs({ ...ctx, list: await F.briefs(), daily: await trending.dailyOf(), ...extra }))
  if (method === 'GET' && sub === '/briefs') return briefsPage()
  if (method === 'POST' && sub === '/briefs') {
    need(V.canEdit(viewer))
    const b = await readBody(req) || {}, topic = str(b.topic, 200)
    if (!topic) return briefsPage(400, { error: 'Name the story.', values: { topic } })
    const limit = await allowance(viewer.id)
    if (limit) return briefsPage(400, { error: limit, values: { topic } })
    writeBrief({ topic }, null, viewer.id).then(x => F.saveBrief({ ...x, made_by: 'asked' })).then(() => log('brief written', topic)).catch(e => log('brief failed', topic, e?.message || e))
    return redirect(res, `${s.base}/briefs?m=writing`)
  }
  if (method === 'POST' && sub === '/briefs/daily') {
    need(V.isOwner(viewer))
    const on = (await readBody(req) || {}).on === '1'
    await trending.setDaily(viewer, on)
    return redirect(res, `${s.base}/briefs?m=${on ? 'dailyon' : 'dailyoff'}`)
  }
  if ((m = /^\/briefs\/(\d+)$/.exec(sub)) && method === 'GET') { const b = await F.brief(m[1]); need(b); return sendPage(res, 200, V.brief({ ...ctx, b })) }

  if ((m = /^\/briefs\/(\d+)$/.exec(sub)) && method === 'POST') {
    need(V.canEdit(viewer))
    const old = await F.brief(m[1]); need(old)
    const f = await readBody(req) || {}
    const b = {
      ...old, topic: str(f.topic, 120), story: str(f.story, 400), names: linesOf(f.names, 30), unknown: linesOf(f.unknown, 50),
      established: linesOf(f.established, 100).map(cells).map(([date, fact, outlet, url]) => ({ date: date || null, fact: fact || '', outlet: outlet || '', url: httpUrl(url) })).filter(x => x.fact),
      misleading: linesOf(f.misleading, 50).map(cells).map(([version, sources_say, outlet, url]) => ({ version: version || '', sources_say: sources_say || '', outlet: outlet || '', url: httpUrl(url) })).filter(x => x.version),
    }
    if (!b.topic || !b.established.length) return sendPage(res, 400, V.brief({ ...ctx, b: old, error: 'A brief needs a name and at least one established fact.' }))
    await F.saveBrief(b, viewer.name)
    return redirect(res, `${s.base}/briefs/${old.id}?m=brief`)
  }

  if (method === 'GET' && sub === '/extension') return sendPage(res, 200, V.extension({ ...ctx, key: await keyOf(), release: extensionOf(req) }))
  if (method === 'POST' && sub === '/extension/key') { need(V.isOwner(viewer)); const newKey = await makeKey(viewer); return sendPage(res, 200, V.extension({ ...ctx, key: await keyOf(), release: extensionOf(req), newKey })) }
  if (method === 'POST' && sub === '/extension/key/remove') { need(V.isOwner(viewer)); return redirect(res, `${s.base}/extension?m=${await removeKey() ? 'keyremoved' : 'nokey'}`) }
  throw new NotFound()
}

const API = /^\/(score|check|check\/[^/]+|feedback|stats|health)$/
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://box')
  // the addresses the pages had at ola.cx/calm-filter
  const sub = url.pathname.replace(/^\/stories(?=\/|$)/, '/claims').replace(/^\/knowledge(?=\/|$)/, '/briefs'), method = req.method === 'HEAD' ? 'GET' : req.method
  try {
    if (method === 'OPTIONS') { res.writeHead(204, { ...CORS, 'Cache-Control': 'no-store' }); return res.end() }
    if (API.test(sub)) return await api(req, res, sub, method)
    return await site(req, res, sub, method, url)
  } catch (e) {
    if (e instanceof MembersOnly) return sendPage(res, 403, V.membersOnly({ site: siteOf(req), to: sub }))
    if (e instanceof NotFound) return API.test(sub) ? sendJson(res, 404, { error: 'not found' }) : sendPage(res, 404, V.notFound({ site: siteOf(req), viewer: viewerOf(req) }))
    log('error', sub, e?.stack || e)
    if (!res.headersSent) API.test(sub) ? sendJson(res, 500, { error: 'server error' }) : sendPage(res, 500, 'Something went wrong.')
    else res.end()
  }
})
server.requestTimeout = 60_000
server.headersTimeout = 20_000

await F.setUp()
const where = process.env.WORKSHOP_LISTEN || '8080'
if (/^\d+$/.test(where)) server.listen(Number(where), '127.0.0.1')
else { try { fs.unlinkSync(where) } catch {} server.listen(where) }
server.on('listening', () => log('News Check is listening'))
resume().catch(e => log('resume failed', e?.message || e))
trending.start()
