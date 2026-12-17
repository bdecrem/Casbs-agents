// Four design concepts to choose from. Bart, Dec 16: "Use an opus subagent to make 4 visual design concepts and then
// the user can pick one of those as a starting point. These should for the most part be fun and bright with a custom
// name and logo. And the app will need to show them in an inline carousel or some such convenient way to compare them
// from within the app".
//
// How four different ones are made: one call to an art director (DIRECTOR) sets four directions that differ in layout,
// type, colour and logo idea, at least three fun and bright; then four calls to a designer (CONCEPT), side by side,
// each build one direction whole: a logo (SVG, checked and turned into a PNG by lib/reporter/logo.mjs) and an email
// template, drawn on the project's newest edition. All of them on DESIGN_MODEL, metered as "design". A concept that
// fails a check is not shown, and the tool says why; there is no substitute.
import * as R from './store.mjs'
import { DEFAULT_TEMPLATE, TEMPLATE_FIELDS } from './email.mjs'
import { EMAIL_RULES, CHARACTER, LOGO_RULES, editionShape, parseDesign, askDesigner, designProblem, draw, redrawDraft } from './edition.mjs'
import { prepareLogo, keepLogo, logoUrl, newToken } from './logo.mjs'
import { overLimit } from '../projects.mjs'

const str = (v, n) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n)
const WORDS = ['none', 'one', 'two', 'three', 'four']
export const countWords = n => WORDS[n] || String(n)

export const DIRECTOR = `You are the art director of Reporter, an app that makes email newsletters. A newsletter needs its look, and the people making it will choose one of four. You set the four directions; four designers then each build one of them whole: a name, a logo and an email template, drawn on the newsletter's real newest edition, shown side by side.

You get what the newsletter is and who reads it, its tone, anything the people said about the look, its name if they have settled one, and its newest edition: the sections, how many stories each, and the headlines.

Four really different ideas, not one layout in four colour schemes. Each differs from the other three in all four of these:
- Layout, and above all how a story is set, since the stories are most of the email. The usual set (a number on the left, the headline beside it, a line of source and date, paragraphs) may be used by at most one of the four; the others set a story another way. For example: a masthead that is one huge block of colour, with every story as a numbered tile under it; a front page with the lead story (the edition's first, which a template can tell apart) set huge and the rest as a tight numbered list; big numbers in coloured circles down the left with the stories beside them; each section on a full-width band of its own colour; stories on rounded slabs of colour with white space between; a ticket or poster built of bold stripes of cells. Invent; do not just pick from this list.
- Type, from the families email programs really have: Georgia, 'Trebuchet MS', Verdana, Tahoma, 'Courier New', 'Arial Black', Impact, 'Palatino Linotype', 'Lucida Sans Unicode', 'Times New Roman', Arial, Helvetica. Pair them with intent (Impact numbers with Verdana text; 'Arial Black' at 48 pixels over Georgia; 'Courier New' dates beside Trebuchet) and use big differences of size.
- Colour. Each its own palette, given as #rrggbb, saying where each colour goes. No two of the four lead with the same colour.
- The logo idea: a mark made for this newsletter, drawn from its subject or its readers (a buoy, a wave or a crane for harbours; a crescent for sleep; a seed for soil), in solid filled shapes, alone, in a badge, or joined to the name or its initials. Never just the name set in a font, and never an outline icon of the kind every icon set has (a clock, a clipboard, a bell drawn in thin lines). At least two of the four logos hold the name or its initials as part of the drawing, so the logo is the masthead. Say what the mark is, its size, and how the masthead is built around it.

At least three of the four are fun and bright: saturated colour in large fields (a whole masthead, a band behind each section, a coloured tile behind every number), big type, shapes, numbers, a masthead built around the logo. One may be quieter, but still with a character of its own, never a plain default: black and white with one strong colour, never a dark green, a serif and a pale tint. Bright is not garish: one or two strong colours with black or white and one accent do more than six colours. The four must fit the subject and the readers; fun for a board of a harbour is not the same as fun for a school.

Never: a cream, beige, ivory or off-white page; an editorial serif with terracotta, clay, sage, ochre or mustard (the look every AI-made page has); navy with amber or gold as the "serious newsletter"; purple or indigo; gradients, shadows or glows; a coloured bar down the side of a story or along the top of a box; a grid of identical rounded cards; badges or labels in small capitals.

Colour runs the whole length of the email, not only the masthead and the footer: scroll to the third story and colour must still be on screen in a large field (the story's own slab or band, a big coloured tile behind its number, a coloured page around a white column, a coloured strip of cells it sits in). A bright masthead above a plain white document is not a bright design.

Each direction must look finished on this newsletter's real newest edition, whatever it holds: when it has a single section, a colour per section shows one colour, so a direction cannot rest on that.

The name. If the newsletter has a name, all four use it exactly as it is. If not, give each direction a name of its own: one to three words, easy to say aloud, right for the subject and the readers, no pun that needs explaining, nothing that sounds like a software product, and no two alike.

Answer with only a JSON array of four objects and nothing else, no code fence, in this form:
[{"name": "...", "bright": true, "line": "...", "direction": "..."}, ...]
- name: as above.
- bright: true for a fun and bright one, false for the quieter one.
- line: one sentence of at most 18 words for the people choosing, in plain words, saying what the look is, e.g. "An orange masthead with a buoy, and every story as a numbered tile." No marketing words, no "bold", "modern", "clean" or "elevated".
- direction: the brief for the designer, 100 to 220 words: the layout from top to bottom, the fonts and their sizes, each colour as #rrggbb and where it goes, the logo's mark and the masthead around it, and what makes it different from the other three.`

