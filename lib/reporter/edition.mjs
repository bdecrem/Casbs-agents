// Writing an edition and changing the design: the server's side of write_edition and change_design. Every story is
// checked here (it exists, it was not used, it has kept text, an approved search found it or it was kept by its
// address), and its source, date, authors and link come from its own row, never from the model. The designer is a
// separate Claude call with its own system prompt, always on DESIGN_MODEL whatever the conversation uses, metered as
// the step "design"; its template is tried on the newest edition before it is kept. The rules of email and of the
// look are written once here (EMAIL_RULES, CHARACTER, LOGO_RULES) and shared with the four concepts (concepts.mjs).
import * as R from './store.mjs'
import { DEFAULT_TEMPLATE, DEFAULT_PALETTE, TEMPLATE_FIELDS, templateProblem, contrastProblem, valuesOf, renderChecked, plainText, TemplateError } from './email.mjs'
import { callClaude, ClaudeError } from '../research/claude.mjs'
import { recordUsage, overLimit } from '../projects.mjs'
import { prepareLogo, keepLogo, logoById, logoUrl, logoImg, logoProblem, newToken, WIDTH, HEIGHT, SVG_MAX } from './logo.mjs'

// the designer's model, for the four concepts and for every change of design (Bart, Dec 16: "Use an opus subagent")
export const DESIGN_MODEL = 'claude-opus-5-5'
export const DESIGN_EFFORT = 'high'

