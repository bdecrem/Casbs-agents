// The look chooser on the Account page: one tile per look in LOOK_LIST (lib/look.mjs), each a small page of the app
// drawn in that look: the rail with three projects and their icons, a heading, two lines and a button. The miniature
// carries data-theme="<key>", so it is drawn with the look's own tokens from public/site.css, the same ones the real
// page uses, and its icons are the look's own where it has them. A tile is a submit button of a form to /look, so it
// works without the page's script; with it (public/site.js, form[data-look]) the look changes without a reload.
// No other words than the section's heading and the looks' names.
import { html } from '../html.mjs'
import { looks } from '../look.mjs'
import { icon, hasOwnIcons } from '../icons.mjs'

const mini = key => html`<span class="mini" data-theme="${key}" aria-hidden="true">
      <span class="mini-rail"><span class="mini-word"></span>${['researcher', 'reporter', 'reviewer'].map((t, i) => html`<span class="mini-row${i === 0 ? ' on' : ''}">${icon(t, { cls: 'type-icon', size: 16, look: key })}<span></span></span>`)}</span>
      <span class="mini-main"><span class="mini-h"></span><span class="mini-l"></span><span class="mini-l short"></span><span class="mini-b"></span></span>
    </span>`

export const lookChooser = ({ csrf, look, labelledBy }) => html`<form class="looks" method="post" action="/look" data-look>
  ${csrf ? html`<input type="hidden" name="csrf" value="${csrf}">` : ''}
  <div class="look-tiles" role="group" aria-labelledby="${labelledBy}">
    ${looks().map(l => html`<button class="look-tile" type="submit" name="look" value="${l.key}" aria-pressed="${l.key === look ? 'true' : 'false'}" data-theme-color="${l.themeColor}"${hasOwnIcons(l.key) ? html` data-icons` : ''}>
    <span class="frame">${mini(l.key)}</span>
    <span class="look-name">${l.name}${icon('check', { cls: 'look-check', size: 16 })}</span>
  </button>`)}
  </div>
</form>`
