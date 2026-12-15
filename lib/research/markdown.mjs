// The agent's answers, from the Markdown it writes to HTML: paragraphs, headings, lists, tables, quotes, bold,
// italic, code, and links. Everything passes through the html tag, so nothing the model writes becomes markup.
// A link to a page of the library, doc:ID#PAGE, opens the reader at that page; when a quoted passage stands right
// before it, the reader highlights it, and code checks that the words are on that page: a quote that is not is
// marked on the page, with where it is if it is elsewhere in the document.
import { html } from '../html.mjs'

export const norm = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '')

// 'page' (on the cited page), { elsewhere: n }, 'missing', or null when there is nothing to check
export function checkQuote(store, docId, page, quote) {
  const parts = String(quote).split(/…|\.\.\./).map(norm).filter(p => p.length >= 6)
  if (!parts.length) return null
  const p = store.page(docId, page)
  if (p && parts.every(q => norm(p.text).includes(q))) return 'page'
  const other = store.pagesOf(docId).find(x => parts.every(q => norm(x.text).includes(q)))
  return other ? { elsewhere: other.page } : 'missing'
}

const LINK = /\[([^\]\n]{1,300})\]\(([^)\s]{1,500})\)/g
const QUOTE_BEFORE = /[“"]([^“”"\n]{4,1200})[”"][\s,;:.]*$/

function styled(raw) {
  // escape first (via the html tag), then mark up the escaped text: safe, since only our own tags are added
  const s = html`${raw}`.toString()
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<em>$2</em>')
  return rawHtml(s)
}
// a string this module built from escaped text
function rawHtml(s) { return html([s]) }

function inline(raw, ctx) {
  const out = []
  let last = 0
  for (const m of raw.matchAll(LINK)) {
    const before = raw.slice(last, m.index)
    out.push(styled(before))
    const [, label, href] = m
    const doc = href.match(/^doc:(\d+)(?:#(\d+))?$/)
    if (doc && ctx?.base) {
      const id = Number(doc[1]), page = Number(doc[2] || 1)
      const q = before.match(QUOTE_BEFORE)?.[1]
      const check = q && ctx.store ? checkQuote(ctx.store, id, page, q) : null
      const url = `${ctx.base}/library/${id}?page=${page}${q ? `&q=${encodeURIComponent(q.slice(0, 600))}` : ''}`
      out.push(html`<a class="cite" href="${url}">${label}</a>`)
      if (check === 'missing') out.push(html` <span class="qcheck">not found in this document</span>`)
      else if (check?.elsewhere) out.push(html` <a class="qcheck" href="${ctx.base}/library/${id}?page=${check.elsewhere}&q=${encodeURIComponent(q.slice(0, 600))}">on page ${check.elsewhere}, not ${page}</a>`)
    } else if (/^https?:\/\//i.test(href)) out.push(html`<a href="${href}" rel="noopener noreferrer" target="_blank">${label}</a>`)
    else out.push(styled(m[0]))
    last = m.index + m[0].length
  }
  out.push(styled(raw.slice(last)))
  return out
}

export function markdown(text, ctx = {}) {
  const lines = String(text || '').replace(/\r/g, '').split('\n')
  const blocks = []
  let i = 0
  const isTableSep = l => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(l)
  const cells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())
  while (i < lines.length) {
    const l = lines[i]
    if (!l.trim()) { i++; continue }
    let m
    if ((m = l.match(/^(#{1,4})\s+(.*)$/))) {
      const level = Math.min(4, m[1].length + 2)          // h3 to h4 inside an answer
      blocks.push(level === 3 ? html`<h3>${inline(m[2], ctx)}</h3>` : html`<h4>${inline(m[2], ctx)}</h4>`)
      i++
    } else if (l.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(l); i += 2
      const rows = []
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]))
      blocks.push(html`<div class="table-wrap"><table><thead><tr>${head.map(h => html`<th>${inline(h, ctx)}</th>`)}</tr></thead>
        <tbody>${rows.map(r => html`<tr>${head.map((_, k) => html`<td>${inline(r[k] || '', ctx)}</td>`)}</tr>`)}</tbody></table></div>`)
    } else if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d/.test(l)
      const items = []
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
        let item = lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, ''); i++
        while (i < lines.length && lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) item += ' ' + lines[i++].trim()
        items.push(item)
      }
      blocks.push(ordered ? html`<ol>${items.map(t => html`<li>${inline(t, ctx)}</li>`)}</ol>` : html`<ul>${items.map(t => html`<li>${inline(t, ctx)}</li>`)}</ul>`)
    } else if (/^\s*>/.test(l)) {
      const q = []
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''))
      blocks.push(html`<blockquote>${inline(q.join(' '), ctx)}</blockquote>`)
    } else {
      const p = []
      while (i < lines.length && lines[i].trim() && !/^(#{1,4})\s/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i]) && !/^\s*>/.test(lines[i])
        && !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))) p.push(lines[i++])
      blocks.push(html`<p>${p.map((t, k) => k ? [html`<br>`, inline(t, ctx)] : inline(t, ctx))}</p>`)
    }
  }
  return blocks
}