const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(`${s}T00:00:00Z`))
const str = (v, n) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n)
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
// "1 to 7 December", "28 November to 4 December", "1 December"
export function rangeWords(since, until) {
  if (!isDay(since) || !isDay(until)) return `${since} to ${until}`
  const [y1, m1, d1] = since.split('-').map(Number), [y2, m2, d2] = until.split('-').map(Number)
  const one = (d, m, y, withYear) => `${d} ${MONTH[m - 1]}${withYear ? ` ${y}` : ''}`
  if (since === until) return one(d1, m1, y1, false)
  if (y1 !== y2) return `${one(d1, m1, y1, true)} to ${one(d2, m2, y2, true)}`
  if (m1 !== m2) return `${one(d1, m1, y1, false)} to ${one(d2, m2, y2, false)}`
  return `${d1} to ${d2} ${MONTH[m2 - 1]}`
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
- Pictures only at the addresses you are given, each an <img> with width, height and alt text. Never put words inside a picture.
- At most 600 pixels wide, and the full width of a phone below that: an outer table at width 100% holding one at width:100%;max-width:600px. Nothing may need sideways scrolling at 375 pixels: columns side by side are percentages, or narrow enough to fit together in 375 pixels. At 375 pixels a column of reading text (headlines, summaries) stays at least 260 pixels wide: a column beside it holds only a number, a short word or a small picture, never a second column of text such as the authors. Body text at least 15 pixels, with a line height of about 1.5.
- Contrast: at least 4.5 to 1 for text, 3 to 1 for text of 24 pixels or more. The server measures every text colour you set against the background it stands on (its own, or the nearest one set around it) and refuses the template when one falls short. Wherever text stands on a field of colour, set its colour on the element that holds it.
- It must read with the colours stripped: which line is a headline, where a section starts, and the order of the stories come from words, size, weight and order, never from colour alone. Links are underlined.
- Show every item's headline as a link to {{link}}, with its source and date. Show the summary paragraphs and the labelled lines, and show coverage where there is some. Show the newsletter's name, the edition number and the date.
- It must look finished whatever an edition holds: one section of five stories as well as four sections of one; a headline of twenty words as well as one of four; an item with no authors, no lines and no coverage. A colour per section is welcome, but the design must not depend on there being several sections.

Fonts: only the families email programs really have, each as a stack ending in a generic family: Georgia; 'Trebuchet MS'; Verdana; Tahoma; 'Courier New'; 'Arial Black'; Impact; 'Palatino Linotype', Palatino; 'Lucida Sans Unicode'; 'Times New Roman'; Arial; Helvetica. Inside a style attribute, put a family name with spaces in single quotes.`

export const CHARACTER = `The look. The standard, in the words of the app's owner: "more artistic / sophisticated - like something an Apple designer would do after hours - not stiff like Apple but excellent taste like a wwdc award winning app". Craft and restraint, with play: joyful and warm, never loud, never stiff, corporate or grey. Plain is not safe: a default with a colour on it is a failure. What email allows, used with care:
- One idea, carried through: it shows in the masthead, in how each story is set, in the numbers and in the footer. Nothing is added that is not part of it. A small drawing that carries the idea beside each story is at least 14 pixels, or it reads as a speck.
- Typography as the main instrument: a clear scale (the name 32 to 48 pixels, headlines 20 to 28, body 16 to 17 with a line height of 1.55 to 1.65), weight and rhythm, generous white space (padding of 32 to 48 pixels around the column on a wide screen, 20 to 24 on a phone), lines of reading text no longer than about 75 characters. Small details done well: a 1-pixel rule in a soft tint, a numeral set large and light, the date small and in a quieter colour. Labels (a section's title, the kind of story, the source, "Evidence") are in sentence case, set by size, weight, italics or colour; never in capitals with letter-spacing, never in small capitals. At most two font families; avoid Impact and 'Arial Black'.
- A chosen palette: tints and near-neutrals do most of the work (white or a faint cool tint for the page, a soft grey or a pale tint of the accent behind a part), one or two considered colours (off-primaries, unexpected pairs) and one accent used sparingly, each for a reason: the numbers, the links, the mark.
- Body text dark on a light ground, always, unless the direction says the stories sit on a truly dark, quiet ground (deep ink); then light text on it. Never reading text on a strong colour.
- A masthead with presence: the logo and the name (36 to 56 pixels) given room, the date and the edition small and exact beside or under it. Quiet is not the goal: each design has one moment a reader notices with pleasure in the first second (usually the masthead and its mark, in the design's colour), and a touch of the same play further down.

Never, whatever the brief seems to invite:
- full-bleed fields of pure blue, orange, pink, red or yellow; black boxes with neon type; white text on a saturated field; numbers in coloured circles or tiles; slabs or bands of saturated colour;
- a cream, beige or ivory page, or an editorial serif with terracotta, clay, sage, ochre or mustard: the look every AI-made page has;
- navy with amber or gold as the "serious newsletter";
- purple or indigo; gradients, shadows or glows;
- a coloured bar down the side of a story or a section, or along the top of a box, to mark it (no coloured border-left or border-top on a block); a full-width hairline between parts is fine;
- a grid of identical rounded cards, cards inside cards, badges; a small label above a heading ("Part 1", "This week" or "Study · Journal" over a title); text in capitals with letter-spacing, or small capitals, anywhere: the look every AI-made page has;
- three fonts at once; decoration that says nothing (the same little drawing repeated in every story); cartoon drawings; emoji; words that describe the design.`

export const LOGO_RULES = `Drawing a logo. The logo is a small piece of art made for this newsletter: simple, exact and geometric, something that could be an app icon. A few shapes with exact proportions (circles, arcs cut from circles, straight lines on a grid, equal spacing), meaning something for its subject or its readers (for sleep, a crescent cut from a circle or a half-lit disc over a horizon; for harbours, a buoy or a wave; for soil, a seed), in one or two colours of the palette, filled, perhaps on a rounded square or a circle of a soft tint. Not a cartoon (no faces, eyes or mascots), not an outline icon from a set, not the name set in a font. A mark alone is 64 to 120 pixels high and carries the design's colour (never something that reads as a chart, a signal-strength icon or a grey tile with lines: those look like the interface of an app, not a mark); when it holds the name, set the name with care (one family, a little letter-spacing) beside the mark. It must read on the background it sits on in your template.
- Write it as one SVG of at most ${SVG_MAX.toLocaleString('en-US')} characters: <svg xmlns="http://www.w3.org/2000/svg" width="W" height="H" viewBox="0 0 W H">, where W and H are the size it is shown at in the email, in pixels: ${WIDTH[0]} to ${WIDTH[1]} wide and ${HEIGHT[0]} to ${HEIGHT[1]} high.
- Only these elements: svg, g, rect, circle, ellipse, line, polyline, polygon, path, text, tspan. Only these attributes: width, height, viewBox, x, y, x1, y1, x2, y2, cx, cy, r, rx, ry, dx, dy, d, points, fill, fill-opacity, fill-rule, stroke, stroke-width, stroke-opacity, stroke-linecap, stroke-linejoin, stroke-miterlimit, stroke-dasharray, opacity, transform, font-family, font-size, font-weight, font-style, letter-spacing, text-anchor, dominant-baseline. Colours as #rrggbb, or none. No style, class or id, no defs, gradients, patterns, filters, masks or clip paths, no images, links, use, scripts or comments, nothing that points outside the drawing. The server refuses a logo that has any of them.
- Text in the logo is drawn with the fonts of the machine that makes the picture: use only Arial, 'Arial Black', Helvetica, Georgia, Verdana, 'Trebuchet MS', 'Courier New', Impact or 'Times New Roman', or draw the letters as shapes. Keep it to the name or its initials.
- The server turns it into a picture and serves it at the address you are given. Show it in the template exactly as: <img src="ADDRESS" width="W" height="H" alt="{{newsletter}}" style="display:block;border:0;outline:none;">, with your W and H.`

// ---- one change of design (change_design)
export const DESIGNER = `You design HTML email templates for Reporter, an app that makes email newsletters. You get a design brief in words, the current template, the values an edition gives, and the shape of the newest edition. You change the template as the brief asks and answer with the whole new template; keep what the brief does not ask to change.

${EMAIL_RULES}

${CHARACTER}

The logo. When the newsletter has a logo you are given its address and size: keep it in the template, shown as it is now, unless you are asked for a new logo. When you are asked for a new logo, draw one by the rules below and show it at the address you are given for it.

${LOGO_RULES}

Answer in exactly this form and nothing else:
PALETTE: one to six colours as #rrggbb, separated by commas, given to the sections in turn as {{color}}
LOGO:
the <svg> (only when you are asked for a new logo; otherwise leave out the LOGO line and the drawing)
TEMPLATE:
the template`

// a made-up edition, to try a design on before there is one
const SAMPLE = { n: 1, date: '2026-01-05', subject: 'A sample edition', content: { opening: 'An opening paragraph.', closing: '', sections: [
  { title: 'Studies', items: [{ story: 0, headline: 'A sample headline for a study', summary: 'A first paragraph of the summary.\n\nA second paragraph.', lines: [{ label: 'Evidence', text: 'A sample line.' }],
    coverage: [{ story: 0, title: 'A sample article about it', source: 'Example Daily', date: '2026-01-04', link: 'https://example.org/a' }], kind: 'Study', title: 'A sample', source: 'Example Journal', date: '2026-01-03', authors: 'A. Writer and B. Writer', link: 'https://example.org/b' }] },
  { title: 'News', items: [{ story: 0, headline: 'A sample news headline', summary: 'One paragraph.', lines: [], coverage: [], kind: 'News', title: 'A sample', source: 'Example News', date: '2026-01-04', authors: '', link: 'https://example.org/c' }] }] } }

// what an edition holds, for a designer: its sections, how many stories each, and the headlines as written
export function editionShape(e) {
  const secs = e.content.sections.map(s => `- Section "${s.title}": ${s.items.length} ${s.items.length === 1 ? 'story' : 'stories'}${s.items.some(i => i.lines.length) ? ', with labelled lines' : ''}${s.items.some(i => i.coverage.length) ? ', with coverage' : ''}\n${s.items.map(i => `    - "${i.headline}" (${i.kind}, ${i.source || 'no source'}${i.authors ? ', with authors' : ''})`).join('\n')}`).join('\n')
  return `${secs}${e.content.opening ? '\nIt has an opening.' : ''}${e.content.closing ? '\nIt has a closing.' : ''}\nSubject: "${e.subject}"`
}

// the designer's answer: { palette, logo (the raw SVG, or null), template }
export function parseDesign(text) {
  const m = /PALETTE:\s*([^\n]*)\n\s*(?:LOGO:\s*\n?([\s\S]*?)\n\s*)?TEMPLATE:\s*\n?([\s\S]+)$/.exec(text)
  if (!m) throw new Error('the designer did not answer in the expected form; try again')
  const palette = m[1].split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  if (!palette.length || palette.length > 6 || palette.some(c => !/^#[0-9a-f]{6}$/.test(c))) throw new Error('the designer gave colours that are not #rrggbb; try again')
  return { palette, logo: m[2]?.trim() || null, template: m[3].replace(/^```[a-z]*\n?|```\s*$/g, '').trim() }
}

// one call to the designer on DESIGN_MODEL, metered as "design": the text of its answer
export async function askDesigner({ user, project, system, text, maxTokens = 32000 }) {
  let r
  try {
    r = await callClaude({ model: DESIGN_MODEL, effort: DESIGN_EFFORT, system, messages: [{ role: 'user', content: [{ type: 'text', text }] }], maxTokens })
  } catch (e) {
    if (e.usage) recordUsage({ userId: user.id, projectId: project.id, step: 'design', model: DESIGN_MODEL, usage: e.usage })
    throw new Error(e instanceof ClaudeError ? e.message : 'the designer could not be reached')
  }
  recordUsage({ userId: user.id, projectId: project.id, step: 'design', model: r.model || DESIGN_MODEL, usage: r.usage })
  if (r.stop_reason !== 'end_turn') throw new Error('the designer did not finish its answer; try again')
  return r.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim()
}

// a template the designer made, tried on an edition: what is wrong, or null. images: the picture addresses it may use
// (the logo's included); logo: { token, width, height } it must show, or null
export function designProblem(store, project, d, sample, images, logo, name = null) {
  const problem = templateProblem(d.template, images) || (logo && logoProblem(d.template, project.public_id, logo))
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
  const said = store.messages(cid).filter(m => m.kind === 'said' && m.author !== 'Reporter').map(m => m.shown).join('\n')
  const images = [...new Set((Array.isArray(input.images) ? input.images : []).map(u => String(u).trim()))].slice(0, 4)
  for (const u of images) {
    if (!/^https:\/\/[^\s"'<>]+$/i.test(u)) throw new Error(`the picture address ${u.slice(0, 80)} is not an https address`)
    if (!said.includes(u)) throw new Error(`the picture address ${u.slice(0, 80)} was not given by a person in this conversation`)
  }
  const limit = overLimit(user)
  if (limit) throw new Error(limit)
  const newest = R.editions(store)[0]
  const sample = newest ? R.edition(store, newest.n) : SAMPLE
  const now = R.design(store)
  const pid = project.public_id
  const kept = input.new_logo ? null : logoById(store, now?.logo_id)
  const token = input.new_logo ? newToken() : null
  const logoText = kept ? `The newsletter's logo, to keep as it is: ${logoImg(pid, kept)}`
    : token ? `Draw a new logo for the newsletter. Its address will be ${logoUrl(pid, token)}.`
    : 'The newsletter has no logo: draw none, and use no logo picture.'
  const ask = `The design brief:\n${brief}\n\n${logoText}\n\n${images.length ? `Picture addresses the people gave, which you may use: ${images.join(', ')}` : 'The people gave no pictures.'}\n\nThe values an edition gives:\n${TEMPLATE_FIELDS}\n\nThe newest edition:\n${editionShape(sample)}\n\nThe current template${now ? '' : ' (the plain default)'}, to change as the brief asks:\nPALETTE: ${(now?.palette || DEFAULT_PALETTE).join(', ')}\nTEMPLATE:\n${now?.template || DEFAULT_TEMPLATE}`
  const d = parseDesign(await askDesigner({ user, project, system: DESIGNER, text: ask }))
  let made = null
  if (token) {
    if (!d.logo) throw new Error('the designer did not draw the new logo; try again')
    try { made = await prepareLogo(d.logo) } catch (e) { throw new Error(`the designer's logo was refused: ${e.message}`) }
  }
  const logo = kept || (made && { token, width: made.width, height: made.height })
  const allowed = [...images, ...(logo ? [logoUrl(pid, logo.token)] : [])]
  const problem = designProblem(store, project, d, sample, allowed, logo)
  if (problem) throw new Error(`the designer's template was refused: ${problem}`)
  const id = store.tx(() => {
    const logoId = made ? keepLogo(store, token, made).id : kept?.id ?? null
    return R.addDesign(store, { template: d.template, palette: d.palette, images: allowed, brief, by: user.name, logoId, conceptId: now?.concept_id ?? null })
  })
  const n = redrawDraft(store, project, `${user.name} (a design change)`)
  return { changed: true, colours: d.palette, design: id, new_logo: !!made, redrawn: n }
}
