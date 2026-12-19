// The one way out to the internet for a Builder project whose network is on (lib/builder/network.mjs): an HTTP
// CONNECT proxy on a unix socket of the server, mounted into that project's computer as /workshop/out.sock. The
// computer itself still has no network interface (--network none): this socket is all it can reach, and this code
// decides where a connection goes, never the computer:
//   - only CONNECT, only to ports 443 and 80;
//   - the name is resolved here, and the connection goes to the address checked, so a name cannot point somewhere else
//     between the check and the connection;
//   - refused when any address the name has is not on the public internet: loopback, the private ranges (10/8,
//     172.16/12, 192.168/16, which holds the computers' own network 192.168.64/24), link-local, 100.64/10 (Tailscale's
//     addresses are in it), multicast and the other special ranges, IPv6 unique-local (Tailscale's fd7a:115c:a1e0::/48)
//     and link-local, IPv4 inside IPv6 (mapped, NAT64, 6to4, Teredo) by the IPv4 inside; and any address of this server
//     itself or in one of its own networks (the server may have a public address, and the machines beside it);
//   - at most 32 connections at once per project, 10 seconds to connect, closed after 5 minutes with nothing sent.
// It logs a refusal (the name and port asked for, never anything sent) and nothing else.
import net from 'node:net'
import dns from 'node:dns/promises'
import os from 'node:os'
import { isPrivate } from '../research/fetcher.mjs'

const PORTS = new Set([443, 80])
const MAX_OPEN = 32, IDLE_MS = 5 * 60_000, CONNECT_MS = 10_000, HEAD_MAX = 8192
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'egress', ...a)

// ---- addresses
const v4num = ip => ip.split('.').reduce((n, x) => n * 256 + Number(x), 0)
function v6big(ip) {
  let [head, tail] = ip.split('::')
  const parse = s => s ? s.split(':').flatMap(p => p.includes('.') ? [v4num(p) >>> 16, v4num(p) & 0xffff] : [parseInt(p, 16)]) : []
  const h = parse(head), t = tail === undefined ? [] : parse(tail)
  const parts = tail === undefined ? h : [...h, ...Array(8 - h.length - t.length).fill(0), ...t]
  return parts.reduce((n, x) => (n << 16n) | BigInt(x), 0n)
}
const big4 = n => [Number(n >> 24n & 255n), Number(n >> 16n & 255n), Number(n >> 8n & 255n), Number(n & 255n)].join('.')
// the IPv4 address an IPv6 address carries, or null: mapped ::ffff:a.b.c.d, NAT64 64:ff9b::/96, 6to4 2002::/16, Teredo 2001::/32
function inner4(ip) {
  const n = v6big(ip)
  if (n >> 32n === 0xffffn || n >> 32n === 0n) return big4(n & 0xffffffffn)
  if (n >> 32n === 0x0064ff9b0000000000000000n) return big4(n & 0xffffffffn)
  if (n >> 112n === 0x2002n) return big4(n >> 80n & 0xffffffffn)
  if (n >> 96n === 0x20010000n) return big4(~n & 0xffffffffn)
  return null
}
function inNet(ip, cidr) {
  const [base, bits] = cidr.split('/'), b = Number(bits)
  if (net.isIPv4(ip) && net.isIPv4(base)) return b === 0 || (v4num(ip) >>> (32 - b)) === (v4num(base) >>> (32 - b))
  if (net.isIPv6(ip) && net.isIPv6(base)) return b === 0 || (v6big(ip) >> BigInt(128 - b)) === (v6big(base) >> BigInt(128 - b))
  return false
}
// this server's own addresses and networks, read again for every connection (an interface can come and go)
const ownNets = () => Object.values(os.networkInterfaces()).flat().filter(Boolean).map(a => a.cidr || `${a.address}/${a.family === 'IPv4' ? 32 : 128}`)
/** A sentence when the address may not be reached from a project's computer, else ''. */
export function refused(ip) {
  const x = String(ip).toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '')
  if (!net.isIP(x)) return 'not an address'
  if (net.isIPv6(x)) {
    const v4 = inner4(x)
    if (v4) return refused(v4) || ''
    if (inNet(x, 'fc00::/7')) return 'a private address'
    if (inNet(x, 'fe80::/10') || inNet(x, 'ff00::/8') || inNet(x, '2001:db8::/32') || inNet(x, '100::/64')) return 'a special address'
  }
  if (isPrivate(x)) return 'not on the public internet'
  if (ownNets().some(c => inNet(x, c))) return "this server's own network"
  return ''
}

