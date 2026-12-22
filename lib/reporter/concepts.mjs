// The five designs to choose from: the Workshop's own templates (templates.mjs). Bart, Dec 17: "in misc/newsletter.zip
// we have 4 new design templates ... this is for the Reporter agent, and it replaces the 4 current templates." Until
// then an art director and four designers on the design model drew four new looks each time, with a logo and a
// masthead picture (Dec 16, git history before this commit). Now each of the five templates is drawn on the
// newsletter's newest edition with its own name: no model is called, it costs nothing and comes at once. Once someone
// starts from one, change_design works on it with the designer as before.
import * as R from './store.mjs'
import { draw, previewEdition, redrawDraft } from './edition.mjs'
import { logoUrl } from './logo.mjs'
import { TEMPLATES } from './templates.mjs'

const str = (v, n) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n)
const WORDS = ['none', 'one', 'two', 'three', 'four', 'five']
export const countWords = n => WORDS[n] || String(n)

// propose_designs: the five on the newest edition. Returns what the agent is told. edition: another edition to
// draw them on (the Designer's show_templates gives its sample edition, lib/designer/)
export async function proposeDesigns({ store, project, user, cid, input = {}, edition = null }) {
  const about = str(input.about, 3000), tone = str(input.tone, 1500), look = str(input.look, 3000)
  // drawn on the newest edition; before the first one, on a preview of real stories the searches found
  const newest = edition ? null : R.editions(store)[0]
  const ed = edition ? { ...edition, preview: true, sample: true } : newest ? R.edition(store, newest.n) : previewEdition(store)
  if (!ed) throw new Error('there is no edition yet and no story with kept text to draw the designs on; run the test of the searches first')
  const name = R.nameOf(store)
  const drawn = TEMPLATES.map(t => ({ t, html: draw(store, project, ed, { template: t.template, palette: t.palette, id: null }, name).html }))
  const round = store.tx(() => {
    const rid = R.addRound(store, { cid, asked: { about, tone, look, name, ...(ed.sample ? { sample: true } : {}) }, editionN: ed.preview ? 0 : ed.n, by: user.name })
    drawn.forEach(({ t, html }, i) => R.addConcept(store, { roundId: rid, n: i + 1, name: t.name, line: t.line, direction: `The Workshop's template "${t.name}".`, template: t.template, palette: t.palette, logoId: null, html, pictures: [] }))
    return rid
  })
  return { round, made: drawn.length, edition: ed.preview ? null : ed.n, designs: drawn.map(({ t }, i) => ({ n: i + 1, name: t.name, line: t.line })),
    note: `They are shown under your answer, each drawn on ${!ed.preview ? `edition ${ed.n}` : ed.sample ? 'a sample edition with made-up stories' : 'a preview of real stories'}, with a button to use one. Do not describe them at length: say which one you would take and why, and stop there.` }
}

// A design is chosen (its button, or its name in the conversation): the design in force becomes this one, and the newest draft is drawn again in it. The name of
// a design (Index, Line ...) is never the newsletter's name. Returns { name, redrawn }.
export function chooseConcept({ store, project, user, c }) {
  store.tx(() => {
    const extra = c.pictures.map(p => store.db.prepare('SELECT token FROM logos WHERE id = ?').get(p.id)).filter(Boolean).map(l => logoUrl(project.public_id, l.token))
    R.addDesign(store, { template: c.template, palette: c.palette, images: [...(c.logo_token ? [logoUrl(project.public_id, c.logo_token)] : []), ...extra], brief: `Started from the design "${c.name}": ${c.line}`, by: user.name, logoId: c.logo_id ?? null, conceptId: c.id, pictures: c.pictures })
    R.markChosen(store, c.id, user.name)
  })
  const redrawn = redrawDraft(store, project, `${user.name} (chose a design)`)
  store.addNote(`${user.name} chose the design "${c.name}" (${countWords(c.n)} of the ${countWords(R.conceptsOf(store, c.round_id).length)} shown) to start from${redrawn ? `; edition ${redrawn} is drawn again in it` : ''}. Work on this design with their notes from now on.`)
  return { name: c.name, tookName: false, redrawn }
}
