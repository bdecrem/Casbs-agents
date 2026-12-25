// The side door: changing a Builder project's code from outside the site, by whoever runs the server (Bart working on a
// project from Claude Code). A command of server.mjs (lib/commands.mjs) leaves a request in the accounts file
// (box_requests) and waits; the running server, which alone holds the project's computer and its sockets, carries it out.
//   put       a folder of the project's code replaced by the one sent (a zip), kept as a version. Refused when someone
//             changed that folder since it was last put, so work done in the project is not written over by accident.
//   download  a release of a download (downloads.mjs), for the members like any other.
//   publish   the project's page on the web (publish.mjs), as the assistant does it.
// The code goes out as git: `code-repo` prints the project's repository, which can be cloned over ssh.
import { db, now } from '../db.mjs'
import { projectByPid } from '../projects.mjs'
import { storeFor } from '../research/store.mjs'
import { unzip } from '../research/ingest.mjs'
import * as box from './box.mjs'
import * as history from './history.mjs'
import * as downloads from './downloads.mjs'
import { publish } from './publish.mjs'
import { networkOf, restartSite } from './network.mjs'

const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'outside', ...a)
const PUT = { files: 2000, bytes: 50 * 1024 ** 2 }

// ---- the command's side
export const ask = (project, kind, args, data = null) =>
  Number(db.prepare('INSERT INTO box_requests (project_id, kind, args, data, asked_at) VALUES (?,?,?,?,?)').run(project.id, kind, JSON.stringify(args), data, now()).lastInsertRowid)
/** Waits for the running server's answer: { ok, text }. The request is gone after it. */
export async function answer(id, ms = 8 * 60_000) {
  for (const until = Date.now() + ms; Date.now() < until;) {
    const r = db.prepare('SELECT ok, result, done_at FROM box_requests WHERE id = ?').get(id)
    if (!r) return { ok: false, text: 'The server was started again meanwhile. Look at what is there, then send it again.' }
    if (r.done_at) { db.prepare('DELETE FROM box_requests WHERE id = ?').run(id); return { ok: !!r.ok, text: r.result } }
    await new Promise(x => setTimeout(x, 200))
  }
  db.prepare('DELETE FROM box_requests WHERE id = ?').run(id)
  return { ok: false, text: 'The server did not answer. Is it running?' }
}

// ---- the server's side
/** Puts a folder in: the zip's files take the place of the folder's code; its private files stay unless one is sent. */
export async function put(project, { folder, say, over = false, by }, zipped) {
  const pid = project.public_id, to = box.relPath(folder)
  if (!to) throw new box.BoxError('Name the folder of the project to put it in.')
  const app = networkOf(project).app
  if (app && to.split('/')[0] === app) throw new box.BoxError(`${app}/ is the Workshop's own copy of apps/${app}: change it in the Workshop's code.`)
  let files
  try { files = [...unzip(zipped)].filter(([n]) => !n.endsWith('/')).map(([n, data]) => ({ rel: box.relPath(n), data })) } catch (e) { if (e instanceof box.BoxError) throw e; throw new box.BoxError('Send the folder as a zip.') }
  if (!files.length) throw new box.BoxError('The zip is empty.')
  if (files.length > PUT.files) throw new box.BoxError(`At most ${PUT.files.toLocaleString('en-US')} files at once.`)
  let bytes = 0
  files = files.map(f => { const data = f.data(); bytes += data.length; if (bytes > PUT.bytes) throw new box.BoxError(`At most ${PUT.bytes / 1024 ** 2} MB at once.`); return { path: `${to}/${f.rel}`, data } })
  await history.save(pid, { by, what: `The code before ${to} was put in` })
  if (!over) {
    const c = await history.changedSincePut(pid, to)
    if (c) throw new box.BoxError(`${to}/ was changed in the project since it was last put there (version ${c.n}, by ${c.by}). Bring that into yours first, or send it with --over; what is there now stays a version.`)
  }
  const mine = new Set(files.map(f => f.path))
  const gone = (await box.list(pid, to)).map(f => f.path).filter(p => !mine.has(p) && history.isCode(p))
  if (gone.length) await box.remove(pid, gone)
  for (const f of files) await box.write(pid, f.path, f.data)
  const n = await history.save(pid, { by, what: say || `Put in ${to}`, put: to })
  if (n) storeFor(pid).noteChange('code', `${by} changed the code in ${to}/ from outside the project (version ${n}): ${say || 'no note'}.`)
  await restartSite(project)
  return n ? `${to}/ is in, ${files.length} files: version ${n}` : `${to}/ was the same already: no new version`
}
async function carryOut(r) {
  const project = db.prepare('SELECT public_id FROM projects WHERE id = ?').get(r.project_id), p = project && projectByPid(project.public_id)
  const args = JSON.parse(r.args)
  if (r.kind === 'put') return put(p, args, Buffer.from(r.data))
  if (r.kind === 'publish') {
    const w = await publish(p, args)
    if (!w.published) throw new box.BoxError(`Not published. This will not work there:\n${w.fix.join('\n')}\nChange it, or add --anyway.`)
    return `${w.address} ${w.live ? 'shows the page' : 'does not show the page yet; it usually does within a few minutes'}`
  }
  const d = await downloads.make(storeFor(p.public_id), p, args)
  return `${d.name} ${d.version} is on the Downloads page (${d.file}, ${Math.ceil(d.size / 1024)} KB), for the members`
}
let timer = null, working = false
async function look() {
  if (working) return
  working = true
  try {
    for (const r of db.prepare('SELECT * FROM box_requests WHERE done_at IS NULL ORDER BY id').all()) {
      let ok = 1, text
      try { text = await carryOut(r) } catch (e) { ok = 0; text = e instanceof box.BoxError ? e.message : (log('failed', e?.stack || e), 'It failed; the server\'s log says why.') }
      db.prepare('UPDATE box_requests SET done_at = ?, ok = ?, result = ?, data = NULL WHERE id = ?').run(now(), ok, text, r.id)
      log(r.kind, ok ? 'done' : 'refused')
    }
  } finally { working = false }
}
/** Looks for requests every second. One left by a command long gone is dropped, never carried out late. */
export function start() {
  if (timer) return
  db.prepare('DELETE FROM box_requests').run()
  timer = setInterval(() => look().catch(e => log('look failed', e?.stack || e)), 1000)
  timer.unref()
}
