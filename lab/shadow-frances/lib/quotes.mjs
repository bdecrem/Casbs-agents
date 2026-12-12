// The quote check. Every passage an answer quotes next to a paper link is looked up in that paper's text:
// found on the cited page, found on another page, or not found. The same normalisation as the Almanac's coding
// runs (letters and digits only, lower case, accents dropped), so line breaks, hyphenation and curly quotes
// do not count against a quote.
import { runDb } from './corpus.mjs'

export const norm = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '')
// Bracketed spans (reference numbers like [23], an editor's [sic] or [our hosts]) are dropped on both sides, so a
// quote that keeps a paper's "[23]" and one that drops it both match.
const unbracket = s => String(s || '').replace(/\[[^\]]{0,80}\]/g, ' ')
const normPage = new WeakMap()
const pageNorm = p => { let t = normPage.get(p); if (t == null) { t = norm(unbracket(p.text)); normPage.set(p, t) } return t }

// 1 = found on the stated page, 2 = found elsewhere in the paper (or its GAMI summary), 0 = not found, null = no quote
export function checkQuote(quote, page, pages, summary = '') {
  const parts = unbracket(quote).split(/…|\.\.\./).map(norm).filter(p => p.length >= 8)
  if (!parts.length) return norm(quote) ? 0 : null
  const onPage = pages.find(p => p.page === page)
  if (onPage) { const t = pageNorm(onPage); if (parts.every(p => t.includes(p))) return 1 }
  const all = pages.map(pageNorm).join('') + norm(unbracket(summary))
  return parts.every(p => all.includes(p)) ? 2 : 0
}

// The page a quote is on, when it is in the paper but the cited page is wrong (or missing).
export function findPage(quote, pages) {
  const parts = unbracket(quote).split(/…|\.\.\./).map(norm).filter(p => p.length >= 8)
  if (!parts.length) return null
  return pages.find(p => parts.every(q => pageNorm(p).includes(q)))?.page ?? null
}

// A near-miss quote (a word changed, two sentences joined, a phrase dropped) snapped to the paper's own words: the
// window of the paper's text that shares the most words with the quote, in order. Returned only when at least
// `min` of the quote's words are in that window and the window is not much longer than the quote; the text
// returned is cut from the page itself, so what is shown is always verbatim.
const WORD = /[A-Za-z0-9À-ɏ]+/g
export function locate(quote, pages, { min = 0.85 } = {}) {
  const qw = (String(quote || '').replace(/-\s*\n\s*/g, '').match(WORD) || []).map(w => norm(w)).filter(Boolean)
  if (qw.length < 5) return null
  const need = new Map()
  for (const w of qw) need.set(w, (need.get(w) || 0) + 1)
  let best = null
  for (const p of pages) {
    const toks = []
    for (const m of p.text.matchAll(WORD)) toks.push({ w: norm(m[0]), s: m.index, e: m.index + m[0].length })
    // re-join a word split by a line-end hyphen ("relo-\ncate"): the blanked span leaves two tokens side by side
    for (let i = toks.length - 1; i > 0; i--) if (/^-\s*\n\s*$/.test(p.text.slice(toks[i - 1].e, toks[i].s))) {
      toks[i - 1] = { w: toks[i - 1].w + toks[i].w, s: toks[i - 1].s, e: toks[i].e }; toks.splice(i, 1)
    }
    const L = qw.length, have = new Map()
    let hit = 0
    const add = (w, d) => { const n = need.get(w); if (!n) return; const h = have.get(w) || 0; if (d > 0 ? h < n : h <= n) hit += d; have.set(w, h + d) }
    for (let i = 0; i < toks.length; i++) {
      add(toks[i].w, 1)
      if (i >= L) add(toks[i - L].w, -1)
      if (i >= L - 1 && (!best || hit > best.hit)) best = { hit, page: p.page, p, from: Math.max(0, i - L + 1), to: i, toks }
    }
  }
  if (!best || best.hit / qw.length < min) return null
  // trim the window to the first and last token that are quote words
  let { from, to, toks } = best
  while (from < to && !need.has(toks[from].w)) from++
  while (to > from && !need.has(toks[to].w)) to--
  const text = best.p.text.slice(toks[from].s, toks[to].e).replace(/\s+/g, ' ').trim()
  return { quote: text, page: best.page, score: +(best.hit / qw.length).toFixed(2) }
}

const LINK = /\(paper:([A-Za-z0-9_-]+)(?:#(\d+))?\)/g
const QUOTE = /“([^”]{3,2000})”|"([^"\n]{3,2000})"/g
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
      // the link right after the quote is its own ("quote" [Author Year, p. N](paper:ID#N)): the link text sits
      // between them, so measure up to 80 characters past the quote before looking anywhere else
      const after = links.find(l => l.at >= end && l.at - end <= 80)
      if (after) { out.push({ quote: q, id: after.id, page: after.page, others: links.filter(l => l !== after) }); continue }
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
