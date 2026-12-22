// An edition as an email: the template language, the checks a template must pass, the default template, and the
// plain-text part. No dependency.
//
// The template language (small, ours). A template is what goes inside <body>; the server wraps it in the document.
//   {{name}}                      a value, HTML-escaped always (there is no unescaped form)
//   {{#each name}} ... {{/each}}  once per entry of a list; inside, the entry's fields, and the outer ones
//   {{#if name}} ... {{else}} ... {{/if}}   a value that is not empty (text, a list with entries, true)
// The values an edition gives (TEMPLATE_FIELDS lists them for the designer):
//   newsletter, subject, date, number, has_opening, opening [{ text }], has_closing, closing [{ text }],
//   sections [{ title, color, number, turn, is_first, is_last, items [{ number, is_lead (the edition's first story), headline, link, source, date, authors, kind,
//     summary [{ text }], lines [{ label, text }], has_lines, coverage [{ title, source, date, link }], has_coverage }] }]
// Every link comes from the story's own row, never from the model, and is http(s) or empty.
import { html as h } from '../html.mjs'

export const TEMPLATE_FIELDS = `Top level: newsletter (the name), newsletter_start and newsletter_end (the name cut before its last word, to set that word apart; start is empty for a one-word name), long_name (true when a word of the name has more than 10 letters: set the name smaller then, so it fits a phone), many_sections (true when the edition has more than one section), subject, date (e.g. "December 16, 2026"), number (the edition's number), has_opening, opening (a list of paragraphs, each {{text}}), has_closing, closing (paragraphs, each {{text}}), sections (a list).
Each section: title, color (its colour, a #rrggbb value from the palette you give, for style attributes), number (1, 2, ...), turn (1 to 4, then 1 again), is_first, is_last, items (a list).
Each item: number (running through the whole edition), is_lead (true only for the edition's first story, so {{#if is_lead}} ... {{else}} ... {{/if}} can set the lead apart), is_feature (true only for the second story), is_alone (true for the last story of a section with an odd number of them: in two columns it has no neighbour and can take the full width), is_alone_small (the same, not counting the lead and the feature), tint (a colour from the palette for each story after the lead, in turn; empty for the lead), turn (1 to 4 for the stories after the lead, then 1 again; empty for the lead: it picks a story's picture where the template has a set of four), is_even (true for every second story after the lead), headline, link (the original's address), source (the journal or outlet), date (e.g. "Dec 3, 2026"), authors (e.g. "R. Wick, O. Lund and others"; may be empty), kind ("Study", "News" or "Web page"), summary (paragraphs, each {{text}}), has_lines, lines (a list of {{label}} and {{text}}, e.g. an evidence line), has_coverage, coverage (other stories on the same work, each {{title}}, {{source}}, {{date}}, {{link}}).
The server itself puts a small thumbs up and thumbs down under each story, after its text; draw none of your own.`

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ESC[c])
export class TemplateError extends Error {}

