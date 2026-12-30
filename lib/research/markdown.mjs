// The agent's answers, from the Markdown it writes to HTML: paragraphs, headings, lists, tables, quotes, bold,
// italic, code, and links. Everything passes through the html tag, so nothing the model writes becomes markup.
// A link to a page of the library, doc:ID#PAGE, opens the reader at that page; when a quoted passage stands right
// before it, the reader highlights it, and code checks that the words are on that page: a quote that is not is
// marked on the page, with where it is if it is elsewhere in the document.
import { html } from '../html.mjs'
import { icon } from '../icons.mjs'

// Does a table need more room than a phone has? Then on a phone each row is a block, its values under their names
// (public/site.css, table.stack); nothing in the app is slid sideways there.
export const tooWide = (columns, rows) => columns.reduce((w, c, k) => w + 16 + 7.5 * Math.min(22, Math.max(String(c).length, ...rows.slice(0, 50).map(r => String(r[k] ?? '').length))), 0) > 320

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

// A finding (Luke, Dec 30, 2026: a paragraph "summarizing the papers themselves, rather than being about the work of
// getting papers"): with ctx.findings, a paragraph, list or quotation of an answer that cites a document of the library
// (doc:ID) gets the findings mark at its left. Code decides it from the citation; the model is not asked to label its text.
const CITES = /\]\(doc:\d+(#\d+)?\)/
const finding = (ctx, raw) => ctx.findings && ctx.base && CITES.test(raw)
const findingMark = () => icon('k-finding', { cls: 'kind kind-k-finding', size: 16 })

export function markdown(text, ctx = {}) {
  const lines = String(text || '').replace(/\r/g, '').split('\n')
  const blocks = []
  let i = 0
  const isTableSep = l => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(l)
  const cells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())
  // the plan's steps (ctx.steps): every heading, paragraph and list item is a block, counted in order; with collect set
  // the blocks are listed (for matching the agent's names), otherwise the block's state from marks is drawn on it
  const mark = (rank, text) => {
    const st = ctx.steps
    if (!st) return null
    const n = st.n++
    if (st.collect) { st.blocks.push({ rank, text }); return null }
    return st.marks.get(n) || null
  }
  const stepClass = st => st ? html` class="${['step', st === 'done' ? 'done' : '', st === 'here' ? 'step-here' : ''].filter(Boolean).join(' ')}"` : ''
  const box = st => st ? html`<span class="box" aria-hidden="true"></span><span class="visually-hidden">${st === 'done' ? 'Done: ' : 'Not done: '}</span>${st === 'here' ? html`<span class="here">Now</span>` : ''}` : ''
  // in a plan (ctx.plan), "Find sources: search for ..." is a short name and what it means
  const named = t => {
    const m = ctx.plan && /^([^:*\[`]{3,60}):\s+(\S[^]*)$/.exec(t)
    return m ? html`<strong>${inline(m[1], ctx)}:</strong> <span class="step-about">${inline(m[2], ctx)}</span>` : inline(t, ctx)
  }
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
      const st = mark(m[1].length, m[2]), b = [box(st), body], c = stepClass(st)
      blocks.push(level === 2 ? html`<h2${c}>${b}</h2>` : level === 3 ? html`<h3${c}>${b}</h3>` : level === 4 ? html`<h4${c}>${b}</h4>` : html`<h5${c}>${b}</h5>`)
      i++
    } else if (l.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(l); i += 2
      const rows = []
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]))
      blocks.push(html`<div class="table-wrap"><table${tooWide(head, rows) ? html` class="stack"` : ''}><thead><tr>${head.map(h => html`<th>${inline(h, ctx)}</th>`)}</tr></thead>
        <tbody>${rows.map(r => html`<tr>${head.map((_, k) => html`<td data-label="${head[k].replace(/[*_`]/g, '')}">${inline(r[k] || '', ctx)}</td>`)}</tr>`)}</tbody></table></div>`)
    } else if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d/.test(l)
      const items = []                                       // { text, sub }: one level of nesting, by indent
      const indent0 = l.match(/^\s*/)[0].length, from = i
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
        const nested = lines[i].match(/^\s*/)[0].length >= indent0 + 2 && items.length
        const num = lines[i].match(/^\s*(\d+[.)])\s/)?.[1]
        let item = lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, ''); i++
        while (i < lines.length && lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) item += ' ' + lines[i++].trim()
        if (nested) items[items.length - 1].sub.push(item); else items.push({ text: item, num, sub: [] })
      }
      const subLi = x => { const st = mark(7, x); return html`<li${stepClass(st)}>${box(st)}${inline(x, ctx)}</li>` }
      const li = t => {
        const st = mark(6, t.num ? `${t.num} ${t.text}` : t.text)
        return html`<li${stepClass(st)}>${box(st)}${named(t.text)}${t.sub.length ? html`<ul>${t.sub.map(subLi)}</ul>` : ''}</li>`
      }
      const listed = ordered ? html`<ol>${items.map(li)}</ol>` : html`<ul>${items.map(li)}</ul>`
      blocks.push(finding(ctx, lines.slice(from, i).join('\n')) ? html`<div class="finding">${findingMark()}${listed}</div>` : listed)
    } else if (/^\s*>/.test(l)) {
      const q = []
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''))
      blocks.push(finding(ctx, q.join(' ')) ? html`<blockquote class="finding">${findingMark()}${inline(q.join(' '), ctx)}</blockquote>` : html`<blockquote>${inline(q.join(' '), ctx)}</blockquote>`)
    } else {
      const p = []
      while (i < lines.length && lines[i].trim() && !/^(#{1,4})\s/.test(lines[i]) && !(ctx.embed && /^\s*\{\{\s*(table|chart)\s+\d+\s*\}\}\s*$/.test(lines[i])) && !/^\s*```/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i]) && !/^\s*>/.test(lines[i])
        && !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))) p.push(lines[i++])
      const st = mark(5, p.join(' '))
      const f = finding(ctx, p.join(' '))
      blocks.push(html`<p${f ? html` class="finding"` : stepClass(st)}>${f ? findingMark() : ''}${box(st)}${p.map((t, k) => k ? [html`<br>`, inline(t, ctx)] : inline(t, ctx))}</p>`)
    }
  }
  return blocks
}

