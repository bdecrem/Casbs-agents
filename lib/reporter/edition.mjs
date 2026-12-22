// Writing an edition and changing the design: the server's side of write_edition and change_design. Every story is
// checked here (it exists, it was not used, it has kept text, an approved search found it or it was kept by its
// address), and its source, date, authors and link come from its own row, never from the model. The designer is a
// separate Claude call through the Designer's door (lib/designer/: askDesigner, always on DESIGN_MODEL, metered as the
// step "design"), with its own system prompt (DESIGNER, which carries the door's DESIGN_GUIDE); its template is tried on
// the newest edition, or the door's sample edition, before it is kept. The agent tool change_design is the door's.
// The rules of email and of a newsletter's look are written once here (EMAIL_RULES, CHARACTER, LOGO_RULES).
import * as R from './store.mjs'
import { hasMarks, withVotes } from './votes.mjs'
import { DEFAULT_TEMPLATE, DEFAULT_PALETTE, TEMPLATE_FIELDS, templateProblem, contrastProblem, valuesOf, renderChecked, plainText, TemplateError } from './email.mjs'
import { overLimit } from '../projects.mjs'
import { askDesigner } from '../designer/ask.mjs'
import { DESIGN_GUIDE } from '../designer/guide.mjs'
import { SAMPLE_EDITION } from '../designer/sample.mjs'
import { picturesIn, headerIn } from './pictures.mjs'
import { prepareLogo, keepLogo, logoById, logoUrl, logoImg, logoProblem, pictureProblem, newToken, WIDTH, HEIGHT, SVG_MAX, KINDS } from './logo.mjs'


const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(`${s}T00:00:00Z`))
const str = (v, n) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n)
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
// "December 1 to 7", "November 28 to December 4", "December 1"
export function rangeWords(since, until) {
  if (!isDay(since) || !isDay(until)) return `${since} to ${until}`
  const [y1, m1, d1] = since.split('-').map(Number), [y2, m2, d2] = until.split('-').map(Number)
  const one = (d, m, y, withYear) => `${MONTH[m - 1]} ${d}${withYear ? `, ${y}` : ''}`
  if (since === until) return one(d1, m1, y1, false)
  if (y1 !== y2) return `${one(d1, m1, y1, true)} to ${one(d2, m2, y2, true)}`
  if (m1 !== m2) return `${one(d1, m1, y1, false)} to ${one(d2, m2, y2, false)}`
  return `${MONTH[m1 - 1]} ${d1} to ${d2}`
}

