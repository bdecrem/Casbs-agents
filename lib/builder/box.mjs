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
//   - sleeps after 30 idle minutes, or sooner when another project needs its place, and wakes on the next request.
// Everything of the Workshop's here is named workshop-<16 hex> (container and volume) and labelled workshop.project, so
// it can never be mistaken for one of Ola's (ola-...). A computer starts only when the server has room: at most 2 of
// ours running, at most 6 computers running in all (Ola's included), at least 8 GB of memory available and 40 GB of
// disk free. When only the count is in the way, the one of ours unused the longest goes to sleep for it. `check/box.mjs` proves the seal on the server.
//
// With the network switch on (an owner of the site, in the project's settings; lib/builder/network.mjs) every seal above
// stays as it is, --network none included, and the computer is made again under its own name (<name>-net) with two
// host sockets mounted in, each a fixed way out with its own rules: /workshop/out.sock, the server's proxy to the public
// internet only (lib/builder/egress.mjs), and /workshop/door.sock, the narrow door to this project's own data and to
// Claude (lib/builder/door.mjs). Its first process (still nobody) bridges 127.0.0.1:3128 inside to the proxy, so tools
// that read HTTPS_PROXY work. Its server, /work/serve, runs as uid 1001 (so the clean-up after a command, which stops
// work's processes, leaves it alone), listens on 127.0.0.1:8080 inside, and is reached only from the server, by
// `container exec` of socat (the desk in network.mjs). Such a computer does not sleep.
//
// With CASBS_AGENTS_BOX=stand-in (checks only) nothing is run at all: files are kept in memory and a command answers
// that nothing ran, so check/flow.mjs runs on any machine; a project's server runs as a local process of the check.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { BOX, CONTAINER_BIN, BOX_PREFIX, APPS_DIR } from '../config.mjs'

export const IMAGE = 'workshop-box:2'
export const PREFIX = BOX_PREFIX
export const LABEL = 'workshop.project'
export const LIMITS = {
  cpus: 2, memoryMiB: 4096, disk: '20G', diskBytes: 20 * 1024 ** 3,
  commandSeconds: 120, idleMinutes: 30,
  ours: 2, all: 6, freeMemoryGiB: 8, freeDiskGiB: 40,
  restSeconds: 10,              // unused this long, a computer gives its place to another project that needs one
  waitSeconds: 60,              // the longest a request waits for a place (the site's own proxy gives up at 100)
  processes: 512,
  outputChars: 20_000,          // the end of a command's output that is kept and shown
  readBytes: 50 * 1024 ** 2,    // the most read out of the computer at once (a file added to the library)
  listMax: 5000,                // files listed at once
  manyMax: 50_000,              // files looked through when many are read at once (readMany)
  manyBytes: 60 * 1024 ** 2,    // and the most read then
}
const WORK = '/work'
const USER = '1000:1000'
// with the network on: the project's server's own user, the port it listens on inside, the bridge to the proxy
export const SITE_USER = '1001:1001'
export const SITE_PORT = 8080
const PROXY = 'http://127.0.0.1:3128'
const NET_ENV = ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'].flatMap(k => ['--env', `${k}=${PROXY}`])
  .concat(['--env', 'NO_PROXY=127.0.0.1,localhost', '--env', 'no_proxy=127.0.0.1,localhost', '--env', 'WORKSHOP_DOOR=/workshop/door.sock', '--env', `WORKSHOP_LISTEN=${SITE_PORT}`])
const BRIDGE = 'while :; do socat TCP-LISTEN:3128,bind=127.0.0.1,fork,reuseaddr UNIX-CONNECT:/workshop/out.sock; sleep 1; done'
const SERVE = 'while :; do if [ -x /work/serve ]; then /work/serve > /tmp/serve.log 2>&1; fi; sleep 2; done'

// a sentence a person can read; anything else from here is a fault
export class BoxError extends Error {}

