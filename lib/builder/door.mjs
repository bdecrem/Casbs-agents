// The door: a Builder project's narrow way to its own data and to Claude, for code running in its computer with the
// network on (lib/builder/network.mjs). An HTTP server on a unix socket of the server, mounted into that one
// computer as /workshop/door.sock. Two requests, and nothing else:
//
//   POST /db      { sql, params } or { batch: [{ sql, params }, ...] } (one transaction)
//                 -> { results: [{ rows } | { changes, lastId }] }
//     Runs on the project's own file (lib/research/store.mjs, the one in the nightly backup), through a connection of
//     its own with an authorizer: only tables whose names start with app_ (and their full-text tables) may be read,
//     written, made, changed or dropped; no other table of the project's, no PRAGMA (but the one SQLite's full-text
//     search reads itself), no ATTACH, no trigger or view, no temporary objects, no transaction left open. 64 MB
//     at most in one answer.
//   POST /claude  { user, step, request: { model, effort, system, tools, messages, maxTokens } }
//     -> { content, stop_reason, usage, model }
//     One call through lib/research/claude.mjs on the server's own sign-in (the computer never holds a key or token),
//     recorded with recordUsage() for `user`, who must be a member of this project and not over their allowance
//     (429 { error } when they are). At most 4 at once per project (429 { error, busy: true }: ask again shortly). { user, check: true } only asks whether they may.
//
// Errors answer { error } in plain words. Nothing from here reaches another project: the door knows its project.
import http from 'node:http'
import { DatabaseSync, constants as C } from 'node:sqlite'
import { storeFor, dbFile } from '../research/store.mjs'
import { projectByPid, membersOf, overLimit, recordUsage, STEPS } from '../projects.mjs'
import { userById } from '../auth.mjs'
import { callClaude, ClaudeError } from '../research/claude.mjs'

const ROWS_BYTES = 64 * 1024 ** 2        // the most one answer holds; by size, not by rows, so an app does not break the day its table grows
const BODY_MAX = 16 * 1024 ** 2, SQL_MAX = 100_000, BATCH_MAX = 200, CLAUDE_AT_ONCE = 4
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'door', ...a)

// ---- the project's file, as the computer may see it
const isApp = name => typeof name === 'string' && /^app_[a-z0-9_]+$/i.test(name)
const SCHEMA = new Set(['sqlite_master', 'sqlite_schema'])
const conns = new Map()          // pid -> { db, tx: flag the door sets around its own BEGIN and COMMIT }
function connFor(pid) {
  let c = conns.get(pid)
  if (c) return c
  storeFor(pid)                  // made and brought up to date by the server first
  const db = new DatabaseSync(dbFile(pid))
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON')
  c = { db, tx: false }
  const ok = C.SQLITE_OK, no = C.SQLITE_DENY
  db.setAuthorizer((code, a, b, dbName) => {
    if (dbName && dbName !== 'main') return no
    switch (code) {
      case C.SQLITE_SELECT: case C.SQLITE_RECURSIVE: case C.SQLITE_FUNCTION: return ok
      case C.SQLITE_READ: case C.SQLITE_INSERT: case C.SQLITE_UPDATE: case C.SQLITE_DELETE:
        // sqlite_master is written by SQLite itself when an app_ table is made; written by hand SQLite refuses it
        return isApp(a) || SCHEMA.has(a) ? ok : no
      case C.SQLITE_CREATE_TABLE: case C.SQLITE_DROP_TABLE: return isApp(a) ? ok : no
      case C.SQLITE_CREATE_INDEX: case C.SQLITE_DROP_INDEX: return (isApp(a) || /^sqlite_autoindex_app_/i.test(a)) && isApp(b) ? ok : no
      case C.SQLITE_CREATE_VTABLE: case C.SQLITE_DROP_VTABLE: return isApp(a) && b === 'fts5' ? ok : no
      case C.SQLITE_ALTER_TABLE: return isApp(b) ? ok : no
      case C.SQLITE_REINDEX: return isApp(a) ? ok : no         // asked when an index is made
      case C.SQLITE_PRAGMA: return a === 'data_version' && b === null ? ok : no
      case C.SQLITE_TRANSACTION: case C.SQLITE_SAVEPOINT: return c.tx ? ok : no
      default: return no         // ATTACH, DETACH, triggers, views, temporary anything, ANALYZE
    }
  })
  conns.set(pid, c)
  return c
}
export function closeDoorDb(pid) { const c = conns.get(pid); if (c) { try { c.db.close() } catch {} conns.delete(pid) } }

