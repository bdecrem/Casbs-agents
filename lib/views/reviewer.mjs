// The Reviewer's page (Luke, 2026-12-16): one paper, and the steps of checking its citations, each with its button,
// its state and its result. The work is done in lib/reviewer/citations.mjs; this file is the template.
import { html } from '../html.mjs'
import { layout, csrfField, titleRow } from '../views.mjs'
import { icon, pile } from '../icons.mjs'
import { jobState } from './researcher.mjs'
import { UPLOAD_MB, FORM_UPLOAD_KB } from '../config.mjs'

const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`
const RUNNING = ['queued', 'waiting', 'running']
const VERDICT_WORDS = { supported: 'Supported', partly: 'Partly supported', not_supported: 'Not supported', says_else: 'Says something else', could_not_check: 'Could not check' }
const cost = n => n ? html` <span class="muted">About ${Math.max(1000, Math.round(n / 1000) * 1000).toLocaleString('en-US')} Claude tokens.</span>` : ''
const jobLink = (base, j, words) => html`<a href="${base}/jobs/${j.n}">${words}</a>`
// a link to a document in the library: it opens in the pane beside the critique, with its X to close (Luke, Dec 27: the
// paper's page had "no way to close it to get back to the main screen"); without the script it opens the reader's page
const beside = href => html` href="${href}" data-pane="${href}${href.includes('?') ? '&' : '?'}pane=1"`
// a step that is running (Luke, Dec 27: "there is no visible progress anything so I can't tell what is happening"): the
// robot turning pages (asleep, with little Zs, while the job waits its turn: Luke, the same day), what the step is, where its job stands (in line, or how far), and the page reloads by itself
const working = (base, j, words, more = '') => html`<p class="reading-now" role="status" data-reload="8">${icon(j.status === 'running' ? 'reading' : 'sleeping', { cls: 'reading', size: 40 })}${j.kind === 'papers' && j.status === 'running' && j.total ? pile(j.done + j.failed, j.total) : ''}<span>${jobLink(base, j, words)}. ${jobState(j)}${more ? html` ${more}` : ''} This page updates by itself.</span></p>`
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

export function reviewerPage({ user, csrf, flash, project, state, at = '' }) {
  const base = project.path
  const { paper } = state
  // what a button answered stands under that button, not at the top of the page (Luke, Dec 27: "the update should be put
  // below that button"): the stage the button belongs to comes back as ?at=
  const here = paper && !state.paperProblem && flash && ['paper', 'refs', 'fetch', 'cites', 'checks'].includes(at) ? at : ''
  const said = k => here === k ? html`<p class="notice said" role="status">${flash}</p>` : ''
  state = { ...state, said }
  return layout({ title: project.name, user, csrf, flash: here ? '' : flash, nav: 'home', wide: true, body: html`