export const CONCEPT = `You design one complete look for a newsletter in Reporter, an app that makes email newsletters: its logo and its email template, built from a direction the art director wrote. Three other designers build three other directions; the people see the four side by side, each drawn on the newsletter's real newest edition, and choose one to start from. Make yours the one that is a pleasure to open every week: follow the direction closely and finish it. The direction's idea for a story is the hard part and the one designers skip: build it. Before you answer, picture your email scrolled to its third story: if what is on screen is dark text on white with a small number beside it, you have built the default with a coloured masthead, and you must do it again. If the direction sets the lead story apart, set it apart for real with {{#if is_lead}} ... {{else}} ... {{/if}}: larger, on its own field, the rest set another way.

${EMAIL_RULES}

${CHARACTER}

${LOGO_RULES}

Answer in exactly this form and nothing else:
PALETTE: one to six colours as #rrggbb, separated by commas, given to the sections in turn as {{color}}
LOGO:
the <svg>
TEMPLATE:
the template`

// the art director's answer: four { name, bright, line, direction }
function parseDirections(text, fixedName) {
  let list
  try { list = JSON.parse(text.replace(/^```[a-z]*\n?|```\s*$/g, '').trim()) } catch { throw new Error('the art director did not answer in the expected form; try again') }
  if (!Array.isArray(list) || list.length < 4) throw new Error('the art director did not give four directions; try again')
  const out = list.slice(0, 4).map(d => ({ name: fixedName || str(d?.name, 60).replace(/\s+/g, ' '), bright: d?.bright !== false, line: str(d?.line, 240).replace(/\s+/g, ' '), direction: str(d?.direction, 4000) }))
  if (out.some(d => !d.name || !d.line || !d.direction)) throw new Error('the art director left a name, a line or a direction empty; try again')
  if (!fixedName && new Set(out.map(d => d.name.toLowerCase())).size < 4) throw new Error('the art director gave two directions the same name; try again')
  return out
}

