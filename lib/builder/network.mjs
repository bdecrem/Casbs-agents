// Builder's network switch (Bart, Dec 18: "Add an optional network switch to Builder: off by default, on for this
// project, plus a way for the outside world (the Calm Filter Chrome extension and the website's visitors) to reach the
// box"). Off for every project unless an owner of the site turns it on in the project's settings (or with
// `node server.mjs install-app`); a project member, an editor or the project's agent cannot. Off is the sealed computer
// exactly as before. On (a row in box_network), the project gets, in BOXES_DIR/<public id>/ (mode 700):
//   out.sock   the proxy to the public internet only (lib/builder/egress.mjs), mounted into the computer;
//   door.sock  the door to the project's own app_ tables and to Claude (lib/builder/door.mjs), mounted into it;
//   in.sock    the desk, for this server only (mode 600): each connection becomes a `container exec` of socat to the
//              project's server on 127.0.0.1:8080 inside the computer (box.relay), which is how lib/builder/
//              forward.mjs reaches it. Nothing is published on any interface of the machine.
// and its computer is made again with the two mounts (box.mjs, <name>-net), never sleeps, and runs /work/serve. With an
// app (a folder of apps/ in this repo, e.g. apps/newscheck), the server copies the folder into /work/<app>/ and writes
// /work/serve to run it, again whenever the folder in the repo changed (an update), and starts the project's server
// again. A timer looks every NETWORK_TICK_MS that each such computer and its server run (a crash, a restart of the
// machine) and closes the sockets of a project whose switch went off or that was deleted.
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { db, now } from '../db.mjs'
import { slugFrom } from '../names.mjs'
import { BOX, BOXES_DIR, NETWORK_TICK_MS, APPS_DIR } from '../config.mjs'
import * as box from './box.mjs'
import { egressServer } from './egress.mjs'
import { doorServer, closeDoorDb } from './door.mjs'
import { saveQuietly } from './history.mjs'

export { APPS_DIR }
const APP_RE = /^[a-z][a-z0-9-]{1,30}$/
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'network', ...a)

// ---- the switch
/** { on, app, set_at, by (name or null: the server's admin command) } */
export function networkOf(project) {
  const r = db.prepare('SELECT n.*, u.name AS by_name FROM box_network n LEFT JOIN users u ON u.id = n.set_by WHERE n.project_id = ?').get(project.id)
  return r ? { on: true, app: r.app, set_at: r.set_at, by: r.by_name || null } : { on: false }
}
const rowByPid = pid => db.prepare('SELECT n.*, p.public_id FROM box_network n JOIN projects p ON p.id = n.project_id WHERE p.public_id = ?').get(String(pid)) || null
export const isOn = pid => !!rowByPid(pid)
/** The public id of the project whose site has this name in its address, or null. */
export const pidOfSite = name => db.prepare('SELECT p.public_id FROM box_network n JOIN projects p ON p.id = n.project_id WHERE n.name = ?').get(String(name))?.public_id || null
export const appExists = app => APP_RE.test(String(app || '')) && fs.existsSync(path.join(APPS_DIR, app, 'server.mjs'))

/** The switch in the database only (an admin command: the running server's timer does the rest within NETWORK_TICK_MS). */
export function recordNetwork(project, on, userId, app = undefined) {
  if (project.type !== 'builder') throw new Error('only a Builder project has the network switch')
  if (app !== undefined && app !== null && !appExists(app)) throw new Error(`there is no app ${app} in apps/`)
  if (!on) return db.prepare('DELETE FROM box_network WHERE project_id = ?').run(project.id)
  // the end of its address, /site/<name>, from the project's own; it stays the same when the project is renamed
  const name = slugFrom(project.slug, n => !!pidOfSite(n))
  db.prepare(`INSERT INTO box_network (project_id, app, set_by, set_at, name) VALUES (?,?,?,?,?)
    ON CONFLICT(project_id) DO UPDATE SET app = coalesce(excluded.app, box_network.app), set_by = excluded.set_by, set_at = excluded.set_at`)
    .run(project.id, app ?? null, userId, now(), name)
}
/** On or off, for a Builder project, in the running server. The caller checked that the person is an owner of the site. */
export async function setNetwork(project, on, userId, app = undefined) {
  recordNetwork(project, on, userId, app)
  if (!on) {
    await closeProject(project.public_id)
    log(project.public_id, 'off')
    return
  }
  log(project.public_id, 'on', app || '')
  openProject(project.public_id)
  await box.switched(project.public_id)
  keepSoon(project.public_id)
}

