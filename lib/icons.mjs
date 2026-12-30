// Every icon the site draws, by name, and the one function that draws them. A look may have its own drawing of any of
// them (`icons` in its entry in lib/look.mjs); an icon the look leaves out is the shared one below.
//   box   the drawing's square, in units (its viewBox is 0 0 box box)
//   draw  what is inside the <svg>: thin lines in the colour of the text, no fill (the classes in public/site.css)
// A look's own drawing is a string of what goes inside the <svg>, on the same box; it is markup written in this repo,
// never anything a person typed. Where any look draws an icon its own way, the <svg> holds every drawing, the shared one
// in <g class="std"> and each look's in <g data-set="<key>">, and public/site.css shows the one for <html data-theme>,
// so the look changes without a reload. An icon no look redraws is drawn exactly as before.
import { html, raw } from './html.mjs'
import { lookOf, looks } from './look.mjs'

export const ICONS = {
  // the types of project, beside a project's name wherever projects are listed
  researcher: { box: 16, draw: html`<path d="M8 4.4C6.8 3.5 5 3.1 2.2 3.2v8.9c2.8-.1 4.600.3 5.800 1.200 1.200-.9 3-1.300 5.800-1.200V3.200C11 3.100 9.200 3.500 8 4.400zM8 4.400v8.900"/>` },
  reviewer: { box: 16, draw: html`<path d="M3.200 1.800h6.300l3.300 3.300v4.400M9.500 1.800v3.300h3.300M3.200 1.800v12.400h4.800M5.200 6.300h4.300M5.200 8.700h2.600"/><circle cx="11.200" cy="11.700" r="2.300"/><path d="m12.900 13.400 1.600 1.600"/>` },
  factchecker: { box: 16, draw: html`<circle cx="7" cy="7" r="4.700"/><path d="m10.400 10.400 3.300 3.300M5 7.100l1.400 1.400 2.600-2.900"/>` },
  // News Check: a post with a tick in it
  newscheck: { box: 16, draw: html`<path d="M2.500 3.200H13.500V10.500H7.200L4.400 13V10.500H2.500ZM5.300 6.900L7 8.500L10.400 5.100"/>` },
  reporter: { box: 16, draw: html`<path d="M2.300 3.200h9v8.300a1.400 1.400 0 0 0 1.400 1.400H3.700a1.400 1.400 0 0 1-1.400-1.400zM11.300 6h2.500v5.500a1.200 1.200 0 0 1-2.500 0M4.700 6.300h4.200M4.700 9h2.600"/>` },
  // the parts an owner opens on their own (lib/parts.mjs): fetching into a tray, a tag, two columns side by side
  fideaux: { box: 16, draw: html`<path d="M8 2.200v7.300M5.100 6.700 8 9.600l2.900-2.900M2.600 10.200v3.300h10.800v-3.300"/>` },
  coding: { box: 16, draw: html`<path d="M2.400 2.400h5.300l5.900 5.900-5.300 5.300-5.900-5.900z"/><circle cx="5.300" cy="5.300" r="1"/>` },
  validation: { box: 16, draw: html`<path d="M2.200 3h4.900v10H2.200zM8.900 3h4.900v10H8.900zM3.700 6.200h1.900M10.400 6.200h1.900M3.700 9h1.900M10.400 9h1.900"/>` },
  // Designer: a pencil (lines and curves only, M L Q Z, so the apps can read it)
  designer: { box: 16, draw: html`<path d="M2.500 13.500L3.400 10.200L10.800 2.800Q11.600 2 12.400 2.800L13.200 3.600Q14 4.400 13.200 5.200L5.800 12.600ZM9.600 4L12 6.400M3.400 10.200L5.800 12.600"/>` },
  // Builder: a screen with a prompt (its computer)
  builder: { box: 16, draw: html`<rect x="2.300" y="3" width="11.400" height="10" rx="1.400"/><path d="m5 6.400 2 1.800-2 1.800M8.600 10.200h2.600"/>` },
  // the rail: the menus' up-and-down mark, the tick on the open project, New project's plus
  // the kinds of line in a conversation (lib/views/researcher.mjs): steps taken, a table of sources, the app's report of a
  // job, a step that failed, a finding (a quotation mark: words that come from a source)
  'k-steps': { box: 16, draw: html`<path d="M2.6 4.200h1M6 4.200h7.400M2.600 8h1M6 8h7.400M2.600 11.800h1M6 11.800h7.400"/>` },
  'k-sources': { box: 16, draw: html`<rect x="2.300" y="3" width="11.400" height="10" rx="1.200"/><path d="M2.300 6.400h11.400M6.600 6.400V13"/>` },
  'k-report': { box: 16, draw: html`<path d="M3.800 2.300h8.400v11.400H3.800zM6 5.600h4M6 8h4M6 10.400h2.400"/>` },
  'k-failed': { box: 16, draw: html`<path d="M8 2.600 14 13H2zM8 6.600v3.200"/><path d="M8 11.300v.05" stroke-width="1.700"/>` },
  'k-finding': { box: 16, draw: html`<path d="M3 11.200V8.300c0-2.100 1.100-3.300 3-3.500M3 8.300h2.700v2.900H3zM9.300 11.200V8.300c0-2.100 1.100-3.300 3-3.500M9.300 8.300H12v2.900H9.300z"/>` },
  updown: { box: 16, draw: html`<path d="m5 6.2 3-3 3 3M5 9.8l3 3 3-3"/>` },
  check: { box: 16, draw: html`<path d="m3.5 8.4 3 3 6-6.4"/>` },
  plus: { box: 16, draw: html`<path d="M8 3.5v9M3.5 8h9"/>` },
  // New project: the tick on the type picked
  tick: { box: 16, draw: html`<path d="m3.500 8.400 3 3 6-6.400"/>` },
  // a source a member approved, in the table of sources in the conversation
  approved: { box: 18, draw: html`<path d="m4 9.5 3.4 3.4L14 6"/>` },
  // "What is this?" and Close (Bart, Dec 18: "just the question mark, as an icon ... with a circle around it", and "replace
  // CLOSE with an X that should probably match the ? in size and style"): 18 px, a line of 1.3 (public/site.css .icon-button)
  note: { box: 18, draw: html`<path d="M3.500 14.500l.700-3L11.800 3.900a1.500 1.500 0 0 1 2.100 0l.200.200a1.500 1.500 0 0 1 0 2.100L6.500 13.800z"/><path d="M10.500 5.200l2.300 2.300"/>` },
  help: { box: 18, draw: html`<circle cx="9" cy="9" r="7.35"/><path d="M6.9 7.1a2.15 2.15 0 1 1 3.3 1.8c-.75.5-1.2.9-1.2 1.75"/><path d="M9 12.75v.05" stroke-width="1.7"/>` },
  close: { box: 18, draw: html`<path d="M5 5l8 8M13 5l-8 8"/>` },
  // the page a thumb in a newsletter opens (Lucide's, as in the emails: check/pictures.mjs)
  thumb: { box: 24, draw: html`<path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/><path d="M7 10v12"/>` },
  // a step that is running (Luke, Dec 27: "a robot reading and turning pages, that runs while it is working"): a robot's
  // head over an open book; the page with class "leaf" turns and the eyes go along the line (public/site.css .reading)
  reading: { box: 24, draw: html`<path d="M12 2.200V4.300M8.600 4.300H15.400Q17 4.300 17 5.900V9.600Q17 11.200 15.400 11.200H8.600Q7 11.200 7 9.600V5.900Q7 4.300 8.600 4.300ZM5.400 7V8.600M18.600 7V8.600"/><g class="eyes"><path d="M10 7.300V8.300M14 7.300V8.300"/></g><path d="M12 15.200C10 14 6.500 13.700 3.500 14V20.400C6.500 20.100 10 20.400 12 21.600M12 15.200C14 14 17.500 13.700 20.500 14V20.400C17.500 20.100 14 20.400 12 21.600M12 15.200V21.600"/><path class="leaf mark" d="M12 15.200C14 14 17.500 13.700 20.500 14V20.400C17.500 20.100 14 20.400 12 21.600"/>` },
  // the same robot while its job waits its turn (Luke, Dec 27: "sleeping with little Zs if it is waiting"): eyes shut, the
  // book closed, and two Zs with classes "z1" and "z2" that rise and fade (public/site.css)
  sleeping: { box: 24, draw: html`<path d="M12 2.200V4.300M8.600 4.300H15.400Q17 4.300 17 5.900V9.600Q17 11.200 15.400 11.200H8.600Q7 11.200 7 9.600V5.900Q7 4.300 8.600 4.300ZM5.400 7V8.600M18.600 7V8.600M9.200 8H10.800M13.200 8H14.800M5 16.200H19V20.800H5ZM5 18.500H7.400"/><path class="z1 mark" d="M18 2.500H20.600L18 5.500H20.600"/><path class="z2 mark" d="M21.900 .600H23.400L21.900 2.300H23.400"/>` },
  // the conversation: Add files, Send
  attach: { box: 20, draw: html`<path d="M10 4v12M4 10h12"/>` },
  send: { box: 20, draw: html`<path d="M10 16V4.5M4.75 9.5 10 4.25l5.25 5.25"/>` },
}