// ---- the plan's steps. The agent names the lines of the plan that are steps by their opening words, with a state each
// (set_plan_progress); nothing is guessed from the Markdown. A line is matched as the person reads it: Markdown marks
// dropped, case and spacing ignored, with or without its leading number ("1. Collect" or "Collect").
const plain = s => String(s || '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#]+/g, '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
  .replace(/\s+/g, ' ').trim().toLowerCase()
const unnumbered = s => s.replace(/^(step\s+)?\d+[.):]\s*/, '')
const startsWithWords = (text, start) => text.startsWith(start) && (text.length === start.length || !/[a-z0-9]/.test(text[start.length]) || !/[a-z0-9]/.test(start[start.length - 1]))
export const STEP_STATES = ['done', 'here', 'todo']

// every heading, paragraph and list item of the plan, in order: { rank, text }; rank: headings 1-4, paragraph 5,
// list item 6, nested list item 7 (a lower rank holds the higher ones that follow it)
export function planBlocks(text) {
  const steps = { collect: true, n: 0, blocks: [] }
  markdown(text, { steps })
  return steps.blocks
}

// the agent's list [{ starts, state }] -> [{ block, starts, state }], or an Error naming every problem.
// At most two lines may be "here": a line and one line inside it (after it, before the next line of its rank or lower).
export function resolveSteps(planText, list) {
  const blocks = planBlocks(planText).map(b => ({ ...b, full: plain(b.text) })).map(b => ({ ...b, bare: unnumbered(b.full) }))
  const problems = [], out = []
  for (const s of list) {
    const want = plain(s?.starts)
    if (!STEP_STATES.includes(s?.state)) { problems.push(`"${s?.starts}": state must be done, here or todo`); continue }
    if (want.length < 2) { problems.push(`"${s?.starts}": give the opening words of the line`); continue }
    const find = test => blocks.map((b, k) => test(b) ? k : -1).filter(k => k >= 0)
    // as written (with the line's number or without it); else with the agent's own number dropped
    let hits = find(b => startsWithWords(b.full, want) || startsWithWords(b.bare, want))
    if (!hits.length && unnumbered(want) !== want && unnumbered(want).length >= 2) hits = find(b => startsWithWords(b.bare, unnumbered(want)))
    if (!hits.length) problems.push(`"${s.starts}" is not the start of any line of the plan; copy its opening words exactly`)
    else if (hits.length > 1) problems.push(`"${s.starts}" starts ${hits.length} lines of the plan (${hits.slice(0, 4).map(k => `"${blocks[k].text.slice(0, 50)}"`).join(', ')}); give more of the opening words`)
    else if (out.some(o => o.block === hits[0])) problems.push(`"${s.starts}" names a line given twice`)
    else out.push({ block: hits[0], starts: String(s.starts).slice(0, 200), state: s.state })
  }
  const here = out.filter(o => o.state === 'here').sort((a, b) => a.block - b.block)
  if (here.length > 2) problems.push('at most two lines can be here: a section and one line inside it')
  if (here.length === 2) {
    const [a, b] = here, ra = blocks[a.block].rank
    const inside = blocks[b.block].rank > ra && blocks.slice(a.block + 1, b.block).every(x => x.rank > ra)
    if (!inside) problems.push(`"${a.starts}" and "${b.starts}" are both here, but the second is not inside the first; only a section and one line inside it can both be here`)
  }
  if (problems.length) throw new Error(problems.join('; '))
  return out.sort((a, b) => a.block - b.block)
}
