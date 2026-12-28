// The Reviewer writes a review of the paper (Luke, 2026-12-27): a referee report in the form of lib/reviewer/style.md, or
// in the form and voice of the sample reviews a project's people uploaded (lib/reviewer/samples.mjs). It needs no
// citation check. Without notes one job writes the whole review. With notes there are three, each signed off by the
// person before the next: their notes cleaned up with questions about what is unclear (lib/reviewer/notes.md), what the
// Reviewer would add, and the two merged into one document. What a review quotes and where it says things are is
// checked by code against the paper (checkReview); what fails is sent back once, then kept and listed under the review.
import fs from 'node:fs'
import { checkQuote, norm } from '../research/markdown.mjs'

const read = name => fs.readFileSync(new URL(name, import.meta.url), 'utf8')
export const STYLE = read('./style.md')
export const NOTES_RULES = read('./notes.md')

// ---- the form a review follows: the project's samples, newest first, as many as fit in the room; or the default
const FORM_HEAD = '## The form'
export function formFor(store, room) {
  const samples = store.reviewSamples()
  if (!samples.length) return { form: 'default', text: STYLE, used: [], left: [] }
  const used = [], left = []
  let size = 0
  for (const s of samples) {
    if (used.length && size + s.text.length > room) { left.push(s.filename); continue }
    used.push(s); size += s.text.length
  }
  // the default's own form and its made-up example are replaced by the samples; how to write and what holds in every
  // form stay
  const from = STYLE.indexOf(FORM_HEAD), how = STYLE.indexOf('## How to write it'), example = STYLE.indexOf('## A made-up example')
  const text = `${STYLE.slice(0, from)}${FORM_HEAD}\n\nFollow the form and the voice of the reviewer's own reviews below: how they open, how they are divided and headed, how they address the authors, how long they are, how they end. Reuse none of their content: they are about other papers.\n\n${STYLE.slice(how, example)}## The reviewer's own reviews\n\n${used.map((s, i) => `### Review ${i + 1} (${s.filename})\n\n${s.text}`).join('\n\n')}\n`
  return { form: 'samples', text, used: used.map(s => s.filename), left }
}

// ---- what a review says, checked against the paper. A quotation of five words or more must be in the paper, in the
// person's notes, or in one of the cited papers given; a page must be one the paper has; a section, equation, table or
// figure must be a label the paper (or the notes) uses. Each failure once, in the order it appears:
// [{ kind: 'quote'|'page'|'label', text }]
const QUOTED = /“([^“”\n]{1,1500})”|"([^"\n]{1,1500})"/g
const PAGE = /\bpages?\s+(\d{1,4})(?:\s*(?:-|–|to|and)\s*(\d{1,4}))?/gi
const LABEL = /\b(Section|Equation|Table|Figure)s?\s+([A-Z]?\d+(?:\.\d+)*[a-z]?)/g
const words = s => s.trim().split(/\s+/).filter(Boolean).length
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export function checkReview({ store, paper, text, notes = '', cited = [] }) {
  const pages = store.pagesOf(paper.id)
  const body = pages.map(p => p.text).join('\n'), given = norm(notes)
  const out = [], seen = new Set()
  const fail = (kind, t, at) => { const k = `${kind} ${t}`; if (!seen.has(k)) { seen.add(k); out.push({ kind, text: t, at }) } }
  const found = q => {
    if (checkQuote(store, paper.id, 1, q) !== 'missing') return true
    const parts = String(q).split(/…|\.\.\./).map(norm).filter(p => p.length >= 6)
    if (parts.length && parts.every(p => given.includes(p))) return true
    return cited.some(id => { const r = checkQuote(store, id, 1, q); return r && r !== 'missing' })
  }
  for (const m of text.matchAll(QUOTED)) {
    const q = (m[1] ?? m[2]).trim()
    if (words(q) >= 5 && !found(q)) fail('quote', q, m.index)
  }
  for (const m of text.matchAll(PAGE)) for (const n of [m[1], m[2]].filter(Boolean)) if (Number(n) < 1 || Number(n) > pages.length) fail('page', n, m.index)
  for (const m of text.matchAll(LABEL)) {
    const [, kind, n] = m
    const forms = [`${kind}s?\\s+${esc(n)}`, ...(kind === 'Equation' ? [`\\(${esc(n)}\\)`, `Eqs?\\.?\\s*\\(?${esc(n)}`] : kind === 'Figure' ? [`Figs?\\.?\\s*${esc(n)}`] : kind === 'Section' ? [`^\\s*${esc(n)}\\.?\\s+\\S`, `§\\s*${esc(n)}`] : [`Tab\\.?\\s*${esc(n)}`])]
    const re = new RegExp(`(?:${forms.join('|')})(?![\\d.]*\\d)`, 'im')
    if (!re.test(body) && !re.test(notes)) fail('label', `${kind} ${n}`, m.index)
  }
  return out.sort((a, b) => a.at - b.at).map(({ at, ...f }) => f)
}
// the failures, as the words sent back to the model once
export const sentBack = fails => `These are not in the texts you were given. Copy quoted words exactly or drop the quotation marks; name only pages and labels the paper has: ${fails.map(f => f.kind === 'quote' ? `the quotation "${f.text.slice(0, 120)}"` : f.kind === 'page' ? `page ${f.text}` : f.text).join('; ')}.`
