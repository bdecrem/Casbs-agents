// A copy of the Workshop's lib/html.mjs: this folder runs on its own, in a project's computer, and imports nothing from
// the Workshop.
// A tagged template that escapes every value unless it is already HTML made by this tag. Use it for all markup:
//   html`<p>${user.name}</p>`            the name is escaped
//   html`<ul>${items.map(i => html`<li>${i}</li>`)}</ul>`   arrays of html are joined as they are
class Html {
  constructor(s) { this.s = s }
  toString() { return this.s }
}
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escape = v => String(v ?? '').replace(/[&<>"']/g, c => ESC[c])
function part(v) {
  if (v instanceof Html) return v.s
  if (Array.isArray(v)) return v.map(part).join('')
  if (v === false || v === null || v === undefined) return ''
  return escape(v)
}
export function html(strings, ...values) {
  let out = strings[0]
  for (let i = 0; i < values.length; i++) out += part(values[i]) + strings[i + 1]
  return new Html(out)
}
// markup that is trusted as it is (only for strings this codebase writes itself)
export const raw = s => new Html(String(s))
