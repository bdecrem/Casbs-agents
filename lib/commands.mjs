// The admin commands of server.mjs (see its header): node server.mjs <command>. Each prints its answer and ends the process.
import { ORIGIN } from './config.mjs'
import * as auth from './auth.mjs'
import * as projects from './projects.mjs'
import * as network from './builder/network.mjs'
import { PREFIX as SITE_PREFIX } from './builder/forward.mjs'
import { storeFor } from './research/store.mjs'
import { repoPath, exists } from './builder/history.mjs'
import * as outside from './builder/outside.mjs'
import { readFileSync } from 'node:fs'

const USAGE = {
  'put-code': 'node server.mjs put-code <handle>/<project> <folder> --say "<what changed>" [--over] < folder.zip',
  'make-download': 'node server.mjs make-download <handle>/<project> <file or folder> --name "<name>" [--version <n>]',
  'publish-page': 'node server.mjs publish-page <handle>/<project> <page or folder> [--name <name in the address>] [--anyway]',
  'code-repo': 'node server.mjs code-repo <handle>/<project>',
}
async function fromOutside(cmd, args) {
  const stop = text => { console.error(text); process.exit(1) }
  const opt = {}, plain = []
  for (let i = 0; i < args.length; i++) /^--(over|anyway)$/.test(args[i]) ? opt[args[i].slice(2)] = true : /^--(say|name|version)$/.test(args[i]) ? opt[args[i].slice(2)] = String(args[++i] ?? '') : plain.push(args[i])
  const [where, target] = plain, m = /^\/?([\w-]+)\/([\w-]+)$/.exec(where || ''), owner = m && auth.userByHandle(m[1])
  if (!m || (cmd !== 'code-repo' && !target) || (cmd === 'put-code' && !opt.say) || (cmd === 'make-download' && !opt.name)) stop(`Usage: ${USAGE[cmd]}`)
  const found = owner && projects.projectsOf(owner.id).find(x => x.path === `/${m[1]}/${m[2]}`), project = found && projects.projectByPid(found.public_id)
  if (project?.type !== 'builder') stop(project ? 'That project is not a Builder project.' : 'No such project.')
  if (cmd === 'code-repo') { if (!exists(project.public_id)) stop('The project has no code yet.'); console.log(repoPath(project.public_id)); process.exit(0) }
  const id = cmd === 'put-code' ? outside.ask(project, 'put', { folder: target, say: opt.say, over: !!opt.over, by: owner.name }, readFileSync(0))
    : cmd === 'publish-page' ? outside.ask(project, 'publish', { path: target, name: opt.name, anyway: !!opt.anyway, by: owner.name })
    : outside.ask(project, 'download', { path: target, name: opt.name, version: opt.version, by: owner.name })
  const r = await outside.answer(id)
  if (!r.ok) stop(r.text)
  console.log(r.text)
  process.exit(0)
}

export function runCommand() {
  const [cmd, arg] = process.argv.slice(2)
  if (cmd === 'users') {
    const rows = auth.listUsers()
    for (const u of rows) console.log([u.email, u.name, u.fellowship_year || '-', u.status === 'active' ? '' : u.status, u.created_at.slice(0, 10), projects.isOwner(u) ? 'owner' : ''].filter(Boolean).join('\t'))
    console.log(`${rows.length} ${rows.length === 1 ? 'account' : 'accounts'}`)
    process.exit(0)
  } else if (cmd === 'reset-password') {
    const user = arg && auth.userByEmail(arg)
    if (!user) { console.error(arg ? `No account with the email ${arg}.` : 'Usage: node server.mjs reset-password <email>'); process.exit(1) }
    console.log(`${ORIGIN}/reset/${auth.createReset(user.id)}`)
    console.log(`For ${user.name} <${user.email}>. Works once, for an hour.`)
    process.exit(0)
  } else if (cmd === 'make-project') {
    // a one-off project (TYPES with oneOff: never offered at New project), made in a person's account: it is theirs as if
    // they had started it. Prints where it is, never the email.
    const [type, email, name] = process.argv.slice(3)
    const user = email && auth.userByEmail(email), clean = projects.cleanName(name || '')
    if (!projects.TYPES[type]?.oneOff || !user || !clean) { console.error(!projects.TYPES[type]?.oneOff ? `Usage: node server.mjs make-project <type> <email> "<name>"; one-off types: ${Object.keys(projects.TYPES).filter(k => projects.TYPES[k].oneOff).join(', ')}` : !user ? 'No account with that email.' : 'Give the project a name.'); process.exit(1) }
    const p = projects.createProject(user.id, clean, type)
    storeFor(p.public_id)
    console.log(`Made ${p.name} (${projects.TYPES[type].label}) at ${ORIGIN}${p.path}`)
    process.exit(0)
  } else if (cmd === 'install-app') {
    // an app from apps/ installed into a Builder project (Bart, Dec 18: News Check as a Builder project's own code): turns
    // the project's network switch on with that app, which the running server then copies into the project's computer
    // and keeps running (lib/builder/network.mjs). For a project of an owner of the site only.
    const [where, app] = process.argv.slice(3)
    const m = /^\/?([\w-]+)\/([\w-]+)$/.exec(where || '')
    const owner = m && auth.userByHandle(m[1])
    const p = owner && projects.projectsOf(owner.id).find(x => x.path === `/${m[1]}/${m[2]}`)
    const full = p && projects.projectByPid(p.public_id)
    if (!full || full.type !== 'builder' || !projects.isOwner(owner) || !network.appExists(app)) { console.error(!m || !app ? 'Usage: node server.mjs install-app <handle>/<project> <app>' : !full ? 'No such project.' : full.type !== 'builder' ? 'That project is not a Builder project.' : !projects.isOwner(owner) ? "The project's owner is not an owner of the site." : `There is no app ${app} in apps/.`); process.exit(1) }
    network.recordNetwork(full, true, null, app)
    console.log(`Installed ${app} in ${full.name}. The running server starts it within a minute; its site is ${ORIGIN}${SITE_PREFIX}${full.public_id}/`)
    process.exit(0)
  } else if (['put-code', 'make-download', 'publish-page', 'code-repo'].includes(cmd)) {
    // a Builder project's code from outside the site (lib/builder/outside.mjs): the running server does it
    return fromOutside(cmd, process.argv.slice(3))
  } else if (cmd) {
    console.error(`Unknown command "${cmd}". Commands: users, reset-password <email>, make-project <type> <email> "<name>", install-app <handle>/<project> <app>, put-code, make-download, publish-page, code-repo`)
    process.exit(1)
  }
}
