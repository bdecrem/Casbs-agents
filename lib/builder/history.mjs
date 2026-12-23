// The versions of a Builder project's own code (Bart, Dec 22: every project's code is under version control, in git
// repositories we host ourselves, one per project, on the Studio). Git itself, not a system of our own: one bare
// repository per project, in the project's folder beside its database (projects/<public id>/code.git), so it goes with
// the nightly backup and with the project when it is deleted.
//
// The repository is on the server, not in the project's computer: the code that runs in there can neither rewrite its
// history nor reach git. After anything that may have changed the folder (a command, a file written, an app installed,
// files put in from outside) save() reads the code out of the computer and commits it when it differs. There is one
// line of versions, `main`; version n is its nth commit. Nothing is ever checked out here, no hook or setting of the
// project's is read, and what a file holds is only ever shown as escaped text or sent as an attachment.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { projectDir } from '../projects.mjs'
import * as box from './box.mjs'

export const KEEP = { fileBytes: 1024 ** 2, files: 5000, bytes: 50 * 1024 ** 2 }
const DIFF_CHARS = 200_000
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'history', ...a)

// What counts as the project's code: every file of its folder up to 1 MB, but not copies of library documents (the
// library keeps those), what tools make for themselves, databases, or files that hold keys (.env, *.local.*, *.pem,
// *.key), which must never be in a history.
const SKIP_FOLDERS = new Set(['node_modules', '__pycache__', '.git', '.venv', 'venv', '.home', '.cache', 'lost+found'])
const PRIVATE = /^(\.env(\..*)?|.*\.local\.[^.]+|.*\.(pem|key))$/i
const DATABASE = /\.(db|db-wal|db-shm|sqlite3?)$/i
const lastOf = p => p.slice(p.lastIndexOf('/') + 1)
/** A file that holds a key or a password, by its name: never in a history, never in a download open to everyone. */
export const isPrivate = p => PRIVATE.test(lastOf(p))
/** What tools make for themselves, in no history and no download. */
export const isJunk = p => p.split('/').some(x => SKIP_FOLDERS.has(x.toLowerCase())) || /(\.pyc|^\.DS_Store)$/i.test(lastOf(p))
export const isCode = p => !p.startsWith('library/') && !isJunk(p) && !isPrivate(p) && !DATABASE.test(p) && !/[\n\r]/.test(p)
/** The files of a listing that are kept, within the limits (the largest are left out first). */
export function pick(files) {
  let bytes = 0
  return files.filter(f => isCode(f.path) && f.size <= KEEP.fileBytes).sort((a, b) => a.size - b.size)
    .filter((f, i) => i < KEEP.files && (bytes += f.size) <= KEEP.bytes)
}

// ---- git, with none of the server's settings and none of the project's
const repo = pid => path.join(projectDir(pid), 'code.git')
export const repoPath = repo
export const exists = pid => fs.existsSync(path.join(repo(pid), 'HEAD'))
const ENV = { PATH: '/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin', HOME: '/var/empty', LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' }
function git(pid, args, { input = null, maxBytes = 128 * 1024 ** 2, cutAt = 0 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['--git-dir', repo(pid), '-c', 'core.quotePath=false', ...args], { env: ENV, stdio: [input === null ? 'ignore' : 'pipe', 'pipe', 'pipe'] })
    const out = [], err = []
    let size = 0, cut = false
    child.stdout.on('data', d => {
      if (cut) return
      out.push(d); size += d.length
      if (cutAt && size > cutAt) { cut = true; child.kill() } else if (size > maxBytes) { child.kill(); reject(new Error(`git ${args[0]}: more than ${maxBytes} bytes`)) }
    })
    child.stderr.on('data', d => err.push(d))
    child.on('error', reject)
    child.on('close', code => cut || code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`git ${args[0]}: ${Buffer.concat(err).toString('utf8').trim().slice(0, 300) || `exit ${code}`}`)))
    if (input !== null) { child.stdin.on('error', () => {}); child.stdin.end(input) }
  })
}
const text = async (pid, args, o) => (await git(pid, args, o)).toString('utf8')

