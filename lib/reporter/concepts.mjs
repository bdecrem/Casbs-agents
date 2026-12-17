// Four design concepts to choose from. Bart, Dec 16: "Use an opus subagent to make 4 visual design concepts and then
// the user can pick one of those as a starting point. These should for the most part be fun and bright with a custom
// name and logo. And the app will need to show them in an inline carousel or some such convenient way to compare them
// from within the app".
//
// How four different ones are made: one call to an art director (DIRECTOR) sets four directions that differ in layout,
// type, colour and logo idea, held to the owner's standard of taste (see DIRECTOR); then four calls to a designer (CONCEPT), side by side,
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

The standard. The owner of this app, on what the four should be: "more artistic / sophisticated - like something an Apple designer would do after hours - not stiff like Apple but excellent taste like a wwdc award winning app". So: the work of a designer with real craft and restraint who is playing. Joyful and warm, with wit, never loud; never stiff, corporate or grey. A good test for each direction: would a designer with excellent taste be glad to have made it, and would a reader smile on opening it, without anything shouting?

What that means in practice:
- One considered idea per direction, carried through with discipline: the idea shows in the masthead, in how a story is set, in the numbers and in the footer, and nothing is added that is not part of it. Examples of an idea: the email as a night sky that lightens toward the end; numbers set as a quiet column of large light numerals beside the text, like a well made book; one fine rule and a lot of air, the lead story set large like the opening of an essay; the edition laid out like a clean timetable, times and hairlines; a single small coloured dot that marks where each story starts. Invent; do not pick from this list.
- A palette that is chosen, not straight from the tube: off-primaries and unexpected pairs (a dusty rose with deep ink green, a soft cobalt with a warm grey, a coral with slate, a pale sky tint with a deep teal), tints and near-neutrals doing most of the work, one accent used sparingly and for a reason (the numbers, the links, the logo). Every colour has a job; say what it is.
- Typography is the main instrument: scale, weight and rhythm; generous white space; a comfortable measure for reading (body text 16 to 17 pixels, 1.55 to 1.65 line height, lines of about 60 to 75 characters on a wide screen); small details done well (a hairline rule, a numeral set large and light, the date small in a quieter colour). Labels in sentence case, never in capitals with letter-spacing or small capitals. At most two font families in a design.
- Body text is always dark on a light ground. At most one of the four may set its stories as light text on a truly dark, quiet ground (a deep ink, not a saturated colour). Never white text on a bright colour, never reading text on a strong colour.
- The logo is a small piece of art: simple, exact, geometric, something that could be an app icon. Built from a few shapes with exact proportions, from the subject or the readers (for sleep, a crescent cut from a circle, a half-lit disc, a horizon; for harbours, a buoy or a wave), in one or two colours of the palette, 64 to 120 pixels high, the brightest thing in the masthead. Never a cartoon (no faces, eyes or mascots), never an outline icon from a set, never just the name set in a font. Say what the mark is, its size, and how the masthead is built around it.

Four really different ideas, not one layout in four palettes: each differs from the other three in its idea, in how a story is set, in its type pairing, in its palette and in its mark. They differ by idea, not by volume: one may be warm and light, one cool and airy, one dark and quiet, one playful with a single surprising colour. None is merely quiet: each has a moment a reader notices with pleasure in the first second, usually the masthead and its mark, and the name set with presence (36 to 56 pixels).

Type, only from the families email programs really have: Georgia, 'Palatino Linotype', 'Times New Roman', Helvetica, Arial, Verdana, 'Trebuchet MS', Tahoma, 'Lucida Sans Unicode', 'Courier New'. Helvetica with Georgia, Palatino alone, Verdana small with Georgia large: pair with intent. Avoid Impact and 'Arial Black': they shout.