// propose_designs: four concepts on the newest edition. Returns what the agent is told.
export async function proposeDesigns({ store, project, user, cid, input }) {
  const about = str(input.about, 3000), tone = str(input.tone, 1500), look = str(input.look, 3000)
  if (!about) throw new Error('say what the newsletter is and who reads it')
  const newest = R.editions(store)[0]
  if (!newest) throw new Error('there is no edition yet. The designs are drawn on the newest edition with its real stories, so write an edition first')
  const limit = overLimit(user)
  if (limit) throw new Error(limit)
  const ed = R.edition(store, newest.n)
  const fixedName = R.nameOf(store)
  const shape = editionShape(ed)
  const asked = `What the newsletter is and who reads it:\n${about}\n\nIts tone:\n${tone || '(not said)'}\n\nWhat the people said about the look:\n${look || '(nothing yet)'}\n\n${fixedName ? `Its name, settled: ${fixedName}` : 'It has no name yet.'}`
  const directions = parseDirections(await askDesigner({ user, project, system: DIRECTOR, text: `${asked}\n\nThe newest edition (number ${ed.n}):\n${shape}`, maxTokens: 16000 }), fixedName)

  // the four, side by side
  const pid = project.public_id
  const tried = await Promise.allSettled(directions.map(async (dir, i) => {
    const token = newToken()
    const others = directions.filter((_, j) => j !== i).map(o => `- ${o.name}: ${o.line}`).join('\n')
    const text = `${asked}\n\nYour direction, "${dir.name}" (${dir.bright ? 'fun and bright' : 'the quieter one of the four'}):\n${dir.direction}\n\nWhat the people will read about it: ${dir.line}\n\nThe other three, which yours must not look like:\n${others}\n\nThe name to show: ${dir.name}. It is the value {{newsletter}}.\n\nThe logo's address: ${logoUrl(pid, token)}\n\nThe values an edition gives:\n${TEMPLATE_FIELDS}\n\nThe newest edition, which your template is drawn on:\n${shape}\n\nThe plain default template, only to show how the values are used (not a look to follow):\n${DEFAULT_TEMPLATE}`
    const d = parseDesign(await askDesigner({ user, project, system: CONCEPT, text }))
    if (!d.logo) throw new Error('no logo was drawn')
    let logo
    try { logo = await prepareLogo(d.logo) } catch (e) { throw new Error(`its logo was refused: ${e.message}`) }
    const problem = designProblem(store, project, d, ed, [logoUrl(pid, token)], { token, width: logo.width, height: logo.height }, dir.name)
    if (problem) throw new Error(`its template was refused: ${problem}`)
    return { dir, d, logo, token, html: draw(store, project, ed, { ...d, id: null }, dir.name).html }
  }))
  const made = tried.filter(t => t.status === 'fulfilled').map(t => t.value)
  const notMade = tried.map((t, i) => t.status === 'rejected' ? { name: directions[i].name, why: String(t.reason?.message || t.reason) } : null).filter(Boolean)
  if (!made.length) throw new Error(`none of the four designs could be made: ${notMade.map(x => `${x.name}: ${x.why}`).join('; ')}`)
  const round = store.tx(() => {
    const rid = R.addRound(store, { cid, asked: { about, tone, look, name: fixedName }, editionN: ed.n, by: user.name })
    made.forEach((m, i) => {
      const logo = keepLogo(store, m.token, m.logo)
      R.addConcept(store, { roundId: rid, n: i + 1, name: m.dir.name, line: m.dir.line, direction: m.dir.direction, template: m.d.template, palette: m.d.palette, logoId: logo.id, html: m.html })
    })
    return rid
  })
  return { round, made: made.length, ...(notMade.length ? { not_made: notMade } : {}), edition: ed.n, designs: made.map((m, i) => ({ n: i + 1, name: m.dir.name, line: m.dir.line })),
    note: `They are shown side by side in the conversation, each drawn on edition ${ed.n}, with "Start from this one". Do not describe them at length; ask which one to start from.${notMade.length ? ' Say plainly, in one sentence, that the others could not be made.' : ''}` }
}

// "Start from this one": the concept becomes the design, its name goes into the brief when there was none, the newest
// draft is drawn again in it. Returns { name, tookName, redrawn }.
export function chooseConcept({ store, project, user, c }) {
  const tookName = !R.nameOf(store)
  store.tx(() => {
    R.addDesign(store, { template: c.template, palette: c.palette, images: [logoUrl(project.public_id, c.logo_token)], brief: `Started from the design "${c.name}": ${c.line}`, by: user.name, logoId: c.logo_id, conceptId: c.id })
    if (tookName) R.setPart(store, 'name', c.name)
    R.markChosen(store, c.id, user.name)
  })
  const redrawn = redrawDraft(store, project, `${user.name} (chose a design)`)
  store.addNote(`${user.name} chose the design "${c.name}" (${countWords(c.n)} of the ${countWords(R.conceptsOf(store, c.round_id).length)} shown) to start from${tookName ? `; its name, ${c.name}, is now the newsletter's name in the brief` : ''}${redrawn ? `; edition ${redrawn} is drawn again in it` : ''}. Work on this design with their notes from now on.`)
  return { name: c.name, tookName, redrawn }
}
