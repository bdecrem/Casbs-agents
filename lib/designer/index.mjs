// The Designer's door: the one place design work is done, for every type that needs it (Bart, Dec 18: "we should have
// a designer skill that's available in all types of projects", "the user can say, tweak, request changes, and it's
// going to then use that ... we have specific information for designers about how to deslopify it. That should all be
// part of our designer skill."). Like lib/fideaux.mjs and lib/coding/index.mjs, a type uses it through the door and
// never copies it:
//   DESIGN_GUIDE          the standing rules (guide.mjs), for the system prompt of any call that makes something a
//                         person looks at (Reporter's designer, Builder)
//   askDesigner           the designer's call, on DESIGN_MODEL, metered as "design" (ask.mjs)
//   CHANGE_DESIGN         the agent tool change_design; Reporter's agent hands it on as it is
//   SHOW_TEMPLATES        the agent tool show_templates: the five templates on the sample edition (Designer on its own)
//   TOOLS, GUIDE          both tools, and the text about them for an agent's prompt
//   has, run, stepLine, ERROR_LINE, USAGE_STEP   for an agent's handlers (lib/parts.mjs, lib/reporter/agent.mjs)
// The work behind the tools is Reporter's email design: templates.mjs, concepts.mjs and edition.mjs in lib/reporter/.
import * as R from '../reporter/store.mjs'
import { changeDesign, draw, previewEdition } from '../reporter/edition.mjs'
import { proposeDesigns, countWords } from '../reporter/concepts.mjs'
import { SAMPLE_EDITION } from './sample.mjs'
export { DESIGN_GUIDE } from './guide.mjs'
export { askDesigner, DESIGN_MODEL, DESIGN_EFFORT } from './ask.mjs'
export { SAMPLE_EDITION }

export const CHANGE_DESIGN = { name: 'change_design', description: "Change how the email looks, starting from the design in force (the one chosen from the five, with its changes since). A designer makes a new email template from your design brief; the server tries it on the newest edition (or a sample edition when there is none) and refuses one that does not work in email, with the reason. The logo stays unless new_logo is set, and the picture at the top stays unless new_art or drop_art is set (it is drawn again by itself when a colour it stands on changes). A newsletter's current draft is drawn again in the new design.",
  input_schema: { type: 'object', properties: {
    brief: { type: 'string', description: 'What the people want: layout, colours, type size, what stands out, the mood' },
    images: { type: 'array', items: { type: 'string' }, description: 'Picture addresses a person gave in the conversation, if they want one (a header, a photograph)' },
    new_art: { type: 'boolean', description: 'When someone wants the picture at the top changed or replaced, or the drawings to fit their subject: the designer gets the drawing there is now and draws it again as the brief says. Put in the brief what it should show and what should stay' },
    drop_art: { type: 'boolean', description: 'Only when someone asked for no picture at the top' },
    new_logo: { type: 'boolean', description: 'Only when someone asked for a new logo' },
  }, required: ['brief'], additionalProperties: false } }
export const SHOW_TEMPLATES = { name: 'show_templates', description: "Show the Workshop's five email templates (Picked, Line, Lights On, Catalog, Press), each drawn on a sample edition with made-up stories and the project's name. They are shown under your answer, with a button to use one. Comes at once and costs nothing.",
  input_schema: { type: 'object', properties: {}, additionalProperties: false } }
export const TOOLS = [SHOW_TEMPLATES, CHANGE_DESIGN]
const NAMES = new Set(TOOLS.map(t => t.name))
export const has = name => NAMES.has(name)

export const GUIDE = `Designs. show_templates draws the Workshop's five email templates on a sample edition, shown under your answer; a person picks one there, so say in a sentence which one you would take and stop. change_design then changes the design in force with a design brief in words (layout, colours, type size, what stands out, and with new_art the picture at the top), through a designer who works under the Workshop's design rules; the server tries every template on the sample edition and refuses one that does not work in email, with the reason. Each change is shown in the conversation as the design now.`

// outside Reporter there is no draft to draw again, so a change is shown where it was asked: a round of one design, the
// new one on the sample edition (a newsletter's on its own stories, once the test found some), marked as the design in force (drawn as the five are, lib/views/designs.mjs)
function showChange(store, project, user, cid, brief) {
  const d = R.design(store)
  const from = d.concept_id ? R.concept(store, d.concept_id) : null
  const real = project.type === 'reporter' ? previewEdition(store) : null
  const html = draw(store, project, real || SAMPLE_EDITION, d, R.nameOf(store)).html
  return store.tx(() => {
    const rid = R.addRound(store, { cid, asked: { change: brief, ...(real ? {} : { sample: true }) }, editionN: 0, by: user.name })
    const c = R.addConcept(store, { roundId: rid, n: 1, name: from ? from.name : 'Your design', line: `Changed: ${brief.slice(0, 280)}`, direction: 'A change of design.', template: d.template, palette: d.palette, logoId: d.logo_id ?? null, html, pictures: d.pictures })
    R.markChosen(store, c, user.name)
    store.db.prepare('UPDATE designs SET concept_id = ? WHERE id = ?').run(c, d.id)
    return rid
  })
}

export async function run(name, input, ctx) {
  const { store, project, user, cid } = ctx
  if (name === 'show_templates') {
    const r = await proposeDesigns({ store, project, user, cid, input: {}, edition: SAMPLE_EDITION })
    ctx.made.push({ designs: r.made })
    return r
  }
  if (name === 'change_design') {
    const r = await changeDesign({ store, project, user, cid, input })
    // a newsletter shows the change on its draft; before there is one, on a sample, as in the other projects
    const round = r.redrawn ? null : showChange(store, project, user, cid, String(input.brief ?? '').trim())
    ctx.made.push({ design: true, redrawn: r.redrawn })
    return round ? { ...r, round, note: 'The new design is shown under your answer. Do not describe it at length.' } : r
  }
  throw new Error(`unknown tool ${name}`)
}

// the line on the page for a call that worked: a design round is drawn after the steps that made it
export function stepLine(c, out, ctx) {
  if (c.name === 'show_templates') return { text: `Showed ${countWords(out.made)} ${out.made === 1 ? 'design' : 'designs'} to choose from.`, title: '', href: `${ctx.project.path}/chat/${ctx.cid}#designs-${out.round}`, round: out.round }
  if (out.round) return { text: 'Changed the design.', title: '', href: `${ctx.project.path}/chat/${ctx.cid}#designs-${out.round}`, round: out.round }
  return out.redrawn ? { text: 'Changed the design.', href: `${ctx.project.path}/editions/${out.redrawn}` } : 'Changed the design.'
}
export const ERROR_LINE = { show_templates: 'The designs were not shown.', change_design: 'The design was not changed.' }
export const USAGE_STEP = {}
