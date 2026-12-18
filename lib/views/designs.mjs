// The designs to choose from in a conversation, as a strip: Reporter's page (lib/views/reporter.mjs) and the
// Designer's (lib/views/researcher.mjs, for a part's conversation) draw the same one. A round of one is a change of
// design (lib/designer/index.mjs), shown as the design now.
import { html } from '../html.mjs'
import { csrfField } from '../views.mjs'
import { countWords } from '../reporter/concepts.mjs'

// The designs to choose from, where they were made: side by side, each the real email in its look (the sandboxed
// email route, scaled down), its name, its line and "Start from this one". On a computer as many as fit, the rest by
// scrolling sideways; on a phone one at a time. Without the script the strip scrolls with snap points; the script adds
// Previous / Next and which ones are showing (site.js, [data-strip]). The one the design in force started from is
// marked, and the others keep their button, so a person can go back and take another.
export function conceptsHtml(r, csrf, base, inForce) {
  const n = r.concepts.length
  return html`<section class="concepts" id="designs-${r.id}" aria-label="${countWords(n).replace(/^\w/, x => x.toUpperCase())} designs to choose from">
  <ol class="concept-strip" data-strip>${r.concepts.map(c => {
    const chosen = c.id === inForce
    return html`<li class="concept${chosen ? ' chosen' : ''}" id="design-${c.id}">
      <div class="concept-view">
        <iframe src="${base}/designs/${c.id}/email" title="${c.name} as an email" sandbox="allow-popups allow-popups-to-escape-sandbox" loading="lazy" tabindex="-1" scrolling="no" aria-hidden="true"></iframe>
        <a class="concept-open" href="${base}/designs/${c.id}" tabindex="-1" aria-hidden="true"></a>
      </div>
      <h3 class="concept-name"><a href="${base}/designs/${c.id}">${c.name}</a></h3>
      <p class="concept-line">${c.line}</p>
      ${chosen ? html`<p class="concept-chosen">${n === 1 ? 'This is the design now.' : `${c.chosen_by} started from this one.`}</p>`
        : html`<form method="post" action="${base}/designs/${c.id}/choose">${csrfField(csrf)}<button class="button small" type="submit">Start from this one</button></form>`}
    </li>`
  })}</ol>
  ${n > 1 ? html`<div class="concept-nav" data-strip-nav hidden>
    <button class="button secondary small" type="button" data-prev>Previous</button>
    <span class="concept-at" data-at aria-live="polite"></span>
    <button class="button secondary small" type="button" data-next>Next</button>
  </div>` : ''}
</section>`
}

