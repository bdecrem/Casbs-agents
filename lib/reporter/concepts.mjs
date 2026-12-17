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
import { EMAIL_RULES, CHARACTER, LOGO_RULES, editionShape, parseDesign, askDesigner, designProblem, draw, redrawDraft, previewEdition } from './edition.mjs'
import { prepareLogo, keepLogo, logoUrl, newToken, KINDS } from './logo.mjs'
import { overLimit } from '../projects.mjs'

const str = (v, n) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n)
const WORDS = ['none', 'one', 'two', 'three', 'four']
export const countWords = n => WORDS[n] || String(n)

export const DIRECTOR = `You are the art director of Reporter, an app that makes email newsletters. A newsletter needs its look, and the people making it will choose one of four. You set the four directions; four designers then each build one of them whole: a name, a logo, a masthead picture, perhaps a small ornament, and an email template, drawn on the newsletter's real newest edition, shown side by side.

You get what the newsletter is and who reads it, its tone, anything the people said about the look, its name if they have settled one, and its newest edition: the sections, how many stories each, and the headlines.

The standard, in the words of the app's owner: "We need fun and sparkly but sophisticated", and "more artistic / sophisticated - like something an Apple designer would do after hours - not stiff like Apple but excellent taste like a wwdc award winning app". Think of the apps that win Apple's design award for delight: rich, playful, full of small moments of pleasure, and every one of them obviously made by someone with taste. Two earlier tries failed him in opposite ways: full fields of primary colour with black boxes and big numbers in circles were "too loud" and "amateur"; white pages with one small accent and tiny marks were "way too boring". Aim between and above both: delight with craft. A design that is merely correct fails.

The instruments each design has:
- A masthead picture: an illustration up to the full width of the email (up to 600 by 260 pixels), drawn as SVG with gradients, translucent layered shapes and light. This is where the sparkle lives: a small scene or pattern made for this newsletter and its subject (for night work: a sky turning from ink to dawn over a hospital roofline, a scatter of stars that are also tiny pills or clock faces, a moon made of layered translucent discs, warm windows lit in a dark block); the name may be set into it or beside it in the email's own type.
- A logo: a small, exact mark that could be an app icon, rich enough to enjoy (layered shapes, a gradient, one clever turn), from the subject or the readers.
- Perhaps one small ornament, repeated: a divider between stories or a marker beside each one that carries the idea (a moon that waxes, a star, a sun a little higher each time); a design may also do this with type and colour alone.
- Colour with richness: jewel and candy tones chosen as a set, two or three colours that sing together plus a neutral (a deep teal with coral and butter yellow; a midnight blue with tangerine and pale gold; a raspberry with mint and ink; a cobalt with peach and white), tinted grounds behind parts, coloured headlines, a coloured numeral set big and beautifully, rounded shapes, generous contrast of scale. Not primaries straight from the tube, and not grey restraint either.
- Typography with presence: the name large, headlines that are a pleasure to read, a comfortable body (16 to 17 pixels, line height about 1.6, dark on a light ground), at most two families.
- Wit: each design has one idea, carried through from the masthead to the footer, and big enough to enjoy at a glance (the story numbers as the hours of a night shift, the night lightening to morning as the stories go on, a roster where the stories fill the days). Small and pale is not enough: the reader should get it in a second and smile.

Four really different ideas: each differs from the other three in its idea and scene, how a story is set, its palette and its type. One of the four may be dark and glowing (a deep night with lit colour); the stories' body text then sits on a lighter panel or is light on a truly dark ground, never on a bright colour.

Type, only from the families email programs really have: Georgia, 'Palatino Linotype', 'Times New Roman', Helvetica, Arial, Verdana, 'Trebuchet MS', Tahoma, 'Lucida Sans Unicode', 'Courier New'. Avoid Impact and 'Arial Black'. In the pictures, text may use Arial, Helvetica, Georgia, Verdana, 'Trebuchet MS', 'Courier New' or 'Times New Roman'.

Never: full-bleed fields of pure primary blue, red or yellow; black boxes with neon type; white or light body text on a saturated field; numbers in plain coloured circles or tiles as the whole idea; cartoon clip-art (faces, mascots, a sticker of an owl); a cream, beige or ivory page, or an editorial serif with terracotta, clay, sage, ochre or mustard (the look every AI-made page has); navy with amber or gold as the "serious newsletter"; purple or indigo as the main colour, and purple gradients; a coloured bar down the side of a story or along the top of a box; a grid of identical rounded cards; badges, small labels above headings, text in capitals with letter-spacing or small capitals.

Each direction must look finished on this newsletter's real newest edition, whatever it holds: when it has a single section, a colour per section shows one colour, so a direction cannot rest on that. The edition's first story can be told apart from the rest (is_lead). The email must still read with pictures off.

The name. If the newsletter has a name, all four use it exactly as it is. If not, give each direction a name of its own: one to three words, easy to say aloud, right for the subject and the readers, with warmth or wit, no pun that needs explaining, nothing that sounds like a software product, and no two alike.

Answer with only a JSON array of four objects and nothing else, no code fence, in this form:
[{"name": "...", "line": "...", "direction": "..."}, ...]
- name: as above.
- line: one sentence of at most 18 words for the people choosing, in plain words, saying what the look is, e.g. "A night sky turning to dawn over the ward, each story a window lighting up." No marketing words, no "bold", "modern", "clean", "elevated" or "sophisticated".
- direction: the brief for the designer, 150 to 280 words: the idea in one sentence; the masthead picture (what is in it, its size, its colours and gradients, where the name goes); the logo; the ornament if any; the layout from top to bottom and how a story is set; the fonts and sizes; each colour as #rrggbb and its job; what makes it different from the other three.`

