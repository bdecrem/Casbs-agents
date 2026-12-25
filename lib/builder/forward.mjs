// The way in from outside to a Builder project's own server (Bart, Dec 18: "a way for the outside world (the Calm
// Filter Chrome extension and the website's visitors) to reach the box"): https://<workshop>/site/<name>/...
// is forwarded, by this server and nobody else, to the server the project runs in its computer (127.0.0.1:8080 there,
// through the desk socket of lib/builder/network.mjs). Only for a Builder project with the network switch on; for any
// other address under /site/ the answer is the site's own 404, the same as for a project that does not exist.
// /site/<project public id>/... is the same site, for good: the Chrome extension people have holds that address. The
// site is told the one the visitor came by, so they stay on it.
//
// What goes in: the method, the address below /site/<name>, the query, and only these headers of the request:
// content-type, content-length, accept, accept-language, user-agent, if-none-match, if-modified-since, x-calm-key,
// authorization. Never the Cookie (the Workshop's sign-in), never anything the Workshop knows but these:
//   x-workshop-base      /site/<name>, or /site/<id> for a visitor who came by that
//   x-workshop-address   the same, as a full address
//   x-workshop-project   the project's name (URI-encoded)
//   x-workshop-user, x-workshop-name (URI-encoded), x-workshop-role (owner, editor or member)
//                        only for a signed-in member of the project, and for anything but GET only when the request
//                        came from the Workshop's own pages (the Origin rule of the site's own forms, so another site
//                        cannot act as a member)
//   x-workshop-downloads what this visitor may download (downloads.mjs), URI-encoded JSON:
//                        [{ slug, name, version, file, size, made_at, address }]
// Limits: 1 MB in, 8 MB out, 60 seconds; 32 requests at once to one project. When nothing answers in the computer, a
// plain 502 ("This site is not running right now."); when it takes too long, 504.
//
// What comes out: the status, the body, and only these headers: content-type (JavaScript is never passed: it comes
// out as text/plain, so nothing the project's code writes can run as a script on the Workshop's address),
// content-length, cache-control, etag, last-modified, content-disposition, access-control-allow-*,
// access-control-max-age, and Location only when it points under that same address. Never Set-Cookie. Every answer carries
// the site's security headers with a stricter policy than the Workshop's own pages: no script at all, no frames, forms
// only to this site.
import http from 'node:http'
import { ORIGIN } from '../config.mjs'
import { sameOrigin, SECURITY_HEADERS } from '../http.mjs'
import { projectByPid, roleOf } from '../projects.mjs'
import { isOn, pidOfSite, siteSocket } from './network.mjs'
import { offered, addressOf } from './downloads.mjs'
import { storeFor } from '../research/store.mjs'

export const PREFIX = '/site/'
const IN_MAX = 1024 ** 2, OUT_MAX = 8 * 1024 ** 2, TIME_MS = 60_000, AT_ONCE = 32
const IN_HEADERS = ['content-type', 'content-length', 'accept', 'accept-language', 'user-agent', 'if-none-match', 'if-modified-since', 'x-calm-key', 'authorization']
const OUT_HEADERS = ['content-type', 'content-length', 'cache-control', 'etag', 'last-modified', 'content-disposition', 'access-control-allow-origin', 'access-control-allow-methods', 'access-control-allow-headers', 'access-control-max-age']
const CSP = ["default-src 'none'", "script-src 'none'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'", "connect-src 'none'",
  "form-action 'self'", "frame-ancestors 'none'", "base-uri 'none'", "object-src 'none'"].join('; ')
const HEADERS = { ...SECURITY_HEADERS, 'Content-Security-Policy': CSP }
const busy = new Map()
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'forward', ...a)

const plain = (res, status, text) => { if (res.headersSent) return res.destroy(); res.writeHead(status, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(`${text}\n`) }

/** The project, the start of the address and the rest of it, when it is under /site/ and that project's site is on, else null. */
export function siteOf(pathname) {
  const m = /^\/site\/([A-Za-z0-9_-]{1,60})(\/.*)?$/.exec(pathname)
  if (!m) return null
  const project = projectByPid(m[1]) || projectByPid(pidOfSite(m[1]))
  if (!project || project.type !== 'builder' || !isOn(project.public_id)) return null
  return { project, base: `${PREFIX}${m[1]}`, sub: m[2] || '/' }
}

/** Forwards the request. `user` is the signed-in person or null. Returns false when the address is not a site's. */
export function forward(req, res, url, user) {
  const s = siteOf(url.pathname)
  if (!s) return false
  const { project, base, sub } = s, pid = project.public_id
  const sock = siteSocket(pid)
  if (!sock) { plain(res, 502, 'This site is not running right now.'); return true }
  if ((busy.get(pid) || 0) >= AT_ONCE) { plain(res, 503, 'This site is busy. Try again in a moment.'); return true }
  if (Number(req.headers['content-length'] || 0) > IN_MAX) { plain(res, 413, 'The request is too large.'); return true }

  const headers = {}
  for (const h of IN_HEADERS) if (req.headers[h] !== undefined) headers[h] = req.headers[h]
  headers['x-workshop-base'] = base
  headers['x-workshop-address'] = `${ORIGIN}${base}`
  headers['x-workshop-project'] = encodeURIComponent(project.name)
  const role = user ? roleOf(project.id, user.id) : null
  if (role && (req.method === 'GET' || req.method === 'HEAD' || sameOrigin(req))) {
    headers['x-workshop-user'] = String(user.id)
    headers['x-workshop-name'] = encodeURIComponent(user.name)
    headers['x-workshop-role'] = role
  }
  const list = offered(storeFor(pid), !!headers['x-workshop-role']).slice(0, 20).map(d => ({ slug: d.slug, name: d.name, version: d.release.version, file: d.release.file, size: d.release.size, made_at: d.release.made_at, address: addressOf(project, d.slug) }))
  if (list.length) headers['x-workshop-downloads'] = encodeURIComponent(JSON.stringify(list))
  busy.set(pid, (busy.get(pid) || 0) + 1)
  let done = false
  const finish = () => { if (done) return; done = true; busy.set(pid, busy.get(pid) - 1) }
  res.on('close', finish)

  const out = http.request({ socketPath: sock, method: req.method, path: `${sub}${url.search}`, headers: { ...headers, host: 'site', connection: 'close' }, timeout: TIME_MS }, up => {
    const h = { ...HEADERS }
    for (const k of OUT_HEADERS) if (up.headers[k] !== undefined) h[k] = up.headers[k]
    const type = String(h['content-type'] || '')
    if (/javascript|ecmascript|wasm/i.test(type) || !type) h['content-type'] = 'text/plain; charset=utf-8'
    const loc = up.headers.location
    if (loc && (loc === base || loc.startsWith(`${base}/`) || loc.startsWith(`${base}?`))) h.location = loc
    let size = 0
    res.writeHead(up.statusCode, h)
    up.on('data', c => { size += c.length; if (size > OUT_MAX) { up.destroy(); res.destroy() } })
    up.pipe(res)
    up.on('error', () => res.destroy())
  })
  out.on('timeout', () => { out.destroy(); plain(res, 504, 'This site took too long to answer.') })
  out.on('error', e => { if (!res.headersSent) { if (e.code !== 'ECONNRESET' || !out.destroyed) log(pid, e.code || e.message); plain(res, 502, 'This site is not running right now.') } else res.destroy() })
  let size = 0
  req.on('data', c => { size += c.length; if (size > IN_MAX) { out.destroy(); plain(res, 413, 'The request is too large.') } })
  req.pipe(out)
  return true
}
