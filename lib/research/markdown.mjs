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
      out.push(ctx.pane ? html`<a class="cite" href="${url}" data-pane="${ctx.pane(`doc:${id}:${page}`, q)}">${label}</a>` : html`<a class="cite" href="${url}">${label}</a>`)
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
    if (/^\s*```/.test(l)) {                               // a fenced block, shown as it is
      const code = []; i++
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++])
      i++
      blocks.push(html`<pre><code>${code.join('\n')}</code></pre>`)
    } else if ((m = l.match(/^\s*\{\{\s*(table|chart)\s+(\d+)\s*\}\}\s*$/)) && ctx.embed) {
      blocks.push(ctx.embed(m[1], Number(m[2])))                // an output placed in a document: drawn by the server
      i++
    } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) {
      i++                                                     // a rule between sections: the headings already divide
    } else if ((m = l.match(/^(#{1,4})\s+(.*)$/))) {
      // h3 to h4 inside an answer; in a document (ctx.doc) h2 to h5
      // in an output (ctx.output) # and ## are h2 under the output's title, ### h3
      const level = ctx.output ? Math.min(5, Math.max(2, m[1].length)) : ctx.doc ? Math.min(5, m[1].length + 1) : Math.min(4, m[1].length + 2)
      const body = inline(m[2], ctx)
      if (ctx.sections && level === 2) { const id = `section-${ctx.sections.length + 1}`; ctx.sections.push({ id, text: m[2].replace(/[*_`]/g, '') }); blocks.push(html`<h2 id="${id}">${body}</h2>`); i++; continue }
      blocks.push(level === 2 ? html`<h2>${body}</h2>` : level === 3 ? html`<h3>${body}</h3>` : level === 4 ? html`<h4>${body}</h4>` : html`<h5>${body}</h5>`)
      i++
    } else if (l.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(l); i += 2
      const rows = []
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]))
      blocks.push(html`<div class="table-wrap"><table><thead><tr>${head.map(h => html`<th>${inline(h, ctx)}</th>`)}</tr></thead>
        <tbody>${rows.map(r => html`<tr>${head.map((_, k) => html`<td>${inline(r[k] || '', ctx)}</td>`)}</tr>`)}</tbody></table></div>`)
    } else if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d/.test(l)
      const items = []                                       // { text, sub }: one level of nesting, by indent
      const indent0 = l.match(/^\s*/)[0].length
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
        const nested = lines[i].match(/^\s*/)[0].length >= indent0 + 2 && items.length
        let item = lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, ''); i++
        while (i < lines.length && lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) item += ' ' + lines[i++].trim()
        if (nested) items[items.length - 1].sub.push(item); else items.push({ text: item, sub: [] })
      }
      // in the plan (ctx.steps = { at, done, items }): every top-level item is a step, counted across the plan's lists;
      // each step shows whether it is done, and the step the work is at is marked
      const sub = t => t.sub.length ? html`<ul>${t.sub.map(x => html`<li>${inline(x, ctx)}</li>`)}</ul>` : ''
      const li = t => {
        if (!ctx.steps) return html`<li>${inline(t.text, ctx)}${sub(t)}</li>`
        const n = ctx.steps.items.push(t.text), done = ctx.steps.done?.has(n), here = n === ctx.steps.at
        return html`<li class="step${done ? ' done' : ''}${here ? ' step-here' : ''}"><span class="box" aria-hidden="true"></span><span class="visually-hidden">${done ? 'Done: ' : 'Not done: '}</span>${here ? html`<span class="here">We are here</span>` : ''}${inline(t.text, ctx)}${sub(t)}</li>`
      }
      blocks.push(ordered ? html`<ol>${items.map(li)}</ol>` : html`<ul>${items.map(li)}</ul>`)
    } else if (/^\s*>/.test(l)) {
      const q = []
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''))
      blocks.push(html`<blockquote>${inline(q.join(' '), ctx)}</blockquote>`)
    } else {
      const p = []
      while (i < lines.length && lines[i].trim() && !/^(#{1,4})\s/.test(lines[i]) && !(ctx.embed && /^\s*\{\{\s*(table|chart)\s+\d+\s*\}\}\s*$/.test(lines[i])) && !/^\s*```/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i]) && !/^\s*>/.test(lines[i])
        && !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))) p.push(lines[i++])
      blocks.push(html`<p>${p.map((t, k) => k ? [html`<br>`, inline(t, ctx)] : inline(t, ctx))}</p>`)
    }
  }
  return blocks
}

// the plan's steps: the top-level items of its lists, in order
export function planSteps(text) {
  const steps = { at: 0, done: null, items: [] }
  markdown(text, { steps })
  return steps.items
}
