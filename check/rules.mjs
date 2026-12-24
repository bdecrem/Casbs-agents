// The Workshop's hard rules (CLAUDE.md, "Rules of engagement"), checked before every commit (.githooks/pre-commit)
// and before every deploy (ops/update.sh):
//   1. fetching: all fetching from the web goes through Fideaux. No private fetchers.
//   2. project-code: no project code runs inside the main server.
//   3. limits: work that runs by itself is never refused for a number. Every line of the server that refuses for one is
//      in check/limits.txt, with who is there to hear it.
// When work hits one: stop and tell Bart which rule and why. If he says to do it anyway, add a line to
// check/exceptions.txt naming the exception and that Bart approved it; never loosen the lists below to get past it.
//
//   node check/rules.mjs              the files on disk (tracked and new, not ignored)
//   node check/rules.mjs --staged     what is about to be committed
//   node check/rules.mjs --ref <rev>  a commit, e.g. origin/main (what a deploy is about to run)
//   --root <dir>                      the checkout (default: the one this file is in)
// It uses node: modules only, so a deploy can run the version it is about to install from a copy outside the checkout.
// Exit code 0 when nothing breaks a rule (or every break is an approved exception), 1 otherwise.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// ---- rule 1, fetching. Code that can reach the web (fetch(), http(s).request/get, net/tls connects, WebSocket, curl or
// wget) may stand only here. Fideaux's path is the first two; everything else that needs a page, a paper or a feed
// uses them, through lib/fideaux.mjs where the door has it (papers.mjs, stories.mjs, fetchlist.mjs, collect.mjs do).
const FETCH_ALLOWED = [
  ['lib/research/fetcher.mjs', "Fideaux's polite fetcher: every request to the web is made here (robots.txt, pacing, public addresses only)"],
  ['lib/research/browser.mjs', "Fideaux's browser for the paper search: talks to a local Chrome over its DevTools socket; the page is opened there"],
  ['lib/research/claude.mjs', 'the model API (Claude), not web fetching'],
  ['lib/research/inkling.mjs', 'the model API (Inkling on the Studio), not web fetching'],
  ['lab/shadow-frances/lib/model.mjs', 'the model API (Inkling), in an experiment run by hand, never by the server'],
  ['lib/mail.mjs', 'sending mail through SendGrid, not web fetching'],
  ['lib/builder/egress.mjs', "the Builder computer's one way out when an owner turned its network on: it carries the computer's connections and makes no request of its own"],
  ['check/', 'checks and fakes: they talk to the server under test and to stand-ins on this machine'],
  ['public/', "the page's own script in the browser, talking only to this site"],
]
// A line that names a unix socket or this machine is not the web: the server's own listener, the door and the
// desk of a Builder computer, the box runtime.
const LOCAL = /socketPath|\.sock\b|\/\/(localhost|127\.0\.0\.1)[:/]/
const FETCHING = [
  ['fetch()', /(?<![\w$.])fetch\(/],
  ['http(s).request/get', /\bhttps?2?\.(request|get)\s*\(/],
  ['request/get from node:http(s)', /import\s*\{[^}]*\b(request|get)\b[^}]*\}\s*from\s*['"](node:)?https?['"]/],
  ['a network connection', /\b(net|tls|http2)\.(connect|createConnection)\s*\(|new\s+(net\.)?Socket\s*\(/],
  ['undici', /from\s*['"]undici['"]|require\(\s*['"]undici['"]\s*\)/],
  ['a WebSocket', /new\s+WebSocket\s*\(/],
]
const SHELL_FETCH = /(^|[\s;|&(`$])(curl|wget)\s/            // in a .sh file
const SPAWNED_FETCH = /['"`]\s*(curl|wget)\b/                // a command a script spawns

// ---- rule 2, project code. Project code lives in apps/<name>/ and runs in its Builder project's computer
// (lib/builder/network.mjs copies the folder in); experiments live in lab/. The main server (server.mjs and lib/) is
// the platform: it never imports either, its folders are the platform's parts below, and its types are the ones a
// person can pick, plus the parts. A new name in one of these lists is a platform change: say so, ask Bart, and
// add it in the same commit that builds it.
const PLATFORM_DIRS = {
  research: "Researcher, and the engines the other types share (library, outputs, jobs' work, Fideaux's engines)",
  builder: 'Builder: its agent, its computer, and the ways in and out of the computer',
  coding: 'document coding and validation, a part every type may use',
  designer: 'the Designer, a part every type may use',
  reporter: 'Reporter, a type of project',
  reviewer: 'the Reviewer, a type of project',
  views: 'the pages',
}
const PLATFORM_VIEWS = ['builder', 'designs', 'look', 'outputs', 'owner', 'reporter', 'researcher', 'reviewer']   // the pages of the types and parts above
const PLATFORM_TYPES = ['researcher', 'reviewer', 'factchecker', 'reporter', 'fideaux', 'coding', 'validation', 'designer', 'builder']
const OUTSIDE_SERVER = ['apps', 'lab']

// ---- rule 3, limits. Bart, Dec 23, 2026, after a newsletter with 21 searches got no edition because a run took at most
// 20: "that is a TERRIBLE BUG to have some limit that just breaks the entire thing, unbeknownst at due to no fault by
// the user ... it's super dumb to have that kind of code!" So a line that throws or refuses because something is more than a
// number has a line in check/limits.txt: "<file> | <the number, as the code names it> | <who hears it, and what they can
// do>". It may refuse only a person or the assistant, at the moment they ask. A job, a schedule or an edition goes on: it
// works through all of it, does the rest later, or leaves something out and says so.
const REFUSES = /(?<![=<])>=?\s*(?:\w+\.)*([A-Z][A-Z0-9_]{2,}|\d[\d_]*)\b.*\b(?:throw|refused:)/
const NOT_A_LIMIT = /\.status\b|\b0x/                          // an answer's HTTP status; a character's code

const WHAT = {
  fetching: 'All fetching from the web goes through Fideaux (lib/fideaux.mjs, lib/research/fetcher.mjs): no private fetchers.',
  limits: 'Work that runs by itself is never refused for a number. A line that refuses for one says in check/limits.txt who is there to hear it.',
  'project-code': "No project code runs inside the main server: a project's own code goes in apps/<name>/ and runs in its Builder project's computer.",
}

// ---- the files
const args = process.argv.slice(2)
const opt = name => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1] }
const ROOT = path.resolve(opt('--root') || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'))
const REF = opt('--ref'), STAGED = args.includes('--staged')
const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { maxBuffer: 256 * 1024 ** 2 })
const SCANNED = /\.(mjs|js|cjs|sh)$/

function load() {
  let entries   // [{ file, sha }]
  if (REF || STAGED) {
    const out = (REF ? git('ls-tree', '-r', '-z', REF) : git('ls-files', '-s', '-z')).toString().split('\0').filter(Boolean)
    entries = out.map(l => { const [meta, file] = l.split('\t'); const m = meta.split(' '); return { file, sha: REF ? m[2] : m[1] } })
  } else entries = git('ls-files', '-co', '--exclude-standard', '-z').toString().split('\0').filter(Boolean).map(file => ({ file }))
  const files = entries.map(e => e.file)
  const want = entries.filter(e => SCANNED.test(e.file) || ['check/exceptions.txt', 'check/limits.txt'].includes(e.file))
  const text = new Map()
  if (REF || STAGED) {
    if (want.length) {
      const out = execFileSync('git', ['-C', ROOT, 'cat-file', '--batch'], { input: want.map(e => e.sha).join('\n') + '\n', maxBuffer: 512 * 1024 ** 2 })
      let at = 0
      for (const e of want) {
        const nl = out.indexOf(10, at), size = Number(out.subarray(at, nl).toString().split(' ')[2])
        text.set(e.file, out.subarray(nl + 1, nl + 1 + size).toString('utf8'))
        at = nl + 1 + size + 1
      }
    }
  } else for (const e of want) { try { text.set(e.file, fs.readFileSync(path.join(ROOT, e.file), 'utf8')) } catch {} }
  return { files, text }
}

// ---- the checks
function check({ files, text }) {
  const found = []
  const add = (rule, file, line, what, code = '') => found.push({ rule, file, line, what, code: code.trim().slice(0, 140) })

  for (const [file, body] of text) {
    if (!SCANNED.test(file) || FETCH_ALLOWED.some(([p]) => p.endsWith('/') ? file.startsWith(p) : file === p)) continue
    const sh = file.endsWith('.sh')
    body.split('\n').forEach((line, i) => {
      const t = line.trim()
      if (sh ? t.startsWith('#') : /^(\/\/|\*|\/\*|--)/.test(t)) return     // comments, and SQL's in a schema
      if (LOCAL.test(line)) return
      if (sh) { if (SHELL_FETCH.test(t)) add('fetching', file, i + 1, 'curl or wget', line); return }
      for (const [what, re] of FETCHING) if (re.test(line)) { add('fetching', file, i + 1, what, line); return }
      if (SPAWNED_FETCH.test(line)) add('fetching', file, i + 1, 'a spawned curl or wget', line)
    })
  }

  // a number that refuses work, and nobody said who hears it
  const said = new Set((text.get('check/limits.txt') || '').split('\n').filter(l => l.trim() && !l.startsWith('#')).map(l => l.split('|').map(s => s.trim())).filter(p => p.length === 3 && p[2].length >= 15).map(p => `${p[0]} ${p[1]}`))
  for (const [file, body] of text) {
    if (!(file === 'server.mjs' || file.startsWith('lib/')) || !/\.mjs$/.test(file)) continue
    body.split('\n').forEach((line, i) => {
      const m = /^\s*\/\//.test(line) || NOT_A_LIMIT.test(line) ? null : REFUSES.exec(line)
      if (m && !said.has(`${file} ${m[1]}`)) add('limits', file, i + 1, `refuses for a number, ${m[1]}, and check/limits.txt does not say who hears it`, line)
    })
  }

  // the server never imports project code or experiments
  const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)['"`]([^'"`]+)['"`]/g
  for (const [file, body] of text) {
    if (!(file === 'server.mjs' || file.startsWith('lib/')) || !/\.(mjs|js|cjs)$/.test(file)) continue
    body.split('\n').forEach((line, i) => {
      for (const m of line.matchAll(IMPORT)) {
        if (!m[1].startsWith('.')) continue
        const to = path.posix.normalize(path.posix.join(path.posix.dirname(file), m[1]))
        const top = to.split('/')[0]
        if (OUTSIDE_SERVER.includes(top)) add('project-code', file, i + 1, `imports ${to}, which is ${top === 'apps' ? "a project's own code" : 'an experiment'}`, line)
      }
    })
  }

  // the server's folders and pages are the platform's parts
  const dirs = new Set(files.filter(f => /^lib\/[^/]+\//.test(f)).map(f => f.split('/')[1]))
  for (const d of dirs) if (!(d in PLATFORM_DIRS)) add('project-code', `lib/${d}/`, 0, 'a folder in the server that is not one of the platform\'s parts')
  for (const f of files) {
    const m = /^lib\/views\/([^/]+)\.mjs$/.exec(f)
    if (m && !PLATFORM_VIEWS.includes(m[1])) add('project-code', f, 0, "pages in the server that are not one of the platform's types or parts")
  }

  // the types of project are the platform's; a one-off project's type means its code runs in the server
  const types = text.get('lib/projects.mjs')
  if (types) {
    const lines = types.split('\n')
    const start = lines.findIndex(l => /^export const TYPES\s*=\s*\{/.test(l))
    for (let i = start + 1; start >= 0 && i < lines.length && !/^\}/.test(lines[i]); i++) {
      const m = /^\s{2}(\w+):\s*\{/.exec(lines[i])
      if (!m) continue
      if (/\boneOff:\s*true/.test(lines[i])) add('project-code', 'lib/projects.mjs', i + 1, `the type ${m[1]} is a one-off project, so its code runs in the server`, lines[i])
      else if (!PLATFORM_TYPES.includes(m[1])) add('project-code', 'lib/projects.mjs', i + 1, `the type ${m[1]} is not one of the platform's types`, lines[i])
    }
  }
  return found
}

// ---- the exceptions Bart approved: check/exceptions.txt, one a line
//   <rule> | <file, or a pattern with *> | <what it does and why> | approved by Bart <YYYY-MM-DD>
function exceptions(body) {
  const list = [], bad = []
  ;(body || '').split('\n').forEach((raw, i) => {
    const line = raw.trim()
    if (!line || line.startsWith('#')) return
    const parts = line.split('|').map(s => s.trim())
    const [rule, file, why, approval] = parts
    if (parts.length !== 4 || !(rule in WHAT) || !file || !why) bad.push(`line ${i + 1}: needs four parts, "<rule> | <file> | <what and why> | approved by Bart <YYYY-MM-DD>", with rule fetching, limits or project-code`)
    else if (!/^approved by Bart \d{4}-\d{2}-\d{2}$/.test(approval || '')) bad.push(`line ${i + 1}: no approval ("approved by Bart <YYYY-MM-DD>"); an exception counts only once Bart approved it`)
    else list.push({ rule, file, why, approval, re: new RegExp('^' + file.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$'), used: 0 })
  })
  return { list, bad }
}

const t0 = Date.now()
const files = load()
const found = check(files)
const ex = exceptions(files.text.get('check/exceptions.txt'))
const breaks = found.filter(v => { const e = ex.list.find(e => e.rule === v.rule && e.re.test(v.file)); if (e) e.used++; return !e })
const where = REF ? REF : STAGED ? 'what is staged' : 'the files on disk'

if (ex.list.length) {
  console.log(`exceptions in force (check/exceptions.txt):`)
  for (const e of ex.list) console.log(`  ${e.rule} | ${e.file} | ${e.why} | ${e.approval}${e.used ? '' : '  (matches nothing now)'}`)
} else console.log('exceptions in force: none')
if (ex.bad.length) {
  console.log('\ncheck/exceptions.txt has lines that are refused:')
  for (const b of ex.bad) console.log(`  ${b}`)
}
if (breaks.length) {
  console.log(`\n${breaks.length} break${breaks.length === 1 ? '' : 's'} of the Workshop's hard rules in ${where}:`)
  for (const rule of Object.keys(WHAT)) {
    const of = breaks.filter(v => v.rule === rule)
    if (!of.length) continue
    console.log(`\n${rule}: ${WHAT[rule]}`)
    for (const v of of) console.log(`  ${v.file}${v.line ? `:${v.line}` : ''}  ${v.what}${v.code ? `\n      ${v.code}` : ''}`)
  }
  console.log(`\nStop and tell Bart which rule this hits, and how the work can be done inside the rule. Do not propose an exception: they are rare
and you argue against them. Only if Bart himself says to do it anyway, add a line to
check/exceptions.txt ("<rule> | <file> | <what and why> | approved by Bart <YYYY-MM-DD>"); do not change this check to let it through.
A new part of the platform (a type, a folder in lib/, a way to the web) is a platform change: say so, and ask before adding it.`)
}
if (breaks.length || ex.bad.length) process.exit(1)
console.log(`rules: nothing breaks them in ${where} (${Date.now() - t0} ms)`)