// <svg> for an icon: cls is its class, size its width and height in pixels (the box by default). With `look`, only that
// look's drawing (the look chooser's tiles, each drawn in its own look whatever the page's look is).
export function icon(name, { cls = '', size, look } = {}) {
  const shared = ICONS[name]
  if (!shared) throw new Error(`no icon named ${name}`)
  const own = l => l?.icons?.[name]
  let draw = shared.draw
  if (look) { if (own(lookOf(look)) !== undefined) draw = raw(own(lookOf(look))) }
  else {
    const sets = looks().filter(l => own(l) !== undefined)
    if (sets.length) draw = html`<g class="std">${shared.draw}</g>${sets.map(l => html`<g data-set="${l.key}">${raw(own(l))}</g>`)}`
  }
  return html`<svg${cls ? html` class="${cls}"` : ''} viewBox="0 0 ${shared.box} ${shared.box}" width="${size || shared.box}" height="${size || shared.box}" aria-hidden="true">${draw}</svg>`
}

// How far a job that fetches a number of things is, as a pile of papers that grows (Luke, Dec 27: "a progress bar next to
// the reading robot that is a pile of papers getting higher and higher when Fideaux is fetching some number of things").
// One sheet for each thing from three up to twelve, else twelve for the whole; the sheets in are drawn in the text's colour, the
// newest in the look's accent, the ones to come faintly. A drawing made from two numbers, never from anything typed.
const PILE_X = [5, 5.6, 4.6, 5.3, 4.8, 5.5, 4.7, 5.2, 5.6, 4.9, 5.4, 5]
export function pile(done, total, { size = 40 } = {}) {
  if (!(Number(total) >= 3)) return ''      // one or two sheets read as stray lines (Claudia, Dec 27): no pile then
  const n = Math.max(1, Math.min(12, Math.floor(Number(total)) || 1))
  const part = Number(total) > 0 ? Math.min(1, Math.max(0, Number(done) / Number(total))) : 0
  const filled = part >= 1 ? n : Math.min(n - 1, Math.max(Number(done) > 0 ? 1 : 0, Math.round(n * part)))
  const sheet = i => `M${PILE_X[i]} ${(21 - i * 1.5).toFixed(1)}h14`
  const some = (from, to) => Array.from({ length: Math.max(0, to - from) }, (_, k) => sheet(from + k)).join('')
  return html`<svg class="reading pile" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${filled > 1 ? html`<path d="${some(0, filled - 1)}"/>` : ''}${filled ? html`<path class="mark" d="${sheet(filled - 1)}"/>` : ''}${filled < n ? html`<path class="to-come" d="${some(filled, n)}"/>` : ''}</svg>`
}
