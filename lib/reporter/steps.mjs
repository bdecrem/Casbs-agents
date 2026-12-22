// Where a newsletter stands. Bart, Dec 17, 2026, after the Reporter went from his first message straight to a draft:
// "I was never shown a proposed list of sources. (2) i was never shown "yes i can do this, there's enough new stories
// based on a prelimiary test" or whatever (3) we never discussed format (how long should the summaires be? featured
// stories and a few short links? etc etc (4) i was never asked to discuss design (and name) - instead if just created a
// first draft of the newsletter. that's all wrong. FIX."
//
// So the steps are kept here, in code, from what the project already holds, and the tools that make an edition or the
// five designs refuse with the step that is missing. A prompt line alone failed. The steps, in order:
//   about    the brief's "what it is and who reads it"
//   when     a schedule a member approved (schedule.mjs)
//   sources  at least one search a member approved
//   test     a supply test (find_stories with trial) that ran to its end; its count is shown here and told to the people
//   format   a format the agent proposed and a member approved (propose_format; saved to the brief's mix and writing)
//   name     the brief's name (or the name of the design a member started from)
//   design   a design in force (one of the five a member started from, or one made with change_design)
// An edition needs all seven; the five designs need about, sources, test and format. A person can pass a step only in
// their own words (skip_step: the words must be in their last message), and that is kept with who and when. A project
// that has sent an edition (one marked final) counts every step as settled, so a newsletter already going out keeps
// working as it was. A draft alone does not: Bart's own project had only the draft made by skipping the steps.
import * as R from './store.mjs'
import * as fideaux from '../fideaux.mjs'
import { jobById } from '../jobs.mjs'
import { scheduleOf, ruleWords, view as scheduleView } from './schedule.mjs'
import { rangeWords } from './edition.mjs'

export const STEPS = [
  { key: 'about', label: 'What it is and who reads it', todo: 'agree with the people what the newsletter is about and who reads it, and save it in the brief' },
  { key: 'when', label: 'When it comes out', todo: 'agree the days and the hour and propose the schedule; a member approves it' },
  { key: 'sources', label: 'Where the stories come from', todo: 'propose the searches; a member approves them' },
  { key: 'test', label: 'A test of how many stories there are', todo: 'run the approved searches once as a test (find_stories with trial) and tell the people how many stories fit' },
  { key: 'format', label: 'The format', todo: 'agree how many stories, how long each summary is, what is featured, the sections and the tone, and propose it (propose_format); a member approves it' },
  { key: 'name', label: 'The name', todo: 'agree the newsletter\'s name and save it in the brief' },
  { key: 'design', label: 'The design', todo: 'make the five designs and let the people choose one' },
]
const LABEL = Object.fromEntries(STEPS.map(s => [s.key, s.label]))
export const NEEDS = { edition: STEPS.map(s => s.key), designs: ['about', 'sources', 'test', 'format'] }

const json = (store, key, empty) => { const r = store.get(key); try { return r ? JSON.parse(r.value) : empty } catch { return empty } }
export const skips = store => json(store, 'reporter_skips', {})
export const testJobs = store => json(store, 'reporter_test_jobs', [])
export const formatOk = store => json(store, 'reporter_format', null)
export function noteTest(store, jobId, by) { store.set('reporter_test_jobs', JSON.stringify([...testJobs(store), jobId]), by) }

// the steps as they stand: [{ key, label, state: 'done' | 'skipped' | 'todo', detail }]
export function stepsOf(store, project) {
  const hasEdition = !!store.db.prepare("SELECT 1 FROM editions WHERE status = 'final' LIMIT 1").get()
  const sk = skips(store)
  const brief = Object.fromEntries(R.brief(store).map(p => [p.part, p.text]))
  // the first line, cut after a word
  const first = t => { const l = String(t || '').split('\n')[0].trim(); return l.length <= 160 ? l : `${l.slice(0, 160).replace(/[\s,;:.]+\S*$/, '')}…` }
  const done = {}
  if (brief.about) done.about = first(brief.about)
  const s = scheduleOf(project.id)
  if (s && s.status !== 'stopped') done.when = `${ruleWords(s)}${s.status === 'paused' ? ', paused' : ''}`
  const approved = R.approvedSearches(store)
  if (approved.length) done.sources = `${approved.length} ${approved.length === 1 ? 'source' : 'sources'}`
  const test = testJobs(store).map(jobById).filter(j => j && j.status === 'done').at(-1)
  if (test) {
    const c = fideaux.storyCounts(store, test)
    const n = c.by_day.reduce((a, d) => a + d.found, 0)
    done.test = `${n} ${n === 1 ? 'story' : 'stories'} from ${rangeWords(c.since, c.until)}`
  }
  if (formatOk(store)) done.format = first(brief.mix) || 'agreed'
  const name = R.nameOf(store)
  if (name) done.name = name
  const d = R.design(store)
  if (d) done.design = d.concept_id ? (R.concept(store, d.concept_id)?.name || 'chosen') : 'chosen'
  return STEPS.map(st => done[st.key] != null ? { key: st.key, label: st.label, state: 'done', detail: done[st.key] }
    : hasEdition ? { key: st.key, label: st.label, state: 'done', detail: '' }
    : sk[st.key] ? { key: st.key, label: st.label, state: 'skipped', detail: `${sk[st.key].by}: “${sk[st.key].words}”` }
    : { key: st.key, label: st.label, state: 'todo', detail: '' })
}
export const settled = (store, project) => stepsOf(store, project).every(s => s.state !== 'todo')