// one save at a time per project, in the order they were asked for
const queues = new Map()
function inTurn(pid, fn) {
  const run = (queues.get(pid) || Promise.resolve()).catch(() => {}).then(fn)
  const tail = run.catch(() => {})
  queues.set(pid, tail)
  tail.then(() => { if (queues.get(pid) === tail) queues.delete(pid) })
  return run
}

// ---- saving
const oneLine = (s, n) => String(s || '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, n)
const quoted = p => `"${p.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
/**
 * Keeps the code as it is now. { by: the person it is for, what: one line, run: the run's number, put: the folder it was
 * put into from outside }. Returns the new version's number, or null when the code is the same as the newest version.
 */
export const save = (pid, about) => inTurn(pid, () => saveNow(pid, about))
async function saveNow(pid, { by, what, run = null, put = null }) {
  const files = await box.readMany(pid, pick)
  const first = !exists(pid)
  if (first) {
    // no folder: the project was deleted while this waited its turn
    if (!files.length || !fs.existsSync(projectDir(pid))) return null
    await git(pid, ['init', '-q', '--bare', '-b', 'main'])
  }
  const has = await head(pid)
  const name = oneLine(by, 100).replace(/[<>]/g, '') || 'The Workshop', at = `${Math.floor(Date.now() / 1000)} +0000`
  const message = Buffer.from(`${oneLine(what, 200) || 'Changed the code'}\n${run || put ? '\n' : ''}${run ? `Run: ${run}\n` : ''}${put ? `Put: ${put}\n` : ''}`)
  const parts = [Buffer.from(`commit refs/workshop/next\nauthor ${name} <member@workshop.invalid> ${at}\ncommitter The Workshop <workshop@workshop.invalid> ${at}\ndata ${message.length}\n`), message, Buffer.from(`\n${has ? 'from refs/heads/main^0\n' : ''}deleteall\n`)]
  for (const f of files) parts.push(Buffer.from(`M ${f.exec ? '100755' : '100644'} inline ${quoted(f.path)}\ndata ${f.data.length}\n`), f.data, Buffer.from('\n'))
  parts.push(Buffer.from('\ndone\n'))
  await git(pid, ['fast-import', '--quiet', '--force', '--done'], { input: Buffer.concat(parts) })
  const [next, tree] = (await text(pid, ['rev-parse', 'refs/workshop/next', 'refs/workshop/next^{tree}'])).trim().split('\n')
  if (has && (await text(pid, ['rev-parse', `${has}^{tree}`])).trim() === tree) return null
  await git(pid, ['update-ref', 'refs/heads/main', next])
  git(pid, ['gc', '--auto', '--quiet']).catch(() => {})
  return count(pid)
}
/** save(), for the callers whose work is done whatever happens here: a failure is logged, and answered as null. */
export const saveQuietly = (pid, about) => save(pid, about).catch(e => { log(pid, 'not saved:', e?.message || e); return null })

// ---- reading
const head = async pid => exists(pid) ? (await text(pid, ['for-each-ref', '--format=%(objectname)', 'refs/heads/main'])).trim() || null : null
/** How many versions there are. */
export const count = async pid => await head(pid) ? Number(await text(pid, ['rev-list', '--count', 'main'])) : 0
const FORMAT = '--format=%x1e%H%x1f%an%x1f%cI%x1f%s%x1f%(trailers:key=Run,valueonly,separator=%x2C)%x1f%(trailers:key=Put,valueonly,separator=%x2C)%x1f'
function parse(out, newest) {
  return out.split('\x1e').slice(1).map((r, i) => {
    const [sha, by, at, what, run, put, rest] = r.split('\x1f')
    return { n: newest - i, sha, by, at, what, run: Number(run) || null, put: put || null, files: parseNames(rest || '') }
  })
}
const CHANGE = { A: 'added', M: 'changed', D: 'removed', T: 'changed' }
const parseNames = s => { const p = s.replace(/^\n+/, '').split('\0').map(x => x.replace(/^\n+/, '')).filter(Boolean), out = []; for (let i = 0; i + 1 < p.length; i += 2) out.push({ path: p[i + 1], change: CHANGE[p[i][0]] || 'changed' }); return out }
/** The versions, newest first: { n, by, at, what, run, put, files: [{ path, change }] }. */
export async function list(pid, { limit = 100, skip = 0 } = {}) {
  const n = await count(pid)
  if (!n || skip >= n) return []
  return parse(await text(pid, ['log', FORMAT, '--name-status', '--no-renames', '-z', `--max-count=${limit}`, `--skip=${skip}`, 'main']), n - skip)
}
/** One version, with what it changed as a diff ({ ..., diff, cut }), or null. */
export async function version(pid, n) {
  const v = await one(pid, n)
  if (!v) return null
  const diff = await text(pid, ['show', '--format=', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', v.sha], { cutAt: DIFF_CHARS })
  return { ...v, diff: diff.slice(0, DIFF_CHARS), cut: diff.length > DIFF_CHARS }
}
async function one(pid, n) {
  const all = await count(pid), k = Number(n)
  if (!Number.isInteger(k) || k < 1 || k > all) return null
  return (await list(pid, { limit: 1, skip: all - k }))[0] || null
}
async function tree(pid, sha) {
  const out = await text(pid, ['ls-tree', '-r', '-z', sha])
  return new Map(out.split('\0').filter(Boolean).map(l => { const [m, p] = l.split('\t'); const [mode, , blob] = m.split(' '); return [p, { blob, exec: mode === '100755' }] }))
}
/** The files of a version (paths), or null. */
export async function filesAt(pid, n) { const v = await one(pid, n); return v && [...(await tree(pid, v.sha)).keys()] }
/** A file as it was in a version, or null. */
export async function fileAt(pid, n, p) {
  const v = await one(pid, n), f = v && (await tree(pid, v.sha)).get(p)
  return f ? git(pid, ['cat-file', 'blob', f.blob]) : null
}
/** Whether the folder is, in the newest version, as it was when it was last put in from outside; and who changed it since. */
export async function changedSincePut(pid, folder) {
  const all = await list(pid, { limit: 5000 }), last = all.find(v => v.put === folder)
  if (!last) return all[0] && [...(await tree(pid, all[0].sha)).keys()].some(p => p.startsWith(`${folder}/`)) ? { n: all[0].n, by: all[0].by } : null
  return all.find(v => v.n > last.n && v.files.some(f => f.path.startsWith(`${folder}/`))) || null
}

// ---- going back
/** The code (or only these paths, files or folders) made what it was in version n; what it was before stays a version. */
export async function restore(pid, n, { by, paths = null }) {
  await save(pid, { by, what: 'The code before going back' })
  const v = await one(pid, n)
  if (!v) throw new box.BoxError(`There is no version ${n}.`)
  const newest = (await list(pid, { limit: 1 }))[0]
  const was = await tree(pid, v.sha), is = await tree(pid, newest.sha)
  const wanted = paths?.length ? paths.map(p => box.relPath(p)) : null
  const mine = p => !wanted || wanted.some(w => !w || p === w || p.startsWith(`${w}/`))
  const put = [...was].filter(([p, f]) => mine(p) && (is.get(p)?.blob !== f.blob || is.get(p)?.exec !== f.exec)), gone = [...is.keys()].filter(p => mine(p) && !was.has(p))
  if (wanted && ![...was.keys(), ...is.keys()].some(mine)) throw new box.BoxError(`Version ${n} has no ${wanted.join(', ')}.`)
  if (gone.length) await box.remove(pid, gone)
  for (const [p, f] of put) await box.write(pid, p, await git(pid, ['cat-file', 'blob', f.blob]), { exec: f.exec })
  const made = await save(pid, { by, what: wanted ? `Went back to version ${n} for ${wanted.join(', ')}` : `Went back to version ${n}` })
  return { version: made, back_to: v.n, written: put.map(([p]) => p), removed: gone }
}

// ---- taking it elsewhere
/** A version's code as a zip. */
export async function zipOf(pid, n, folder) { const v = await one(pid, n); return v && git(pid, ['archive', '--format=zip', `--prefix=${folder}/`, v.sha]) }
/** Every version in one file git can clone (a bundle), or null when there is none. */
export const bundle = async pid => await head(pid) ? git(pid, ['bundle', 'create', '-', 'main']) : null
