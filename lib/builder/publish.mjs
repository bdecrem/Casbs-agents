// A page of a Builder project on the public web, at https://sites.ola.cx/<name>/ (Bart, Dec 24, 2026: "Fix it so builder
// projects can build web pages and deploy to an Ola.cx url"; "Ola has a publish feature/ maybe that's a good model for
// this"; "we need to upgrade the workshop to support this for everyone"). It is Ola's own way of publishing and Ola's own
// host (hilma, apps/activist-ai/README.md, "Publish"):
//   - the pages are files in one git repository that a web host serves, a folder for each. The Studio serves no public
//     page: a busy one costs it nothing, and they stay up when it is down;
//   - the host is not the Workshop's own address, and serves every page sandboxed: a page's script runs, and can reach
//     neither the Workshop, nor a sign-in, nor another page. So nothing is loosened here (lib/http.mjs, forward.mjs);
//   - the files are read out of the project's computer, which has no way to publish by itself.
// Several machines publish to that repository (Ola's, and now this one). Everyone writes the whole site as one commit without
// a parent, so a page taken down is in no commit that is kept, on top of the branch as it is at that moment, touches only the
// folders that are its own, and pushes only if nobody else pushed in between; otherwise it starts over.
//
// One page or folder of pages per project; publishing again replaces it. A row of web_pages (accounts migration 25) is a
// name that is ours. A row without a project is one to take off the web: a page taken down, a project deleted, an address
// given up for another. sweep() does that, and tries again every minute until it is done.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { db, tx, now } from '../db.mjs'
import { SITES_FILE, SITES_ORIGIN, SITES_TICK_MS } from '../config.mjs'
import { politeFetcher, NotFound, Refused } from '../research/fetcher.mjs'
import { storeFor } from '../research/store.mjs'
import { slugFrom } from '../names.mjs'
import * as box from './box.mjs'
import * as history from './history.mjs'
import { WEB_FILE, secretIn, problems } from './webcheck.mjs'

const MAX_FILES = 300, FILE_BYTES = 20 * 1024 ** 2, MAX_BYTES = 50 * 1024 ** 2
const LIVE_MS = 4 * 60_000
const NAME_RE = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){2,31}$/
// Ola's own words and the host's: nobody publishes under them (RESERVED_NAMES in Ola's sites.mjs)
const KEPT = new Set('api www ola app admin sites site help support login signin sign-in account security official status static assets public vercel index abuse report workshop the-workshop'.split(' '))
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'publish', ...a)

export const addressOf = name => `${SITES_ORIGIN}/${name}/`
/** The project's page on the web: { name, address, path, files, bytes, by_name, at }, or null. */
export function pageOf(project) {
  const r = db.prepare('SELECT w.* FROM web_pages w JOIN projects p ON p.id = w.project_id WHERE p.public_id = ?').get(project.public_id)
  return r ? { ...r, address: addressOf(r.name) } : null
}

