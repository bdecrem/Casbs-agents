// Request and response helpers: headers on every answer, cookies, form bodies, the Origin check, static files.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ORIGINS, SECURE, TRUST_PROXY, SESSION_DAYS } from './config.mjs'

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

// No inline script or style anywhere: every script and stylesheet is a file under /static.
const CSP = ["default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'",
  "connect-src 'self'", "form-action 'self'", "frame-ancestors 'none'", "base-uri 'none'", "object-src 'none'"].join('; ')
export const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  ...(SECURE ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
}

export function sendHtml(res, status, html, headers = {}) {
  const body = Buffer.from(html)
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', ...headers })
  res.end(res.req.method === 'HEAD' ? undefined : body)
}
export function sendText(res, status, text, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
  res.end(text)
}
// after a POST: 303 so the browser follows with a GET
export function redirect(res, location, headers = {}) {
  res.writeHead(303, { ...SECURITY_HEADERS, Location: location, 'Cache-Control': 'no-store', ...headers })
  res.end()
}

// ---- cookies. Over https the session cookie gets the __Host- prefix (Secure, Path=/, no Domain).
export const SESSION_COOKIE = SECURE ? '__Host-casbs_agents' : 'casbs_agents'
export const FORM_COOKIE = SECURE ? '__Host-casbs_agents_form' : 'casbs_agents_form'
export function readCookies(req) {
  const out = {}
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim()
  }
  return out
}
const cookie = (name, value, maxAge) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${SECURE ? '; Secure' : ''}`
export const sessionCookie = token => cookie(SESSION_COOKIE, token, SESSION_DAYS * 86400)
export const lookCookie = (name, value) => cookie(name, value, 365 * 86400)
export const clearSessionCookie = () => cookie(SESSION_COOKIE, '', 0)
export const formCookie = token => cookie(FORM_COOKIE, token, 2 * 3600)

// ---- the client's address: the socket's, or behind a trusted proxy the first X-Forwarded-For entry
export function clientIp(req) {
  if (TRUST_PROXY) {
    const f = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
    if (f) return f.slice(0, 64)
  }
  return req.socket.remoteAddress || ''
}

// ---- a state-changing request must come from our own pages: Origin, or failing that Referer, must be one of ours
export function sameOrigin(req) {
  const o = req.headers.origin
  if (o) return ORIGINS.includes(o)
  const r = req.headers.referer
  if (!r) return false
  try { return ORIGINS.includes(new URL(r).origin) } catch { return false }
}

// ---- form bodies (application/x-www-form-urlencoded), at most 64 KB. A form that carries a long text a person wrote
// (a route with `long`: the notes for a review, lib/reviewer/routes.mjs) may be LONG_FORM_KB: a character outside Latin
// script is nine bytes in a form, so 30,000 of them are 270 KB, and what the route refuses as too long it must first
// have read, to keep it for the person (Claudia, Dec 27: 8,000 Chinese characters were "too large", and lost).
export const LONG_FORM_KB = 2048
export async function readForm(req, { long = false } = {}) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim()
  if (type !== 'application/x-www-form-urlencoded') throw new HttpError(415, 'Send the form as a web form.')
  let size = 0; const chunks = []
  for await (const c of req) {
    size += c.length
    if (!long && size > 64 * 1024) throw new HttpError(413, 'That form is too large.')
    if (size > LONG_FORM_KB * 1024) throw new HttpError(413, 'That is more text than the page can take at once. Go back and shorten it.')
    chunks.push(c)
  }
  const out = {}
  for (const [k, v] of new URLSearchParams(Buffer.concat(chunks).toString('utf8'))) out[k] = v
  return out
}

// ---- one part of a file sent in parts: the raw bytes (application/octet-stream), at most maxBytes; the form token
// comes in the X-CSRF-Token header
export async function readRaw(req, maxBytes) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim()
  if (type !== 'application/octet-stream') throw new HttpError(415, 'Send the part as bytes.')
  if (Number(req.headers['content-length'] || 0) > maxBytes) throw new HttpError(413, 'That part is too large.')
  let size = 0; const chunks = []
  for await (const c of req) { size += c.length; if (size > maxBytes) throw new HttpError(413, 'That part is too large.'); chunks.push(c) }
  return Buffer.concat(chunks)
}

// ---- file uploads (multipart/form-data), at most maxBytes in all. Returns { fields, files: [{ field, filename, mime, data }] }.
export async function readMultipart(req, maxBytes) {
  const type = String(req.headers['content-type'] || '')
  const b = type.match(/^multipart\/form-data;.*\bboundary=(?:"([^"]+)"|([^\s;]+))/i)
  if (!b) throw new HttpError(415, 'Send the files with the upload form.')
  if (Number(req.headers['content-length'] || 0) > maxBytes) throw new HttpError(413, `That is more than ${Math.round(maxBytes / 1024)} KB, the most this form can send at once without JavaScript. Send fewer files at a time, or use a browser with JavaScript on for larger files.`)
  let size = 0; const chunks = []
  for await (const c of req) {
    size += c.length
    if (size > maxBytes) throw new HttpError(413, `That is more than ${Math.round(maxBytes / 1024)} KB, the most this form can send at once without JavaScript. Send fewer files at a time, or use a browser with JavaScript on for larger files.`)
    chunks.push(c)
  }
  const body = Buffer.concat(chunks)
  const delim = Buffer.from(`--${b[1] || b[2]}`)
  const fields = {}, files = []
  let pos = body.indexOf(delim)
  while (pos >= 0) {
    let start = pos + delim.length
    if (body.subarray(start, start + 2).toString() === '--') break
    start += 2                                            // CRLF after the boundary
    const next = body.indexOf(delim, start)
    if (next < 0) break
    const part = body.subarray(start, next - 2)            // CRLF before the next boundary
    const split = part.indexOf('\r\n\r\n')
    if (split >= 0) {
      const head = part.subarray(0, split).toString('utf8')
      const data = part.subarray(split + 4)
      const disp = head.match(/content-disposition:[^\r\n]*/i)?.[0] || ''
      const name = disp.match(/\bname="([^"]*)"/i)?.[1]
      const filename = disp.match(/\bfilename="([^"]*)"/i)?.[1]
      const mime = head.match(/content-type:\s*([^\r\n;]+)/i)?.[1]?.trim() || ''
      if (name && filename !== undefined) { if (filename && data.length) files.push({ field: name, filename, mime, data }) }
      else if (name) fields[name] = data.toString('utf8')
    }
    pos = next
  }
  return { fields, files }
}

// ---- static files from public/
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const TYPES = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' }
export function sendStatic(req, res, rel) {
  const file = path.normalize(path.join(PUBLIC, rel))
  if (!file.startsWith(PUBLIC + path.sep)) return false
  let st
  try { st = fs.statSync(file) } catch { return false }
  if (!st.isFile()) return false
  const type = TYPES[path.extname(file).toLowerCase()]
  if (!type) return false
  res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': type, 'Content-Length': st.size,
    'Cache-Control': rel.startsWith('fonts/') ? 'public, max-age=31536000, immutable' : 'public, max-age=300' })
  if (req.method === 'HEAD') { res.end(); return true }
  fs.createReadStream(file).pipe(res)
  return true
}
