// The quote check. Every passage an answer quotes next to a paper link is looked up in that paper's text:
// found on the cited page, found on another page, or not found. The same normalisation as the Almanac's coding
// runs (letters and digits only, lower case, accents dropped), so line breaks, hyphenation and curly quotes
// do not count against a quote.
import { runDb } from './corpus.mjs'

export const norm = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '')

// 1 = found on the stated page, 2 = found elsewhere in the paper (or its GAMI summary), 0 = not found, null = no quote
export function checkQuote(quote, page, pages, summary = '') {
  const parts = String(quote || '').replace(/\[[^\]]*\]/g, '').split(/…|\.\.\./).map(norm).filter(p => p.length >= 8)
  if (!parts.length) return norm(quote) ? 0 : null
  const onPage = pages.find(p => p.page === page)
  if (onPage) { const t = norm(onPage.text); if (parts.every(p => t.includes(p))) return 1 }
  const all = norm(pages.map(p => p.text).join(' ') + ' ' + summary)
  return parts.every(p => all.includes(p)) ? 2 : 0
}

const LINK = /\(paper:([A-Za-z0-9_-]+)(?:#(\d+))?\)/g
const QUOTE = /“([^”]{3,600})”|"([^"\n]{3,600})"/g
const words = s => s.trim().split(/\s+/).filter(Boolean).length

// Pull quote + citation pairs out of a Markdown answer. A quote belongs to the nearest paper link on its own
// line (a table row, a bullet, a paragraph). Quotes under three words are terms, not passages, and are skipped.
export function extractQuotes(markdown) {
  const out = []
  let skipped = 0
  for (const line of String(markdown || '').split('\n')) {
    const links = [...line.matchAll(LINK)].map(m => ({ at: m.index, id: m[1], page: m[2] ? +m[2] : null }))
    for (const m of line.matchAll(QUOTE)) {
      const q = m[1] ?? m[2]
      if (words(q) < 3) { skipped++; continue }
      const end = m.index + m[0].length
      let best = null, bestD = Infinity
      for (const l of links) {
        const d = l.at >= end ? l.at - end : (m.index - l.at) + 0.5   // ties go to the link after the quote
        if (d < bestD) { bestD = d; best = l }
      }
      out.push({ quote: q, id: best?.id ?? null, page: best?.page ?? null, others: links.filter(l => l !== best) })
    }
  }
  return { quotes: out, skipped }
}

const cache = new Map()
async function paperText(id) {
  if (!cache.has(id)) {
    try { const r = await runDb('paper', { id }); cache.set(id, { pages: r.pages, summary: r.meta.summary || '' }) }
    catch { cache.set(id, null) }
  }
  return cache.get(id)
}

export async function checkAnswer(markdown) {
  const { quotes, skipped } = extractQuotes(markdown)
  const rows = []
  for (const q of quotes) {
    if (!q.id) { rows.push({ ...q, result: 'no_link' }); continue }
    const p = await paperText(q.id)
    if (!p) { rows.push({ ...q, result: 'no_such_paper' }); continue }
    const v = checkQuote(q.quote, q.page, p.pages, p.summary)
    const { others, ...row } = q
    if (v === 0) {
      // the nearest link is a guess: the quote may belong to another paper cited on the same line
      let alt = null
      for (const o of others.filter(o => o.id !== q.id)) {
        const op = await paperText(o.id)
        const w = op && checkQuote(q.quote, o.page, op.pages, op.summary)
        if (w) { alt = { id: o.id, page: o.page, w }; break }
      }
      if (alt) { rows.push({ ...row, id: alt.id, page: alt.page, result: `found in another paper cited on the line (${alt.w === 1 ? 'on its page' : 'not on the cited page'})` }); continue }
    }
    rows.push({ ...row, result:v === 1 ? (q.page == null ? 'found (no page cited)' : 'found on page') : v === 2 ? (q.page == null ? 'found (no page cited)' : 'found on another page') : 'not found' })
  }
  const count = k => rows.filter(r => r.result === k).length
  return { rows, skipped_short: skipped, total: rows.length, on_page: count('found on page'), other_page: count('found on another page'),
    no_page_cited: count('found (no page cited)'), other_paper_on_line: rows.filter(r => r.result.startsWith('found in another paper')).length, not_found: count('not found'), no_link: count('no_link') + count('no_such_paper') }
}