// ---- parsing: the template into a tree; a mistake is a TemplateError saying where
function parse(src) {
  const root = { kind: 'root', body: [] }, stack = [root]
  const re = /\{\{\s*([#/]?)(\w+)(?:\s+(\w+))?\s*\}\}/g
  let at = 0, m
  const top = () => stack[stack.length - 1]
  const into = () => { const t = top(); return t.inElse ? t.else : t.body }
  while ((m = re.exec(src))) {
    if (m.index > at) into().push({ kind: 'text', text: src.slice(at, m.index) })
    at = re.lastIndex
    const [, mark, word, name] = m
    if (mark === '#') {
      if (!['each', 'if'].includes(word) || !name) throw new TemplateError(`"${m[0]}" is not a tag: use {{#each name}} or {{#if name}}`)
      const node = { kind: word, name, body: [], else: [] }
      into().push(node); stack.push(node)
    } else if (mark === '/') {
      const t = top()
      if (t.kind !== word) throw new TemplateError(`"${m[0]}" closes nothing that is open${t.kind !== 'root' ? ` (the open one is {{#${t.kind} ${t.name}}})` : ''}`)
      stack.pop()
    } else if (word === 'else' && !name) {
      const t = top()
      if (t.kind !== 'if' || t.inElse) throw new TemplateError('{{else}} stands only inside {{#if}}')
      t.inElse = true
    } else {
      if (name) throw new TemplateError(`"${m[0]}" is not a tag: a value is {{name}}`)
      into().push({ kind: 'value', name: word })
    }
  }
  if (at < src.length) into().push({ kind: 'text', text: src.slice(at) })
  if (stack.length > 1) throw new TemplateError(`{{#${top().kind} ${top().name}}} is never closed`)
  if (/\{\{|\}\}/.test(src.replace(re, ''))) throw new TemplateError('there is a {{ or }} that is not a tag')
  return root
}
function lookup(scopes, name) {
  for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i] && Object.hasOwn(scopes[i], name)) return scopes[i][name]
  throw new TemplateError(`{{${name}}} is not one of the values an edition gives`)
}
const truthy = v => Array.isArray(v) ? v.length > 0 : !!v
function draw(node, scopes, out) {
  for (const n of node.body) {
    if (n.kind === 'text') out.push(n.text)
    else if (n.kind === 'value') {
      const v = lookup(scopes, n.name)
      if (Array.isArray(v) || (v && typeof v === 'object')) throw new TemplateError(`{{${n.name}}} is a list: go through it with {{#each ${n.name}}}`)
      out.push(esc(v))
    } else if (n.kind === 'each') {
      const v = lookup(scopes, n.name)
      if (!Array.isArray(v)) throw new TemplateError(`{{#each ${n.name}}}: ${n.name} is not a list`)
      for (const x of v) draw(n, [...scopes, x], out)
    } else if (n.kind === 'if') {
      const v = lookup(scopes, n.name)
      draw(truthy(v) ? n : { body: n.else }, scopes, out)
    }
  }
}

// Under every story goes a mark where the reader's thumbs up and down are put (votes.mjs), in whatever design: after
// the summary, and after the lines and the coverage where they follow it, with the summary's own text colour.
function markVotes(node) {
  const about = (n, name) => (n.kind === 'each' || n.kind === 'if') && [name, `has_${name}`].includes(n.name)
  for (const list of [node.body, node.else].filter(Boolean)) {
    for (const n of list) markVotes(n)
    const at = list.findIndex(n => n.kind === 'each' && n.name === 'summary')
    if (at < 0) continue
    const end = list.findLastIndex((n, i) => i >= at && (i === at || about(n, 'lines') || about(n, 'coverage')))
    const colour = colourOf((JSON.stringify(list[at].body).match(/[;\s"']color\s*:\s*(#[0-9a-fA-F]{3,6})/) || [])[1])
    list.splice(end + 1, 0, { kind: 'text', text: '<!--vote:' }, { kind: 'value', name: 'vote_id' }, { kind: 'text', text: `:${colour || ''}-->` })
  }
  return node
}

// ---- what a template may hold: an email client drops the rest, or it is not safe to show
const BANNED = [
  [/<\s*script/i, 'no scripts'], [/<\s*style/i, 'no <style> blocks: styles go inline, in style attributes'], [/<\s*link\b/i, 'no linked stylesheets or fonts'],
  [/<\s*(form|input|button|select|textarea|option)\b/i, 'no forms or form fields'], [/<\s*(iframe|frame|object|embed|video|audio|svg|math|canvas)\b/i, 'no frames, embeds, video, audio or drawings'],
  [/<\s*(html|head|body|meta|base|title)\b/i, 'only what goes inside <body>: no <html>, <head>, <body>, <meta> or <title>'],
  [/\son[a-z]+\s*=/i, 'no event attributes (onclick and the like)'], [/javascript\s*:|vbscript\s*:|data\s*:\s*text/i, 'no script addresses'],
  [/@import|@font-face|@media/i, 'no @import, @font-face or @media: inline styles only, and fonts the reader already has'],
  [/[;"'\s](display\s*:\s*(inline-)?(flex|grid)|(flex|grid)(-[a-z]+)*\s*:|(row-|column-)?gap\s*:|align-items\s*:|justify-content\s*:)/i, 'no flex, grid or gap: Gmail drops most of it and the columns run into each other. Columns are table cells with padding between them, or blocks with display:inline-block and a width'],
  [/margin(-[a-z]+)?\s*:([^;"']*\s)?-[.\d]/i, 'no negative margins: Gmail drops the whole margin'],
  [/url\s*\(/i, 'no url() in styles; a picture is an <img> with an address the person gave'], [/expression\s*\(/i, 'no CSS expressions'],
]
export const TEMPLATE_MAX = 60_000
// what is wrong with a template, in plain words, or null. images: the picture addresses the person gave.
export function templateProblem(template, images = []) {
  if (typeof template !== 'string' || !template.trim()) return 'the template is empty'
  if (template.length > TEMPLATE_MAX) return `the template is longer than ${TEMPLATE_MAX.toLocaleString('en-US')} characters`
  for (const [re, why] of BANNED) if (re.test(template)) return why
  for (const m of template.matchAll(/<\s*img\b[^>]*>/gi)) {
    const src = (m[0].match(/\ssrc\s*=\s*["']([^"']*)["']/i) || [])[1]
    if (!src || !images.includes(src)) return `a picture's address (${String(src || 'none').slice(0, 80)}) is not one the person gave; ${images.length ? `use only ${images.join(', ')}` : 'they gave none, so use no pictures'}`
  }
  if (/\ssrc\s*=/i.test(template.replace(/<\s*img\b[^>]*>/gi, ''))) return 'only an <img> may load something'
  try { parse(template) } catch (e) { if (e instanceof TemplateError) return e.message; throw e }
  return null
}

// ---- the values of an edition, from its content (what write_edition kept, with the server's own source lines)
const LONG = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })
const SHORT = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' })
export const longDay = d => d ? LONG.format(new Date(`${d}T00:00:00Z`)) : ''
export const shortDay = d => d ? SHORT.format(new Date(`${d}T00:00:00Z`)) : ''
const paras = t => String(t || '').split(/\n{2,}/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean).map(text => ({ text }))
export const DEFAULT_PALETTE = ['#1d4ed8', '#b4232c', '#0f766e', '#a1510e', '#374151']
export function valuesOf({ newsletter, n, date, subject, content }, palette = DEFAULT_PALETTE) {
  let k = 0
  const name = String(newsletter ?? ''), cut = name.trim().lastIndexOf(' ')
  return {
    newsletter, subject, date: longDay(date), number: String(n),
    newsletter_start: cut > 0 ? name.trim().slice(0, cut) : '', newsletter_end: cut > 0 ? name.trim().slice(cut + 1) : name.trim(),
    long_name: name.split(/\s+/).some(w => w.length > 10),
    many_sections: content.sections.length > 1,
    opening: paras(content.opening), has_opening: !!paras(content.opening).length,
    closing: paras(content.closing), has_closing: !!paras(content.closing).length,
    sections: content.sections.map((s, i) => ({ title: s.title, color: palette[i % palette.length], number: String(i + 1), turn: String(i % 4 + 1), is_first: i === 0, is_last: i === content.sections.length - 1,
      items: s.items.map((it, i) => ({ vote_id: String(it.story || 0), number: String(++k), is_lead: k === 1, is_feature: k === 2, tint: k === 1 ? '' : palette[(k - 2) % palette.length], turn: k === 1 ? '' : String((k - 2) % 4 + 1), is_even: k > 1 && k % 2 === 0, is_alone: i === s.items.length - 1 && i % 2 === 0, is_alone_small: i === s.items.length - 1 && k > 2 && Math.min(i, k - 3) % 2 === 0, headline: it.headline, link: it.link || '', source: it.source || '', date: shortDay(it.date), authors: it.authors || '',
        kind: it.kind, summary: paras(it.summary), lines: it.lines || [], has_lines: !!it.lines?.length,
        coverage: (it.coverage || []).map(c => ({ title: c.title, source: c.source || '', date: shortDay(c.date), link: c.link || '' })), has_coverage: !!it.coverage?.length })) })),
  }
}

// no picture may be wider than the column it sits in: a 600-wide masthead in a padded column made the email wider than
// the screen. Each <img> that does not already scale to its column gets max-width:100%;height:auto (it still never
// grows past its own width attribute). One the template sets to max-width:none stays: it stands in a box that cuts it off
// (the Line template's map, whose line must meet the one below it on a phone too).
export const fitPictures = html => html.replace(/<\s*img\b[^>]*>/gi, tag => {
  const m = tag.match(/\sstyle\s*=\s*(["'])([^"']*)\1/i)
  const style = m ? m[2] : ''
  if (/(^|;)\s*((max-)?width\s*:\s*100%|max-width\s*:\s*none)/i.test(style)) return tag
  const add = 'max-width:100%;height:auto;'
  if (m) return tag.replace(m[0], ` style=${m[1]}${style.replace(/;?\s*$/, style.trim() ? ';' : '')}${add}${m[1]}`)
  return tag.replace(/\s*\/?>$/, s => ` style="${add}"${s.trim()}`)
})

// the email as sent: the template drawn on the values, inside a plain document. Throws TemplateError.
export function render(template, values) {
  const out = []
  draw(markVotes(parse(template)), [values], out)
  const body = fitPictures(out.join(''))
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="x-apple-disable-message-reformatting">
<title>${esc(values.subject)}</title></head>
<body style="margin:0;padding:0;">${body}</body></html>`
}
// a template must show what the edition holds: its subject or name, every headline and every link
export function renderChecked(template, values) {
  const out = render(template, values)
  const items = values.sections.flatMap(s => s.items)
  const missing = items.find(it => !out.includes(esc(it.headline)))
  if (missing) throw new TemplateError(`the headline "${missing.headline.slice(0, 60)}" does not appear: go through sections and their items`)
  const noLink = items.find(it => it.link && !out.includes(`href="${esc(it.link)}"`))
  if (noLink) throw new TemplateError(`the link of "${noLink.headline.slice(0, 60)}" does not appear: put {{link}} in an href`)
  if (!out.includes(esc(values.newsletter)) && !out.includes(esc(values.subject))) throw new TemplateError('neither the newsletter\'s name nor the subject appears')
  return out
}

// ---- contrast: in a drawn email, every element that sets its own text colour is checked against the background it
// stands on (its own, or the nearest one set around it: background-color, background, or bgcolor). 4.5 to 1 for text,
// 3 to 1 for large text (24 px, or 18.5 px bold). Text that only inherits its colour is not checked.
const NAMED = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', gray: '#808080', grey: '#808080', navy: '#000080', silver: '#c0c0c0', maroon: '#800000', teal: '#008080', purple: '#800080', lime: '#00ff00', aqua: '#00ffff', fuchsia: '#ff00ff', olive: '#808000' }
function colourOf(v) {
  v = String(v || '').trim().toLowerCase().replace(/\s*!important$/, '')
  let m
  if ((m = /^#([0-9a-f]{3})$/.exec(v))) return '#' + m[1].split('').map(c => c + c).join('')
  if (/^#[0-9a-f]{6}$/.test(v)) return v
  if ((m = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(v))) return '#' + m.slice(1, 4).map(n => Math.min(255, +n).toString(16).padStart(2, '0')).join('')
  return NAMED[v] || null
}
const lum = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] }
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const VOID = new Set(['img', 'br', 'hr', 'meta', 'input', 'col', 'wbr', 'link', 'area', 'base', 'source'])
export function contrastProblem(html) {
  const stack = [{ tag: '#', bg: '#ffffff' }]
  const body = html.slice(Math.max(0, html.search(/<body\b/i)))
  for (const m of body.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    const [, close, raw, attrs] = m
    const tag = raw.toLowerCase()
    if (close) { const i = stack.findLastIndex(s => s.tag === tag); if (i > 0) stack.length = i; continue }
    const style = (attrs.match(/\sstyle\s*=\s*"([^"]*)"/i) || attrs.match(/\sstyle\s*=\s*'([^']*)'/i) || [])[1] || ''
    const decl = k => (style.match(new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*([^;]+)`, 'i')) || [])[1] || ''
    const own = colourOf(decl('background-color')) || colourOf(decl('background').trim().split(/\s+/)[0]) || colourOf((attrs.match(/\sbgcolor\s*=\s*["']?([#\w]+)/i) || [])[1])
    const bg = own || stack.at(-1).bg
    const fg = colourOf(decl('color'))
    if (fg) {
      const size = parseFloat(decl('font-size')) || 16, bold = /bold|[6-9]00/.test(decl('font-weight')) || /^(b|strong|h[1-3])$/.test(tag)
      const need = size >= 24 || (bold && size >= 18.5) ? 3 : 4.5
      const r = contrast(fg, bg)
      if (r < need) return `the text colour ${fg} on ${bg} has a contrast of ${r.toFixed(1)} to 1; it needs at least ${need} to 1`
    }
    if (!VOID.has(tag) && !/\/\s*$/.test(attrs)) stack.push({ tag, bg })
  }
  return null
}

// ---- the plain-text part, from the edition's content (not from the HTML)
export function plainText(values) {
  const L = []
  L.push(values.newsletter, `${values.subject}`, `Edition ${values.number}, ${values.date}`, '')
  for (const p of values.opening) L.push(p.text, '')
  for (const s of values.sections) {
    L.push(s.title.toUpperCase(), '')
    for (const it of s.items) {
      L.push(`${it.number}. ${it.headline}`)
      L.push([it.source, it.date].filter(Boolean).join(', ') + (it.authors ? ` (${it.authors})` : ''))
      for (const p of it.summary) L.push(p.text)
      for (const l of it.lines) L.push(`${l.label}: ${l.text}`)
      if (it.link) L.push(it.link)
      for (const c of it.coverage) L.push(`Also: ${c.title}${c.source ? `, ${c.source}` : ''}${c.link ? ` ${c.link}` : ''}`)
      L.push('')
    }
  }
  for (const p of values.closing) L.push(p.text, '')
  return L.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

// for the page on the site: links open outside the frame
export const forFrame = doc => doc.replace(/<a\s/gi, '<a target="_blank" rel="noopener noreferrer" ')

// ---- the default template: a plain, careful newsletter of stories, readable before any design talk. Tables for the
// layout, inline styles, the reader's own fonts, 600 wide at most and the full width of a phone below that; the source
// and date sit right above each headline, the headline is the link to the original.
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif"
export const DEFAULT_TEMPLATE = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#eef0f3;">
<tr><td align="center" style="padding:24px 10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;">
<tr><td style="padding:28px 24px 20px 24px;font-family:${FONT};border-bottom:1px solid #d9dde3;">
<p style="margin:0;font-size:26px;line-height:32px;font-weight:700;color:#111827;">{{newsletter}}</p>
<p style="margin:6px 0 0 0;font-size:15px;line-height:22px;color:#4b5563;">Edition {{number}} &middot; {{date}}</p>
</td></tr>
{{#if has_opening}}<tr><td style="padding:20px 24px 4px 24px;font-family:${FONT};">{{#each opening}}<p style="margin:0 0 14px 0;font-size:16px;line-height:25px;color:#1f2937;">{{text}}</p>{{/each}}</td></tr>{{/if}}
{{#each sections}}<tr><td style="padding:24px 24px 0 24px;font-family:${FONT};">
<p style="margin:0 0 4px 0;font-size:20px;line-height:26px;font-weight:700;color:{{color}};">{{title}}</p>
{{#each items}}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:16px 0 18px 0;border-bottom:1px solid #eceef1;font-family:${FONT};">
<p style="margin:0 0 4px 0;font-size:14px;line-height:20px;color:#4b5563;">{{source}}{{#if date}} &middot; {{date}}{{/if}}</p>
<p style="margin:0 0 8px 0;font-size:19px;line-height:25px;font-weight:700;"><a href="{{link}}" style="color:#111827;text-decoration:underline;">{{headline}}</a></p>
{{#if authors}}<p style="margin:0 0 8px 0;font-size:14px;line-height:20px;color:#4b5563;">{{authors}}</p>{{/if}}
{{#each summary}}<p style="margin:0 0 10px 0;font-size:16px;line-height:25px;color:#1f2937;">{{text}}</p>{{/each}}
{{#if has_lines}}{{#each lines}}<p style="margin:0 0 6px 0;font-size:15px;line-height:22px;color:#374151;"><strong style="color:#111827;">{{label}}:</strong> {{text}}</p>{{/each}}{{/if}}
{{#if has_coverage}}{{#each coverage}}<p style="margin:0 0 4px 0;font-size:15px;line-height:22px;color:#374151;">Also: <a href="{{link}}" style="color:#1d4ed8;text-decoration:underline;">{{title}}</a>{{#if source}}, {{source}}{{/if}}</p>{{/each}}{{/if}}
</td></tr></table>{{/each}}
</td></tr>{{/each}}
{{#if has_closing}}<tr><td style="padding:20px 24px 4px 24px;font-family:${FONT};">{{#each closing}}<p style="margin:0 0 14px 0;font-size:16px;line-height:25px;color:#1f2937;">{{text}}</p>{{/each}}</td></tr>{{/if}}
<tr><td style="padding:20px 24px 28px 24px;font-family:${FONT};font-size:13px;line-height:19px;color:#6b7280;">{{newsletter}} &middot; {{date}}</td></tr>
</table>
</td></tr>
</table>`
if (templateProblem(DEFAULT_TEMPLATE)) throw new Error(`the default template does not pass its own checks: ${templateProblem(DEFAULT_TEMPLATE)}`)
export { h }