${paper ? titleRow(html`Critiquing <a${beside(`${base}/library/${paper.id}`)}>${paper.title}</a>`, 'reviewer', '', 'page-title critique-title') : titleRow('The paper', 'reviewer')}
${paper ? html`<section class="block first review-paper">
  <p class="muted">${plural(paper.pages, 'page')}${state.doi ? html` · DOI <a href="https://doi.org/${state.doi.doi}">${state.doi.doi}</a>` : ''}</p>
  ${state.paperProblem ? html`<p>${state.paperProblem}</p>` : html`<form class="inline-form" method="post" action="${base}/paper/doi">
    ${csrfField(csrf)}
    <div class="field"><label for="f-doi">${state.doi ? 'A different DOI for the paper' : 'The paper\'s DOI, if it has one'}</label><input id="f-doi" name="doi" type="text" autocomplete="off" placeholder="10.1234/abcd"></div>
    <p class="actions"><button class="button secondary" type="submit">Save the DOI</button></p>
  </form>`}
  ${said('paper')}
</section>
${state.paperProblem ? '' : html`${refsSection(base, csrf, state)}${state.refs.length ? html`${fetchSection(base, csrf, state)}${citesSection(base, csrf, state)}` : html`${later('fetch-h', 'The cited papers', 'Fetched once the references are listed.', said('fetch'))}${later('cites-h', 'Where the paper cites them', 'Found once the references are listed.', said('cites'))}`}${state.cites.length ? checksSection(base, csrf, state) : later('checks-h', 'Does each cited paper say it?', 'Checked once the citing sentences are found.', said('checks'))}${state.checks.length ? resultSection(base, state) : ''}`}` : html`<p>Upload the paper to review. The Reviewer lists the works it cites, fetches them, finds each sentence that cites one, and says whether the cited work supports it, with a quote from that work.</p>
${paperForm(base, csrf)}`}` })
}

// a stage whose turn has not come: its heading, and what has to be done first (Luke, Dec 27: the page lists every stage
// of the critique under the paper from the start)
const later = (id, title, words, said = '') => html`<section class="block review-step" aria-labelledby="${id}"><h2 id="${id}">${title}</h2><p class="muted">${words}</p>${said}</section>`

// step 1: the works the paper cites, read from its reference list
function refsSection(base, csrf, { refs, refsJob, sheetId, estimates, said }) {
  const running = refsJob && RUNNING.includes(refsJob.status)
  const failed = refsJob && !running && !refs.length && refsJob.status !== 'done'
  return html`<section class="block review-step" aria-labelledby="refs-h">
  <h2 id="refs-h">The works it cites</h2>
  ${running ? working(base, refsJob, 'Listing the references')
    : refs.length ? html`<p>${plural(refs.length, 'reference')}, ${plural(refs.filter(r => r.doi).length, 'with a DOI', 'with a DOI')}.
      ${sheetId ? html`<a${beside(`${base}/library/${sheetId}`)}>See the list</a> or ` : ''}<a href="${base}/refs.bib">download the references (.bib)</a>.</p>`
    : html`<p>${failed ? html`${jobLink(base, refsJob, 'The last try')} did not finish. ` : ''}The Reviewer reads the reference list at the end of the paper and looks up each work's DOI.</p>`}
  ${running ? '' : html`<form method="post" action="${base}/refs">${csrfField(csrf)}
    <p class="actions"><button class="button${refs.length ? ' secondary' : ''}" type="submit">${refs.length ? 'List the references again' : 'List its references'}</button>${cost(estimates.refs)}</p></form>`}
  ${said('refs')}
</section>`
}

// step 2: the cited papers, fetched by Fideaux (the paper search) from the references sheet
// what pressing Fetch will do, in one line about the person's papers (not Researcher's wording about sheet rows)
const fetchPlan = s => html`<p>${s.count === 1 ? 'Look for the cited paper and fetch a free copy if there is one.' : `Look for the ${plural(s.count, 'cited paper')} and fetch a free copy of each one that has one.`}${s.browser ? " Papers without a free copy are fetched through the university's access." : ''}</p>`
function fetchSection(base, csrf, { refs, proposal, fetchJob, fetched, said }) {
  const running = fetchJob && RUNNING.includes(fetchJob.status)
  return html`<section class="block review-step" aria-labelledby="fetch-h">
  <h2 id="fetch-h">The cited papers</h2>
  ${running ? working(base, fetchJob, 'Fetching the cited papers', `${plural(fetched, 'paper')} in so far.`)
    : html`<p>${fetched || fetchJob ? html`${fetched} of ${plural(refs.length, 'cited paper')} in the library.${fetchJob ? html` ${jobLink(base, fetchJob, 'What happened to each')}.` : ''}` : 'None fetched yet.'}</p>`}
  ${!running && proposal ? fetchPlan(proposal.spec) : ''}
  ${running || fetched === refs.length ? '' : html`<form method="post" action="${base}/fetch">${csrfField(csrf)}
    <p class="actions"><button class="button${fetchJob ? ' secondary' : ''}" type="submit">${fetchJob ? 'Fetch the ones still missing' : 'Fetch the cited papers'}</button></p></form>`}
  ${said('fetch')}
