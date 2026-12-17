// A Builder project's sealed computer (docs/BUILDER.md, component 1): one small Linux computer per project, made with
// Apple's `container` on the server, the way Ola makes a project's computer (hilma apps/activist-ai/workspace/ws.mjs).
// The server also runs Ola, as the same account, and that account's home holds secrets; code a model writes must
// never run on the server itself, only in here. So the computer:
//   - has no network at all (--network none, no DNS): no internet, no server, no other computer;
//   - has nothing of the server mounted: its one disk is its own volume at /work, of a fixed size;
//   - has a read-only root, every Linux capability dropped, no setuid program in its image, and runs commands as the
//     user `work` (uid 1000); its first process runs as `nobody`, so `work` can stop every process of its own after a
//     command without stopping the computer;
//   - has 2 processors and 4 GB of memory, and each command at most 120 seconds, killed inside and outside;
//   - after each command every process the command left behind is stopped (nothing outlives it);
//   - sleeps after 30 idle minutes and wakes on the next request.
// Everything of the Workshop's here is named workshop-<16 hex> (container and volume) and labelled workshop.project, so
// it can never be mistaken for one of Ola's (ola-...). A computer starts only when the server has room: at most 2 of
// ours running, at most 6 computers running in all (Ola's included), at least 8 GB of memory available and 40 GB of
// disk free. `check/box.mjs` proves the seal on the server.
//
// With CASBS_AGENTS_BOX=stand-in (checks only) nothing is run at all: files are kept in memory and a command answers
// that nothing ran, so check/flow.mjs runs on any machine.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { BOX, CONTAINER_BIN } from '../config.mjs'

export const IMAGE = 'workshop-box:1'
export const PREFIX = 'workshop-'
export const LABEL = 'workshop.project'
export const LIMITS = {
  cpus: 2, memoryMiB: 4096, disk: '20G', diskBytes: 20 * 1024 ** 3,
  commandSeconds: 120, idleMinutes: 30,
  ours: 2, all: 6, freeMemoryGiB: 8, freeDiskGiB: 40,
  processes: 512,
  outputChars: 20_000,          // the end of a command's output that is kept and shown
  readBytes: 50 * 1024 ** 2,    // the most read out of the computer at once (a file added to the library)
  listMax: 5000,                // files listed at once
}
const WORK = '/work'
const USER = '1000:1000'

// a sentence a person can read; anything else from here is a fault
export class BoxError extends Error {}

export const boxName = pid => PREFIX + crypto.createHash('sha256').update(`casbs-agents:${pid}`).digest('hex').slice(0, 16)
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'box', ...a)

// A path inside the project's folder, as a person names it ("data/scores.csv"); /work/... is taken too. Throws for a
// path that leaves the folder. '' or '.' is the folder itself.
export function relPath(p) {
  let s = String(p ?? '').trim().replace(/\\/g, '/')
  if (s === WORK || s.startsWith(`${WORK}/`)) s = s.slice(WORK.length)
  s = s.replace(/^\/+/, '')
  const n = path.posix.normalize(s || '.')
  if (n === '..' || n.startsWith('../') || n.includes('\0')) throw new BoxError(`"${p}" is outside the project's folder.`)
  if (n.length > 1000) throw new BoxError('That path is too long.')
  return n === '.' ? '' : n.replace(/\/$/, '')
}
const absPath = rel => rel ? `${WORK}/${rel}` : WORK

// ---- one project at a time: every operation on a computer waits for the one before it (two conversations of one
// project could otherwise run at once, and the clean-up after a command stops every process of the computer)
const queues = new Map()
function locked(pid, fn) {
  const before = queues.get(pid) || Promise.resolve()
  const run = before.catch(() => {}).then(fn)
  const tail = run.catch(() => {})
  queues.set(pid, tail)
  tail.then(() => { if (queues.get(pid) === tail) queues.delete(pid) })
  return run
}