Never: full-bleed fields of pure blue, orange, pink, red or yellow; black boxes with neon type; white or light body text on a saturated field; cartoon marks; three fonts at once; numbers in coloured circles or tiles; big slabs or bands of saturated colour; a cream, beige or ivory page, or an editorial serif with terracotta, clay, sage, ochre or mustard (the look every AI-made page has); navy with amber or gold; purple or indigo; gradients, shadows or glows; a coloured bar down the side of a story or along the top of a box; a grid of identical rounded cards; badges, small labels above headings, text in capitals with letter-spacing or small capitals.

Each direction must look finished on this newsletter's real newest edition, whatever it holds: when it has a single section, a colour per section shows one colour, so a direction cannot rest on that. The edition's first story can be told apart from the rest (is_lead), so a lead set differently is possible.

The name. If the newsletter has a name, all four use it exactly as it is. If not, give each direction a name of its own: one to three words, easy to say aloud, right for the subject and the readers, with some warmth or wit, no pun that needs explaining, nothing that sounds like a software product, and no two alike.

Answer with only a JSON array of four objects and nothing else, no code fence, in this form:
[{"name": "...", "line": "...", "direction": "..."}, ...]
- name: as above.
- line: one sentence of at most 18 words for the people choosing, in plain words, saying what the look is, e.g. "Deep ink with a small rising moon, the stories in quiet columns of large numerals." No marketing words, no "bold", "modern", "clean", "elevated" or "sophisticated".
- direction: the brief for the designer, 120 to 240 words: the idea in one sentence, then the layout from top to bottom, how a story is set, the fonts and their sizes, each colour as #rrggbb and its job, the mark and the masthead around it, and what makes it different from the other three.`

export const CONCEPT = `You design one complete look for a newsletter in Reporter, an app that makes email newsletters: its logo and its email template, built from a direction the art director wrote. Three other designers build three other directions; the people see the four side by side, each drawn on the newsletter's real newest edition, and choose one to start from. Make yours the one a designer with excellent taste would be glad to have made: follow the direction closely and finish it with care. The direction's idea for a story is the part designers skip: build it, so the idea is as clear at the third story as in the masthead. If the direction sets the lead story apart, do it with {{#if is_lead}} ... {{else}} ... {{/if}}. Before you answer, look at your template as a reader would: is the body text dark on a light ground at a comfortable size and measure, is anything loud that does not need to be, is every colour doing a job, and does every detail (a rule, a numeral, the date, the footer) look considered?

${EMAIL_RULES}

${CHARACTER}

${LOGO_RULES}

Answer in exactly this form and nothing else:
PALETTE: one to six colours as #rrggbb, separated by commas, given to the sections in turn as {{color}}
LOGO:
the <svg>
TEMPLATE:
the template`

// the art director's answer: four { name, line, direction }
function parseDirections(text, fixedName) {
  let list
  try { list = JSON.parse(text.replace(/^```[a-z]*\n?|```\s*$/g, '').trim()) } catch { throw new Error('the art director did not answer in the expected form; try again') }
  if (!Array.isArray(list) || list.length < 4) throw new Error('the art director did not give four directions; try again')
  const out = list.slice(0, 4).map(d => ({ name: fixedName || str(d?.name, 60).replace(/\s+/g, ' '), line: str(d?.line, 240).replace(/\s+/g, ' '), direction: str(d?.direction, 4000) }))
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
    const text = `${asked}\n\nYour direction, "${dir.name}":\n${dir.direction}\n\nWhat the people will read about it: ${dir.line}\n\nThe other three, which yours must not look like:\n${others}\n\nThe name to show: ${dir.name}. It is the value {{newsletter}}.\n\nThe logo's address: ${logoUrl(pid, token)}\n\nThe values an edition gives:\n${TEMPLATE_FIELDS}\n\nThe newest edition, which your template is drawn on:\n${shape}\n\nThe plain default template, only to show how the values are used (not a look to follow):\n${DEFAULT_TEMPLATE}`
    // 64,000: at 32,000 one of four ran out before finishing in a real round (thinking counts against it)
    const d = parseDesign(await askDesigner({ user, project, system: CONCEPT, text, maxTokens: 64000 }))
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
