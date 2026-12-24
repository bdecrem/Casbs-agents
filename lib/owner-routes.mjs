// The pages of the site's owners: people and allowances, projects, the plan's documents, approvals. 404 for everyone else.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { APPROVAL_TOKENS, DATA, VOLUMES } from './config.mjs'
import { db } from './db.mjs'
import * as auth from './auth.mjs'
import * as projects from './projects.mjs'
import * as ov from './views/owner.mjs'
import * as jobs from './jobs.mjs'
import { backupState } from './backups.mjs'
import { HttpError } from './http.mjs'
import { Moved, log, page, view, done } from './pages.mjs'
import { ownerOnly } from './access.mjs'

const monthLong = () => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'long', year: 'numeric' }).format(new Date())
// Docs: the plan's documents, newest first, listed in docs/plan/index.json and read on each visit (a commit changes
// them). An entry dated "git" is a working file that keeps changing: its date is its last commit.
const DOCS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'plan')
const gitDates = new Map()
function lastChange(file) {
  if (!gitDates.has(file)) {
    let d = null
    try { d = execFileSync('git', ['log', '-1', '--format=%cs', '--', file], { cwd: DOCS_DIR, encoding: 'utf8' }).trim() || null } catch {}
    gitDates.set(file, d || new Date(fs.statSync(file).mtime).toISOString().slice(0, 10))
  }
  return gitDates.get(file)
}
const docFile = f => {
  const file = path.resolve(DOCS_DIR, f.file)
  if (!file.startsWith(path.dirname(DOCS_DIR) + path.sep) || !file.endsWith('.md')) throw new HttpError(404, 'not found')   // only docs/*.md
  return file
}
function readDocs() {
  const list = JSON.parse(fs.readFileSync(path.join(DOCS_DIR, 'index.json'), 'utf8'))
    .map((d, i) => ({ ...d, i, live: d.date === 'git', date: d.date === 'git' ? lastChange(docFile(d.files[0])) : d.date }))
  return list.sort((a, b) => b.date.localeCompare(a.date) || a.i - b.i)
}

// how the site is doing: the nightly backup and who was here in the last 24 hours
const site = () => ({ backup: backupState(DATA, VOLUMES), active: auth.activeSince(new Date(Date.now() - 864e5).toISOString()) })

export function register({ route }) {
  route('GET', '/owners', ctx => { ownerOnly(ctx); page(ctx, 200, ov.people({ ...view(ctx), ...site(), people: projects.usersWithUse(), month: monthLong() })) }, { signedIn: true })
  route('POST', '/owners/limit', ctx => {
    ownerOnly(ctx)
    const who = auth.userById(Number(ctx.form.user))
    if (!who) throw new HttpError(404, 'not found')
    const m = Number(String(ctx.form.millions || '').replace(/,/g, '').trim())
    if (!Number.isFinite(m) || m < 0 || m > 100000) return page(ctx, 422, ov.people({ ...view(ctx), ...site(), people: projects.usersWithUse(), month: monthLong(), errors: { [who.id]: 'Write a number of millions, e.g. 100.' } }))
    projects.setLimit(who.id, Math.round(m * 1e6))
    log('limit', who.id, Math.round(m * 1e6))
    done(ctx, '/owners', `${who.name} now has ${m.toLocaleString('en-US')} million tokens a month.`)
  }, { signedIn: true })
  route('GET', '/owners/projects', ctx => { ownerOnly(ctx); page(ctx, 200, ov.projects({ ...view(ctx), projects: projects.allProjects(), month: monthLong() })) }, { signedIn: true })
  route('POST', '/owners/projects/:pid/claude', ctx => {
    ownerOnly(ctx)
    const p = projects.projectByPid(ctx.params.pid)
    if (!p) throw new HttpError(404, 'not found')
    if (!projects.setClaude(p.id, ctx.form.model, ctx.form.effort, ctx.user.id)) throw new HttpError(422, 'Choose a model and an effort from the lists.')
    log('claude model', p.public_id, ctx.form.model, ctx.form.effort)
    done(ctx, '/owners/projects', `${p.name} now runs on ${projects.MODELS[ctx.form.model]} at ${projects.EFFORT_LABELS[ctx.form.effort].toLowerCase()} effort.`)
  }, { signedIn: true })
  route('GET', '/owners/docs', ctx => { ownerOnly(ctx); page(ctx, 200, ov.docs({ ...view(ctx), docs: readDocs() })) }, { signedIn: true })
  route('GET', '/owners/docs/:doc', ctx => {
    ownerOnly(ctx)
    const doc = readDocs().find(d => d.name === ctx.params.doc)
    if (!doc) throw new HttpError(404, 'not found')
    const parts = doc.files.map((f, i) => ({ id: `part-${i + 1}`, label: f.label || doc.title, text: fs.readFileSync(docFile(f), 'utf8') }))
    page(ctx, 200, ov.doc({ ...view(ctx), doc, parts }))
  }, { signedIn: true })
  route('GET', '/owners/plan(?<rest>/[^/]+)?', ctx => { ownerOnly(ctx); throw new Moved(`/owners/docs${ctx.params.rest || ''}`, 301) }, { signedIn: true })
  route('GET', '/owners/approvals', ctx => { ownerOnly(ctx); page(ctx, 200, ov.approvals({ ...view(ctx), waiting: projects.jobs('waiting'), decided: projects.jobs('decided'), size: APPROVAL_TOKENS })) }, { signedIn: true })
  route('POST', '/owners/approvals/:id/(?<act>approve|decline)', ctx => {
    ownerOnly(ctx)
    const id = Number(ctx.params.id)
    if (!projects.decideJob(id, ctx.params.act === 'approve', ctx.user.id)) throw new HttpError(404, 'not found')
    if (ctx.params.act === 'approve') jobs.pump()
    else { db.prepare("UPDATE jobs SET report = 'An owner declined it, so it did not run.', finished_at = ? WHERE id = ?").run(new Date().toISOString(), id); jobs.tellConversation(jobs.jobById(id)) }
    done(ctx, '/owners/approvals', ctx.params.act === 'approve' ? 'Approved.' : 'Declined.')
  }, { signedIn: true })
}