// ======================================================================================= the container command
// Runs `container <args>` with an empty environment but PATH and HOME (no setting of ours reaches it). Never passes
// `-e NAME` without a value, which would copy a variable of the server into the computer.
function cli(args, { input = null, timeoutMs = 120_000, maxBytes = 64 * 1024 ** 2 } = {}) {
  return new Promise(resolve => {
    let child
    try {
      child = spawn(CONTAINER_BIN, args, { stdio: [input === null ? 'ignore' : 'pipe', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: os.homedir() } })
    } catch (e) { return resolve({ code: -1, out: Buffer.alloc(0), err: String(e.message || e), timedOut: false, missing: true }) }
    const out = [], err = []
    let size = 0, cut = false, timedOut = false, done = false
    const finish = r => { if (!done) { done = true; clearTimeout(timer); resolve(r) } }
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL') }, timeoutMs)
    child.stdout.on('data', d => { if (size < maxBytes) { out.push(d); size += d.length } else cut = true })
    child.stderr.on('data', d => { if (err.length < 200) err.push(d) })
    child.on('error', e => finish({ code: -1, out: Buffer.alloc(0), err: String(e.message || e), timedOut, missing: e.code === 'ENOENT' }))
    child.on('close', code => finish({ code: code ?? -1, out: Buffer.concat(out), err: Buffer.concat(err).toString('utf8').slice(0, 4000), timedOut, cut }))
    if (input !== null) { child.stdin.on('error', () => {}); child.stdin.end(input) }
  })
}
// `container ls -a` and `container volume ls` as plain tables: the JSON forms carry every container's settings, Ola's
// passwords among them, which the Workshop must never hold
const table = r => r.out.toString('utf8').split('\n').slice(1).map(l => l.trim().split(/\s+/)).filter(c => c[0])
const idOf = c => c.id
const stateOf = c => c.state

async function listAll() {
  const r = await cli(['ls', '--all'], { timeoutMs: 30_000 })
  if (r.code !== 0) throw new BoxError(r.missing ? 'Project computers cannot run on this server: the container service is not installed.' : 'Project computers cannot start right now: the container service on the server is not running. Tell Bart Decrem or Luke Miratrix.')
  return table(r).map(c => ({ id: c[0], state: c[4] }))
}
export async function available() {
  if (BOX === 'stand-in') return true
  try { await listAll(); return true } catch { return false }
}

// memory the system can hand out now: free, inactive, speculative and purgeable pages (null when unknown)
function availableMemoryBytes() {
  try {
    const text = execFileSync('/usr/bin/vm_stat', { encoding: 'utf8', timeout: 5000 })
    const size = Number(/page size of (\d+)/.exec(text)?.[1] || 16384)
    const pages = k => Number(new RegExp(`Pages ${k}:\\s+(\\d+)`).exec(text)?.[1] || 0)
    return (pages('free') + pages('inactive') + pages('speculative') + pages('purgeable')) * size
  } catch { return null }
}

// the server has room for one more of our computers, or a BoxError saying why not
async function checkRoom(all) {
  const running = all.filter(c => stateOf(c) === 'running')
  const ours = running.filter(c => idOf(c).startsWith(PREFIX))
  if (ours.length >= LIMITS.ours) throw new BoxError(`${LIMITS.ours} project computers are already running on the server. Try again in a few minutes.`)
  if (running.length >= LIMITS.all) throw new BoxError('The server is busy with other work. Try again in a few minutes.')
  const mem = availableMemoryBytes()
  if (mem !== null && mem < LIMITS.freeMemoryGiB * 1024 ** 3) throw new BoxError('The server is short of memory right now. Try again in a few minutes.')
  const fsInfo = fs.statfsSync(os.homedir())
  if (fsInfo.bavail * fsInfo.bsize < LIMITS.freeDiskGiB * 1024 ** 3) throw new BoxError('The server is short of disk space. Tell Bart Decrem or Luke Miratrix.')
}