// where the newsletter stands, for the line beside its name over the conversation: the step it is at, then when the next
// edition comes. { text, href }, or null
export function whereNow(store, project) {
  const st = stepsOf(store, project), i = st.findIndex(s => s.state === 'todo')
  if (i >= 0) return { text: `Step ${i + 1} of ${st.length}: ${st[i].label[0].toLowerCase()}${st[i].label.slice(1)}`, href: `${project.path}/brief` }
  const v = scheduleView(project)
  return v?.next ? { text: `Next edition: ${v.next}`, href: `${project.path}/editions` } : v?.status === 'paused' ? { text: 'Paused', href: `${project.path}/editions` } : null
}

// refuse a tool called before its steps: the first missing one, named, with what to do
export function need(store, project, what) {
  const open = stepsOf(store, project).filter(s => NEEDS[what].includes(s.key) && s.state === 'todo')
  if (!open.length) return
  const st = STEPS.find(x => x.key === open[0].key)
  throw new Error(`not yet: ${what === 'edition' ? 'an edition' : 'the five designs'} come${what === 'edition' ? 's' : ''} only after the steps are settled with the people, and "${st.label}" is not settled. Next: ${st.todo}. Still open: ${open.map(s => LABEL[s.key].toLowerCase()).join('; ')}. A step is passed over only when a person asks for that in their own words (skip_step).`)
}

// a design was just chosen and there is no edition yet: the people are asked for tweaks before the first draft, so it waits
// for their next words. Their choice itself (the button's message, or the message a design was picked from) is not them.
export function needTweaks(store, cid) {
  const d = R.design(store)
  if (!d || R.editions(store).length || !d.brief.startsWith('Started from the design')) return
  const last = store.db.prepare("SELECT shown, created_at FROM messages WHERE conversation_id = ? AND role = 'user' AND kind = 'said' AND author <> 'Reporter' ORDER BY id DESC LIMIT 1").get(cid)
  if (last && last.created_at > d.created_at && !/^I chose the design "/.test(last.shown || '')) return
  throw new Error('not yet: they have just chosen the design. Ask whether they want any tweaks to it before the first draft, and end your answer there')
}

// the agent records a person's own words passing over steps; the words must be in that person's last message
export function skip(store, cid, steps, words) {
  const keys = [...new Set((Array.isArray(steps) ? steps : [steps]).map(String))]
  if (!keys.length || keys.some(k => !LABEL[k])) throw new Error(`name the steps to pass over: ${STEPS.map(s => s.key).join(', ')}`)
  const w = String(words || '').replace(/\s+/g, ' ').trim()
  if (w.length < 3) throw new Error('give the person\'s own words that ask to pass over these steps')
  const last = store.db.prepare("SELECT author, shown FROM messages WHERE conversation_id = ? AND role = 'user' AND kind = 'said' AND author <> 'Reporter' ORDER BY id DESC LIMIT 1").get(cid)
  const said = String(last?.shown || '').replace(/\s+/g, ' ').toLowerCase()
  if (!last || !said.includes(w.toLowerCase())) throw new Error('those words are not in the last message a person wrote; a step is passed over only when a person asks for it')
  const sk = skips(store)
  for (const k of keys) sk[k] = { by: last.author, words: w.slice(0, 300), at: new Date().toISOString() }
  store.set('reporter_skips', JSON.stringify(sk), last.author)
  store.addNote(`${last.author} asked to pass over: ${keys.map(k => LABEL[k].toLowerCase()).join('; ')} (“${w.slice(0, 300)}”).`)
  return keys.map(k => LABEL[k])
}

// for the agent, with the brief: where the newsletter stands and what comes next
export function standingLine(store, project) {
  const st = stepsOf(store, project)
  const next = st.find(s => s.state === 'todo')
  const lines = st.map(s => `- ${s.label}: ${s.state === 'done' ? `settled${s.detail ? ` (${s.detail})` : ''}` : s.state === 'skipped' ? `passed over at a person's request (${s.detail})` : 'not settled'}`)
  return `Where the newsletter stands, step by step:\n${lines.join('\n')}\n${next ? `Next: ${STEPS.find(x => x.key === next.key).todo}. Settle the steps in this order, one at a time, each shown to the people and settled with them before the next. No edition before all of them.` : 'Every step is settled.'}`
}

// a proposed format: the agent proposes, a member approves; it goes into the brief's mix (and writing)
export function proposeFormat({ store, cid, input }) {
  const mix = String(input.mix ?? '').replace(/\r/g, '').trim(), writing = String(input.writing ?? '').replace(/\r/g, '').trim()
  if (!mix) throw new Error('give the format: how many stories, which are featured, how long each summary is, the sections')
  if (mix.length > R.PART_CHARS || writing.length > R.PART_CHARS) throw new Error(`keep each part under ${R.PART_CHARS} characters`)
  return store.addProposal({ conversation_id: cid, title: 'The format', kind: 'format', why: null, spec: { mix, writing: writing || null } })
}
export const formatProposal = (store, id) => { const p = store.db.prepare("SELECT * FROM proposals WHERE kind = 'format' AND id = ?").get(Number(id)); return p ? { ...p, spec: JSON.parse(p.spec) } : null }
export function approveFormat(store, p, by) {
  store.tx(() => {
    store.decideProposal(p.id, true, by)
    R.setPart(store, 'mix', p.spec.mix, by)
    if (p.spec.writing) R.setPart(store, 'writing', p.spec.writing, by)
    store.set('reporter_format', JSON.stringify({ proposal: p.id, by }), by)
  })
  store.addNote(`${by} approved the format; it is in the brief (the mix${p.spec.writing ? ' and the writing rules' : ''}).`)
}
