// The designs in a conversation: Reporter's page (lib/views/reporter.mjs) and the Designer's (lib/views/researcher.mjs,
// for a part's conversation) draw the same. A round of five is a choice; a round of one is a change of design
// (lib/designer/index.mjs). Bart, Dec 21, on five cards with a button each above the question that asked for them:
// "it asked me to pick a design and I did, but then the text below that seems out of step". So the choice comes last in
// its turn: five small ones, the one looked at large, one button. Chosen, it is one line that opens to choose again.
import { html } from '../html.mjs'
import { csrfField } from '../views.mjs'
import { countWords } from '../reporter/concepts.mjs'

const frame = (c, base, scroll) => html`<iframe src="${base}/designs/${c.id}/email" title="${c.name} as an email" sandbox="allow-popups allow-popups-to-escape-sandbox" loading="lazy"${scroll ? '' : html` tabindex="-1" scrolling="no" aria-hidden="true"`}></iframe>`
const thumb = (c, base) => html`<span class="design-thumb">${frame(c, base, false)}</span>`
// what the previews are drawn on, when it is not the person's own edition
export const drawnOn = r => r.edition_n ? '' : JSON.parse(r.asked || '{}').sample ? 'Shown with made-up stories.' : 'Shown with sample stories from the test, not the ones picked for your newsletter.'

// The page needs no script for it: the radio buttons decide which design is large and which button shows (site.css).
function picker(r, csrf, base, pick) {
  const at = r.concepts.find(c => c.chosen_by && c.id === pick) || r.concepts.find(c => c.id === pick) || r.concepts[0]
  return html`<form class="design-picker" method="post" action="${base}/designs/${at.id}/choose">${csrfField(csrf)}
    <div class="design-row" data-strip role="radiogroup" aria-label="Designs">${r.concepts.map(c => html`<label><input type="radio" name="design" value="${c.id}"${c === at ? html` checked` : ''}>${thumb(c, base)}<span class="design-name">${c.name}</span></label>`)}</div>
    <div class="design-panes">${r.concepts.map(c => html`<div class="design-pane">
      <div class="design-large">${frame(c, base, true)}</div>
      <div class="design-foot"><button class="button small" type="submit" formaction="${base}/designs/${c.id}/choose">Use ${c.name}</button><p>${c.line} <a href="${base}/designs/${c.id}">Full size</a></p></div>
    </div>`)}</div>
    ${drawnOn(r) ? html`<p class="design-on">${drawnOn(r)}</p>` : ''}
  </form>`
}

// r: the round. pick: the name of the one the assistant would take. open: nothing newer has taken its place.
export function conceptsHtml(r, csrf, base, inForce, { pick = '', open = true } = {}) {
  const chosen = r.concepts.find(c => c.id === inForce), one = r.concepts.length === 1 ? r.concepts[0] : null
  const start = (chosen || r.concepts.find(c => c.name === pick) || r.concepts[0]).id
  const label = `${countWords(r.concepts.length).replace(/^\w/, x => x.toUpperCase())} designs`
  if (one && chosen && open) return html`<section class="concepts" id="designs-${r.id}" aria-label="The design now"><div class="design-picker"><div class="design-large">${frame(one, base, true)}</div>
    <p class="design-on">${one.name}. This is the design now. <a href="${base}/designs/${one.id}">Full size</a></p></div></section>`
  if (!one && open && !r.concepts.some(c => c.chosen_by)) return html`<section class="concepts" id="designs-${r.id}" aria-label="${label} to choose from">${picker(r, csrf, base, start)}</section>`
  return html`<section class="concepts" id="designs-${r.id}" aria-label="${chosen ? 'The design you chose' : label}"><details class="design-done"><summary>${thumb(chosen || one || r.concepts.find(c => c.chosen_by) || r.concepts[0], base)}<span>${chosen ? `Your design: ${chosen.name}.` : one ? `${one.name}, an earlier version.` : `${label}.`}</span> <span class="design-change">${chosen ? 'Change' : 'Show'}</span></summary>${picker(r, csrf, base, start)}</details></section>`
}
