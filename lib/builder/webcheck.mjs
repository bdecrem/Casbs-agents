// What is looked at before a page of a Builder project goes on the web (publish.mjs): that it holds no key or database, and
// that it works where it is served. The host serves every page sandboxed, away from every other page and every sign-in,
// loading its own files only (hilma, apps/activist-ai/frontdesk/sites.mjs, SITE_CSP). What that means in a browser was tried on
// the host itself in Chrome's and Safari's engines on Dec 24, 2026: RULES says it to the assistant, problems() finds it in a page's files.
import path from 'node:path'

/** For the assistant, before it writes a page. */
export const RULES = `What works on a published page: inline scripts and styles, script files and modules, canvas, WebGL, sound (after a first tap or click), pictures, video, fonts, fetch of the page's own files. What does not: anything from another site (a CDN, Google Fonts, an API), so a library the page needs is a file in its folder; keeping something in the browser (localStorage, sessionStorage, IndexedDB and cookies throw an error); workers, eval, WebAssembly; forms that submit (use a button with a click handler). A picture drawn on a canvas or used in WebGL needs crossorigin="anonymous". Links inside the folder are relative (style.css, not /style.css).`

/** The kinds of file a published page may use. */
export const WEB_FILE = /\.(html?|css|m?js|json|svg|png|jpe?g|gif|webp|avif|ico|bmp|woff2?|ttf|otf|mp3|m4a|aac|ogg|oga|opus|wav|flac|mp4|m4v|webm|ogv|mov|vtt|pdf|txt|md|csv|tsv|xml|webmanifest|glb|gltf)$/i
const isText = p => /\.(html?|css|m?js|json|svg|txt|md|csv|tsv|xml|webmanifest|gltf|vtt)$/i.test(p)

