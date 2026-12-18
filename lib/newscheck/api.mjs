// The address a News Check project gives the Calm Filter Chrome extension: https://<site>/newscheck/<project id>,
// with the contract of Calm Filter's check server (hilma apps/calm-filter/server/server.mjs), so the extension only
// needs its address and key changed:
//   POST /check     { claim, post: { url, author, text, quoted, time } } -> the finished claim, or { id, status: "checking" }
//   GET  /check/:id -> the claim as it stands
//   POST /feedback  { id, note } -> { ok: true }   (a reader's "Wrong? Tell us", kept as a review on the story)
// Every request carries the project's key in the header x-calm-key (or Authorization: Bearer). These requests are
// answered here, before the site's own routes: they use no cookie and no session, so the Origin and form-token rules
// for the site's forms (server.mjs handle) are not touched, and nothing here is reachable with a person's sign-in.
// Answers allow any origin (CORS *), as the mini's server did. A wrong or missing key, or a project that is not a Fact
// Checker, gets 401 with nothing about whether the project exists.
import { SECURITY_HEADERS } from '../http.mjs'
import { projectByPid } from '../projects.mjs'
import { userById } from '../auth.mjs'
import { storeFor } from '../research/store.mjs'
import { keyUser } from './keys.mjs'
import * as F from './store.mjs'
import { answerClaim, Refused } from './check.mjs'

export const PREFIX = '/newscheck/'
const CLAIM_MAX = 1000, BODY_MAX = 64 * 1024
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type, x-calm-key, authorization', 'Access-Control-Max-Age': '600' }
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'newscheck api', ...a)

function send(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj))
  res.writeHead(status, { ...SECURITY_HEADERS, ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' })
  res.end(body)
}
async function body(req) {
  if (Number(req.headers['content-length'] || 0) > BODY_MAX) return null
  let size = 0; const chunks = []
  for await (const c of req) { size += c.length; if (size > BODY_MAX) return null; chunks.push(c) }
  try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); return v && typeof v === 'object' ? v : null } catch { return null }
}
const str = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : ''

/** Answers a request under /newscheck/. */
export async function handle(req, res, url) {
  try {
    const m = /^\/newscheck\/([\w-]+)\/(check|check\/([\w-]+)|feedback|stats)$/.exec(url.pathname)
    if (req.method === 'OPTIONS') { res.writeHead(204, { ...CORS, 'Cache-Control': 'no-store' }); return res.end() }
    if (!m) return send(res, 404, { error: 'not found' })
    const project = projectByPid(m[1])
    const auth = String(req.headers.authorization || '')
    const given = String(req.headers['x-calm-key'] || (auth.startsWith('Bearer ') ? auth.slice(7) : ''))
    const userId = project && project.type === 'newscheck' ? keyUser(project, given) : null
    const user = userId ? userById(userId) : null
    if (!user) return send(res, 401, { error: 'unauthorized' })
    const store = storeFor(project.public_id)
    const method = req.method === 'HEAD' ? 'GET' : req.method

    if (m[2] === 'check' && method === 'POST') {
      const b = await body(req)
      if (!b) return send(res, 400, { error: 'send JSON' })
      const claim = str(b.claim, CLAIM_MAX + 1)
      if (!claim) return send(res, 400, { error: 'claim required' })
      if (claim.length > CLAIM_MAX) return send(res, 400, { error: 'claim too long' })
      const p = b.post && typeof b.post === 'object' ? b.post : {}
      const post = { url: str(p.url, 1000), author: str(p.author, 200), text: str(p.text, 4000), quoted: str(p.quoted, 4000), time: str(p.time, 60) }
      try {
        const c = await answerClaim({ project, user, claim, post, cameFrom: 'extension' })
        const r = F.record(c)
        return send(res, 200, r.status === 'checking' ? { id: r.id, status: 'checking' } : r)
      } catch (e) {
        if (e instanceof Refused) return send(res, 429, { error: 'the allowance for this month is used up' })
        throw e
      }
    }
    if (m[3] && method === 'GET') {
      const c = F.claimByUid(store, m[3])
      return c ? send(res, 200, F.record(c)) : send(res, 404, { error: 'not found' })
    }
    if (m[2] === 'feedback' && method === 'POST') {
      const b = await body(req)
      if (!b) return send(res, 400, { error: 'send JSON' })
      const c = F.claimByUid(store, str(b.id, 80))
      if (!c) return send(res, 404, { error: 'not found' })
      const note = str(b.note, 2000)
      if (!note) return send(res, 400, { error: 'note required' })
      F.addReview(store, c.id, { kind: 'reader', note })
      return send(res, 200, { ok: true })
    }
    if (m[2] === 'stats' && method === 'GET') return send(res, 200, { claims: F.counts(store) })
    return send(res, 405, { error: 'method not allowed' })
  } catch (e) {
    log('error', url.pathname, e?.stack || e)
    if (!res.headersSent) send(res, 500, { error: 'server error' })
    else res.end()
  }
}
