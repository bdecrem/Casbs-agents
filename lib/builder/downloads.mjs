// Downloads: how any Builder project hands out something to install or keep (a Chrome extension, a program, a data file).
// Bart, Dec 22: one standard way for every project. A download has a name and releases; a release is a copy, made at
// that moment, of one file of the project's folder or of a folder (as a zip), so going on with the work changes nothing
// people already take, and the project's computer need not be awake. Kept in the project's own file (project migration
// 26): the last KEEP_RELEASES of each, with the version of the code each was made from (history.mjs).
//
// Members of the project may take the newest release. Anyone else gets nothing until the project's owner opens a
// release to everyone, a click on the Downloads page that the assistant cannot make; they then get the newest open one.
// A release that holds a private file (a key: what history.mjs never keeps) stays with the members.
// The address, for both: /download/<project id>/<slug>. A project's website is told of the ones its visitor may take
// (forward.mjs, x-workshop-downloads).
import path from 'node:path'
import * as box from './box.mjs'
import * as history from './history.mjs'
import { zip } from '../research/xlsx.mjs'
import { slugFrom } from '../names.mjs'

export const KEEP_RELEASES = 5, MAX_BYTES = 50 * 1024 ** 2, MAX_FILES = 5000
const VERSION_RE = /^[\w][\w.+-]{0,29}$/
const now = () => new Date().toISOString()
const COLS = 'r.id, r.download_id, r.version, r.file, r.size, r.private, r.open, r.opened_by, r.code_version, r.made_by, r.made_at'

export const addressOf = (project, slug) => `/download/${project.public_id}/${slug}`
const bySlug = (store, slug) => store.db.prepare('SELECT * FROM downloads WHERE slug = ?').get(String(slug)) || null
/** Every download with its releases, newest first: [{ id, slug, name, path, releases: [...] }]. */
export function list(store) {
  const rel = store.db.prepare(`SELECT ${COLS} FROM download_releases r WHERE r.download_id = ? ORDER BY r.id DESC`)
  return store.db.prepare('SELECT * FROM downloads ORDER BY name').all().map(d => ({ ...d, releases: rel.all(d.id) })).filter(d => d.releases.length)
}
/** What someone may take, one release of each download: a member the newest, anyone else the newest open one. */
export const offered = (store, member) => list(store).map(d => ({ ...d, release: d.releases.find(r => member || r.open) })).filter(d => d.release)
/** The bytes of what someone may take at a slug: { file, data }, or null. */
export function take(store, slug, member) {
  return store.db.prepare(`SELECT r.file, r.data FROM download_releases r JOIN downloads d ON d.id = r.download_id WHERE d.slug = ? ${member ? '' : 'AND r.open = 1'} ORDER BY r.id DESC LIMIT 1`).get(String(slug)) || null
}