</section>`
}

// step 3: the sentences of the paper that cite a reference
function citesSection(base, csrf, { cites, citesJob, estimates, said }) {
  const running = citesJob && RUNNING.includes(citesJob.status)
  const unmatched = cites.filter(c => c.refs.some(r => r.link !== 'ok')).length
  const missing = cites.filter(c => c.quote_status !== 'found').length
  return html`<section class="block review-step" aria-labelledby="cites-h">
  <h2 id="cites-h">Where the paper cites them</h2>
  ${running ? working(base, citesJob, 'Finding the citing sentences')
    : cites.length ? html`<p>${plural(cites.length, 'citing sentence')}${unmatched ? html`; ${plural(unmatched, 'has a marker', 'have a marker')} that does not match its reference and will not be checked` : ''}${missing ? html`; ${plural(missing, 'was', 'were')} not found in the paper and will not be checked` : ''}.</p>`
    : html`<p>The Reviewer reads the paper a few pages at a time and finds each sentence that cites a reference. The app checks that each sentence is in the paper and that its marker points to that reference.</p>`}
  ${running ? '' : html`<form method="post" action="${base}/cites">${csrfField(csrf)}
    <p><label class="check-line"><input type="checkbox" name="after" value="1"> Also read what comes after the reference list (notes, appendices)</label></p>
    <p class="actions"><button class="button${cites.length ? ' secondary' : ''}" type="submit">${cites.length || citesJob ? 'Find the citing sentences again' : 'Find the citing sentences'}</button>${cost(estimates.cites)}</p></form>`}
  ${said('cites')}
</section>`
}

// step 4: a verdict for each sentence and the work it cites
function checksSection(base, csrf, { checks, checksJob, estimates, said }) {
  const running = checksJob && RUNNING.includes(checksJob.status)
  return html`<section class="block review-step" aria-labelledby="checks-h">
  <h2 id="checks-h">Does each cited paper say it?</h2>
  ${running ? working(base, checksJob, 'Checking each citation')
    : checks.length ? html`<p>${plural(checks.length, 'citation')} checked.</p>`
    : html`<p>For each sentence, the Reviewer reads the cited paper and says whether it supports what the sentence says, with a quote from the cited paper that the app finds there. Papers not fetched yet are marked "Could not check"; check again once they are in.</p>`}
  ${running ? '' : html`<form method="post" action="${base}/checks">${csrfField(csrf)}
    <p class="actions"><button class="button${checks.length ? ' secondary' : ''}" type="submit">${checks.length || checksJob ? 'Check each citation again' : 'Check each citation'}</button>${cost(estimates.checks)}</p></form>`}
  ${said('checks')}
</section>`
}

// the result: counts by verdict, then a row per citing sentence and the work it cites
function resultSection(base, { result }) {
  const checked = result.filter(r => r.verdict)
  const counts = Object.keys(VERDICT_WORDS).map(v => [v, checked.filter(r => r.verdict === v).length]).filter(([, n]) => n)
  const others = new Map()
  for (const r of result) others.set(r.cite_id, [...(others.get(r.cite_id) || []), r.label])
  const evidence = r => r.quote_status === 'found' && r.quote
    ? html`<a${beside(`${base}/library/${r.doc_id}?page=${r.quote_page}&q=${encodeURIComponent(r.quote.slice(0, 500))}`)}>“${r.quote}”</a> <span class="muted">page ${r.quote_page}</span>` : ''
  return html`<section class="block review-result-block" aria-labelledby="result-h">
  <h2 id="result-h">What the review found</h2>
  <p>${plural(checked.length, 'citation')}: ${counts.map(([v, n]) => `${n} ${VERDICT_WORDS[v].toLowerCase()}`).join(', ')}${result.length > checked.length ? html`; ${result.length - checked.length} not checked yet` : ''}.</p>
  <p><a href="${base}/result.csv">Download the table (CSV)</a> · <a href="${base}/refs.bib">Download the references (.bib)</a></p>
  <div class="table-wrap"><table class="review-result stack"><thead><tr><th>Page</th><th>Sentence</th><th>Reference</th><th>Verdict</th><th>Evidence</th><th>Note</th></tr></thead>
  <tbody>${result.map(r => {
    const also = (others.get(r.cite_id) || []).filter(l => l !== r.label)
    return html`<tr><td data-label="Page">Page ${r.page}</td>
      <td data-label="Sentence">${r.sentence}${also.length ? html`<br><span class="muted">Cited together with ${also.map(l => `[${l}]`).join(', ')}</span>` : ''}</td>
      <td data-label="Reference">[${r.label}] ${r.doc_id ? html`<a${beside(`${base}/library/${r.doc_id}`)}>${r.title || 'the cited paper'}</a>` : r.title || ''}</td>
      <td data-label="Verdict">${r.verdict ? VERDICT_WORDS[r.verdict] : 'Not checked yet'}</td>
      <td data-label="Evidence">${evidence(r)}</td>
      <td data-label="Note">${r.note || ''}</td></tr>`
  })}</tbody></table></div>
</section>`
}
