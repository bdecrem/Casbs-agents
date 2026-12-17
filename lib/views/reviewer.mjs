// The Reviewer's page (Luke, 2026-12-16): one paper, and the steps of checking its citations, each with its button,
// its state and its result. The work is done in lib/reviewer/citations.mjs; this file is the template.
import { html } from '../html.mjs'
import { layout, csrfField, titleRow } from '../views.mjs'
import { UPLOAD_MB, FORM_UPLOAD_KB } from '../config.mjs'

const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`
const uploadLimit = () => html`<span class="no-js">up to ${FORM_UPLOAD_KB} KB (a larger file needs JavaScript on)</span><span class="js-only" hidden>up to ${UPLOAD_MB} MB</span>`

function paperForm(base, csrf) {
  return html`<form method="post" action="${base}/paper" enctype="multipart/form-data" data-parts="${base}/uploads" data-done="${base}/paper/done">
    ${csrfField(csrf)}
    <div class="field"><label for="f-files">The paper, as a PDF</label><input id="f-files" name="files" type="file" accept=".pdf,application/pdf"></div>
    <p class="hint">A PDF made from the text, ${uploadLimit()}. A scanned paper has no text to read.</p>
    <p class="actions"><button class="button" type="submit">Upload the paper</button></p>
    <ul class="upload-progress" aria-live="polite" hidden></ul>
  </form>`
}

export function reviewerPage({ user, csrf, flash, project, state }) {
  const base = project.path
  const { paper } = state
  return layout({ title: project.name, user, csrf, flash, nav: 'home', wide: true, body: html`
${titleRow('The paper', 'reviewer')}
${paper ? html`<section class="block review-paper" aria-labelledby="paper-h">
  <h2 id="paper-h"><a href="${base}/library/${paper.id}">${paper.title}</a></h2>
  <p class="muted">${plural(paper.pages, 'page')}${state.doi ? html` · DOI <a href="https://doi.org/${state.doi.doi}">${state.doi.doi}</a>` : ''}</p>
  ${state.paperProblem ? html`<p>${state.paperProblem}</p>` : html`<form class="inline-form" method="post" action="${base}/paper/doi">
    ${csrfField(csrf)}
    <div class="field"><label for="f-doi">${state.doi ? 'A different DOI for the paper' : 'The paper\'s DOI, if it has one'}</label><input id="f-doi" name="doi" type="text" autocomplete="off" placeholder="10.1234/abcd"></div>
    <p class="actions"><button class="button quiet" type="submit">Save the DOI</button></p>
  </form>`}
</section>` : html`<p>Upload the paper to review. The Reviewer lists the works it cites, fetches them, finds each sentence that cites one, and says whether the cited work supports it, with a quote from that work.</p>
${paperForm(base, csrf)}`}` })
}
