// Makes the FDA study's 2026 report spreadsheets (the two behind ola.cx/fda-study/reports/2026) as outputs of a project
// that ops/import-fda-study.mjs filled, from its own sheets, by their recipes (lib/research/recipes/fda.mjs): "FDA
// novel drugs 2026" (Drugs 2026, Studies, How it was made) and "FDA novel drugs 2026, Robert's layout" (One row per
// study, One row per drug). Bart, Dec 18, 2026: "Then use it for those reports."
//
// Run again after the data changed: a report already there is made again in place (same output, same address). The
// first run also leaves the assistant a note saying which outputs they are and how to make them again.
//
// Run on the server with the server's settings (it opens the data folder the server uses):
//   set -a; . ~/.casbs-agents.env; set +a
//   node --no-warnings ops/fda-reports.mjs --owner <email> --name "FDA study"
//   node --no-warnings ops/fda-reports.mjs --project <handle>/<slug>
import { db } from '../lib/db.mjs'
import { userByEmail } from '../lib/auth.mjs'
import { projectByPid, TYPES } from '../lib/projects.mjs'
import { storeFor, closeStore } from '../lib/research/store.mjs'
import { evaluate } from '../lib/research/outputs.mjs'
import { recipeSpec } from '../lib/research/recipes.mjs'
import { FDA_RECIPES } from '../lib/research/recipes/fda.mjs'

const BY = 'FDA study reports'
const n = x => Number(x).toLocaleString('en-US')
function fail(msg) { console.error(msg); process.exit(1) }

const a = { project: null, owner: null, name: null }
const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i++) {
  const k = argv[i]
  if (k === '--project') a.project = argv[++i]
  else if (k === '--owner') a.owner = argv[++i]
  else if (k === '--name') a.name = argv[++i]
  else fail(`Unknown argument: ${k}`)
}
if (!!a.project === !!a.owner) fail('Give either --project <handle>/<slug>, or --owner <email> and --name "<project name>".')
if (a.owner && !a.name) fail('Give the project\'s name with --name.')

let row
if (a.project) {
  const [handle, slug] = String(a.project).split('/')
  row = db.prepare('SELECT p.public_id FROM projects p JOIN users u ON u.id = p.owner_id WHERE u.handle = ? AND p.slug = ?').get(handle || '', slug || '')
  if (!row) fail(`There is no project at /${a.project}.`)
} else {
  const owner = userByEmail(a.owner)
  if (!owner) fail(`There is no account with the email ${a.owner}.`)
  const rows = db.prepare('SELECT public_id FROM projects WHERE owner_id = ? AND name = ? ORDER BY id').all(owner.id, a.name)
  if (!rows.length) fail(`That account has no project called "${a.name}".`)
  if (rows.length > 1) fail(`That account has ${rows.length} projects called "${a.name}"; give --project <handle>/<slug> instead.`)
  row = rows[0]
}
const project = projectByPid(row.public_id)
if (!['researcher', 'builder'].includes(project.type)) fail(`${project.path} is a ${TYPES[project.type].label} project, which has no outputs.`)
const store = storeFor(project.public_id)

const made = []
for (const name of Object.keys(FDA_RECIPES)) {
  let spec
  try { spec = await recipeSpec(store, name) } catch (e) { fail(`${project.path}: ${e.message}.`) }
  const t0 = Date.now()
  const r = await evaluate(store, 'workbook', spec)
  if (r.error) fail(`${spec.title}: ${r.error}`)
  const old = store.db.prepare("SELECT id FROM outputs WHERE kind = 'workbook' ORDER BY id").all().map(o => store.output(o.id)).find(o => o.spec.recipe === name)
  let id
  if (old) { store.reviseOutput(old.id, { title: old.title, spec, result: r.result }, BY); id = old.id }
  else id = store.addOutput({ kind: 'workbook', title: spec.title, spec, result: r.result, created_by: BY })
  made.push({ id, name, title: spec.title, again: !!old })
  console.log(`${old ? 'Made again' : 'Made'} "${spec.title}" (output ${id}, ${Math.round((Date.now() - t0) / 1000)} s): ${r.result.tabs.map(t => `${t.name} ${n(t.rows.length)} rows${t.more ? ' (cut at the limit)' : ''}`).join(', ')}${spec.about ? `, ${spec.about_name}` : ''}.`)
  console.log(`  ${project.path}/outputs/${id}`)
}
if (made.some(m => !m.again)) {
  store.addNote(`The FDA study's 2026 report spreadsheets are in the project's outputs: ${made.map(m => `"${m.title}" is output ${m.id} (recipe ${m.name})`).join('; ')}. They are the two spreadsheets of ola.cx/fda-study/reports/2026, made from the sheets drugs, trials and drug_trials. When the data has changed, run one again with revise_output and its id alone (it is made from its recipe again); a new copy is make_workbook with the recipe.`)
  console.log('Left the assistant a note about them.')
}
closeStore(project.public_id)