// ---- the sockets of one project
export const paths = pid => {
  const dir = path.join(BOXES_DIR, pid)
  return { dir, out: path.join(dir, 'out.sock'), door: path.join(dir, 'door.sock'), desk: path.join(dir, 'in.sock'), site: path.join(dir, 'site.sock') }
}
const opened = new Map()          // pid -> [servers]
function listenOn(server, file, mode) {
  try { fs.unlinkSync(file) } catch {}
  server.listen(file)
  // the socket's file exists as soon as listen() returns (the bind is done at once for a unix socket)
  if (!fs.existsSync(file)) throw new Error(`the socket ${path.basename(file)} was not made`)
  fs.chmodSync(file, mode)
  server.on('error', e => log('socket error', path.basename(file), e.message))
  return server
}
function openProject(pid) {
  if (opened.has(pid)) return
  const p = paths(pid)
  for (const f of [p.out, p.door, p.desk, p.site]) if (Buffer.byteLength(f) > 100) throw new Error(`the data folder's path is too long for a socket: ${f}`)
  fs.mkdirSync(BOXES_DIR, { recursive: true, mode: 0o700 })
  fs.mkdirSync(p.dir, { recursive: true, mode: 0o700 })
  fs.chmodSync(p.dir, 0o700)
  // 666 on the two the computer uses (its users are not this account), inside a folder only this account opens
  const servers = [listenOn(egressServer(pid), p.out, 0o666), listenOn(doorServer(pid), p.door, 0o666)]
  if (BOX !== 'stand-in') servers.push(listenOn(deskServer(pid), p.desk, 0o600))
  opened.set(pid, servers)
}
async function closeProject(pid) {
  const servers = opened.get(pid) || []
  opened.delete(pid)
  for (const s of servers) s.close()
  closeDoorDb(pid)
  try { await box.switched(pid) } catch (e) { log(pid, 'could not stop the computer', e.message) }
  fs.rmSync(paths(pid).dir, { recursive: true, force: true })
}
// the desk: one `container exec` of socat per connection, to the project's server inside; at most 16 at once
function deskServer(pid) {
  let open = 0
  return net.createServer({ allowHalfOpen: true }, conn => {
    if (open >= 16) return conn.destroy()
    open++
    const child = box.relay(pid)
    let closed = false
    const close = () => { if (closed) return; closed = true; open--; conn.destroy(); child.kill('SIGKILL') }
    conn.setTimeout(120_000, close)
    conn.on('error', close); conn.on('close', close)
    child.on('error', close); child.on('exit', () => { conn.end(); setTimeout(close, 1000) })
    child.stdin.on('error', close)
    conn.pipe(child.stdin)
    child.stdout.pipe(conn)
  })
}
/** Where the forward connects for the project's server: the desk, or with the stand-in the server's own socket. */
export const siteSocket = pid => opened.has(pid) ? (BOX === 'stand-in' ? paths(pid).site : paths(pid).desk) : null

// box.mjs asks which projects have the network on, and says when such a computer has started
box.setNetwork(pid => {
  const r = rowByPid(pid)
  if (!r) return null
  if (!opened.has(pid)) openProject(pid)
  return { ...paths(pid), app: r.app }
}, pid => keepSoon(pid))

// ---- an app from the repo, copied into the computer
function appFiles(app) {
  const dir = path.join(APPS_DIR, app), out = []
  const walk = rel => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(r)
      else if (e.isFile()) out.push({ rel: r, data: fs.readFileSync(path.join(dir, r)) })
    }
  }
  walk('')
  const version = crypto.createHash('sha256')
  for (const f of out) version.update(`${f.rel}\0${f.data.length}\0`).update(f.data)
  return { files: out, version: version.digest('hex').slice(0, 16) }
}
/** Copies apps/<app> into the computer when what is there is not the same version; starts its server again. */
async function install(pid, app) {
  if (!appExists(app)) { log(pid, 'no such app', app); return false }
  const { files, version } = appFiles(app)
  let have = ''
  try { have = (await box.read(pid, `${app}/.version`, 100)).data.toString('utf8').trim() } catch {}
  if (have === version) return false
  const rm = await box.run(pid, `rm -rf -- '${app}' && mkdir -p -- '${app}'`)
  if (rm.code !== 0) throw new Error(`could not clear ${app}: ${rm.output.slice(-200)}`)
  for (const f of files) await box.write(pid, `${app}/${f.rel}`, f.data)
  await box.write(pid, 'serve', `#!/bin/sh\n# written by the Workshop for the app ${app}; runs as the project's server (lib/builder/network.mjs)\nexec node /work/${app}/server.mjs\n`)
  const ch = await box.run(pid, 'chmod 755 serve')
  if (ch.code !== 0) throw new Error('could not make /work/serve runnable')
  await box.write(pid, `${app}/.version`, `${version}\n`)
  await box.restartServing(pid)
  log(pid, 'installed', app, version)
  saveQuietly(pid, { by: 'The Workshop', what: `Put in the Workshop's copy of ${app}` })
  return true
}

/** The project's own server started again, after its code changed from outside a run (a version gone back to). */
export async function restartSite(project) { if (isOn(project.public_id)) await box.restartServing(project.public_id) }

// ---- keeping them running
const keeping = new Map()        // pid -> the keep under way
async function keep(pid) {
  const r = rowByPid(pid)
  if (!r) return
  openProject(pid)
  if (r.app && BOX !== 'stand-in') await install(pid, r.app)
  await box.keepServing(pid)
}
function keepSoon(pid) {
  if (keeping.has(pid)) return keeping.get(pid)
  const run = keep(pid).catch(e => log(pid, 'not running:', e?.message || e)).finally(() => keeping.delete(pid))
  keeping.set(pid, run)
  return run
}
/** Every project with the network on, kept running; the sockets of every other one closed. Waits for all of it. */
export async function tick() {
  const on = db.prepare('SELECT p.public_id FROM box_network n JOIN projects p ON p.id = n.project_id').all().map(r => r.public_id)
  for (const pid of [...opened.keys()]) if (!on.includes(pid)) await closeProject(pid)
  await Promise.all(on.map(keepSoon))
}
let timer = null
export function start() {
  if (timer) return
  tick().catch(e => log('tick failed', e?.stack || e))
  timer = setInterval(() => tick().catch(e => log('tick failed', e?.stack || e)), NETWORK_TICK_MS)
  timer.unref()
}