const used = new Map()          // container name -> when it was last used (ms)
const owners = new Map()        // container name -> its project (for putting it to sleep under the project's lock)
const touch = name => used.set(name, Date.now())

async function make(pid, name) {
  const img = await cli(['image', 'inspect', IMAGE], { timeoutMs: 30_000 })
  if (img.code !== 0) throw new BoxError('The project computer is not set up on this server yet. Tell Bart Decrem or Luke Miratrix.')
  const label = `${LABEL}=${pid}`
  const vols = table(await cli(['volume', 'ls'], { timeoutMs: 30_000 })).map(c => c[0])
  if (!vols.includes(name)) {
    const v = await cli(['volume', 'create', '-s', LIMITS.disk, '--label', label, name])
    if (v.code !== 0) throw new Error(`volume create failed: ${v.err.trim().split('\n').pop()}`)
    // a new volume's root belongs to root: hand it to `work` once, in a throwaway computer with no network that runs
    // only chown (no command of the project's)
    const c = await cli(['run', '--rm', '--network', 'none', '--no-dns', '--user', 'root', '--entrypoint', '/bin/chown', '-v', `${name}:${WORK}`, IMAGE, '1000:1000', WORK], { timeoutMs: 180_000 })
    if (c.code !== 0) throw new Error(`could not prepare the disk: ${c.err.trim().split('\n').pop()}`)
  }
  const r = await cli(['create', '--name', name, '--label', label, '--init',
    '--network', 'none', '--no-dns',
    '--cpus', String(LIMITS.cpus), '--memory', `${LIMITS.memoryMiB}M`,
    '--cap-drop', 'ALL', '--read-only', '--tmpfs', '/tmp',
    '--user', '65534:65534', '--ulimit', `nproc=${LIMITS.processes}:${LIMITS.processes}`,
    '-v', `${name}:${WORK}`, IMAGE], { timeoutMs: 180_000 })
  if (r.code !== 0) throw new Error(`create failed: ${r.err.trim().split('\n').pop()}`)
  log('made', name)
}

// the project's computer, running; made the first time, woken when asleep
async function ensure(pid) {
  const name = boxName(pid)
  owners.set(name, pid)
  const all = await listAll()
  const c = all.find(x => idOf(x) === name)
  if (c && stateOf(c) === 'running') { touch(name); return name }
  await checkRoom(all)
  if (!c) await make(pid, name)
  const s = await cli(['start', name], { timeoutMs: 180_000 })
  if (s.code !== 0) throw new Error(`start failed: ${s.err.trim().split('\n').pop()}`)
  for (let i = 0; i < 60; i++) {
    const t = await cli(['exec', '--user', USER, name, '/bin/true'], { timeoutMs: 15_000 })
    if (t.code === 0) { touch(name); log('awake', name); return name }
    await new Promise(r => setTimeout(r, 500))
  }
  throw new Error('the computer started but does not answer')
}

// one process in the computer as `work`, in /work; its output (stdout and stderr together, in order of arrival)
async function execIn(name, argv, { input = null, timeoutMs = 30_000, maxBytes = 4 * 1024 ** 2 } = {}) {
  const t0 = Date.now()
  const r = await cli(['exec', ...(input !== null ? ['-i'] : []), '--user', USER, '--workdir', WORK, '--ulimit', `nproc=${LIMITS.processes}:${LIMITS.processes}`, name, ...argv],
    { input, timeoutMs, maxBytes })
  touch(name)
  return { ...r, seconds: (Date.now() - t0) / 1000 }
}
// stop every process `work` has in the computer (a command's leftovers); the computer itself keeps running
const sweep = name => cli(['exec', '--user', USER, name, '/bin/bash', '-c', 'kill -9 -1 2>/dev/null; true'], { timeoutMs: 30_000 })