const value = v => v === null || ['string', 'number', 'bigint'].includes(typeof v) || v instanceof Uint8Array ? v : typeof v === 'boolean' ? Number(v) : JSON.stringify(v)
function one(db, { sql, params = [] }) {
  if (typeof sql !== 'string' || !sql.trim() || sql.length > SQL_MAX) throw new Refusal('Send one SQL statement.')
  const st = db.prepare(sql)
  const args = Array.isArray(params) ? params.map(value) : params && typeof params === 'object' ? Object.fromEntries(Object.entries(params).map(([k, v]) => [k, value(v)])) : []
  if (st.columns().length) {
    const rows = []
    let size = 0
    for (const r of Array.isArray(args) ? st.iterate(...args) : st.iterate(args)) {
      rows.push(r)
      for (const v of Object.values(r)) size += typeof v === 'string' || v instanceof Uint8Array ? v.length + 16 : 16
      if (size > ROWS_BYTES) throw new Refusal(`That is more than ${ROWS_BYTES / 1024 ** 2} MB (${rows.length.toLocaleString('en-US')} rows so far): ask for part of it, with LIMIT.`)
    }
    return { rows }
  }
  const r = Array.isArray(args) ? st.run(...args) : st.run(args)
  return { changes: Number(r.changes), lastId: Number(r.lastInsertRowid) }
}
export function runDb(pid, body) {
  const c = connFor(pid)
  const list = Array.isArray(body.batch) ? body.batch : [body]
  if (!list.length || list.length > BATCH_MAX) throw new Refusal(`Send 1 to ${BATCH_MAX} statements.`)
  if (list.length === 1) return { results: [one(c.db, list[0])] }
  c.tx = true; c.db.exec('BEGIN IMMEDIATE'); c.tx = false
  try {
    const results = list.map(x => one(c.db, x))
    c.tx = true; c.db.exec('COMMIT'); c.tx = false
    return { results }
  } catch (e) { c.tx = true; try { c.db.exec('ROLLBACK') } catch {} c.tx = false; throw e }
}
class Refusal extends Error {}

// ---- Claude, for a member of this project
const busyClaude = new Map()      // pid -> calls running
const STEP_KEYS = new Set(STEPS.map(s => s.key))
async function runClaude(project, body) {
  const userId = Number(body.user)
  const member = membersOf(project.id).find(m => m.id === userId)
  const user = member && userById(userId)
  if (!user || user.status !== 'active') return [403, { error: 'That person is not a member of this project.' }]
  const limit = overLimit(user)
  if (limit) return [429, { error: limit }]
  if (body.check === true) return [200, { ok: true }]        // only: may this person still use Claude?
  const q = body.request || {}
  if (typeof q.model !== 'string' || !/^claude-[\w.-]+$/.test(q.model) || !Array.isArray(q.messages) || !q.messages.length) return [400, { error: 'Send a model and messages.' }]
  if ((busyClaude.get(project.public_id) || 0) >= CLAUDE_AT_ONCE) return [429, { error: 'Too many calls to Claude at once from this project. Try again in a moment.', busy: true }]
  busyClaude.set(project.public_id, (busyClaude.get(project.public_id) || 0) + 1)
  try {
    const r = await callClaude({ model: q.model, effort: typeof q.effort === 'string' ? q.effort : undefined, system: String(q.system || ''), tools: Array.isArray(q.tools) ? q.tools : undefined,
      messages: q.messages, maxTokens: Math.min(Number(q.maxTokens) || 16000, 64000) })
    recordUsage({ userId: user.id, projectId: project.id, step: STEP_KEYS.has(body.step) ? body.step : 'sources', model: r.model || q.model, usage: r.usage })
    return [200, { content: r.content, stop_reason: r.stop_reason, usage: r.usage, model: r.model }]
  } catch (e) {
    if (e instanceof ClaudeError) return [e.status === 429 || e.retry ? 503 : 502, { error: e.message }]
    throw e
  } finally { busyClaude.set(project.public_id, busyClaude.get(project.public_id) - 1) }
}

// ---- the server on the socket
/** The door for the project with this public id (listen on the socket it is given). */
export function doorServer(pid) {
  const server = http.createServer(async (req, res) => {
    const send = (status, obj) => { const b = Buffer.from(JSON.stringify(obj)); res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': b.length }); res.end(b) }
    try {
      if (req.method !== 'POST' || !['/db', '/claude'].includes(req.url)) return send(404, { error: 'The door answers POST /db and POST /claude.' })
      const chunks = []; let size = 0
      for await (const c of req) { size += c.length; if (size > BODY_MAX) return send(413, { error: 'The request is too large.' }); chunks.push(c) }
      let body
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return send(400, { error: 'Send JSON.' }) }
      if (!body || typeof body !== 'object') return send(400, { error: 'Send JSON.' })
      const project = projectByPid(pid)
      if (!project) return send(404, { error: 'The project is gone.' })
      if (req.url === '/db') {
        try { return send(200, runDb(pid, body)) } catch (e) { return send(400, { error: e instanceof Refusal ? e.message : String(e.message || e).replace(/^not authorized$/, 'Not allowed: only tables whose names start with app_.') }) }
      }
      const [status, out] = await runClaude(project, body)
      send(status, out)
    } catch (e) {
      log(pid, 'error', e?.stack || e)
      if (!res.headersSent) send(500, { error: 'The door failed.' })
      else res.end()
    }
  })
  server.requestTimeout = 15 * 60_000
  server.headersTimeout = 30_000
  server.maxConnections = 32
  return server
}