export const boxName = pid => PREFIX + crypto.createHash('sha256').update(`casbs-agents:${pid}`).digest('hex').slice(0, 16)
// the same computer, made with the network on (the disk keeps the plain name)
export const netName = pid => `${boxName(pid)}-net`
// lib/builder/network.mjs says which projects have the network on and where their sockets are: { out, door, desk,
// site, app } or null (off, or its sockets not open yet); and is told when such a computer has started
let networkOf = () => null
let started = () => {}
export function setNetwork(of, onStart) { networkOf = of; started = onStart }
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
const queues = new Map()        // the computer's name (without -net) -> the end of its queue
const locked = (pid, fn) => lockedBox(boxName(pid), fn)
function lockedBox(name, fn) {
  const before = queues.get(name) || Promise.resolve()
  const run = before.catch(() => {}).then(fn)
  const tail = run.catch(() => {})
  queues.set(name, tail)
  tail.then(() => { if (queues.get(name) === tail) queues.delete(name) })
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

/** Why there is no place for one more computer by count, or null. One whose site always runs (the network on) needs no
 * place and takes none: it never sleeps, so two of them would leave every other project without a computer for good, and a
 * third would never start (Bart, Dec 23: no limit that breaks something "unbeknownst at due to no fault by the user"). */
export function noPlace(all, alwaysOn) {
  if (alwaysOn) return null
  const running = all.filter(c => stateOf(c) === 'running' && !(idOf(c).startsWith(PREFIX) && idOf(c).endsWith('-net')))
  if (running.filter(c => idOf(c).startsWith(PREFIX)).length >= LIMITS.ours) return `${LIMITS.ours} other project computers are already running on the server, both at work. Try again in a minute.`
  return running.length >= LIMITS.all ? 'The server is busy with other work. Try again in a few minutes.' : null
}
/** The computer of ours that can sleep now so that another project gets its place: the one unused the longest, never one
 * at work (busy) nor one whose site always runs. Null when there is none. One this server has not used since it started
 * (not in lastUsed) goes first. */
export function resting(all, lastUsed, busy, at) {
  return all.filter(c => stateOf(c) === 'running').map(idOf)
    .filter(n => n.startsWith(PREFIX) && !n.endsWith('-net') && !busy(n) && at - (lastUsed.get(n) || 0) >= LIMITS.restSeconds * 1000)
    .sort((a, b) => (lastUsed.get(a) || 0) - (lastUsed.get(b) || 0))[0] || null
}
const coming = new Set()        // computers being started: each has its place before the service lists it as running
// A place for this computer: at once, or when another one that is not at work has gone to sleep; a BoxError when every
// one stayed at work. Since Builder is for everyone (Dec 24, 2026): with two people's computers awake, a third would
// otherwise wait for half an hour without a command being run.
async function takePlace(name) {
  for (const until = Date.now() + LIMITS.waitSeconds * 1000; ;) {
    const all = await listAll()
    const no = noPlace([...all.filter(c => !coming.has(idOf(c))), ...[...coming].map(id => ({ id, state: 'running' }))], false)
    if (!no) { coming.add(name); return }
    if (Date.now() > until) throw new BoxError(no)
    // one that is not in a queue is free, so its lock is had at once: nobody waits here for somebody who waits for a place
    const rest = resting(all, used, n => queues.has(n) || coming.has(n), Date.now())
    const slept = rest && await lockedBox(rest, () => putToSleep(rest)).then(() => true, e => log(rest, e.message))
    if (!slept) await new Promise(r => setTimeout(r, 2000))
  }
}
// the server has the memory and the disk for one more of our computers, or a BoxError saying what is short
function checkRoom() {
  const mem = availableMemoryBytes()
  if (mem !== null && mem < LIMITS.freeMemoryGiB * 1024 ** 3) throw new BoxError('The server is short of memory right now. Try again in a few minutes.')
  const fsInfo = fs.statfsSync(os.homedir())
  if (fsInfo.bavail * fsInfo.bsize < LIMITS.freeDiskGiB * 1024 ** 3) throw new BoxError('The server is short of disk space. Tell Bart Decrem or Luke Miratrix.')
}

const used = new Map()          // container name -> when it was last used (ms)
const touch = name => used.set(name, Date.now())
// under the computer's lock; its folder stays, what was in /tmp does not
async function putToSleep(name) {
  const r = await cli(['stop', name], { timeoutMs: 120_000 })
  if (r.code !== 0) throw new Error(`stop failed: ${r.err.trim().split('\n').pop()}`)
  used.delete(name)
  log('asleep', name)
}

async function make(pid, name, net) {
  const img = await cli(['image', 'inspect', IMAGE], { timeoutMs: 30_000 })
  if (img.code !== 0) throw new BoxError('The project computer is not set up on this server yet. Tell Bart Decrem or Luke Miratrix.')
  const label = `${LABEL}=${pid}`
  const vols = table(await cli(['volume', 'ls'], { timeoutMs: 30_000 })).map(c => c[0])
  if (!vols.includes(boxName(pid))) {
    const v = await cli(['volume', 'create', '-s', LIMITS.disk, '--label', label, boxName(pid)])
    if (v.code !== 0) throw new Error(`volume create failed: ${v.err.trim().split('\n').pop()}`)
    // a new volume's root belongs to root: hand it to `work` once, in a throwaway computer with no network that runs
    // only chown (no command of the project's)
    const c = await cli(['run', '--rm', '--network', 'none', '--no-dns', '--user', 'root', '--entrypoint', '/bin/chown', '-v', `${boxName(pid)}:${WORK}`, IMAGE, '1000:1000', WORK], { timeoutMs: 180_000 })
    if (c.code !== 0) throw new Error(`could not prepare the disk: ${c.err.trim().split('\n').pop()}`)
  }
  const vol = boxName(pid)
  // the network on: the same seals, plus the two sockets, the proxy's settings and the bridge as the first process
  const extra = net ? ['--label', 'workshop.network=1', '-v', `${net.out}:/workshop/out.sock`, '-v', `${net.door}:/workshop/door.sock`, ...NET_ENV, '--entrypoint', '/bin/bash'] : []
  const r = await cli(['create', '--name', name, '--label', label, '--init',
    '--network', 'none', '--no-dns',
    '--cpus', String(LIMITS.cpus), '--memory', `${LIMITS.memoryMiB}M`,
    '--cap-drop', 'ALL', '--read-only', '--tmpfs', '/tmp',
    '--user', '65534:65534', '--ulimit', `nproc=${LIMITS.processes}:${LIMITS.processes}`,
    '-v', `${vol}:${WORK}`, ...extra, IMAGE, ...(net ? ['-c', BRIDGE] : [])], { timeoutMs: 180_000 })
  if (r.code !== 0) throw new Error(`create failed: ${r.err.trim().split('\n').pop()}`)
  log('made', name)
}

// the project's computer, running; made the first time, woken when asleep
async function ensure(pid) {
  const net = networkOf(pid)
  const name = net ? netName(pid) : boxName(pid), other = net ? boxName(pid) : netName(pid)
  let all = await listAll()
  // the switch changed since the computer was made: the one made the other way goes (its disk stays)
  if (all.some(x => idOf(x) === other)) {
    await cli(['stop', other], { timeoutMs: 120_000 })
    await cli(['rm', '--force', other], { timeoutMs: 120_000 })
    used.delete(other)
    log('removed', other, 'the network was switched')
    all = await listAll()
  }
  const c = all.find(x => idOf(x) === name)
  if (c && stateOf(c) === 'running') { touch(name); return name }
  checkRoom()
  if (!net) await takePlace(name)               // one whose site always runs needs none (noPlace)
  try {
    if (!c) await make(pid, name, net)
    const s = await cli(['start', name], { timeoutMs: 180_000 })
    if (s.code !== 0) throw new Error(`start failed: ${s.err.trim().split('\n').pop()}`)
    for (let i = 0; i < 60; i++) {
      const t = await cli(['exec', '--user', USER, name, '/bin/true'], { timeoutMs: 15_000 })
      if (t.code === 0) { touch(name); log('awake', name); if (net) started(pid); return name }
      await new Promise(r => setTimeout(r, 500))
    }
    throw new Error('the computer started but does not answer')
  } finally { coming.delete(name) }
}

// one process in the computer as `work`, in /work; its output (stdout and stderr together, in order of arrival)
async function execIn(name, argv, { input = null, timeoutMs = 30_000, maxBytes = 4 * 1024 ** 2 } = {}) {
  const t0 = Date.now()
  const env = name.endsWith('-net') ? NET_ENV.filter(x => x !== '--env').flatMap(e => ['-e', e]) : []
  const r = await cli(['exec', ...(input !== null ? ['-i'] : []), '--user', USER, '--workdir', WORK, '--ulimit', `nproc=${LIMITS.processes}:${LIMITS.processes}`, ...env, name, ...argv],
    { input, timeoutMs, maxBytes })
  touch(name)
  return { ...r, seconds: (Date.now() - t0) / 1000 }
}
// stop every process `work` has in the computer (a command's leftovers); the computer itself keeps running
const sweep = name => cli(['exec', '--user', USER, name, '/bin/bash', '-c', 'kill -9 -1 2>/dev/null; true'], { timeoutMs: 30_000 })

const listing = max => `cd /work 2>/dev/null || exit 0; find . -xdev \\( -path ./.home -o -path ./.cache \\) -prune -o -type f -printf '%P\\t%s\\t%T@\\n' 2>/dev/null | head -n ${max + 1}`
const LIST = listing(LIMITS.listMax)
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

// The files `pick` chooses from the folder's listing, all read at one moment: [{ path, data, exec }]. For the versions of
// the project's code (history.mjs) and a folder offered as a download (downloads.mjs). Symbolic links are not followed.
const READ_MANY = `import json, os, stat, sys
out = sys.stdout.buffer
for p in json.load(sys.stdin):
    try:
        fd = os.open(os.path.join('/work', p), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        continue
    with os.fdopen(fd, 'rb') as f:
        s = os.fstat(f.fileno())
        if not stat.S_ISREG(s.st_mode):
            continue
        data = f.read(s.st_size)
    out.write(json.dumps({'path': p, 'size': len(data), 'exec': bool(s.st_mode & 0o100)}).encode() + b'\\n')
    out.write(data)
`
export function readMany(pid, pick) {
  if (BOX === 'stand-in') return standIn.readMany(pid, pick)
  return locked(pid, async () => {
    const name = await ensure(pid)
    const all = parseList((await execIn(name, ['/bin/bash', '-c', listing(LIMITS.manyMax)], { maxBytes: 32 * 1024 ** 2 })).out)
    if (all.length > LIMITS.manyMax) throw new BoxError(`The project's folder holds more than ${LIMITS.manyMax.toLocaleString('en-US')} files.`)
    const paths = pick(all).map(f => f.path).filter(p => !p.startsWith('/') && !p.split('/').includes('..'))
    if (!paths.length) return []
    const r = await execIn(name, ['/usr/bin/python3', '-I', '-c', READ_MANY], { input: Buffer.from(JSON.stringify(paths)), timeoutMs: 120_000, maxBytes: LIMITS.manyBytes })
    if (r.code !== 0) throw new Error(`reading the files failed: ${r.err.trim().split('\n').pop()}`)
    if (r.cut) throw new BoxError(`That is more than ${LIMITS.manyBytes / 1024 ** 2} MB at once.`)
    const files = []
    for (let at = 0; at < r.out.length;) {
      const nl = r.out.indexOf(10, at), h = JSON.parse(r.out.subarray(at, nl).toString('utf8'))
      files.push({ path: h.path, exec: h.exec, data: r.out.subarray(nl + 1, nl + 1 + h.size) })
      at = nl + 1 + h.size
    }
    return files
  })
}
// remove files of the folder (a folder left empty goes too)
export function remove(pid, paths) {
  if (BOX === 'stand-in') return standIn.remove(pid, paths)
  const list = paths.map(relPath).filter(Boolean)
  return locked(pid, async () => {
    const name = await ensure(pid)
    const r = await execIn(name, ['/bin/bash', '-c', "cd /work && xargs -0 -r rm -f -- && find . -xdev -mindepth 1 -type d -empty -not -path './.home*' -not -path './.cache*' -not -path './lost+found' -delete 2>/dev/null; true"], { input: Buffer.from(list.map(p => `./${p}\0`).join('')), timeoutMs: 60_000 })
    if (r.code !== 0) throw new Error(`removing failed: ${r.err.trim().split('\n').pop()}`)
  })
}

// write a file (its folders are made); { path, size }. exec: whether it can be run (left as it is when not given)
export function write(pid, p, data, { exec } = {}) {
  if (BOX === 'stand-in') return standIn.write(pid, p, data, { exec })
  const rel = relPath(p)
  if (!rel) throw new BoxError('Name a file, not the folder.')
  return locked(pid, async () => {
    const name = await ensure(pid)
    const r = await execIn(name, ['/bin/bash', '-c', 'mkdir -p -- "$(dirname -- "$1")" && cat > "$1" && case "$2" in x) chmod u+x -- "$1";; -) chmod a-x -- "$1";; esac', '_', absPath(rel), exec === undefined ? '' : exec ? 'x' : '-'], { input: Buffer.from(data), timeoutMs: 120_000 })
    if (r.code !== 0) throw new BoxError(`The file could not be written: ${r.err.trim().split('\n').pop() || 'the disk may be full'}.`)
    return { path: rel, size: Buffer.byteLength(data) }
  })
}

// The project is deleted: its computer and its disk go. Waits for what is running in it.
export function destroy(pid) {
  if (BOX === 'stand-in') return standIn.destroy(pid)
  const name = boxName(pid)
  return locked(pid, async () => {
    for (const n of [name, netName(pid)]) {
      await cli(['stop', n], { timeoutMs: 120_000 })
      await cli(['rm', '--force', n], { timeoutMs: 120_000 })
      used.delete(n)
    }
    await cli(['volume', 'rm', name], { timeoutMs: 120_000 })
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
    // a computer with the network on keeps its server running: it does not sleep
    if (!name.startsWith(PREFIX) || name.endsWith('-net') || stateOf(c) !== 'running') continue
    if (!used.has(name)) { touch(name); continue }
    if (Date.now() - used.get(name) < LIMITS.idleMinutes * 60_000) continue
    await lockedBox(name, async () => { if (used.has(name) && Date.now() - used.get(name) >= LIMITS.idleMinutes * 60_000) await putToSleep(name) })
  }
}
let timer = null
export function startSleeper() {
  if (BOX === 'stand-in' || timer) return
  timer = setInterval(() => sleepIdle().catch(e => log('sleep failed', e?.message || e)), 60_000)
  timer.unref()
}

// ======================================================================================= the project's server (network on)
// Run as SITE_USER in a loop that starts /work/serve again two seconds after it ends (a crash); stopped by stopping
// every process of that user. All of it under the project's lock, like a command.

// The computer made the way the switch says, running, with its server running. Returns false when the network is off.
export function keepServing(pid) {
  if (BOX === 'stand-in') return standIn.keepServing(pid)
  if (!networkOf(pid)) return Promise.resolve(false)
  return locked(pid, async () => {
    const name = await ensure(pid)
    const r = await cli(['exec', '--user', SITE_USER, name, '/usr/bin/pgrep', '-u', '1001', '-f', 'workshop-serve-loop'], { timeoutMs: 15_000 })
    if (r.code === 0) return true
    await startLoop(name)
    return true
  })
}
const startLoop = async name => {
  const r = await cli(['exec', '--detach', '--user', SITE_USER, '--workdir', WORK, ...NET_ENV.filter(x => x !== '--env').flatMap(e => ['-e', e]), '-e', 'HOME=/tmp',
    name, '/bin/bash', '-c', SERVE, 'workshop-serve-loop'], { timeoutMs: 30_000 })
  if (r.code !== 0) throw new Error(`the project's server did not start: ${r.err.trim().split('\n').pop()}`)
  log('serving', name)
}
// Start the project's server again (after its code changed). Nothing when the network is off.
export function restartServing(pid) {
  if (BOX === 'stand-in') return standIn.restartServing(pid)
  if (!networkOf(pid)) return Promise.resolve(false)
  return locked(pid, async () => {
    const name = await ensure(pid)
    await cli(['exec', '--user', SITE_USER, name, '/bin/bash', '-c', 'kill -9 -1 2>/dev/null; true'], { timeoutMs: 30_000 })
    await startLoop(name)
    return true
  })
}
// The switch was turned: the computer made the other way is stopped and removed now (its disk stays); the next use
// makes it again.
export function switched(pid) {
  if (BOX === 'stand-in') return standIn.switched(pid)
  const other = networkOf(pid) ? boxName(pid) : netName(pid)
  return locked(pid, async () => {
    await cli(['stop', other], { timeoutMs: 120_000 })
    await cli(['rm', '--force', other], { timeoutMs: 120_000 })
    used.delete(other)
  })
}
// One connection to the project's server inside the computer, for the desk: a `container exec` of socat whose
// standard input and output are the connection. Never under the lock (a request must not wait for a command).
export function relay(pid) {
  return spawn(CONTAINER_BIN, ['exec', '-i', '--user', SITE_USER, netName(pid), 'socat', '-t', '30', 'STDIO', `TCP:127.0.0.1:${SITE_PORT}`],
    { stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: os.homedir() } })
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
  async readMany(pid, pick) {
    return pick(snapshot(pid)).map(f => ({ path: f.path, exec: !!filesOf(pid).get(f.path).exec, data: filesOf(pid).get(f.path).data }))
  },
  async remove(pid, paths) { for (const p of paths) filesOf(pid).delete(relPath(p)) },
  async write(pid, p, data, { exec } = {}) {
    const rel = relPath(p)
    if (!rel) throw new BoxError('Name a file, not the folder.')
    filesOf(pid).set(rel, { data: Buffer.from(data), mtime: new Date().toISOString(), exec: exec ?? filesOf(pid).get(rel)?.exec })
    return { path: rel, size: Buffer.byteLength(data) }
  },
  async destroy(pid) { memory.delete(pid); stopLocal(pid) },
  // with the network on, the project's server is the app's own folder in this repo (apps/<app>/server.mjs), run as a
  // process of this machine that listens on the project's site socket; nothing else of a computer is pretended
  async keepServing(pid) {
    const net = networkOf(pid)
    if (!net) { stopLocal(pid); return false }
    if (!net.app) return true
    const cur = local.get(pid)
    if (cur && cur.exitCode === null && cur.signalCode === null) return true
    const dir = path.join(APPS_DIR, net.app)
    const child = spawn(process.execPath, ['--no-warnings', path.join(path.dirname(new URL(import.meta.url).pathname), 'stand-in-serve.mjs'), path.join(dir, 'server.mjs')], { cwd: dir, stdio: ['pipe', 'inherit', 'inherit'],
      env: { PATH: process.env.PATH, WORKSHOP_DOOR: net.door, WORKSHOP_LISTEN: net.site, ...(process.env.CASBS_AGENTS_CLOCK_FILE ? { WORKSHOP_CLOCK_FILE: process.env.CASBS_AGENTS_CLOCK_FILE } : {}) } })
    local.set(pid, child)
    started(pid)
    return true
  },
  async restartServing(pid) { stopLocal(pid); return standIn.keepServing(pid) },
  async switched(pid) { if (!networkOf(pid)) stopLocal(pid) },
}
const local = new Map()         // pid -> the stand-in's server process
function stopLocal(pid) { const c = local.get(pid); if (c) { c.kill('SIGKILL'); local.delete(pid) } }
process.on('exit', () => { for (const c of local.values()) c.kill('SIGKILL') })
