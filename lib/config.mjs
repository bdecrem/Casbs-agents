// Settings, read from the environment only. A missing or malformed required setting stops the server at start.
import path from 'node:path'
import fs from 'node:fs'

function fail(msg) {
  console.error(`casbs-agents: ${msg}`)
  process.exit(1)
}

export const PORT = Number(process.env.PORT || 4810)
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) fail(`PORT "${process.env.PORT}" is not a port number`)

export const DATA = path.resolve(process.env.CASBS_AGENTS_DATA || './data')
fs.mkdirSync(DATA, { recursive: true })
export const DB_FILE = path.join(DATA, 'casbs-agents.db')

// The public address people type, e.g. https://agents.example.org or http://localhost:4810. Links the server
// prints use it, POSTs must come from it, and an https origin makes the session cookie Secure.
const rawOrigin = process.env.CASBS_AGENTS_ORIGIN
if (!rawOrigin) fail('CASBS_AGENTS_ORIGIN is not set. Locally: CASBS_AGENTS_ORIGIN=http://localhost:4810 node server.mjs')
let origin
try { origin = new URL(rawOrigin) } catch { fail(`CASBS_AGENTS_ORIGIN "${rawOrigin}" is not a URL`) }
if (!['http:', 'https:'].includes(origin.protocol)) fail('CASBS_AGENTS_ORIGIN must start with http:// or https://')
if (origin.pathname !== '/' || origin.search || origin.hash) fail('CASBS_AGENTS_ORIGIN must be an origin only, without a path')
export const ORIGIN = origin.origin
export const SECURE = origin.protocol === 'https:'

// Behind the tunnel the client's address comes from X-Forwarded-For; read it only when the proxy is trusted.
const trust = process.env.CASBS_AGENTS_TRUST_PROXY
if (trust && trust !== '1' && trust !== '0') fail('CASBS_AGENTS_TRUST_PROXY must be 1 or 0')
export const TRUST_PROXY = trust === '1'

export const SESSION_DAYS = 30
export const INVITE_DAYS = 14
export const RESET_HOURS = 1
export const LOCK_TRIES = 10
export const LOCK_MINUTES = 10
export const MIN_PASSWORD = 10