const LIST = `cd /work 2>/dev/null || exit 0; find . -xdev \\( -path ./.home -o -path ./.cache \\) -prune -o -type f -printf '%P\\t%s\\t%T@\\n' 2>/dev/null | head -n ${LIMITS.listMax + 1}`
function parseList(buf) {
  const files = []
  for (const line of buf.toString('utf8').split('\n')) {
    const m = /^(.*)\t(\d+)\t([\d.]+)$/.exec(line)
    if (m) files.push({ path: m[1], size: Number(m[2]), mtime: new Date(Number(m[3]) * 1000).toISOString() })
  }
  return files
}
const tail = (s, n) => s.length > n ? `[the first ${(s.length - n).toLocaleString('en-US')} characters are left out]\n${s.slice(-n)}` : s

// ======================================================================================= what the tools call
// Each returns plain data; a BoxError carries a sentence for the person, anything else is a fault.

// Run one command (bash, in /work). { code, seconds, timedOut, output, before, after }: before and after are the
// folder's files, so the caller can say what the command changed.
export function run(pid, command) {
  if (BOX === 'stand-in') return standIn.run(pid, command)
  return locked(pid, async () => {
    const name = await ensure(pid)
    const before = parseList((await execIn(name, ['/bin/bash', '-c', LIST])).out)
    const script = `cd /work || exit 1\n${command}`
    const r = await execIn(name, ['/usr/bin/timeout', '-s', 'KILL', String(LIMITS.commandSeconds), '/bin/bash', '-c', script],
      { timeoutMs: (LIMITS.commandSeconds + 10) * 1000, maxBytes: 8 * 1024 ** 2 })
    await sweep(name)
    const after = parseList((await execIn(name, ['/bin/bash', '-c', LIST])).out)
    const timedOut = r.timedOut || r.code === 137 && r.seconds >= LIMITS.commandSeconds - 1
    const text = (r.out.toString('utf8') + (r.err ? `\n${r.err}` : '')).replace(/\0/g, '')
    return { code: r.code, seconds: Math.round(r.seconds * 10) / 10, timedOut, output: tail(text.trimEnd(), LIMITS.outputChars), before, after }
  })
}

// the files in a folder of the project (all of it by default), newest first
export function list(pid, dir = '') {
  if (BOX === 'stand-in') return standIn.list(pid, dir)
  const rel = relPath(dir)
  return locked(pid, async () => {
    const name = await ensure(pid)
    const all = parseList((await execIn(name, ['/bin/bash', '-c', LIST])).out)
    return all.filter(f => !rel || f.path === rel || f.path.startsWith(`${rel}/`)).sort((a, b) => b.mtime.localeCompare(a.mtime))
  })
}

// a file's bytes (at most max), and its whole size
export function read(pid, p, max = LIMITS.readBytes) {
  if (BOX === 'stand-in') return standIn.read(pid, p, max)
  const rel = relPath(p)
  if (!rel) throw new BoxError('Name a file, not the folder.')
  return locked(pid, async () => {
    const name = await ensure(pid)
    const r = await execIn(name, ['/bin/bash', '-c', 'f="$1"; [ -f "$f" ] || { echo "no file" >&2; exit 3; }; stat -c %s -- "$f"; head -c "$2" -- "$f"', '_', absPath(rel), String(max)],
      { timeoutMs: 120_000, maxBytes: max + 64 })
    if (r.code === 3) throw new BoxError(`There is no file "${rel}" in the project's folder.`)
    if (r.code !== 0) throw new Error(`read failed: ${r.err.trim().split('\n').pop()}`)
    const nl = r.out.indexOf(10)
    return { path: rel, size: Number(r.out.subarray(0, nl).toString()), data: r.out.subarray(nl + 1) }
  })
}