export const CONCEPT = `You design one complete look for a newsletter in Reporter, an app that makes email newsletters: its logo, its masthead picture, perhaps an ornament, and its email template, built from a direction the art director wrote. Three other designers build three other directions; the people see the four side by side, each drawn on the newsletter's real newest edition, and choose one to start from. The owner wants it "fun and sparkly but sophisticated": the kind of delight with craft that wins Apple's design award. Follow the direction closely and finish it with care: the picture is a real small illustration (layers, gradients, light, a scene), not a few flat shapes; the idea is as clear at the third story as in the masthead; every detail (a numeral, a rule, the date, the footer) is a small pleasure. If the direction sets the lead story apart, do it with {{#if is_lead}} ... {{else}} ... {{/if}}. Before you answer, look at your email as a reader would in the first second: does it delight, does it sparkle, would a designer with excellent taste be proud of it? Merely correct is a failure; so is loud.

${EMAIL_RULES}

${CHARACTER}

${LOGO_RULES}

Answer in exactly this form and nothing else (ART and ORNAMENT only when you draw them; a masthead picture is expected):
PALETTE: one to six colours as #rrggbb, separated by commas, given to the sections in turn as {{color}}
LOGO:
the <svg>
ART:
the <svg>
ORNAMENT:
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
  // drawn on the newest edition; before the first one, on a preview of real stories the searches found
  const newest = R.editions(store)[0]
  const ed = newest ? R.edition(store, newest.n) : previewEdition(store)
  if (!ed) throw new Error('there is no edition yet and no story with kept text to draw the designs on; run the test of the searches first')
  const limit = overLimit(user)
  if (limit) throw new Error(limit)
  const fixedName = R.nameOf(store)
  const shape = editionShape(ed)
  const asked = `What the newsletter is and who reads it:\n${about}\n\nIts tone:\n${tone || '(not said)'}\n\nWhat the people said about the look:\n${look || '(nothing yet)'}\n\n${fixedName ? `Its name, settled: ${fixedName}` : 'It has no name yet.'}`
  const directions = parseDirections(await askDesigner({ user, project, system: DIRECTOR, text: `${asked}\n\n${!ed.preview ? `The newest edition (number ${ed.n})` : 'A preview with real stories (there is no edition yet)'}:\n${shape}`, maxTokens: 16000 }), fixedName)

  // the four, side by side
  const pid = project.public_id
  const tried = await Promise.allSettled(directions.map(async (dir, i) => {
    const tokens = { logo: newToken(), art: newToken(), ornament: newToken() }
    const others = directions.filter((_, j) => j !== i).map(o => `- ${o.name}: ${o.line}`).join('\n')
    const text = `${asked}\n\nYour direction, "${dir.name}":\n${dir.direction}\n\nWhat the people will read about it: ${dir.line}\n\nThe other three, which yours must not look like:\n${others}\n\nThe name to show: ${dir.name}. It is the value {{newsletter}}.\n\nThe pictures' addresses: the logo ${logoUrl(pid, tokens.logo)}; the masthead picture, if you draw one, ${logoUrl(pid, tokens.art)}; the ornament, if you draw one, ${logoUrl(pid, tokens.ornament)}\n\nThe values an edition gives:\n${TEMPLATE_FIELDS}\n\nThe newest edition, which your template is drawn on:\n${shape}\n\nThe plain default template, only to show how the values are used (not a look to follow):\n${DEFAULT_TEMPLATE}`
    // 64,000: at 32,000 one of four ran out before finishing in a real round (thinking counts against it). A design the
    // server refuses (a colour's contrast, a picture, the template) goes back to its designer once, with the reason.
    const attempt = async answer => {
      const d = parseDesign(answer)
      if (!d.logo) return { why: 'no logo was drawn' }
      const pics = {}
      for (const role of ['logo', 'art', 'ornament']) {
        if (!d[role]) continue
        try { pics[role] = { ...(await prepareLogo(d[role], role)), token: tokens[role] } } catch (e) { return { why: `its ${KINDS[role].what.replace(/^the /, '')} was refused: ${e.message}` } }
      }
      const others2 = ['art', 'ornament'].filter(r => pics[r]).map(role => ({ role, ...pics[role], what: KINDS[role].what }))
      const problem = designProblem(store, project, d, ed, [pics.logo, ...others2].map(p => logoUrl(pid, p.token)), pics.logo, dir.name, others2)
      return problem ? { why: `its template was refused: ${problem}` } : { d, pics, others2 }
    }
    const first = await askDesigner({ user, project, system: CONCEPT, text, maxTokens: 64000 })
    let got = await attempt(first)
    if (got.why) {
      const again = await askDesigner({ user, project, system: CONCEPT, maxTokens: 64000, before: [{ role: 'user', text }, { role: 'assistant', text: first }],
        text: `The server refused this design: ${got.why}. Answer again in full, in the same form, with that fixed and everything else kept.` })
      got = await attempt(again)
      if (got.why) throw new Error(got.why)
    }
    const { d, pics, others2 } = got
    return { dir, d, pics, others: others2, html: draw(store, project, ed, { ...d, id: null }, dir.name).html }
  }))
  const made = tried.filter(t => t.status === 'fulfilled').map(t => t.value)
  const notMade = tried.map((t, i) => t.status === 'rejected' ? { name: directions[i].name, why: String(t.reason?.message || t.reason) } : null).filter(Boolean)
  if (!made.length) throw new Error(`none of the four designs could be made: ${notMade.map(x => `${x.name}: ${x.why}`).join('; ')}`)
  const round = store.tx(() => {
    const rid = R.addRound(store, { cid, asked: { about, tone, look, name: fixedName }, editionN: ed.preview ? 0 : ed.n, by: user.name })
    made.forEach((m, i) => {
      const logo = keepLogo(store, m.pics.logo.token, m.pics.logo)
      const pictures = m.others.map(p => ({ role: p.role, id: keepLogo(store, p.token, p).id }))
      R.addConcept(store, { roundId: rid, n: i + 1, name: m.dir.name, line: m.dir.line, direction: m.dir.direction, template: m.d.template, palette: m.d.palette, logoId: logo.id, html: m.html, pictures })
    })
    return rid
  })
  return { round, made: made.length, ...(notMade.length ? { not_made: notMade } : {}), edition: ed.preview ? null : ed.n, designs: made.map((m, i) => ({ n: i + 1, name: m.dir.name, line: m.dir.line })),
    note: `They are shown side by side in the conversation, each drawn on ${!ed.preview ? `edition ${ed.n}` : 'a preview of real stories'}, with "Start from this one". Do not describe them at length; ask which one to start from.${notMade.length ? ' Say plainly, in one sentence, that the others could not be made.' : ''}` }
}

