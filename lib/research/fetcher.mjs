// Getting files from the web for a collection, politely and safely. Our own code, not a model with a shell:
// - only http(s), only to public addresses: the name is resolved here and the connection goes to the address that was
//   checked, so a name cannot point somewhere private between the check and the request; every redirect is checked
//   the same way (private, loopback, link-local, multicast and other special ranges are refused);
// - robots.txt is read first on every site and kept to; one request at a time per site, at least DELAY apart, or the
//   site's crawl delay when longer;
// - a refusal (401, 403, 429, 503, a challenge or captcha page) stops all work on that site; nothing works around it;
// - a size cap per file (the download is cut off past it).
import http from 'node:http'
import https from 'node:https'
import dns from 'node:dns/promises'
import net from 'node:net'
import { COLLECT_DELAY_MS, COLLECT_ALLOW_HOSTS } from '../config.mjs'

export const USER_AGENT = 'Mozilla/5.0 (compatible; casbs-researcher/1.0; research library fetcher)'
const ROBOT_NAME = 'casbs-researcher'
const MAX_REDIRECTS = 5
const TIMEOUT_MS = 60_000

export class Refused extends Error {}       // the site said no: stop on this site
export class NotGot extends Error {}        // this one thing could not be got: go on
export class Barred extends NotGot {}       // the site's robots.txt asks robots not to read this address
export class NotFound extends NotGot {}     // the site says it is not there (404 or 410)
export class TooBig extends NotGot {}       // larger than the limit, so not downloaded

// ---- addresses
function v4Private(ip) {
  const [a, b] = ip.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) ||
    (a === 192 && b === 88 && ip.split('.')[2] === '99') || (a === 198 && b === 51) || (a === 203 && b === 0)
}
export function isPrivate(ip) {
  if (net.isIPv4(ip)) return v4Private(ip)
  if (!net.isIPv6(ip)) return true
  const x = ip.toLowerCase()
  const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mapped) return v4Private(mapped[1])
  return x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || /^ff/.test(x) || x.startsWith('64:ff9b') ||
    x.startsWith('2001:db8') || x.startsWith('2001:0db8') || /^::ffff:/.test(x) || /^::\d/.test(x) || x.startsWith('100::')
}

// the URL, checked: { url, address, family }. Throws NotGot with a plain reason.
export async function checkUrl(raw) {
  let u
  try { u = new URL(raw) } catch { throw new NotGot('not a web address') }
  if (!['http:', 'https:'].includes(u.protocol)) throw new NotGot('only http and https addresses are fetched')
  if (u.username || u.password) throw new NotGot('addresses with a name and password in them are not fetched')
  const allowed = COLLECT_ALLOW_HOSTS.has(u.host)
  if (u.port && !['80', '443'].includes(u.port) && !allowed) throw new NotGot('only the usual web ports are fetched')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  let addrs
  if (net.isIP(host)) addrs = [{ address: host, family: net.isIP(host) }]
  else {
    try { addrs = await dns.lookup(host, { all: true, verbatim: true }) } catch { throw new NotGot('the site\'s name does not resolve') }
  }
  if (!addrs.length) throw new NotGot('the site\'s name does not resolve')
  if (!allowed && addrs.some(a => isPrivate(a.address))) throw new NotGot('the address is not on the public internet')
  return { url: u, address: addrs[0].address, family: addrs[0].family }
}

// ---- one request, to the checked address, with a size cap. Returns { status, headers, body (Buffer), cut }.
export function request(target, maxBytes, headers = {}) {
  const { url, address, family } = target
  const mod = url.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const req = mod.request(url, {
      method: 'GET', timeout: TIMEOUT_MS,
      headers: { 'User-Agent': USER_AGENT, Accept: '*/*', 'Accept-Encoding': 'identity', ...headers },
      lookup: (_h, opts, cb) => opts?.all ? cb(null, [{ address, family }]) : cb(null, address, family),
    }, res => {
      const chunks = []; let size = 0, cut = false
      res.on('data', c => {
        size += c.length
        if (size > maxBytes) { cut = true; res.destroy(); return }
        chunks.push(c)
      })
      res.on('close', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), cut }))
      res.on('error', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), cut }))
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', e => reject(new NotGot(e.message === 'timeout' ? 'the site did not answer in time' : 'the site could not be reached')))
    req.end()
  })
}

