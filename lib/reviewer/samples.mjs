// Sample reviews (Luke, 2026-12-27: "have under settings 'provide sample reviews' which allows folks to upload their own
// style of review to mimic"). A sample is the text of a review a person wrote, kept in the project's own file
// (review_samples); lib/reviewer/report.mjs gives the samples to the model for their form and voice, never their content.
// Read from Word (.docx), PDF, text or Markdown.
import path from 'node:path'
import { unzip, pdfPages } from '../research/ingest.mjs'

// what a person may be refused for at the moment they add a sample (check/limits.txt); a review's job is never stopped
// by these: it uses the samples that fit and says which it left out
export const SAMPLES = { max: 10, chars: 40_000 }
// the most a Word file's text part may unpack to: a file made to unpack to far more must not stall the server
const DOCX_MAX = 8 * 1024 * 1024
// the most a text or Markdown sample may be, before any of it is read: a sample holds 40,000 characters at most, and a
// file sent in parts may be 200 MB, which as one string stops Node itself (Claudia, Dec 28)
const TEXT_MAX = 1024 * 1024
const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const point = n => Number.isInteger(n) && n >= 0 && n <= 0x10FFFF && !(n >= 0xD800 && n <= 0xDFFF) ? String.fromCodePoint(n) : ''
const unxml = s => s.replace(/&(#x[0-9a-f]{1,8}|#\d{1,8}|\w{1,10});/gi, (m, e) => e[0] === '#' ? point(/x/i.test(e[1]) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m)
// the text of a Word file: the paragraphs of word/document.xml, a blank line between them. A tab and a line break inside
// a paragraph are kept; everything else (styles, comments, tracked deletions) is left out. The tags are walked once,
// from first to last (Claudia, Dec 27: a pattern that looked ahead for each closing tag took 23 seconds on a broken file
// of 1.6 KB, and the whole site waited): a file whose tags are never closed costs no more than one that is whole.
export function docxText(buf) {
  let xml
  try { const z = unzip(buf, { max: DOCX_MAX }); xml = z.has('word/document.xml') ? z.get('word/document.xml')().toString('utf8') : null }
  catch (e) { if (e?.code === 'ERR_BUFFER_TOO_LARGE') throw new Error('This Word file is too large to read as a sample. Save the review alone, as text or PDF.'); xml = null }
  if (xml == null) throw new Error('This is not a Word file (.docx).')
  const paragraphs = []
  let cur = null, parts = [], inText = false, deleted = 0, last = 0
  const close = () => { if (cur !== null) paragraphs.push(unxml(parts.join('')).trim()); cur = null; parts = []; inText = false }
  // the name ends where it ends (the lookahead): without it, one long tag that never closes is tried at every length
  for (const m of xml.matchAll(/<(\/?)([\w:.-]+)(?![\w:.-])([^<>]*)>/g)) {
    if (inText && cur !== null && !deleted) parts.push(xml.slice(last, m.index))
    last = m.index + m[0].length
    const end = m[1] === '/', tag = m[2], alone = m[3].endsWith('/')
    if (tag === 'w:p') { close(); if (!end && !alone) cur = true }
    else if (tag === 'w:t') inText = !end && !alone
    else if (tag === 'w:del') { if (end) deleted = Math.max(0, deleted - 1); else if (!alone) deleted++ }
    else if (cur !== null && !deleted && !end && tag === 'w:tab') parts.push('\t')
    else if (cur !== null && !deleted && !end && (tag === 'w:br' || tag === 'w:cr')) parts.push('\n')
  }
  close()
  return paragraphs.filter(Boolean).join('\n\n')
}

// a sample's text and its number of words; an Error's message is what the person reads
export async function sampleText(file) {
  const name = String(file.name || 'file'), ext = path.extname(name).toLowerCase()
  let text
  if (ext === '.doc') throw new Error(`${name} is an old Word file. Save it as .docx, PDF or text first.`)
  else if (ext === '.docx') text = docxText(file.data)
  else if (ext === '.pdf') {
    let pages
    try { pages = (await pdfPages(file.data)).pages } catch { throw new Error(`${name} could not be read as a PDF. Save the review as text or Word and upload that.`) }
    // a PDF sent in parts may hold millions of pages: count before joining, so the text is never made
    let chars = 0
    for (const p of pages) { chars += p.length; if (chars > TEXT_MAX) throw new Error(`${name} holds far more text than a review. Upload the review alone.`) }
    text = pages.join('\n\n')
  }
  else if (ext === '.txt' || ext === '.md') {
    if (file.data.length > TEXT_MAX) throw new Error(`${name} is larger than 1 MB, far more than a review holds. Upload the review alone.`)
    text = file.data.toString('utf8')
  }
  else throw new Error(`${name}: a sample is a Word (.docx), PDF, text or Markdown file.`)
  if (text.length > TEXT_MAX) throw new Error(`${name} holds far more text than a review. Upload the review alone.`)
  // line by line, never a pattern that looks ahead for the end of a line: a long run of spaces must not stall the server
  text = text.replace(/\r\n?/g, '\n').split('\n').map(l => l.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
  if (!/\p{L}{2}/u.test(text)) throw new Error(`${name} has no text to read.`)
  return { text, words: text.split(/\s+/).length }
}

// what the page says after files were sent: what was added, and each one refused with its reason
export async function addSamples({ store, files, by }) {
  const added = [], refused = []
  let room = SAMPLES.max - store.reviewSamples().length
  for (const f of files) {
    if (room <= 0) { refused.push(`${f.name}: a project holds at most ${SAMPLES.max} sample reviews. Remove one first.`); continue }
    let s
    try { s = await sampleText(f) } catch (e) { refused.push(e.message); continue }
    if (s.text.length > SAMPLES.chars) { refused.push(`${f.name} is longer than ${SAMPLES.chars.toLocaleString('en-US')} characters. Shorten it or upload a part.`); continue }
    store.addReviewSample({ filename: String(f.name).slice(0, 200), text: s.text, words: s.words, created_by: by })
    added.push(f.name); room--
  }
  if (!files.length) return 'Choose a file first.'
  return [added.length ? `Added ${plural(added.length, 'sample review')}.` : '', ...refused].filter(Boolean).join(' ')
}