// ---- the repository. Its address and key are Ola's, read from Ola's own settings file when they are needed; the file is
// never changed, copied or logged.
function account() {
  let text
  try { text = fs.readFileSync(SITES_FILE, 'utf8') } catch { return null }
  const v = Object.fromEntries([...text.matchAll(/^\s*OLA_SITES_GIT_([A-Z]+)\s*=\s*(.*?)\s*$/gm)].map(m => [m[1], m[2].replace(/^(['"])(.*)\1$/, '$2')]))
  return v.REMOTE ? { remote: v.REMOTE, key: v.KEY || '', branch: v.BRANCH || 'main', author: v.AUTHOR || 'The Workshop', email: v.EMAIL || 'sites@ola.cx' } : null
}
const NOT_SET_UP = 'Publishing pages is not set up on this server.'
function gitIn(dir, a) {
  const ssh = ['ssh', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=20', ...(a.key ? ['-o', 'IdentitiesOnly=yes', '-i', `'${a.key.replace(/'/g, '')}'`] : [])]
  const env = { PATH: '/usr/bin:/bin:/opt/homebrew/bin:/usr/local/bin', HOME: os.homedir(), LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: ssh.join(' ') }
  return (args, input = null) => new Promise((resolve, reject) => {
    const child = spawn('git', ['--git-dir', dir, ...args], { env, stdio: [input === null ? 'ignore' : 'pipe', 'pipe', 'pipe'], timeout: 120_000 })
    const out = [], err = []
    child.stdout.on('data', d => out.push(d))
    child.stderr.on('data', d => err.push(d))
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve(Buffer.concat(out).toString('utf8')) : reject(Object.assign(new Error(`git ${args[0]}: ${Buffer.concat(err).toString('utf8').trim().split('\n').pop().slice(0, 200) || 'stopped'}`), { said: Buffer.concat(err).toString('utf8') })))
    if (input !== null) { child.stdin.on('error', () => {}); child.stdin.end(input) }
  })
}
const quoted = p => `"${p.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
class Taken extends Error {}
/** One change of the site: a folder put in the place of the one of that name (put: { name, files }), folders taken out (drop). */
async function change(a, { put = null, ours = false, drop = [] }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-sites-')), git = gitIn(dir, a), ref = `refs/heads/${a.branch}`
  try {
    await git(['init', '-q', '--bare'])
    for (let tries = 1; ; tries++) {
      await git(['fetch', '-q', '--depth', '1', a.remote, `+${ref}:refs/workshop/base`])
      const [base, tree] = (await git(['rev-parse', 'refs/workshop/base', 'refs/workshop/base^{tree}'])).trim().split('\n')
      if (put && !ours && (await git(['ls-tree', '-z', '--name-only', base])).split('\0').includes(put.name)) throw new Taken()
      const at = `${Math.floor(Date.now() / 1000)} +0000`, who = `${a.author.replace(/[<>\n]/g, '')} <${a.email.replace(/[<>\s]/g, '')}>`, say = Buffer.from(put ? `workshop: ${put.name}` : `workshop: took down ${drop.join(', ')}`)
      const parts = [Buffer.from(`commit refs/workshop/next\nauthor ${who} ${at}\ncommitter ${who} ${at}\ndata ${say.length}\n`), say, Buffer.from(`\nM 040000 ${tree} ""\n`)]
      for (const name of [...drop, ...(put ? [put.name] : [])]) parts.push(Buffer.from(`D ${quoted(name)}\n`))
      for (const f of put?.files || []) parts.push(Buffer.from(`M 100644 inline ${quoted(`${put.name}/${f.path}`)}\ndata ${f.data.length}\n`), f.data, Buffer.from('\n'))
      await git(['fast-import', '--quiet', '--force', '--done'], Buffer.concat([...parts, Buffer.from('\ndone\n')]))
      if ((await git(['rev-parse', 'refs/workshop/next^{tree}'])).trim() === tree) return      // it is like that already
      try { return void await git(['push', '-q', `--force-with-lease=${ref}:${base}`, a.remote, `+refs/workshop/next:${ref}`]) } catch (e) {
        // somebody else published in between: again, from the site as it is now
        if (tries < 5 && /stale info|rejected|fetch first|non-fast-forward|cannot lock ref/i.test(e.said || '')) continue
        throw e
      }
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}
// one change at a time
let line = Promise.resolve()
const inTurn = fn => { const run = line.then(fn); line = run.catch(() => {}); return run }

// ---- publishing
/** The files under a page or folder of the project, as they will be on the web. Throws with what is wrong. */
async function gather(pid, from) {
  const rel = box.relPath(from)
  if (!rel) throw new box.BoxError("Put the page in a folder of its own, such as site/, and publish that: the project's whole folder holds more than the page.")
  const page = /\.html?$/i.test(rel)
  const skipped = []
  const files = await box.readMany(pid, all => {
    const mine = all.filter(f => page ? f.path === rel : f.path.startsWith(`${rel}/`)).filter(f => {
      const p = page ? 'index.html' : f.path.slice(rel.length + 1)
      if (history.isPrivate(f.path)) throw new box.BoxError(`${f.path} is a file for keys and passwords, so nothing was published. Move it out of ${rel}/.`)
      const ok = !history.isJunk(f.path) && !p.split('/').some(x => x.startsWith('.')) && !/[\n\r]/.test(p) && WEB_FILE.test(p)
      if (!ok) skipped.push(p)
      return ok
    })
    if (mine.length > MAX_FILES) throw new box.BoxError(`A published page has at most ${MAX_FILES} files.`)
    const big = mine.find(f => f.size > FILE_BYTES)
    if (big) throw new box.BoxError(`${big.path} is larger than ${FILE_BYTES / 1024 ** 2} MB, the most one published file may be.`)
    if (mine.reduce((s, f) => s + f.size, 0) > MAX_BYTES) throw new box.BoxError(`A published page and its files are at most ${MAX_BYTES / 1024 ** 2} MB together.`)
    return mine
  })
  if (!files.length && !skipped.length) throw new box.BoxError(`There is no page at "${rel}" in the project's folder.`)
  const out = files.map(f => ({ path: page ? 'index.html' : f.path.slice(rel.length + 1), data: f.data }))
  if (!out.some(f => f.path === 'index.html')) throw new box.BoxError(`${rel}/ has no index.html, the page a visitor sees first.`)
  for (const f of out) { const why = secretIn(f); if (why) throw new box.BoxError(`${f.path} ${why}, so nothing was published. Take it out first.`) }
  return { rel, files: out, skipped }
}
// an address from the project's name: short enough, free here, and none of the words that are kept
function nameFrom(title) {
  const slug = slugFrom(title, () => false).slice(0, 28).replace(/-+$/, ''), base = slug.length < 3 ? `page-${slug}` : slug
  const free = n => NAME_RE.test(n) && !KEPT.has(n) && !db.prepare('SELECT 1 FROM web_pages WHERE name = ?').get(n)
  let n = 1
  while (!free(n === 1 ? base : `${base}-${n}`)) n++
  return n === 1 ? base : `${base}-${n}`
}
const taken = name => new box.BoxError(`The address ${addressOf(name)} is taken. Choose another name.`)
/**
 * Puts a page (an .html file) or a folder with an index.html on the web, in the place of the one there was. name: the last
 * part of the address; without it the one the project has, or one made from the project's name. Returns { published: false,
 * fix } when something in it will not work there, unless anyway; else { address, files, live, skipped }: live is what the
 * address itself showed, never a guess.
 */
export async function publish(project, { path: from, name = '', anyway = false, by, cid = null }) {
  const pid = project.public_id, a = account()
  if (!a) throw new box.BoxError(NOT_SET_UP)
  let want = String(name || '').trim().toLowerCase()
  if (want && (!NAME_RE.test(want) || KEPT.has(want))) throw new box.BoxError(KEPT.has(want) ? `"${want}" cannot be used as an address. Choose another name.` : 'The name in the address is 3 to 32 lower-case letters, digits and single dashes, such as bouncing-ball.')
  await history.save(pid, { by, what: 'The code before publishing the page' })
  const { rel, files, skipped } = await gather(pid, from)
  const fix = problems(files)
  if (fix.length && !anyway) return { published: false, fix }

  const { again, before } = await inTurn(async () => {
    const old = pageOf(project)
    want ||= old?.name || nameFrom(project.name)
    const row = db.prepare('SELECT project_id FROM web_pages WHERE name = ?').get(want)
    if (row?.project_id && row.project_id !== project.id) throw taken(want)
    // the name is ours before anything is pushed: a push that nobody finishes writing down is swept away again
    if (!row) db.prepare('INSERT INTO web_pages (name) VALUES (?)').run(want)
    try { await change(a, { put: { name: want, files }, ours: !!row }) } catch (e) {
      if (!row) db.prepare('DELETE FROM web_pages WHERE name = ?').run(want)
      if (e instanceof Taken) throw taken(want)
      log(pid, 'failed:', e?.message || e)
      throw new box.BoxError('The page could not be sent to the web just now, and nothing changed there. Try again in a minute.')
    }
    tx(() => {
      db.prepare('UPDATE web_pages SET project_id = NULL WHERE project_id = ? AND name <> ?').run(project.id, want)
      db.prepare('UPDATE web_pages SET project_id = ?, path = ?, files = ?, bytes = ?, by_name = ?, at = ? WHERE name = ?').run(project.id, rel, files.length, files.reduce((s, f) => s + f.data.length, 0), by, now(), want)
    })
    return { again: !!old, before: old && old.name !== want ? old.address : null }
  })
  const address = addressOf(want)
  storeFor(pid).noteChange('page', `${by} published ${rel} at ${address}.`, cid)
  log(pid, want, files.length)
  const live = await shows(address, files.find(f => f.path === 'index.html').data)
  return { published: true, address, files: files.length, live, again, ...(before ? { before } : {}), ...(skipped.length ? { skipped: skipped.slice(0, 20) } : {}) }
}
// The address, read the way anyone would, until it shows this very page three times running: the host takes a minute or so,
// and its machines change over one after another.
async function shows(address, page) {
  const want = crypto.createHash('sha256').update(page).digest('hex')
  let get = politeFetcher().get, streak = 0
  for (const until = Date.now() + LIVE_MS; Date.now() < until;) {
    let same = false
    try { same = crypto.createHash('sha256').update((await get(address, FILE_BYTES)).body).digest('hex') === want } catch (e) {
      if (e instanceof Refused) get = politeFetcher().get
      if (!(e instanceof NotFound)) await new Promise(r => setTimeout(r, 5000))
    }
    streak = same ? streak + 1 : 0
    if (streak === 3) return true
  }
  return false
}

// ---- taking down
/** Takes the project's page off the web. Returns null when it has none, else whether that is done; if not, sweep() goes on. */
export async function takeDown(project, { by, cid = null }) {
  // in turn, so one being published just now is there first and goes too
  const page = await inTurn(() => {
    const p = pageOf(project)
    if (p) db.prepare('UPDATE web_pages SET project_id = NULL WHERE name = ?').run(p.name)
    return p
  })
  if (!page) return null
  storeFor(project.public_id).noteChange('page', `${by} took the page at ${page.address} off the web.`, cid)
  await sweep()
  return { address: page.address, done: !db.prepare('SELECT 1 FROM web_pages WHERE name = ?').get(page.name) }
}
/** Takes every page without a project off the web. A failure is logged and tried again a minute later. */
export const sweep = () => inTurn(async () => {
  const gone = db.prepare('SELECT name FROM web_pages WHERE project_id IS NULL').all().map(r => r.name), a = gone.length ? account() : null
  if (!a) return
  try { await change(a, { drop: gone }) } catch (e) { return log('not taken down yet:', gone.join(', '), e?.message || e) }
  for (const n of gone) db.prepare('DELETE FROM web_pages WHERE name = ? AND project_id IS NULL').run(n)
  log('taken down', gone.join(', '))
})
let timer = null
export function start() {
  if (timer) return
  sweep()
  timer = setInterval(sweep, SITES_TICK_MS)
  timer.unref()
}
