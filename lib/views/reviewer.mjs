// The Reviewer's page (Luke, 2026-12-16): one paper, and the steps of checking its citations, each with its button,
// its state and its result. The work is done in lib/reviewer/citations.mjs; this file is the template.
import { html } from '../html.mjs'
import { layout, csrfField, titleRow } from '../views.mjs'
import { UPLOAD_MB, FORM_UPLOAD_KB } from '../config.mjs'
import { paperSpecHtml } from './researcher.mjs'

const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`
const RUNNING = ['queued', 'waiting', 'running']
const jobLink = (base, j, words) => html`<a href="${base}/jobs/${j.n}">${words}</a>`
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
</section>
${state.paperProblem ? '' : html`${refsSection(base, csrf, state)}${state.refs.length ? html`${fetchSection(base, csrf, state)}${citesSection(base, csrf, state)}${state.cites.length ? checksSection(base, csrf, state) : ''}` : ''}`}` : html`<p>Upload the paper to review. The Reviewer lists the works it cites, fetches them, finds each sentence that cites one, and says whether the cited work supports it, with a quote from that work.</p>
${paperForm(base, csrf)}`}` })
}

// step 1: the works the paper cites, read from its reference list
function refsSection(base, csrf, { refs, refsJob, sheetId }) {
  const running = refsJob && RUNNING.includes(refsJob.status)
  const failed = refsJob && !running && !refs.length && refsJob.status !== 'done'
  return html`<section class="block review-step" aria-labelledby="refs-h">
  <h2 id="refs-h">The works it cites</h2>
  ${running ? html`<p>${jobLink(base, refsJob, 'Listing the references')}. This page shows them when it is done.</p>`
    : refs.length ? html`<p>${plural(refs.length, 'reference')}, ${plural(refs.filter(r => r.doi).length, 'with a DOI', 'with a DOI')}.
      ${sheetId ? html`<a href="${base}/library/${sheetId}">See the list</a> or ` : ''}<a href="${base}/refs.bib">download the references (.bib)</a>.</p>`
    : html`<p>${failed ? html`${jobLink(base, refsJob, 'The last try')} did not finish. ` : ''}The Reviewer reads the reference list at the end of the paper and looks up each work's DOI.</p>`}
  ${running ? '' : html`<form method="post" action="${base}/refs">${csrfField(csrf)}
    <p class="actions"><button class="button${refs.length ? ' quiet' : ''}" type="submit">${refs.length ? 'List the references again' : 'List its references'}</button></p></form>`}
</section>`
}

// step 2: the cited papers, fetched by Fideaux (the paper search) from the references sheet
function fetchSection(base, csrf, { refs, proposal, fetchJob, fetched }) {
  const running = fetchJob && RUNNING.includes(fetchJob.status)
  return html`<section class="block review-step" aria-labelledby="fetch-h">
  <h2 id="fetch-h">The cited papers</h2>
  ${running ? html`<p>${jobLink(base, fetchJob, 'Fetching the cited papers')}. ${plural(fetched, 'paper')} in so far.</p>`
    : html`<p>${fetched || fetchJob ? html`${fetched} of ${plural(refs.length, 'cited paper')} in the library.${fetchJob ? html` ${jobLink(base, fetchJob, 'What happened to each')}.` : ''}` : 'None fetched yet.'}</p>`}
  ${!running && proposal ? html`${paperSpecHtml(proposal.spec)}` : ''}
  ${running || fetched === refs.length ? '' : html`<form method="post" action="${base}/fetch">${csrfField(csrf)}
    <p class="actions"><button class="button${fetchJob ? ' quiet' : ''}" type="submit">${fetchJob ? 'Fetch the ones still missing' : 'Fetch the cited papers'}</button></p></form>`}
</section>`
}

// step 3: the sentences of the paper that cite a reference
function citesSection(base, csrf, { cites, citesJob }) {
  const running = citesJob && RUNNING.includes(citesJob.status)
  const unmatched = cites.filter(c => c.refs.some(r => r.link !== 'ok')).length
  return html`<section class="block review-step" aria-labelledby="cites-h">
  <h2 id="cites-h">Where the paper cites them</h2>
  ${running ? html`<p>${jobLink(base, citesJob, 'Finding the citing sentences')}.</p>`
    : cites.length ? html`<p>${plural(cites.length, 'citing sentence')}${unmatched ? html`; ${plural(unmatched, 'has a marker', 'have a marker')} that does not match its reference and will not be checked` : ''}.</p>`
    : html`<p>The Reviewer reads the paper a few pages at a time and finds each sentence that cites a reference. Code checks that the sentence is in the paper and that its marker points to that reference.</p>`}
  ${running ? '' : html`<form method="post" action="${base}/cites">${csrfField(csrf)}
    <p class="actions"><button class="button${cites.length ? ' quiet' : ''}" type="submit">${cites.length || citesJob ? 'Find the citing sentences again' : 'Find the citing sentences'}</button></p></form>`}
</section>`
}

// step 4: a verdict for each sentence and the work it cites
function checksSection(base, csrf, { checks, checksJob }) {
  const running = checksJob && RUNNING.includes(checksJob.status)
  return html`<section class="block review-step" aria-labelledby="checks-h">
  <h2 id="checks-h">Does each cited paper say it?</h2>
  ${running ? html`<p>${jobLink(base, checksJob, 'Checking each citation')}.</p>`
    : checks.length ? html`<p>${plural(checks.length, 'citation')} checked.</p>`
    : html`<p>For each sentence, the Reviewer reads the cited paper and says whether it supports what the sentence says, with a quote that code finds in the cited paper. Papers not fetched yet are marked "Could not check"; check again once they are in.</p>`}
  ${running ? '' : html`<form method="post" action="${base}/checks">${csrfField(csrf)}
    <p class="actions"><button class="button${checks.length ? ' quiet' : ''}" type="submit">${checks.length || checksJob ? 'Check the citations again' : 'Check the citations'}</button></p></form>`}
</section>`
}
