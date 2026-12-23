// The looks of the site. LOOK_LIST below is the one list a look is added to (docs/LOOKS.md, "Adding a look"): the chooser
// on the Account page, the values POST /look takes, <html data-theme>, the browser bar's colour and what /api/me tells
// the apps all come from it. A look's colours are its block of tokens on [data-theme="<key>"] in public/site.css.
// The look is kept on the person's account, so it follows them; signed out, in a cookie. The request's look, path and
// person are held for the length of the request, so the page frame (lib/views.mjs) can draw the rail and set the look
// in the HTML itself, with no flash of the wrong one.
import { AsyncLocalStorage } from 'node:async_hooks'

// One entry per look, in the order the chooser shows them.
//   key         the word in <html data-theme>, in users.theme, in the cookie and in /look; lower-case letters
//   name        what people see under its tile
//   themeColor  the browser bar's colour: the colour at the top of the page (the top of --body, or --bg)
//   colors      what the iPhone and Mac apps draw the look's tile with, as #rrggbb, the same colours as its tokens in
//               site.css (a see-through token as it shows over the rail): rail = --bg (the top of --body when --bg is
//               transparent), main = --pane, line = --rule, ink = --ink, soft = --soft, accent = --accent,
//               onAccent = --on-accent. check/flow.mjs holds them against site.css.
//   icons       optional: the look's own drawing of any icon in lib/icons.mjs, by name, used in this look only;
//               every icon it leaves out is the shared one
export const LOOK_LIST = [
  { key: 'house', name: 'House', themeColor: '#2e2f33',
    colors: { rail: '#2e2f33', main: '#35363a', line: '#414245', ink: '#efeeec', soft: '#a5a4a0', accent: '#ee9459', onAccent: '#22140a' } },
  { key: 'light', name: 'Light', themeColor: '#f4f4f2',
    colors: { rail: '#f4f4f2', main: '#ffffff', line: '#e3e3df', ink: '#18181a', soft: '#6c6c70', accent: '#18181a', onAccent: '#ffffff' } },
  { key: 'dark', name: 'Dark', themeColor: '#1b1c1e',
    colors: { rail: '#1b1c1e', main: '#222326', line: '#35363b', ink: '#ececed', soft: '#9c9da3', accent: '#7fb0ff', onAccent: '#0f1a2e' } },
  // Blueprint (Bart, 2026-12-17; built by Strays from ola.cx/design/casbs-agents/workshop): drafting blue, white line, the
  // red pencil an engineer marks a drawing with. Its own icons for the types of project: a lamp, a pencil, a balance and
  // a megaphone, one stroke of each (class "mark") in the accent.
  { key: 'blueprint', name: 'Blueprint', themeColor: '#10233b',
    colors: { rail: '#10233b', main: '#152b47', line: '#2a4668', ink: '#eaf1f8', soft: '#a3b7cd', accent: '#ff8a78', onAccent: '#33100a' },
    icons: {
      researcher: '<path d="M3.6 8.2 6 2.6h4l2.4 5.6zM8 8.2v5.2M5.2 13.4h5.6"/><path class="mark" d="M4.2 10.2l-.8 1.6M11.8 10.2l.8 1.6"/>',
      reviewer: '<path d="M2.6 13.4l.8-3.3 7.4-7.4q.85-.85 1.7 0l.8.8q.85.85 0 1.7l-7.4 7.4zM9.6 3.9l2.5 2.5M3.4 10.1l2.5 2.5"/><path class="mark" d="M8.2 13.4h5.4"/>',
      factchecker: '<path d="M8 2.6v10.6M5.3 13.2h5.4M3.2 4.4 1.5 9h3.4zM1.5 9c0 2.27 3.4 2.27 3.4 0M12.8 4.4 11.1 9h3.4zM11.1 9c0 2.27 3.4 2.27 3.4 0"/><path class="mark" d="M3.2 4.4h9.6"/>',
      reporter: '<path d="M2.4 6.7v2.6h2.2l5.8 3.2V3.5L4.6 6.7zM4.6 6.7v2.6M5.3 9.7l.9 3.3h1.7l-.8-2.4"/><path class="mark" d="M12.6 6.4q1.16 1.6 0 3.2"/>',
      builder: '<path d="M2.6 13.4V2.6l10.8 10.8zM5 11V8.2l2.8 2.8z"/><path class="mark" d="M2.6 5.2h1.6M2.6 7.8h1.6"/>',
    } },
  // Night (Bart, 2026-12-17): made for the iPhone app's night look. Near black, flat, warm cream ink, one orange accent.
  { key: 'night', name: 'Night', themeColor: '#0b0a09',
    colors: { rail: '#0b0a09', main: '#171513', line: '#23211e', ink: '#f3e9df', soft: '#a3968a', accent: '#f39a5c', onAccent: '#2a1104' } },
]
export const DEFAULT_LOOK = 'house'
export const LOOK_COOKIE = 'casbs_agents_look'

export const lookOf = key => LOOK_LIST.find(l => l.key === key)
export const isLook = v => typeof v === 'string' && !!lookOf(v)
export const looks = () => LOOK_LIST
// key -> name, the shape /api/me has given as `looks` since the apps began
export const LOOKS = Object.fromEntries(LOOK_LIST.map(l => [l.key, l.name]))
// what /api/me gives the apps as `lookList`: each look's key, name, browser colour and tile colours
export const lookOptions = () => LOOK_LIST.map(l => ({ key: l.key, name: l.name, themeColor: l.themeColor, colors: { ...l.colors } }))

export function lookFor(user, cookies) {
  if (user && isLook(user.theme)) return user.theme
  return isLook(cookies[LOOK_COOKIE]) ? cookies[LOOK_COOKIE] : DEFAULT_LOOK
}

// The Workshop's own apps (iPhone and Mac) open the site's pages in a web view whose user agent carries this word; there
// the app draws the sidebar itself, so the page leaves its rail out ([data-app] in public/site.css).
export const isApp = req => /\bTheWorkshopApp\//.test(String(req.headers['user-agent'] || ''))

const store = new AsyncLocalStorage()
export const withRequest = (r, fn) => store.run(r, fn)
export const here = () => store.getStore() || { look: DEFAULT_LOOK, path: '/', app: false }