// "Start from this one": the concept becomes the design, its name goes into the brief when there was none, the newest
// draft is drawn again in it. Returns { name, tookName, redrawn }.
export function chooseConcept({ store, project, user, c }) {
  const tookName = !R.nameOf(store)
  store.tx(() => {
    const extra = c.pictures.map(p => store.db.prepare('SELECT token FROM logos WHERE id = ?').get(p.id)).filter(Boolean).map(l => logoUrl(project.public_id, l.token))
    R.addDesign(store, { template: c.template, palette: c.palette, images: [logoUrl(project.public_id, c.logo_token), ...extra], brief: `Started from the design "${c.name}": ${c.line}`, by: user.name, logoId: c.logo_id, conceptId: c.id, pictures: c.pictures })
    if (tookName) R.setPart(store, 'name', c.name)
    R.markChosen(store, c.id, user.name)
  })
  const redrawn = redrawDraft(store, project, `${user.name} (chose a design)`)
  store.addNote(`${user.name} chose the design "${c.name}" (${countWords(c.n)} of the ${countWords(R.conceptsOf(store, c.round_id).length)} shown) to start from${tookName ? `; its name, ${c.name}, is now the newsletter's name in the brief` : ''}${redrawn ? `; edition ${redrawn} is drawn again in it` : ''}. Work on this design with their notes from now on.`)
  return { name: c.name, tookName, redrawn }
}
