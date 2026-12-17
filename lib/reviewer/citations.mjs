// The Reviewer's first part: checking a paper's citations (Luke, 2026-12-16; docs/PAPER-SPIDER.md for the idea,
// superpowers/specs/2026-12-16-reviewer-citations-design.md for the design). One paper per Reviewer project. Steps:
// the paper's references (read from its PDF, filled in from OpenAlex), the cited papers (Fideaux, through
// lib/fideaux.mjs), the sentences that cite them (read a few pages at a time), and a verdict on each citation that
// rests on a quote code found in the cited paper. Results live in the project's own file (review_* tables).
import { ingest } from '../research/ingest.mjs'
import { findDoi } from '../fideaux.mjs'
import { cleanDoi } from '../bib.mjs'

export const NO_TEXT = 'This PDF has no readable text, so it cannot be reviewed. A PDF made from the text, not a scan, is needed.'
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'reviewer', ...a)

// ---- the paper
// its title: on the first page, the first of its first ten lines that reads like a title (three words or more, not
// ending in a full stop, no citation marks)
export function paperTitle(pages) {
  const lines = String(pages[0]?.text ?? pages[0] ?? '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 10)
  return lines.find(l => l.split(' ').length >= 3 && l.length <= 300 && !/[.;]$/.test(l) && !/\[\d|\(\D+,? \d{4}/.test(l)) || ''
}

const doiOf = store => { try { return JSON.parse(store.get('review_doi')?.value || 'null') } catch { return null } }

// the one paper of the project: a PDF, taken into the library and marked. Returns the message for the person.
export async function takePaper({ store, files, by }) {
  if (store.reviewPaper()) return 'Start a new Reviewer project for another paper.'
  const pdfs = files.filter(f => /\.pdf$/i.test(f.filename || '') || f.data?.subarray(0, 5).toString() === '%PDF-')
  if (!pdfs.length) return 'Choose the paper as a PDF file.'
  if (pdfs.length > 1) return 'Choose one PDF: a Reviewer project reviews one paper.'
  const r = await ingest(store, pdfs, by)
  const d = r.details[0]
  const docId = d.doc_id || (d.result === 'duplicate' ? store.docBySha(d.sha256)?.id : null)
  if (!docId) return d.why || r.summary
  store.setReviewPaper(docId, by)
  const doc = store.document(docId)
  if (doc.status === 'no_text') return NO_TEXT
  const title = paperTitle(store.pagesOf(docId))
  if (title) store.updateDocument(docId, { title })
  try {
    const found = title ? await findDoi({ title }, log) : null
    if (found) store.set('review_doi', JSON.stringify({ doi: found.doi, from: found.from }), by)
  } catch (e) { log('no DOI lookup', e.message) }
  return null
}

// a DOI the person typed. Returns the message for the person.
export function setPaperDoi(store, raw, by) {
  const doi = cleanDoi(raw)
  if (!doi) return 'That is not a DOI. It looks like 10.1234/abcd.'
  store.set('review_doi', JSON.stringify({ doi, from: 'typed' }), by)
  return `The paper's DOI is ${doi}.`
}

// what the Reviewer's page shows: the paper and every step's state
export function reviewState(store, project) {
  const paper = store.reviewPaper()
  return { paper, doi: doiOf(store), paperProblem: paper?.status === 'no_text' ? NO_TEXT : '' }
}
