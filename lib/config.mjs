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

// ---- Researcher
export const PROJECTS_DIR = path.join(DATA, 'projects')

// Owners (Bart and Luke): the emails, comma-separated. Owners see the owner pages, set the Claude model per project,
// change users' monthly limits and approve large jobs. Empty means nobody is an owner.
export const OWNERS = new Set(String(process.env.CASBS_AGENTS_OWNERS || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean))
for (const e of OWNERS) if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail(`CASBS_AGENTS_OWNERS has "${e}", which is not an email address`)

// Claude: the plan token is read from this file at every call (never printed). Unset: the chat says the assistant
// is not connected. CLAUDE_URL points the app at a stand-in for checks (check/fake-claude.mjs).
export const CLAUDE_TOKEN_FILE = process.env.CASBS_AGENTS_CLAUDE_TOKEN_FILE || ''
export const CLAUDE_URL = process.env.CASBS_AGENTS_CLAUDE_URL || 'https://api.anthropic.com/v1/messages'
try { new URL(CLAUDE_URL) } catch { fail(`CASBS_AGENTS_CLAUDE_URL "${CLAUDE_URL}" is not a URL`) }

// The largest upload in one request, in MB
export const UPLOAD_MB = Number(process.env.CASBS_AGENTS_UPLOAD_MB || 200)
if (!(UPLOAD_MB > 0)) fail('CASBS_AGENTS_UPLOAD_MB must be a positive number')

export const DEFAULT_CLAUDE_LIMIT = 100_000_000      // tokens per user per month
export const APPROVAL_TOKENS = 50_000_000            // a job estimated above this waits for an owner

export const SESSION_DAYS = 30
export const INVITE_DAYS = 14
export const RESET_HOURS = 1
export const LOCK_TRIES = 10
export const LOCK_MINUTES = 10
export const MIN_PASSWORD = 10