const KIND = { paper: 'Study', item: 'News', page: 'Web page' }
const linkOf = s => {
  const u = s.url || (s.doi ? `https://doi.org/${s.doi}` : s.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${s.pmid}/` : '')
  return /^https?:\/\/[^\s"<>]+$/i.test(u) ? u : ''
}
function authorLine(s) {
  const a = (Array.isArray(s.authors) ? s.authors : s.authors ? JSON.parse(s.authors) : []).filter(Boolean)
  if (!a.length) return ''
  if (a.length === 1) return a[0]
  if (a.length <= 3) return `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`
  return `${a.slice(0, 2).join(', ')} and others`
}
const searchKey = s => JSON.stringify([s.service, s.query ?? null, s.url ?? null])
// whether an approved search found the story (a page kept by its address counts as chosen by a person's conversation)
function fromApproved(store, s) {
  if (s.kind === 'page') return true
  const approved = new Set(R.approvedSearches(store).map(x => searchKey(R.forFideaux(x))))
  return store.db.prepare('SELECT DISTINCT r.search FROM story_finds f JOIN story_runs r ON r.job_id = f.job_id AND r.search_n = f.search_n WHERE f.story_id = ?')
    .all(s.id).some(r => approved.has(searchKey(JSON.parse(r.search))))
}
// whether the brief asks for repeats anywhere
const briefAllowsRepeats = store => R.brief(store).some(p => /\b(repeat|again|re-?(send|run|use|feature))/i.test(p.text))

// the email of an edition in a design (the one in force when none is given): { html, text, designId }. name: the
// newsletter's name to draw it under (a concept's own, before the brief has one)
export function draw(store, project, { n, date, subject, content }, d = R.design(store), name = null) {
  const values = valuesOf({ newsletter: name || R.nameOf(store) || project.name, n, date, subject, content }, d?.palette?.length ? d.palette : DEFAULT_PALETTE)
  return { html: renderChecked(d?.template || DEFAULT_TEMPLATE, values), text: plainText(values), designId: d?.id ?? null, values }
}

// an edition's email for one reader, with their thumbs in it (votes.mjs). One drawn before Dec 21 has no place for them:
// it is drawn again in the design it was drawn in, and stays as it was when that does not work.
export function forReader(store, project, e, userId, mailed = false) {
  let html = e.html
  if (!hasMarks(html)) {
    const row = e.design_id ? store.db.prepare('SELECT * FROM designs WHERE id = ?').get(e.design_id) : null
    try { if (row || !e.design_id) html = draw(store, project, e, row ? { ...row, palette: JSON.parse(row.palette) } : null).html } catch (err) { if (!(err instanceof TemplateError)) throw err }
  }
  return withVotes(store, project.public_id, e.n, html, userId, mailed)
}

// before the first edition, the five designs are drawn on a preview: the newest stories with kept text that were never
// used, at most five, each headed by its own title and summed up by the start of its kept text (concepts.mjs)
export function previewEdition(store) {
  const used = R.usedIds(store)
  const rows = store.db.prepare("SELECT * FROM stories WHERE summary IS NOT NULL AND summary != '' ORDER BY coalesce(date, substr(first_found_at, 1, 10)) DESC, id DESC LIMIT 50").all().filter(s => !used.has(s.id)).slice(0, 5)
  if (!rows.length) return null
  const cut = t => { const x = String(t).replace(/\s+/g, ' ').trim(); return x.length > 360 ? `${x.slice(0, 360).replace(/\s+\S*$/, '')}…` : x }
  const items = rows.map(s => ({ story: s.id, headline: s.title.slice(0, 300), summary: cut(s.summary), lines: [], coverage: [], kind: KIND[s.kind] || 'Story', title: s.title, source: s.source || '', date: s.date || null, authors: authorLine(s), link: linkOf(s) }))
  return { n: 1, preview: true, date: new Date().toISOString().slice(0, 10), subject: 'A preview with real stories', content: { opening: '', closing: '', sections: [{ title: 'Stories', items }] } }
}

// write_edition: a new edition for the day, or a new version of that day's draft. Returns what the agent is told.
export function writeEdition({ store, project, input, by }) {
  if (!isDay(input.date)) throw new Error('give the day it is for as YYYY-MM-DD')
  const subject = str(input.subject, 200).replace(/\s+/g, ' ')
  if (!subject) throw new Error('give a subject line')
  const account = str(input.account, 4000)
  if (!account) throw new Error('give the account: what was found, what was left out and why')
  const sections = Array.isArray(input.sections) ? input.sections : []
  if (!sections.length || sections.length > 12) throw new Error('give between one and twelve sections')
  const repeat = new Map((Array.isArray(input.repeat) ? input.repeat : []).map(r => [Number(r.story), str(r.why, 300)]))
  if (repeat.size && !briefAllowsRepeats(store)) throw new Error('the brief does not ask for repeats, so a story used before cannot be used again')
  const seen = new Set(), stories = []
  const take = (id, role) => {
    const s = store.story(id)
    if (!s) throw new Error(`there is no story ${id}`)
    if (seen.has(s.id)) throw new Error(`"${s.title.slice(0, 80)}" is in this edition twice`)
    const used = R.usedIn(store, s.id)
    if (used && !repeat.has(s.id)) throw new Error(`"${s.title.slice(0, 80)}" (story ${s.id}) was used before: ${used}`)
    if (used && !repeat.get(s.id)) throw new Error(`give the reason for repeating story ${s.id}`)
    seen.add(s.id); stories.push({ id: s.id, role })
    return s
  }
  let count = 0
  const content = { opening: str(input.opening, 3000), closing: str(input.closing, 3000), sections: sections.map((sec, i) => {
    const title = str(sec.title, 120)
    if (!title) throw new Error(`section ${i + 1} has no title`)
    const items = Array.isArray(sec.items) ? sec.items : []
    if (!items.length) throw new Error(`the section "${title}" has no stories`)
    return { title, items: items.map(it => {
      if (++count > 60) throw new Error('an edition holds at most 60 stories')
      const s = take(Number(it.story), 'item')
      if (!s.summary) throw new Error(`"${s.title.slice(0, 80)}" (story ${s.id}) has no kept text to write from`)
      if (!fromApproved(store, s)) throw new Error(`"${s.title.slice(0, 80)}" (story ${s.id}) was found only by a search that is not approved`)
      const headline = str(it.headline, 300).replace(/\s+/g, ' '), summary = str(it.summary, 4000)
      if (!headline || !summary) throw new Error(`give story ${s.id} a headline and a summary`)
      const lines = (Array.isArray(it.lines) ? it.lines : []).slice(0, 6).map(l => ({ label: str(l.label, 40), text: str(l.text, 600).replace(/\s+/g, ' ') })).filter(l => l.label && l.text)
      const coverage = [...new Set((Array.isArray(it.coverage) ? it.coverage : []).map(Number))].slice(0, 6).map(id => {
        const c = take(id, 'coverage')
        return { story: c.id, title: c.title, source: c.source || '', date: c.date || null, link: linkOf(c) }
      })
      return { story: s.id, headline, summary, lines, coverage, kind: KIND[s.kind] || 'Story', title: s.title, source: s.source || '', date: s.date || null, authors: authorLine(s), link: linkOf(s),
        ...(repeat.has(s.id) ? { repeat: repeat.get(s.id) } : {}) }
    }) }
  }) }
  const old = R.editionForDate(store, input.date)
  if (old?.status === 'final') throw new Error(`edition ${old.n} for ${input.date} is already final; it cannot be written again`)
  const n = old?.n ?? (store.db.prepare('SELECT coalesce(max(n), 0) + 1 AS n FROM editions').get().n)
  let drawn
  try { drawn = draw(store, project, { n, date: input.date, subject, content }) }
  catch (e) { if (e instanceof TemplateError) throw new Error(`the current design could not draw this edition: ${e.message}`); throw e }
  const saved = R.saveEdition(store, { n: old?.n ?? null, date: input.date, subject, content, account, designId: drawn.designId, html: drawn.html, text: drawn.text, by, stories })
  return { n: saved.n, version: saved.version, date: input.date, subject, stories: count, note: `It is on the Editions page as a draft${saved.version > 1 ? ' (written again)' : ''}. Do not repeat it in the conversation.` }
}

// ---- the designer
// The rules every template is held to, in the designer's words. The server checks what it can (templateProblem,
// renderChecked, contrastProblem, logoProblem); the rest is the designer's job.
export const EMAIL_RULES = `The template language. Values are written {{name}} and are always escaped. {{#each list}} ... {{/each}} repeats for each entry, and inside it the entry's own values can be used along with the outer ones. {{#if name}} ... {{else}} ... {{/if}} shows a part only when a value is not empty. There is nothing else: no other tags, no expressions, no raw HTML values.

The rules of email. The server checks them and refuses a template that breaks one:
- Write only what goes inside <body>, with no <html>, <head>, <body>, <meta> or <title>.
- Use tables for layout, with role="presentation". Put every style inline in a style attribute. No <style> blocks, linked stylesheets, @import, @font-face, @media, url(), web fonts, scripts, event attributes, forms, buttons, iframes, video, audio or SVG.
- Pictures only at the addresses you are given, each an <img> with width, height and alt text (empty for pure decoration). Words a reader needs are in the email's text, never only inside a picture.
- At most 600 pixels wide, and the full width of a phone below that: an outer table at width 100% holding one at width:100%;max-width:600px. Nothing may need sideways scrolling at 375 pixels: columns side by side are percentages, or narrow enough to fit together in 375 pixels. At 375 pixels a column of reading text (headlines, summaries) stays at least 260 pixels wide: a column beside it holds only a number, a short word or a small picture, never a second column of text such as the authors. Body text at least 15 pixels, with a line height of about 1.5.
- No flex, grid, gap, align-items or negative margins: Gmail drops them and columns run into each other. Columns that should stack on a phone are blocks with display:inline-block;vertical-align:top and a width (or width:100%;max-width:Npx), written with no space or line break between them, a block of 20 to 28 pixels between them as the gap, inside a block with font-size:0; the widths add up to the space there is. Every text in them sets its own font-size.
- Contrast: at least 4.5 to 1 for text, 3 to 1 for text of 24 pixels or more. The server measures every text colour you set against the background it stands on (its own, or the nearest one set around it) and refuses the template when one falls short. Wherever text stands on a field of colour, set its colour on the element that holds it.
- It must read with the colours stripped: which line is a headline, where a section starts, and the order of the stories come from words, size, weight and order, never from colour alone. Links are underlined.
- Show every item's headline as a link to {{link}}, with its source and date. Show the summary paragraphs and the labelled lines, and show coverage where there is some. Show the newsletter's name, the edition number and the date.
- It must look finished whatever an edition holds: one section of five stories as well as four sections of one; a headline of twenty words as well as one of four; an item with no authors, no lines and no coverage. A colour per section is welcome, but the design must not depend on there being several sections.

Fonts: only the families email programs really have, each as a stack ending in a generic family: Georgia; 'Trebuchet MS'; Verdana; Tahoma; 'Courier New'; 'Arial Black'; Impact; 'Palatino Linotype', Palatino; 'Lucida Sans Unicode'; 'Times New Roman'; Arial; Helvetica. Inside a style attribute, put a family name with spaces in single quotes.`

export const CHARACTER = `The look. The standard, in the words of the app's owner: "We need fun and sparkly but sophisticated", and "more artistic / sophisticated - like something an Apple designer would do after hours - not stiff like Apple but excellent taste like a wwdc award winning app". Delight with craft: rich, playful, full of small moments of pleasure, and obviously made by someone with taste. Neither loud (full fields of primary colour, black boxes, big numbers in plain circles: "amateur") nor merely quiet (a white page with one small accent: "way too boring").
- One idea, carried through from the masthead to the footer, and big enough to enjoy at a glance. A small drawing that carries it beside each story is at least 16 pixels.
- The masthead picture does the sparkling: an illustration made for this newsletter, with layered translucent shapes, gradients and light. Show it at the full width of the column (or close), with the name in it or beside it.
- Colour with richness: jewel and candy tones chosen as a set, two or three colours that sing together plus a neutral; tinted grounds behind parts (a pale tint of one colour behind the lead, a soft band behind the footer); coloured headlines or numerals where they help; rounded shapes. Not primaries from the tube; not grey restraint.
- Typography with presence: the name 36 to 60 pixels, headlines 20 to 30, a clear scale; body 16 to 17 pixels with a line height of 1.55 to 1.65, lines of reading text no longer than about 75 characters, generous space (32 to 48 pixels around the column on a wide screen, 20 to 24 on a phone). At most two font families; avoid Impact and 'Arial Black'.
- Body text dark on a light ground, always comfortable to read. In a dark design, the stories sit on a lighter panel or are light text on a truly dark, quiet ground; never reading text on a bright colour.
- Labels (a section's title, the kind of story, the source, "Evidence") in sentence case, set by size, weight, italics or colour; never in capitals with letter-spacing, never in small capitals.
- It reads with pictures off: the date and every story are in the email's own text. When the name is drawn in the masthead picture, its alt text is the name and the name is not set again beside it; a name shown twice, one above the other, looks like a mistake.

Never, whatever the brief seems to invite:
- full-bleed fields of pure primary blue, red or yellow; black boxes with neon type; white text on a saturated field; numbers in plain coloured circles or tiles;
- a cream, beige or ivory page, or an editorial serif with terracotta, clay, sage, ochre or mustard: the look every AI-made page has;
- navy with amber or gold as the "serious newsletter";
- purple or indigo as the main colour, purple gradients; gradients, shadows or glows in the email's own styles (they belong in the pictures);
- a coloured bar down the side of a story or a section, or along the top of a box, to mark it (no coloured border-left or border-top on a block); a full-width hairline between parts is fine;
- a grid of identical rounded cards, cards inside cards, badges; a small label above a heading ("Part 1", "This week" or "Study · Journal" over a title); text in capitals with letter-spacing, or small capitals;
- cartoon clip-art (faces, eyes, mascots); emoji; three fonts at once; words that describe the design.`

export const LOGO_RULES = `Drawing the pictures. A design has up to three pictures, each drawn as one SVG, checked and turned into a picture by the server and served at the address you are given:
- LOGO (required): a small, exact mark that could be an app icon, rich enough to enjoy: layered shapes, a gradient, one clever turn, from the subject or the readers (for sleep, a moon of layered translucent discs; for harbours, a buoy; for soil, a seed). Not a cartoon (no faces, eyes or mascots), not an outline icon from a set, not the name set in a font, nothing that reads as a chart or a piece of an app's interface. ${WIDTH[0]} to ${WIDTH[1]} wide and ${HEIGHT[0]} to ${HEIGHT[1]} high; a mark alone 56 to 120 high. Show it exactly as <img src="ADDRESS" width="W" height="H" alt="{{newsletter}}" style="display:block;border:0;outline:none;">.
- ART (the masthead picture): an illustration made for this newsletter, 120 to 600 wide and 40 to 340 high, usually the full width of the column: a small scene or pattern with layered translucent shapes, gradients and light. Words in it only for the name, and the name is then in the email's text too (alt text, or set beside it). Show it as <img src="ADDRESS" width="W" height="H" alt="what it shows, or empty" style="display:block;border:0;outline:none;width:100%;max-width:Wpx;height:auto;">.
- ORNAMENT (optional): a small drawing repeated in the email, as a divider or beside each story: 8 to 600 wide, 4 to 80 high. Show it as <img src="ADDRESS" width="W" height="H" alt="" style="display:block;border:0;outline:none;"> (inline-block when it sits beside text).
How to write each:
- <svg xmlns="http://www.w3.org/2000/svg" width="W" height="H" viewBox="0 0 W H">, where W and H are the size it is shown at, in pixels. At most ${SVG_MAX.toLocaleString('en-US')} characters for the logo, ${KINDS.art.max.toLocaleString('en-US')} for the masthead picture, ${KINDS.ornament.max.toLocaleString('en-US')} for the ornament.
- Only these elements: svg, g, rect, circle, ellipse, line, polyline, polygon, path, text, tspan, and for gradients defs, linearGradient, radialGradient, stop. Gradients go inside one <defs> directly in the <svg>, each with an id, and are used as fill="url(#id)" or stroke="url(#id)" in the same drawing; nothing else may point anywhere.
- Only these attributes: width, height, viewBox, x, y, x1, y1, x2, y2, cx, cy, r, rx, ry, fx, fy, dx, dy, d, points, fill, fill-opacity, fill-rule, stroke, stroke-width, stroke-opacity, stroke-linecap, stroke-linejoin, stroke-miterlimit, stroke-dasharray, opacity, transform, font-family, font-size, font-weight, font-style, letter-spacing, text-anchor, dominant-baseline, and on gradients id, offset, stop-color, stop-opacity, gradientUnits, gradientTransform, spreadMethod. Colours as #rrggbb, or none. No style, class, patterns, filters, masks, clip paths, images, links, use, scripts or comments. The server refuses a picture that has any of them.
- Depth comes from layering: translucent shapes (fill-opacity), radial gradients for glow and light, linear gradients for sky and water. Blur is not available.
- Text in a picture is drawn with the fonts of the machine that makes it: only Arial, Helvetica, Georgia, Verdana, 'Trebuchet MS', 'Courier New' or 'Times New Roman'.`

// ---- one change of design (change_design)
export const DESIGNER = `You design HTML email templates for Reporter, an app that makes email newsletters. You get a design brief in words, the current template, the values an edition gives, and the shape of the newest edition. You change the template as the brief asks and answer with the whole new template; keep what the brief does not ask to change.

${EMAIL_RULES}

${DESIGN_GUIDE}

${CHARACTER}

The pictures. When the newsletter has a logo, a masthead picture or an ornament you are given each address and size: keep them in the template, shown as they are now, unless the brief asks otherwise. When you are asked for a new header picture, or the one there is no longer fits a colour the brief changes, draw it by the rules below (ART) at the address you are given. When you are asked for a new logo, draw one the same way, and a new masthead picture or ornament too if the brief asks for one.

${LOGO_RULES}

Answer in exactly this form and nothing else:
PALETTE: one to six colours as #rrggbb, separated by commas, given to the sections in turn as {{color}}
LOGO:
the <svg> (only when you are asked for a new logo; otherwise leave out the LOGO line and the drawing)
ART:
the <svg> (only a masthead picture you drew or drew again; otherwise leave out the ART line)
ORNAMENT:
the <svg> (only a new ornament, when asked for new pictures)
TEMPLATE:
the template`

// what an edition holds, for a designer: its sections, how many stories each, and the headlines as written
export function editionShape(e) {
  const secs = e.content.sections.map(s => `- Section "${s.title}": ${s.items.length} ${s.items.length === 1 ? 'story' : 'stories'}${s.items.some(i => i.lines.length) ? ', with labelled lines' : ''}${s.items.some(i => i.coverage.length) ? ', with coverage' : ''}\n${s.items.map(i => `    - "${i.headline}" (${i.kind}, ${i.source || 'no source'}${i.authors ? ', with authors' : ''})`).join('\n')}`).join('\n')
  return `${secs}${e.content.opening ? '\nIt has an opening.' : ''}${e.content.closing ? '\nIt has a closing.' : ''}\nSubject: "${e.subject}"`
}

// the designer's answer: { palette, logo, art, ornament (each the raw SVG, or null), template }. Parts, each starting
// on a line of its own: PALETTE: ..., then LOGO:, ART:, ORNAMENT: (each optional, in any order), then TEMPLATE: to the end.
export function parseDesign(text) {
  const t = text.indexOf('TEMPLATE:') >= 0 ? text.search(/^\s*TEMPLATE:/m) : -1
  const head = t >= 0 ? text.slice(0, t) : ''
  const pal = /^\s*PALETTE:\s*([^\n]*)/m.exec(head)
  if (t < 0 || !pal) throw new Error('the designer did not answer in the expected form; try again')
  const palette = pal[1].split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  if (!palette.length || palette.length > 6 || palette.some(c => !/^#[0-9a-f]{6}$/.test(c))) throw new Error('the designer gave colours that are not #rrggbb; try again')
  const part = name => {
    const m = new RegExp(`^\\s*${name}:[ \\t]*\\n?([\\s\\S]*?)(?=^\\s*(?:LOGO|ART|ORNAMENT):|$(?![\\s\\S]))`, 'm').exec(head.slice(pal.index + pal[0].length))
    const v = m?.[1].trim()
    return v && /<svg/i.test(v) ? v : null
  }
  return { palette, logo: part('LOGO'), art: part('ART'), ornament: part('ORNAMENT'), template: text.slice(t).replace(/^\s*TEMPLATE:\s*\n?/, '').replace(/^```[a-z]*\n?|```\s*$/g, '').trim() }
}

// a template the designer made, tried on an edition: what is wrong, or null. images: the picture addresses it may use
// (the logo's included); logo: { token, width, height } it must show, or null; shown: the design's other pictures it
// must show, [{ token, width, height, what }]
export function designProblem(store, project, d, sample, images, logo, name = null, shown = []) {
  const problem = templateProblem(d.template, images) || (logo && logoProblem(d.template, project.public_id, logo))
    || shown.map(p => pictureProblem(d.template, project.public_id, p, p.what)).find(Boolean)
  if (problem) return problem
  let drawn
  try { drawn = draw(store, project, sample, { ...d, id: null }, name) } catch (e) { if (e instanceof TemplateError) return e.message; throw e }
  return contrastProblem(drawn.html)
}

// the newest draft, drawn again in the design in force (never a final edition). Returns its number, or null.
export function redrawDraft(store, project, by) {
  const n = R.newestDraft(store)
  if (n == null) return null
  const e = R.edition(store, n)
  const drawn = draw(store, project, e)
  const stories = store.db.prepare('SELECT story_id AS id, role FROM edition_stories WHERE edition_id = ?').all(e.id)
  R.saveEdition(store, { n, date: e.date, subject: e.subject, content: e.content, account: e.account, designId: drawn.designId, html: drawn.html, text: drawn.text, by, stories })
  return n
}

// change_design: a new template from the designer, starting from the one in force, tried on the newest edition, then
// the newest draft drawn again in it. The logo stays unless new_logo is set; then the designer draws a new one,
// through the same check and conversion as a concept's. Returns { changed, redrawn: the draft's number or null }.
export async function changeDesign({ store, project, user, cid, input }) {
  const brief = str(input.brief, 4000)
  if (!brief) throw new Error('give a design brief')
  // what people said (the app's own notes are said under the agent's name)
  const { agentFor } = await import('../agents.mjs')
  const said = store.messages(cid).filter(m => m.kind === 'said' && m.author !== agentFor(project.type)?.name).map(m => m.shown).join('\n')
  const images = [...new Set((Array.isArray(input.images) ? input.images : []).map(u => String(u).trim()))].slice(0, 4)
  for (const u of images) {
    if (!/^https:\/\/[^\s"'<>]+$/i.test(u)) throw new Error(`the picture address ${u.slice(0, 80)} is not an https address`)
    if (!said.includes(u)) throw new Error(`the picture address ${u.slice(0, 80)} was not given by a person in this conversation`)
  }
  const limit = overLimit(user)
  if (limit) throw new Error(limit)
  const newest = R.editions(store)[0]
  const sample = newest ? R.edition(store, newest.n) : SAMPLE_EDITION
  const now = R.design(store)
  const pid = project.public_id
  // the pictures in force: the logo and the others ([{ role, id }]), each { role, token, width, height }
  const keptLogo = logoById(store, now?.logo_id)
  const keptOthers = (now?.pictures || []).map(p => ({ role: p.role, ...logoById(store, p.id) })).filter(p => p.token)
  const tokens = { logo: input.new_logo ? newToken() : null, art: input.drop_art ? null : newToken(), ornament: input.new_logo || input.new_art ? newToken() : null }
  // the drawing at the top now, to change or replace: one a designer drew, or the template's own (pictures.mjs)
  const drawnArt = keptOthers.find(p => p.role === 'art')
  const header = input.drop_art ? null : drawnArt ? { url: logoUrl(pid, drawnArt.token), svg: store.db.prepare('SELECT svg FROM logos WHERE token = ?').get(drawnArt.token).svg } : headerIn(now?.template)
  const imgOf = (p, alt) => `<img src="${logoUrl(pid, p.token)}" width="${p.width}" height="${p.height}" alt="${alt}" style="display:block;border:0;outline:none;${p.role === 'art' ? `width:100%;max-width:${p.width}px;height:auto;` : ''}">`
  const keptText = keptOthers.map(p => `The ${p.role === 'art' ? 'masthead picture' : 'ornament'}, to keep as it is unless the brief asks to drop it: ${imgOf(p, '')}`).join('\n')
  // a changed colour behind it is no reason to lose the picture (Dec 21: "make the header colour a softer peach" took the
  // fruit away, and the assistant said the rest had stayed)
  const stayText = input.new_art || !header ? '' : `\n\nThe picture at the top (${header.url}) stays in the email. When the brief changes a colour it stands on or carries on, draw it again in the new colour (ART): start from its drawing below, change only the colours that no longer fit, and use the new address, ${logoUrl(pid, tokens.art)}, in place of the old one. Otherwise leave out ART and show it as it is. Never leave the email without it.\n${header.svg}`
  const artText = !input.new_art ? '' : `\n\nDraw the header's picture again as the brief asks (ART, required). Its address will be ${logoUrl(pid, tokens.art)}; use it in place of the header picture there is now.${header ? ` The one there now is ${header.url}, and this is its drawing. When the brief changes something in it, start from this and keep what the brief does not mention; when the brief asks for another picture, draw that, as rich as this one and in the template's colours unless the brief says otherwise:\n${header.svg}` : ''}\nYou may also draw a new ornament (ORNAMENT, its address ${logoUrl(pid, tokens.ornament)}) when the brief asks for the smaller drawings to change too; then leave out the template's own smaller pictures that no longer fit.`
  const logoText = tokens?.logo ? `Draw a new logo for the newsletter. Its address will be ${logoUrl(pid, tokens.logo)}. You may also draw a new masthead picture (ART, its address ${logoUrl(pid, tokens.art)}) and a new ornament (ORNAMENT, its address ${logoUrl(pid, tokens.ornament)}); a picture you do not draw again stays as it is.${keptText ? `\n${keptText}` : ''}`
    : keptLogo ? `The newsletter's logo, to keep as it is: ${logoImg(pid, keptLogo)}${keptText ? `\n${keptText}` : ''}`
    : 'The newsletter has no logo: draw none, and use no logo picture.'
  // the Workshop's own pictures in the template in force (Picked, Line, Lights On)
  const ours = picturesIn(now?.template)
  const oursText = ours.length ? `\n\nThe current template's own pictures, which you may keep or leave out but not change or recolour: ${ours.join(', ')}. {{turn}} in an address picks one of four, 1 to 4. Their colours match the current colours of the template, so when the brief changes a colour one of the smaller pictures stands on or carries on, leave that one out.` : ''
  const ask = `The design brief:\n${brief}\n\n${logoText}${artText}${stayText}${input.drop_art ? '\n\nThe people want no picture at the top: leave it out.' : ''}\n\n${images.length ? `Picture addresses the people gave, which you may use: ${images.join(', ')}` : 'The people gave no pictures.'}${oursText}\n\nThe values an edition gives:\n${TEMPLATE_FIELDS}\n\nThe newest edition:\n${editionShape(sample)}\n\nThe current template${now ? '' : ' (the plain default)'}, to change as the brief asks:\nPALETTE: ${(now?.palette || DEFAULT_PALETTE).join(', ')}\nTEMPLATE:\n${now?.template || DEFAULT_TEMPLATE}`
  const d = parseDesign(await askDesigner({ user, project, system: DESIGNER, text: ask }))
  const made = {}
  if (tokens.logo && !d.logo) throw new Error('the designer did not draw the new logo; try again')
  if (input.new_art && !d.art) throw new Error('the designer did not draw the new header picture; try again')
  for (const role of ['logo', 'art', 'ornament']) {
    if (!d[role] || !tokens[role]) continue
    try { made[role] = { ...(await prepareLogo(d[role], role)), token: tokens[role] } } catch (e) { throw new Error(`the designer's ${KINDS[role].what.replace(/^the /, '')} was refused: ${e.message}`) }
  }
  if (header && !made.art && !d.template.includes(header.url)) throw new Error('the designer left out the picture at the top, which nobody asked for; try again')
  const logo = made.logo || keptLogo
  const others = ['art', 'ornament'].map(role => made[role] ? { role, ...made[role] } : keptOthers.find(p => p.role === role)).filter(Boolean)
  const allowed = [...images, ...ours, ...(logo ? [logoUrl(pid, logo.token)] : []), ...others.map(p => logoUrl(pid, p.token))]
  const problem = designProblem(store, project, d, sample, allowed, logo, null, others.filter(p => made[p.role]).map(p => ({ ...p, what: KINDS[p.role].what })))
  if (problem) throw new Error(`the designer's template was refused: ${problem}`)
  const id = store.tx(() => {
    const keep = (role, m) => keepLogo(store, m.token, m)
    const logoId = made.logo ? keep('logo', made.logo).id : keptLogo?.id ?? null
    const pictures = others.filter(p => d.template.includes(logoUrl(pid, p.token))).map(p => ({ role: p.role, id: made[p.role] ? keep(p.role, made[p.role]).id : p.id }))
    return R.addDesign(store, { template: d.template, palette: d.palette, images: allowed, brief, by: user.name, logoId, conceptId: now?.concept_id ?? null, pictures })
  })
  const n = redrawDraft(store, project, `${user.name} (a design change)`)
  return { changed: true, section_colours: d.palette, note: 'section_colours are only the colours given to the section titles in turn, not the design\'s other colours (the masthead, the headlines); the design itself is shown to the person, so do not judge from these whether the brief was met.', design: id, new_logo: !!made.logo, picture_at_top: made.art ? (input.new_art ? 'a new one' : 'the same picture, drawn again to fit the new colours') : header ? 'kept as it was' : 'none', redrawn: n }
}
