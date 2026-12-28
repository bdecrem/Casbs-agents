// The Reviewer's page (Luke, 2026-12-16): one paper, and the steps of checking its citations, each with its button,
// its state and its result. The work is done in lib/reviewer/citations.mjs; this file is the template.
import { html } from '../html.mjs'
import { layout, csrfField, titleRow, when } from '../views.mjs'
import { markdown } from '../research/markdown.mjs'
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
  const here = paper && !state.paperProblem && flash && ['paper', 'refs', 'fetch', 'cites', 'checks', 'review'].includes(at) ? at : ''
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
${state.paperProblem ? '' : html`<section class="block review-part" aria-labelledby="citations-h">
  <h2 id="citations-h">Check the citations</h2>
  <p class="muted">Whether each work the paper cites says what the paper says it does. Four steps, in order.</p>
  ${refsSection(base, csrf, state)}${state.refs.length ? html`${fetchSection(base, csrf, state)}${citesSection(base, csrf, state)}` : html`${later('fetch-h', 'The cited papers', 'Fetched once the references are listed.', said('fetch'))}${later('cites-h', 'Where the paper cites them', 'Found once the references are listed.', said('cites'))}`}${state.cites.length ? checksSection(base, csrf, state) : later('checks-h', 'Does each cited paper say it?', 'Checked once the citing sentences are found.', said('checks'))}${state.checks.length ? resultSection(base, state) : ''}
</section>
${reportSection(base, csrf, state)}`}` : html`<p>Upload the paper to review. The Reviewer can check its citations (it lists the works the paper cites, fetches them, and says whether each one supports the sentence that cites it, with a quote from that work) and write a review of the paper, from your notes or without any.</p>
${paperForm(base, csrf)}`}` })
}

// ---- the second part: writing a review (lib/reviewer/report.mjs; Luke, Dec 27). It needs no citation check. With an
// empty box one press writes the review; with notes there are three steps, each signed off before the next: the notes
// cleaned up (with questions about what is unclear), what the Reviewer would add, and the two merged into one review.
// Here the Reviewer speaks of its own work in the first person.
const STEPS = [['notes', 'Your notes'], ['added', 'What I would add'], ['write', 'The review']]
const stepsLine = at => html`<p class="review-steps">${STEPS.map(([k, w], i) => html`${i ? ' · ' : ''}${k === at ? html`<strong>Step ${i + 1} of 3: ${w}</strong>` : html`<span class="muted">${w}</span>`}`)}</p>`
const notFound = list => {
  if (!list?.length) return ''
  const found = list.filter(f => f.kind !== 'left'), left = list.filter(f => f.kind === 'left')
  return html`<section class="review-not-found">${found.length ? html`<h2 id="nf-h">Not found in the paper</h2>
  <p class="muted">The app looked for every quotation, page and label of the review in the paper. These it did not find; check them before you send the review.</p>
  <ul>${found.map(f => html`<li>${f.kind === 'quote' ? html`The quotation “${f.text}”` : f.kind === 'page' ? `Page ${f.text}: the paper does not have it` : `${f.text}: the paper has no such label`}</li>`)}</ul>` : ''}
  ${left.length ? html`<ul class="muted">${left.map(f => html`<li>${f.text}</li>`)}</ul>` : ''}</section>`
}
function reportSection(base, csrf, { report, said }) {
  const { reports, job, draft, samples, canUseCitations, estimate, stepWords } = report
  const running = job && RUNNING.includes(job.status)
  const failed = job && !running && job.status === 'failed' && !draft
  const form = samples ? `your ${plural(samples, 'sample review')}` : 'the Workshop’s own form'
  const over = html`<form method="post" action="${base}/review/over" data-confirm="Start over? Your notes and what was added to them will be gone.">${csrfField(csrf)}<p class="actions"><button class="link-button" type="submit">Start over</button></p></form>`
  const error = draft?.error ? html`<p class="form-error" role="alert">${draft.error}</p>` : ''
  let body
  if (running) body = html`${draft ? stepsLine(job.step) : ''}${working(base, job, stepWords[job.step])}`
  else if (draft && draft.step === 'added') body = html`${stepsLine('added')}
  ${error}
  <form method="post" action="${base}/review/write">${csrfField(csrf)}
    <div class="field"><label for="f-added">${draft.added ? 'What I would add to your notes. Change or cut anything here; what you cut is not in the review.' : 'I have nothing to add to your notes. Write a point here if you want one added.'}</label>
      <textarea id="f-added" name="added" rows="16">${draft.added || ''}</textarea></div>
    ${draft.not_found?.length ? html`<p class="muted">I could not find these in the paper: ${draft.not_found.map(f => f.kind === 'quote' ? `“${f.text}”` : f.kind === 'page' ? `page ${f.text}` : f.text).join('; ')}.</p>` : ''}
    <p class="actions"><button class="button" type="submit">Write the review</button>${cost(estimate)}</p></form>
  ${over}`
  else if (draft && draft.notes != null) body = html`${stepsLine('notes')}
  ${error}
  <form method="post" action="${base}/review/notes">${csrfField(csrf)}
    ${draft.questions?.length ? html`<p>I cleaned up your notes. ${draft.questions.length === 1 ? 'One thing' : `${plural(draft.questions.length, 'thing')}`} I could not make out. Leave an answer empty and I will use my best reading.</p>
    ${draft.questions.map((q, i) => html`<div class="field"><label for="f-a${i + 1}">${q.question}${q.about ? html` <span class="muted">In your notes: “${q.about}”</span>` : ''}</label><input id="f-a${i + 1}" name="answer${i + 1}" type="text" autocomplete="off" value="${draft.answers?.[i] || ''}"></div>`)}` : html`<p>I cleaned up your notes and have no questions.</p>`}
    ${draft.cut ? html`<p class="muted">${draft.cut}</p>` : ''}
    <div class="field"><label for="f-notes">Your notes, cleaned up. Change anything here.</label><textarea id="f-notes" name="notes" rows="16">${draft.notes}</textarea></div>
    <p class="actions"><button class="button" type="submit">These are my notes</button>${cost(estimate)}</p></form>
  ${over}`
  else body = html`${error || (failed ? html`<p>${jobLink(base, job, 'The last try')} did not finish. Nothing was lost: press again.</p>` : '')}
  <form method="post" action="${base}/review">${csrfField(csrf)}
    <div class="field"><label for="f-notes">What should I look at, and what do you want in the review? (optional)</label>
      <textarea id="f-notes" name="notes" rows="6">${draft?.raw || ''}</textarea>
      <p class="hint">Your own notes on the paper go here too, typed or dictated. Leave it empty for a review from a reader who knows nothing about the paper.</p></div>
    ${canUseCitations ? html`<p><label class="check-line"><input type="checkbox" name="citations" value="1" checked> Use what the citation check found</label></p>` : ''}
    <p class="muted">Written in ${form}. <a${beside(`${base}/settings`)}>Change it in Settings</a>.</p>
    <p class="actions"><button class="button${reports.length ? ' secondary' : ''}" type="submit">${reports.length ? 'Write the review again' : 'Write a review'}</button>${cost(estimate)}</p></form>`
  const [last, ...earlier] = reports
  return html`<section class="block review-part" aria-labelledby="review-h">
  <h2 id="review-h">Write a review</h2>
  <p class="muted">A referee report on the paper. It does not need the citation check.</p>
  ${last ? html`<p>A review was written on ${when(last.created_at)}${last.notes != null ? ', from your notes' : ''}. <a${beside(`${base}/review/${last.n}`)}>Read the review</a> · <a href="${base}/review/${last.n}.md">Download (.md)</a></p>
  ${earlier.length ? html`<p class="muted">Earlier: ${earlier.map((r, i) => html`${i ? ', ' : ''}<a${beside(`${base}/review/${r.n}`)}>${when(r.created_at)}</a>`)}</p>` : ''}` : ''}
  ${body}
  ${said('review')}
</section>`
}