// write a file (its folders are made); { path, size }
export function write(pid, p, data) {
  if (BOX === 'stand-in') return standIn.write(pid, p, data)
  const rel = relPath(p)
  if (!rel) throw new BoxError('Name a file, not the folder.')
  return locked(pid, async () => {
    const name = await ensure(pid)
    const r = await execIn(name, ['/bin/bash', '-c', 'mkdir -p -- "$(dirname -- "$1")" && cat > "$1"', '_', absPath(rel)], { input: Buffer.from(data), timeoutMs: 120_000 })
    if (r.code !== 0) throw new BoxError(`The file could not be written: ${r.err.trim().split('\n').pop() || 'the disk may be full'}.`)
    return { path: rel, size: Buffer.byteLength(data) }
  })
}

// The project is deleted: its computer and its disk go. Waits for what is running in it.
export function destroy(pid) {
  if (BOX === 'stand-in') return standIn.destroy(pid)
  const name = boxName(pid)
  return locked(pid, async () => {
    await cli(['stop', name], { timeoutMs: 120_000 })
    await cli(['rm', '--force', name], { timeoutMs: 120_000 })
    await cli(['volume', 'rm', name], { timeoutMs: 120_000 })
    used.delete(name)
    log('removed', name)
  })
}

// Put to sleep every computer of ours not used for LIMITS.idleMinutes. One that runs and is not in `used` (the server
// started again) counts as used now.
export async function sleepIdle() {
  if (BOX === 'stand-in') return
  let all
  try { all = await listAll() } catch { return }
  for (const c of all) {
    const name = idOf(c)
    if (!name.startsWith(PREFIX) || stateOf(c) !== 'running') continue
    if (!used.has(name)) { touch(name); continue }
    if (Date.now() - used.get(name) < LIMITS.idleMinutes * 60_000) continue
    const pid = owners.get(name)
    const stop = () => cli(['stop', name], { timeoutMs: 120_000 }).then(() => { used.delete(name); log('asleep', name) })
    await (pid ? locked(pid, async () => { if (Date.now() - (used.get(name) || 0) >= LIMITS.idleMinutes * 60_000) await stop() }) : stop())
  }
}
let timer = null
export function startSleeper() {
  if (BOX === 'stand-in' || timer) return
  timer = setInterval(() => sleepIdle().catch(e => log('sleep failed', e?.message || e)), 60_000)
  timer.unref()
}

// ======================================================================================= the stand-in, for checks
const memory = new Map()        // pid -> Map(path -> { data, mtime })
const filesOf = pid => { if (!memory.has(pid)) memory.set(pid, new Map()); return memory.get(pid) }
const snapshot = pid => [...filesOf(pid)].map(([p, f]) => ({ path: p, size: f.data.length, mtime: f.mtime }))
const standIn = {
  async run(pid, command) {
    const before = snapshot(pid)
    // nothing is run; a command `echo <text> > <file>` writes that file, so checks can see a change
    const m = /^echo (.*?) > (\S+)/.exec(String(command).trim())
    if (m) filesOf(pid).set(relPath(m[2]), { data: Buffer.from(`${m[1]}\n`), mtime: new Date().toISOString() })
    return { code: 0, seconds: 0.1, timedOut: false, output: `(stand-in: nothing was run) ${command}`, before, after: snapshot(pid) }
  },
  async list(pid, dir = '') {
    const rel = relPath(dir)
    return snapshot(pid).filter(f => !rel || f.path.startsWith(`${rel}/`)).sort((a, b) => b.mtime.localeCompare(a.mtime))
  },
  async read(pid, p, max = LIMITS.readBytes) {
    const rel = relPath(p), f = filesOf(pid).get(rel)
    if (!f) throw new BoxError(`There is no file "${rel}" in the project's folder.`)
    return { path: rel, size: f.data.length, data: f.data.subarray(0, max) }
  },
  async write(pid, p, data) {
    const rel = relPath(p)
    if (!rel) throw new BoxError('Name a file, not the folder.')
    filesOf(pid).set(rel, { data: Buffer.from(data), mtime: new Date().toISOString() })
    return { path: rel, size: Buffer.byteLength(data) }
  },
  async destroy(pid) { memory.delete(pid) },
}
