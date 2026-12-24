// The parts on their own (Fideaux, Document coding, Validation, Designer), for the owners of the site.
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DATA, ORIGIN, fake, addTo, step, has, expect } from './world.mjs'
import { O, M, N, lastCall } from './researcher.mjs'
import { waitFor } from './collecting.mjs'
import { designCalls } from './reporter-design.mjs'
import { STATUTES, CODING } from './coding.mjs'

// ---- the parts on their own, for the site's owners only (lib/parts.mjs; Luke, Dec 17)
const PART_TOOLS = {
  fideaux: ['propose_finding_papers', 'ask_for_key', 'start_finding_papers', 'propose_fetching_list', 'start_fetching_list', 'find_stories', 'stories_found', 'list_jobs', 'library_overview', 'upload_report', 'search_library', 'read_document', 'list_outputs'],
  coding: ['propose_coding', 'start_coding', 'list_jobs', 'library_overview', 'upload_report', 'search_library', 'read_document', 'list_outputs'],
  validation: ['compare_with_human_codes', 'propose_coding', 'start_coding', 'list_jobs', 'library_overview', 'upload_report', 'search_library', 'read_document', 'list_outputs'],
  designer: ['show_templates', 'change_design', 'list_jobs', 'library_overview', 'upload_report', 'search_library', 'read_document', 'list_outputs'],
}
const partAt = {}
await step('parts: a member\'s New project page offers no part and never says Fideaux; a member cannot start one, also by a direct POST', async () => {
  const page = await M.get('/new')
  expect(page.status === 200 && !/fideaux/i.test(page.html) && !has(page, 'Document coding') && !has(page, 'value="validation"') && !has(page, 'value="designer"') && !has(page, 'Advanced project options'), 'a member sees the parts')
  for (const type of Object.keys(PART_TOOLS)) {
    const r = await M.post('/new', { type, name: `Sneaky ${type}` })
    expect(r.status === 404, `a member started a ${type} project: ${r.status}`)
  }
  const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'), { readOnly: true })
  const made = main.prepare("SELECT count(*) AS n FROM projects WHERE type IN ('fideaux', 'coding', 'validation', 'designer')").get().n
  main.close()
  expect(made === 0, `${made} part projects exist`)
})
await step('parts: an owner starts each part as a project and runs one call through it, with that part\'s tools and the Library\'s only', async () => {
  const page = await O.get('/new')
  expect(has(page, 'Advanced project options') && has(page, 'value="fideaux"') && has(page, 'Fideaux') && has(page, 'Document coding') && has(page, 'Validation'), 'the owner does not see the parts')
  for (const [type, name] of [['fideaux', 'Fideaux trial'], ['coding', 'Coding trial'], ['validation', 'Validation trial']]) {
    await O.get('/new')
    const r = await O.submit('/new', { type, name })
    expect(/^\/olga[\w-]*\/[\w-]+-trial$/.test(r.at) && has(r, 'Write to me') && !has(r, 'What do you want to find out?'), `${type}: ended at ${r.at}`)
    partAt[type] = r.at
  }
  // Fideaux: a story search over the stand-in's OpenAlex
  await O.get(partAt.fideaux)
  const f = await O.submit(`${partAt.fideaux}/send`, { text: `do find_stories ${JSON.stringify({ searches: [{ service: 'openalex', label: 'OpenAlex: quays', query: 'quay' }], since: '2026-11-01', until: '2026-11-07' })}` })
  const fcall = lastCall()
  expect(/^You are Fideaux, one part of The Workshop/.test(fcall.system[1].text) && JSON.stringify(fcall.tools.map(t => t.name)) === JSON.stringify(PART_TOOLS.fideaux), `Fideaux's tools: ${fcall.tools.map(t => t.name).join(', ')}`)
  expect(has(f, 'Started a story search.') && has(f, 'Done (find_stories)'), 'the story search did not start')
  const n = Number(f.html.match(/&quot;job&quot;:(\d+)/)?.[1])
  const job = await waitFor(O, `${partAt.fideaux}/jobs/${n}`, /Finished|Failed/)
  expect(job.status === 200 && has(job, 'OpenAlex: quays'), 'the story search\'s job page')
  // Document coding: proposing a coding of an uploaded statute
  await O.get(`${partAt.coding}/library`)
  await O.upload(`${partAt.coding}/library/upload`, STATUTES.slice(0, 2))
  await O.get(partAt.coding)
  const c = await O.submit(`${partAt.coding}/send`, { text: `do propose_coding ${JSON.stringify(CODING)}` })
  const ccall = lastCall()
  expect(/^You are Document coding, one part/.test(ccall.system[1].text) && JSON.stringify(ccall.tools.map(t => t.name)) === JSON.stringify(PART_TOOLS.coding), `coding's tools: ${ccall.tools.map(t => t.name).join(', ')}`)
  expect(has(c, 'Proposed coding the documents.') && has(c, 'Each of 2 documents') && /\/sources\/\d+\/approve"/.test(c.html), 'the coding was not proposed with its buttons')
  // Validation: what is in the library
  await O.get(partAt.validation)
  const v = await O.submit(`${partAt.validation}/send`, { text: 'do library_overview {}' })
  const vcall = lastCall()
  expect(/^You are Validation, one part/.test(vcall.system[1].text) && JSON.stringify(vcall.tools.map(t => t.name)) === JSON.stringify(PART_TOOLS.validation), `validation's tools: ${vcall.tools.map(t => t.name).join(', ')}`)
  expect(has(v, 'Looked at what is in the library.'), 'the library was not looked at')
  // the pages a part has, and those it has not
  for (const sub of ['/library', '/outputs', '/settings', `/jobs/${n}`]) expect((await O.get(`${partAt.fideaux}${sub}`)).status === 200, `${sub} does not answer`)
  for (const sub of ['/decisions', '/editions', '/brief', '/refs', '/plan/sign']) expect((await O.get(`${partAt.fideaux}${sub}`)).status === 404, `${sub} answers on a part`)
  const rail = (await O.get(`${partAt.coding}/library`)).html.match(/<nav class="rail-nav[\s\S]*?<\/nav>/)?.[0] || ''
  expect(rail.includes('class="p open"') && rail.includes('>Library<') && rail.includes('>Outputs<') && !rail.includes('Notebook'), 'the rail of a part')
})
await step('parts: a member added to a part\'s project still cannot see it, open it or send to it, by its address or a direct POST', async () => {
  const j = await addTo(O, partAt.coding, M, 'mo@example.org')
  expect(j.at === '/mo-member', `the member ended at ${j.at}`)
  const s = await O.get(`${partAt.coding}/settings`)
  expect(has(s, 'Mo Member') && has(s, 'Only owners of the site can own this kind of project.') && !has(s, 'name="stay"'), 'it can be given to someone who cannot open it')
  for (const sub of ['', '/library', '/outputs', '/settings', '/chat/1']) expect((await M.get(`${partAt.coding}${sub}`)).status === 404, `a member opened ${sub || 'the project'}`)
  expect((await M.post(`${partAt.coding}/send`, { text: 'hello' })).status === 404, 'a member could send')
  expect((await N.get(partAt.fideaux)).status === 404, 'an outsider opened a part')
  const home = await M.get('/mo-member'), olga = await M.get(`/${partAt.coding.split('/')[1]}`)
  expect(!has(home, 'Coding trial') && !has(olga, 'Coding trial') && !/fideaux|Fideaux trial/i.test(home.html + olga.html), 'a member\'s pages list a part')
  const me = JSON.parse((await M.get('/api/me')).html)
  expect(!me.projects.some(p => ['fideaux', 'coding', 'validation', 'designer'].includes(p.type)), 'a member\'s /api/me lists a part')
  expect((await M.get(`/api/p${partAt.coding}`)).status === 404, 'a member read a part through the apps\' address')
})

// ---- the Designer (lib/designer/): its own part, and the one door Reporter and Builder take their design work from
await step('Designer: one definition of change_design for Reporter and the part; the guide is in the designer\'s prompt and Builder\'s; Researcher has neither', async () => {
  process.env.CASBS_AGENTS_ORIGIN = ORIGIN; process.env.CASBS_AGENTS_DATA = DATA
  const door = await import('../../lib/designer/index.mjs'), rep = await import('../../lib/reporter/agent.mjs'), ed = await import('../../lib/reporter/edition.mjs')
  const parts = await import('../../lib/parts.mjs'), builder = await import('../../lib/builder/agent.mjs'), researcher = await import('../../lib/research/agent.mjs')
  expect(rep.TOOLS.find(t => t.name === 'change_design') === door.CHANGE_DESIGN, "Reporter's change_design is not the door's")
  expect(parts.DESIGNER.toolsFor().find(t => t.name === 'change_design') === door.CHANGE_DESIGN && parts.DESIGNER.toolsFor().find(t => t.name === 'show_templates') === door.SHOW_TEMPLATES, "the part's tools are not the door's")
  expect(ed.DESIGNER.includes(door.DESIGN_GUIDE) && ed.DESIGNER.includes(ed.CHARACTER), 'the designer\'s prompt lacks the guide or the newsletter\'s character')
  expect(builder.SYSTEM.includes(door.DESIGN_GUIDE), "Builder's prompt lacks the guide")
  expect(!researcher.SYSTEM.includes(door.DESIGN_GUIDE.slice(0, 60)) && !researcher.toolsFor({ step_analysis: 'claude', step_artifacts: 'claude' }).some(t => door.has(t.name)), 'Researcher has the guide or a design tool')
  expect(door.DESIGN_GUIDE.includes('including purple, a cream page with a serif') && door.DESIGN_GUIDE.includes('an unthinking default'), 'the guide bans a style instead of an unthinking default')
})
let dproj = '', dconv = ''
await step('Designer: offered to an owner as a part; the five templates come in a round of five on a sample edition, with no model called', async () => {
  const page = await O.get('/new')
  expect(has(page, 'value="designer"') && has(page, 'Designer'), 'the owner is not offered the Designer')
  const r = await O.submit('/new', { type: 'designer', name: 'Design trial' })
  dproj = r.at
  expect(/^\/olga[\w-]*\/design-trial$/.test(dproj) && has(r, 'Write to me'), `ended at ${r.at}`)
  const before = designCalls().length
  const t = await O.submit(`${dproj}/send`, { text: 'do show_templates {}' })
  dconv = t.at.replace('#end', '')
  const call = fake.calls.map(c => c.body).reverse().find(b => /^You are Designer, one part of The Workshop/.test(b.system?.[1]?.text || ''))
  expect(call && JSON.stringify(call.tools.map(x => x.name)) === JSON.stringify(PART_TOOLS.designer), `the Designer's tools: ${call?.tools.map(x => x.name).join(', ')}`)
  expect(designCalls().length === before, 'a model was called for the templates')
  const ids = [...t.html.matchAll(new RegExp(`formaction="${dproj}/designs/(\\d+)/choose"`, 'g'))].map(m => m[1])
  expect(ids.length === 5 && has(t, 'Showed five designs to choose from.') && has(t, 'class="design-row"'), `${ids.length} designs on the page`)
  const mail = await O.get(`${dproj}/designs/${ids[0]}/email`)
  expect(mail.status === 200 && has(mail, 'Night shifts cost dock workers an hour of sleep') && has(mail, 'Design trial'), 'a template is not drawn on the sample edition')
  const full = await O.get(`${dproj}/designs/${ids[0]}`)
  expect(full.status === 200 && has(full, 'drawn on a sample edition with made-up stories'), 'the full-size page of a design')
  const api = JSON.parse((await O.get(`/api/p${dconv}`)).html)
  expect(api.items.filter(i => i.t === 'designs').length === 1 && api.items.find(i => i.t === 'designs').list.length === 5, 'the apps do not get the round of five')
  expect(api.items.find(i => i.t === 'designs').note === 'Shown with made-up stories.', 'the apps do not say what the designs are shown with')
  for (const sub of [`/designs/${ids[0]}`, `/designs/${ids[0]}/email`]) expect((await M.get(`${dproj}${sub}`)).status === 404, `${sub} answers to someone who is not an owner`)
  expect((await M.post(`${dproj}/designs/${ids[0]}/choose`, {})).status === 404, 'a non-owner could choose a design')
  const c = await O.submit(`${dproj}/designs/${ids[1]}/choose`, {})
  expect(has(c, 'Line is the design now.'), 'choosing a design')
})
await step('Designer: a change goes through the designer under the guide, starts from the chosen design, and shows in the conversation as the design now', async () => {
  const { DESIGN_GUIDE } = await import('../../lib/designer/index.mjs')
  const r = await O.submit(`${dconv}/send`, { text: 'do change_design {"brief":"Make the masthead deep green and the headlines a little smaller."}' })
  const d = designCalls().at(-1)
  expect(d.system[1].text.includes(DESIGN_GUIDE) && d.messages[0].content[0].text.includes('deep green') && d.messages[0].content[0].text.includes('#13204f'), 'the designer was not asked under the guide, from the chosen design')
  expect(/own pictures, which you may keep or leave out[^\n]*line-top\.png/.test(d.messages[0].content[0].text), 'the designer was not told which of the template\'s pictures it may keep')
  expect(has(r, 'Changed the design.') && has(r, 'This is the design now.'), 'the change does not show in the conversation')
  const api = JSON.parse((await O.get(`/api/p${dconv}`)).html)
  const strips = api.items.filter(i => i.t === 'designs')
  expect(strips.length === 2 && strips[1].list.length === 1 && strips[1].list[0].chosen && strips[0].list.every(x => !x.chosen), 'the change is not the one design in force')
  expect(has(await O.get(strips[1].list[0].email), 'Designed by the stand-in'), 'the change is not drawn')
})