/** Makes a release of a file or folder. Under the name of a download there is, it is that download's next one. */
export async function make(store, project, { path: from, name, version = '', by, cid = null }) {
  const pid = project.public_id, rel = box.relPath(from)
  if (!rel) throw new box.BoxError('Name the file or the folder to offer.')
  const title = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80)
  if (!title) throw new box.BoxError('Give the download a name.')
  // the code first, so the release says which version it was made from
  await history.save(pid, { by, what: `The code before making the download ${title}` })
  const files = await box.readMany(pid, all => {
    const mine = all.filter(f => f.path === rel || (f.path.startsWith(`${rel}/`) && !history.isJunk(f.path)))
    if (mine.length > MAX_FILES || mine.reduce((s, f) => s + f.size, 0) > MAX_BYTES) throw new box.BoxError(`A download holds at most ${MAX_FILES.toLocaleString('en-US')} files and ${MAX_BYTES / 1024 ** 2} MB.`)
    return mine
  })
  if (!files.length) throw new box.BoxError(`There is nothing at "${rel}" in the project's folder.`)
  const single = files.length === 1 && files[0].path === rel
  const old = store.db.prepare('SELECT * FROM downloads WHERE name = ? COLLATE NOCASE').get(title)
  const slug = old?.slug || slugFrom(title, s => !!bySlug(store, s))
  const before = old ? store.db.prepare(`SELECT ${COLS} FROM download_releases r WHERE r.download_id = ? ORDER BY r.id DESC`).all(old.id) : []
  const v = String(version || '').trim() || (single ? '' : ownVersion(files, rel)) || String(before.length ? (Number(before[0].version) || before.length) + 1 : 1)
  if (!VERSION_RE.test(v)) throw new box.BoxError('Give the version as a short number, such as 1.2.')
  if (before.some(r => r.version === v)) throw new box.BoxError(`Version ${v} of ${title} is out already. Give this one the next number${single ? '' : ' (in its manifest.json or package.json, if it has one)'}.`)
  const file = single ? path.posix.basename(rel) : `${slug}-${v}.zip`
  const data = single ? files[0].data : zip(files.sort((a, b) => a.path < b.path ? -1 : 1).map(f => ({ name: `${slug}-${v}/${f.path.slice(rel.length + 1)}`, data: f.data, exec: f.exec })))
  const secret = files.some(f => history.isPrivate(f.path)), code = await history.count(pid)
  store.tx(() => {
    const id = old?.id ?? Number(store.db.prepare('INSERT INTO downloads (slug, name, path) VALUES (?,?,?)').run(slug, title, rel).lastInsertRowid)
    store.db.prepare('UPDATE downloads SET path = ? WHERE id = ?').run(rel, id)
    store.db.prepare('INSERT INTO download_releases (download_id, version, file, data, size, private, code_version, made_by, made_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id, v, file, data, data.length, secret ? 1 : 0, code || null, by, now())
    // the old ones go, but never the one everyone is being given
    store.db.prepare(`DELETE FROM download_releases WHERE download_id = ? AND id NOT IN (SELECT id FROM download_releases WHERE download_id = ? ORDER BY id DESC LIMIT ?)
      AND id IS NOT (SELECT max(id) FROM download_releases WHERE download_id = ? AND open = 1)`).run(id, id, KEEP_RELEASES, id)
    store.noteChange('download', `${by} made version ${v} of the download "${title}".`, cid)
  })
  return { name: title, slug, version: v, file, size: data.length, files: files.length, private: secret, address: addressOf(project, slug), openTo: before.find(r => r.open)?.version || null }
}
// the version a thing gives itself: a browser extension's manifest.json, a program's package.json
function ownVersion(files, rel) {
  for (const n of ['manifest.json', 'package.json']) {
    const f = files.find(x => x.path === `${rel}/${n}`)
    if (f) try { const v = JSON.parse(f.data.toString('utf8')).version; if (typeof v === 'string' && VERSION_RE.test(v)) return v } catch {}
  }
  return ''
}

/** Opens a release to everyone, by the project's owner. Returns '' or why not. */
export function open(store, slug, version, by) {
  const d = bySlug(store, slug), r = d && store.db.prepare(`SELECT ${COLS} FROM download_releases r WHERE download_id = ? AND version = ?`).get(d.id, String(version))
  if (!r) return null
  if (r.private) return 'This version holds a private file, such as a key, so only the project\'s members can take it.'
  store.db.prepare('UPDATE download_releases SET open = 1, opened_by = ?, opened_at = ? WHERE id = ?').run(by, now(), r.id)
  return ''
}
/** Back to the members only, every version. */
export const close = (store, slug) => { const d = bySlug(store, slug); return !!d && store.db.prepare('UPDATE download_releases SET open = 0, opened_by = NULL, opened_at = NULL WHERE download_id = ?').run(d.id).changes >= 0 }
export const remove = (store, slug) => store.db.prepare('DELETE FROM downloads WHERE slug = ?').run(String(slug)).changes > 0