// ---- the proxy
/** A proxy server listening on the unix socket `sock` for the project `pid` (for the log). */
export function egressServer(pid) {
  let open = 0
  const server = net.createServer({ allowHalfOpen: false, pauseOnConnect: false }, inside => {
    if (open >= MAX_OPEN) return inside.destroy()
    open++
    let outside = null, closed = false, head = Buffer.alloc(0)
    const close = () => { if (closed) return; closed = true; open--; inside.destroy(); outside?.destroy() }
    const say = (status, words) => { if (!closed) inside.end(`HTTP/1.1 ${status}\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\n${words}\n`); setTimeout(close, 100) }
    inside.setTimeout(IDLE_MS, close)
    inside.on('error', close)
    inside.on('close', close)
    const timer = setTimeout(() => say('408 Request Timeout', 'No request came.'), CONNECT_MS)
    const onData = async chunk => {
      head = Buffer.concat([head, chunk])
      const end = head.indexOf('\r\n\r\n')
      if (end < 0) { if (head.length > HEAD_MAX) { clearTimeout(timer); say('431 Request Header Fields Too Large', 'The request is too long.') } return }
      inside.off('data', onData)
      inside.pause()
      clearTimeout(timer)
      const rest = head.subarray(end + 4)
      const m = /^CONNECT ([^\s:]+|\[[0-9a-fA-F:.]+\]):(\d{1,5}) HTTP\/1\.[01]\r\n/.exec(head.subarray(0, end + 2).toString('latin1'))
      if (!m) return say('405 Method Not Allowed', 'Only CONNECT to a public address on port 443 or 80 goes out of this computer.')
      const host = m[1].replace(/^\[|\]$/g, ''), port = Number(m[2])
      if (!PORTS.has(port)) { log('refused', pid, `${host}:${port}`, 'port'); return say('403 Forbidden', `Refused: port ${port}. Only 443 and 80 go out.`) }
      let addrs
      try { addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true, verbatim: true }) } catch { return say('502 Bad Gateway', `The name ${host} does not resolve.`) }
      addrs.sort((a, b) => (net.isIPv4(b.address) ? 1 : 0) - (net.isIPv4(a.address) ? 1 : 0))      // IPv4 first
      const bad = addrs.map(a => refused(a.address)).find(Boolean)
      if (!addrs.length || bad) { log('refused', pid, `${host}:${port}`, bad || 'no address'); return say('403 Forbidden', `Refused: ${host} is ${bad || 'not an address'}.`) }
      if (closed) return
      outside = net.connect({ host: addrs[0].address, port, timeout: CONNECT_MS })
      outside.once('timeout', () => say('504 Gateway Timeout', `${host} did not answer.`))
      outside.once('error', () => say('502 Bad Gateway', `${host} could not be reached.`))
      outside.once('connect', () => {
        if (closed) return outside.destroy()
        outside.setTimeout(IDLE_MS, close)
        outside.removeAllListeners('timeout'); outside.removeAllListeners('error')
        outside.on('error', close); outside.on('close', close); outside.on('timeout', close)
        inside.write('HTTP/1.1 200 Connection established\r\n\r\n')
        if (rest.length) outside.write(rest)
        inside.pipe(outside); outside.pipe(inside)
        inside.resume()
      })
    }
    inside.on('data', onData)
  })
  server.maxConnections = MAX_OPEN * 2
  return server
}
