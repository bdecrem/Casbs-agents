// Uploads in parts. The tunnel in front of the server refuses a request body over about 1 MB, so the page's script
// sends each file in parts of about 700 KB, in order, and the server puts the file together in the project's folder
// (<project>/uploads/<id>.part, its description in <id>.json). An upload belongs to one person and one project; it is
// complete when the bytes received equal the size announced, and is then taken in like any upload. Parts left
// unfinished are removed after a day.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { projectDir } from '../projects.mjs'
import { DATA, UPLOAD_MB } from '../config.mjs'

export const PART_MAX = 900 * 1024                 // the most one part may hold; the page sends about 700 KB
export const KEEP_MS = 24 * 3600e3

const dir = pid => path.join(projectDir(pid), 'uploads')
const ID = /^[A-Za-z0-9_-]{22}$/
const metaFile = (pid, id) => path.join(dir(pid), `${id}.json`)
const partFile = (pid, id) => path.join(dir(pid), `${id}.part`)

export class PartError extends Error { constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra } }

export function begin(pid, userId, name, size) {
  const filename = String(name || '').replace(/[\\/\0]/g, '_').trim().slice(0, 200)
  size = Number(size)
  if (!filename) throw new PartError(422, 'The file has no name.')
  if (!Number.isInteger(size) || size <= 0) throw new PartError(422, `${filename} is empty.`)
  if (size > UPLOAD_MB * 1048576) throw new PartError(413, `${filename} is larger than ${UPLOAD_MB} MB, the most one upload may hold.`)
  fs.mkdirSync(dir(pid), { recursive: true, mode: 0o700 })
  const id = crypto.randomBytes(16).toString('base64url')
  fs.writeFileSync(partFile(pid, id), '', { mode: 0o600 })
  fs.writeFileSync(metaFile(pid, id), JSON.stringify({ user: userId, filename, size, received: 0, created: Date.now() }), { mode: 0o600 })
  return { id, received: 0, size }
}

// the upload, if it is this person's; null otherwise (the caller answers 404)
export function find(pid, userId, id) {
  if (!ID.test(String(id || ''))) return null
  let m
  try { m = JSON.parse(fs.readFileSync(metaFile(pid, id), 'utf8')) } catch { return null }
  if (m.user !== userId) return null
  return { id, ...m }
}

// adds one part at the given offset, which must be what has been received so far
export function add(pid, up, offset, data) {
  if (Number(offset) !== up.received) throw new PartError(409, `This part starts at byte ${offset}, but ${up.received} bytes have been received.`, { received: up.received })
  if (data.length > PART_MAX) throw new PartError(413, 'A part may hold at most 900 KB.')
  if (!data.length) throw new PartError(422, 'The part is empty.')
  if (up.received + data.length > up.size) throw new PartError(413, 'This part goes past the size of the file.', { received: up.received })
  fs.appendFileSync(partFile(pid, up.id), data)
  up.received += data.length
  fs.writeFileSync(metaFile(pid, up.id), JSON.stringify({ user: up.user, filename: up.filename, size: up.size, received: up.received, created: up.created }))
  return { received: up.received, size: up.size }
}

// the finished files, read from disk, in the shape ingest() takes; throws if one is not complete
export function take(pid, ups) {
  const total = ups.reduce((s, u) => s + u.size, 0)
  if (total > UPLOAD_MB * 1048576) throw new PartError(413, `These files hold more than ${UPLOAD_MB} MB together. Add them in smaller batches.`)
  for (const u of ups) if (u.received !== u.size) throw new PartError(409, `${u.filename} has not all arrived (${u.received} of ${u.size} bytes).`)
  return ups.map(u => ({ field: 'files', filename: u.filename, mime: '', data: fs.readFileSync(partFile(pid, u.id)) }))
}
export function remove(pid, id) {
  for (const f of [metaFile(pid, id), partFile(pid, id)]) fs.rmSync(f, { force: true })
}

// removes uploads older than a day, in every project
export function sweep(now = Date.now()) {
  const root = path.join(DATA, 'projects')
  let gone = 0
  for (const pid of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    const d = path.join(root, pid, 'uploads')
    if (!fs.existsSync(d)) continue
    for (const f of fs.readdirSync(d)) {
      const file = path.join(d, f)
      try { if (now - fs.statSync(file).mtimeMs > KEEP_MS) { fs.rmSync(file, { force: true }); gone++ } } catch {}
    }
  }
  return gone
}
