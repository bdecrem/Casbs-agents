// Names in addresses: a person's handle (/<handle>) and a project's slug (/<handle>/<slug>).
// A handle is the first word of a path, so it may never be a word the site itself uses there. The list below is that
// set, kept in this one file:
//   - every first path word the site uses now or has planned (sign-in, account, teams, owners, static files, ...);
//   - every file name in public/ (read from the folder as well, so a new file is covered without editing this list);
//   - every page name in use on ola.cx today, because the site moves to ola.cx itself later (docs/RESEARCHER.md,
//     "Addresses") and a fellow called "takt" must not take the address of a page that is already there.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SITE = `signin signup signout reset join home account teams owners owner projects p settings b api static assets fonts
  admin help about new health robots.txt favicon.ico favicon.svg apple-touch-icon.png og.png site.css site.js www mail logo vote
  chat library outputs jobs download decisions newscheck site notes`
const OLA_CX = `1thing amber api apps art-agent book-scout bts cheryl claude design dodo dodo-motion dolly drum f2 first100 hello
  hello-cheryl hello-strays hello-world hello-world-2 hi jam kochito mrd mycelium nowwhat onething openlab osai pentimento plus
  projects quiz research rpa semibart seminar smallgpt socratic surf takt tictactoe tim venture woodworker writer hannelore
  sorge fda-study ola-site _next`

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
let publicFiles = []
try { publicFiles = fs.readdirSync(PUBLIC) } catch {}

export const RESERVED = new Set([...`${SITE} ${OLA_CX}`.split(/\s+/), ...publicFiles].map(s => s.trim().toLowerCase()).filter(Boolean))

// lower-case letters, digits and single hyphens, 3 to 30 characters, starting and ending with a letter or digit
export const HANDLE_RE = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){2,29}$/
export function checkHandle(h) {
  if (!h) return 'Choose a name for your address.'
  if (h.length < 3 || h.length > 30) return 'Use 3 to 30 characters.'
  if (!HANDLE_RE.test(h)) return 'Use lower-case letters, digits and hyphens only, starting and ending with a letter or digit.'
  if (RESERVED.has(h)) return 'The site uses that word itself. Choose another.'
  return ''
}
export const normHandle = s => String(s ?? '').trim().toLowerCase()

// plain ASCII words from any text: "Inès Park-Lee" -> ["ines", "park", "lee"]
const words = s => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/[a-z0-9]+/g) || []

// a free handle from a name: the first name, then first and last name, then the first name with a number
export function suggestHandle(name, taken) {
  const w = words(name)
  const tries = []
  if (w.length) tries.push(w[0], w.slice(0, 2).join('-'), w.join('-'))
  const base = (w[0] || 'fellow').slice(0, 26)
  for (let i = 2; i < 1000; i++) tries.push(`${base}${i}`)
  for (let t of tries) {
    t = t.slice(0, 30).replace(/-+$/, '')
    if (!checkHandle(t) && !taken(t)) return t
  }
  throw new Error('no free handle')
}

// a project's slug from its title, free among the owner's other projects: "Dock labour, 1890-1910" -> "dock-labour-1890-1910"
export function slugFrom(title, taken) {
  const base = words(title).join('-').slice(0, 60).replace(/-+$/, '') || 'project'
  if (!taken(base)) return base
  for (let i = 2; ; i++) { const s = `${base.slice(0, 56)}-${i}`; if (!taken(s)) return s }
}
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,59}$/