// ---- robots.txt (RFC 9309): the group for our name, else for *; the longest matching rule wins, Allow on a tie
function parseRobots(text) {
  const groups = []; let cur = null, lastWasAgent = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim()
    const m = line.match(/^([\w-]+)\s*:\s*(.*)$/)
    if (!m) continue
    const key = m[1].toLowerCase(), val = m[2].trim()
    if (key === 'user-agent') {
      if (!lastWasAgent) { cur = { agents: [], rules: [], delay: 0 }; groups.push(cur) }
      cur.agents.push(val.toLowerCase()); lastWasAgent = true
    } else {
      lastWasAgent = false
      if (!cur) continue
      if (key === 'allow' || key === 'disallow') cur.rules.push({ allow: key === 'allow', path: val })
      else if (key === 'crawl-delay') cur.delay = Math.min(120, Number(val) || 0)
    }
  }
  const mine = groups.filter(g => g.agents.some(a => a !== '*' && ROBOT_NAME.startsWith(a)))
  const chosen = mine.length ? mine : groups.filter(g => g.agents.includes('*'))
  return { rules: chosen.flatMap(g => g.rules), delay: Math.max(0, ...chosen.map(g => g.delay)) }
}
function ruleMatches(rule, p) {
  if (!rule.path) return false
  const re = new RegExp('^' + rule.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'))
  return re.test(p)
}
export function robotsAllows(robots, url) {
  const p = url.pathname + url.search
  let best = null
  for (const r of robots.rules) if (ruleMatches(r, p) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r
  return !best || best.allow
}

// ---- a polite fetcher for one job: robots per site, the delay per site, a refusal stops a site.
// refused: the sites that refused earlier in the same job ({ origin: reason }), so a job that carries on after a
// restart does not ask them again; onRefuse(origin, reason) is told of each new refusal, to keep it.
export function politeFetcher({ log = () => {}, refused = {}, onRefuse = () => {} } = {}) {
  const sites = new Map()        // origin -> { robots, next, refused }
  for (const [origin, why] of Object.entries(refused)) sites.set(origin, { robots: null, next: 0, refused: why })
  const refuse = (s, origin, why) => { s.refused = why; onRefuse(origin, why); return new Refused(why) }
  const wait = ms => new Promise(r => setTimeout(r, ms))

  async function turn(origin) {
    const s = sites.get(origin)
    const now = Date.now()
    if (s.next > now) await wait(s.next - now)
    s.next = Date.now() + Math.max(COLLECT_DELAY_MS, s.robots ? s.robots.delay * 1000 : 0)
  }
  async function site(url) {
    const origin = url.origin
    let s = sites.get(origin)
    if (s) { if (s.refused) throw new Refused(s.refused); return s }
    s = { robots: null, next: 0, refused: null }
    sites.set(origin, s)
    const target = await checkUrl(`${origin}/robots.txt`)
    await turn(origin)
    let r
    try { r = await request(target, 512 * 1024) } catch (e) { throw refuse(s, origin, 'its robots.txt could not be read, so the site was left alone') }
    if (r.status >= 500 || r.status === 429) throw refuse(s, origin, `its robots.txt answered ${r.status}, so the site was left alone`)
    s.robots = r.status >= 200 && r.status < 300 ? parseRobots(r.body.toString('utf8')) : { rules: [], delay: 0 }
    log('robots', origin, r.status, s.robots.rules.length, s.robots.delay)
    return s
  }

  // GET a URL, following checked redirects. Returns { url (final), status, type, body }.
  async function get(raw, maxBytes) {
    let target = await checkUrl(raw)
    for (let hop = 0; ; hop++) {
      const s = await site(target.url)
      if (!robotsAllows(s.robots, target.url)) throw new Barred('the site\'s robots.txt asks robots not to read this address')
      await turn(target.url.origin)
      const r = await request(target, maxBytes)
      log('get', target.url.href, r.status, r.body.length)
      if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location) {
        if (hop >= MAX_REDIRECTS) throw new NotGot('too many redirects')
        target = await checkUrl(new URL(r.headers.location, target.url).href)
        continue
      }
      if ([401, 403, 429, 503].includes(r.status)) {
        throw refuse(s, target.url.origin, r.status === 429 ? 'the site asked us to slow down (429), so work there stopped'
          : r.status === 503 ? 'the site was unavailable or refused (503), so work there stopped'
          : `the site refused access (${r.status}), so work there stopped`)
      }
      if (r.status === 404 || r.status === 410) throw new NotFound('the site says it is not there (404)')
      if (r.status < 200 || r.status >= 300) throw new NotGot(`the site answered ${r.status}`)
      if (r.cut) throw new TooBig(`larger than ${Math.round(maxBytes / 1e6)} MB, so it was not downloaded`)
      const type = String(r.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
      if (type === 'text/html' && looksLikeChallenge(r.body)) throw refuse(s, target.url.origin, 'the site showed a check for robots (a challenge or captcha), so work there stopped')
      return { url: target.url.href, status: r.status, type, body: r.body }
    }
  }
  return { get }
}

function looksLikeChallenge(body) {
  const t = body.subarray(0, 60_000).toString('utf8').toLowerCase()
  return /captcha|cf-chl|challenge-platform|just a moment\.\.\.|attention required!|are you a robot|verify you are human|ddos protection by/.test(t)
}