// one review, as a page and in the pane beside the critique
export function reviewPage({ user, csrf, flash, project, report }) {
  const base = project.path
  return layout({ title: `Review · ${project.name}`, user, csrf, flash, nav: 'home', body: html`
<p class="crumb"><a href="${base}">Back to the critique</a></p>
${titleRow(`Review of ${report.paper_title || 'the paper'}`, 'reviewer', '', 'page-title critique-title')}
<p class="muted">Written on ${when(report.created_at)}${report.created_by ? ` for ${report.created_by}` : ''}, ${report.notes != null ? 'from their notes and what the Reviewer added' : 'without notes'}, in ${report.form === 'samples' ? 'the form of the project’s sample reviews' : 'the Workshop’s own form'}. Pages are counted as in the PDF.</p>
<p class="actions"><button class="button secondary js-only" type="button" data-copy="review-md" hidden>Copy the review</button> <a href="${base}/review/${report.n}.md">Download (.md)</a></p>
<article class="doc review-text">${markdown(report.review, { doc: true })}</article>
<textarea id="review-md" class="visually-hidden" readonly tabindex="-1" aria-hidden="true">${report.review}</textarea>
${notFound(report.not_found)}` })
}

// a stage whose turn has not come: its heading, and what has to be done first (Luke, Dec 27: the page lists every stage
// of the critique under the paper from the start)
const later = (id, title, words, said = '') => html`<section class="review-step" aria-labelledby="${id}"><h3 id="${id}">${title}</h3><p class="muted">${words}</p>${said}</section>`

// step 1: the works the paper cites, read from its reference list
function refsSection(base, csrf, { refs, refsJob, sheetId, estimates, said }) {
  const running = refsJob && RUNNING.includes(refsJob.status)
  const failed = refsJob && !running && !refs.length && refsJob.status !== 'done'
  return html`<section class="review-step" aria-labelledby="refs-h">
  <h3 id="refs-h">The works it cites</h3>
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
  return html`<section class="review-step" aria-labelledby="fetch-h">
  <h3 id="fetch-h">The cited papers</h3>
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
  return html`<section class="review-step" aria-labelledby="cites-h">
  <h3 id="cites-h">Where the paper cites them</h3>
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
  return html`<section class="review-step" aria-labelledby="checks-h">
  <h3 id="checks-h">Does each cited paper say it?</h3>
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
  return html`<section class="review-step review-result-block" aria-labelledby="result-h">
  <h3 id="result-h">What the check found</h3>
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
