// The look of the site: House (the default), Light, Dark or Blueprint (the values are in public/site.css, on
// [data-theme]). A look may bring its own icons for the types of project (LOOK_ICONS in lib/views.mjs).
// It is kept on the person's account, so it follows them; signed out, in a cookie. The request's look, path and
// person are held for the length of the request, so the page frame (lib/views.mjs) can draw the rail and set the look
// in the HTML itself, with no flash of the wrong one.
import { AsyncLocalStorage } from 'node:async_hooks'

export const LOOKS = { house: 'House', light: 'Light', dark: 'Dark', blueprint: 'Blueprint' }
export const DEFAULT_LOOK = 'house'
export const LOOK_COOKIE = 'casbs_agents_look'
// the browser bar's colour for each look: the colour at the top of the page
export const THEME_COLOR = { house: '#2e2f33', light: '#f4f4f2', dark: '#1b1c1e', blueprint: '#10233b' }

export const isLook = v => Object.hasOwn(LOOKS, v)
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