// ---- keys and passwords, by what a file holds. Only the kind is ever said, never the words found.
const SECRETS = [
  [/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/, 'a private key'],
  [/\bsk-(?:ant-|proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}/, 'an API key'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'an Amazon key'],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{40,}/, 'a GitHub token'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'a Slack token'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'a Google API key'],
  [/\b[sr]k_live_[0-9A-Za-z]{20,}/, 'a Stripe key'],
  [/\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/, 'a SendGrid key'],
  [/["']?\b(?:api[_-]?key|secret[_-]?key|client[_-]?secret|passw(?:or)?d|access[_-]?token|auth[_-]?token|private[_-]?key)\b["']?\s*[:=]\s*["'][^"'\s]{12,}["']/i, 'a password or key'],
]
/** Why a file may never be on the web, or '' ({ path, data }). */
export function secretIn({ path: p, data }) {
  if (data.subarray(0, 16).toString('latin1') === 'SQLite format 3\0') return 'is a database'
  if (!isText(p)) return ''
  const text = data.toString('latin1')
  const hit = SECRETS.find(([re]) => re.test(text))
  return hit ? `seems to hold ${hit[1]}` : ''
}

// ---- what a page asks for: [{ ref, load }]; load is false for an ordinary link, which may lead anywhere
const TAG = /<([a-z][a-z0-9-]*)\b([^>]*)>/gi
const ATTR = /(?:^|\s)(src|href|poster|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)|@import\s+(?:"([^"]*)"|'([^']*)')/gi
const JS_IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'`]((?:\.{0,2}\/|https?:)[^"'`\s]+)["'`]/g
const JS_FETCH = /\b(?:fetch\s*\(|\.open\s*\(\s*["'][A-Z]+["']\s*,)\s*["'`](https?:\/\/[^"'`\s$]+)/g
const css = s => [...s.matchAll(CSS_URL)].map(m => ({ ref: m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5], load: true }))
const js = s => [...s.matchAll(JS_IMPORT), ...s.matchAll(JS_FETCH)].map(m => ({ ref: m[1], load: true }))
const scriptsOf = s => [...s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(m => !/\btype\s*=\s*["']?(?!module|text\/javascript|application\/javascript|importmap)[\w/+-]/i.test(m[1])).map(m => m[2]).join('\n')
function asksFor(p, text) {
  if (/\.css$/i.test(p)) return css(text)
  if (/\.m?js$/i.test(p)) return js(text)
  if (!/\.(html?|svg)$/i.test(p)) return []
  const out = [], markup = text.replace(/<!--[\s\S]*?-->/g, '').replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, '$1').replace(/(<style\b[^>]*>)[\s\S]*?<\/style>/gi, '$1')
  for (const [, tag, attrs] of markup.matchAll(TAG)) for (const a of attrs.matchAll(ATTR)) {
    const v = a[2] ?? a[3] ?? a[4] ?? ''
    const load = !(/^href$/i.test(a[1]) && /^(a|area)$/i.test(tag)) && !(/^link$/i.test(tag) && /\brel\s*=\s*["']?(canonical|preconnect|dns-prefetch|alternate|author|license)/i.test(attrs))
    for (const ref of /^srcset$/i.test(a[1]) ? v.split(',').map(x => x.trim().split(/\s+/)[0]) : [v]) out.push({ ref, load })
  }
  const imports = [...text.matchAll(/<script\b[^>]*\bimportmap\b[^>]*>([\s\S]*?)<\/script>/gi)].flatMap(m => [...m[1].matchAll(/:\s*"((?:https?:|\.{0,2}\/)[^"]+)"/g)].map(x => ({ ref: x[1], load: true })))
  return [...out, ...imports, ...css([...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).join('\n')), ...css(markup), ...js(scriptsOf(text))]
}
const REFUSED = [
  [/\b(?:localStorage|sessionStorage|indexedDB)\b|\bdocument\.cookie\b/, 'keeps something in the browser (localStorage, sessionStorage, IndexedDB or a cookie), which throws an error there'],
  [/\bnew\s+(?:Shared)?Worker\s*\(|\bserviceWorker\b/, 'starts a worker, which does not run there'],
  [/(?<![\w.$])eval\s*\(|\bnew\s+Function\s*\(/, 'uses eval or new Function, which throws an error there'],
  [/\bWebAssembly\b/, 'uses WebAssembly, which does not run there'],
]
/** What in these files will not work once published: sentences, at most 20. files: [{ path (under the page's folder), data }]. */
export function problems(files) {
  const has = new Set(files.map(f => f.path)), found = new Set()
  for (const f of files) {
    if (!/\.(html?|css|m?js|svg)$/i.test(f.path)) continue
    const text = f.data.toString('utf8')
    for (const { ref, load } of asksFor(f.path, text)) {
      const r = String(ref || '').trim()
      if (!r || r.startsWith('#') || /^(data|blob|mailto|tel|sms|javascript|about):/i.test(r) || /\$\{/.test(r)) continue
      if (/^([a-z][a-z0-9+.-]*:)?\/\//i.test(r)) { if (load) found.add(`${f.path} loads ${r.slice(0, 120)}: a published page loads nothing from other sites. Put what it needs in the folder, or do without.`); continue }
      if (/^[a-z][a-z0-9+.-]*:/i.test(r)) continue
      if (r.startsWith('/')) { found.add(`${f.path} asks for ${r.slice(0, 120)}, which starts with / and so points outside the page's own address. Make it relative.`); continue }
      let to = r.replace(/[?#].*$/, '')
      try { to = decodeURIComponent(to) } catch {}
      to = path.posix.normalize(path.posix.join(path.posix.dirname(f.path), to))
      if (to.startsWith('..')) found.add(`${f.path} asks for ${r.slice(0, 120)}, which is outside the folder that is published.`)
      else if (load && !has.has(to) && !has.has(path.posix.join(to, 'index.html'))) found.add(`${f.path} asks for ${r.slice(0, 120)}, which is not among the files being published.`)
    }
    const code = /\.m?js$/i.test(f.path) ? text : /\.html?$/i.test(f.path) ? scriptsOf(text) : ''
    for (const [re, what] of REFUSED) if (re.test(code)) found.add(`${f.path} ${what}.`)
    if (/\.html?$/i.test(f.path) && /<form\b/i.test(text)) found.add(`${f.path} has a form: it does not submit there, not even to the page's own script. Use a button with a click handler, outside a form.`)
  }
  return [...found].slice(0, 20)
}
