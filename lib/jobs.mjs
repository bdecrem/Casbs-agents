// Jobs a person can leave running: collecting sources from the web (slice C), finding the papers for a list of
// studies, and reading every source with a model (slice D). A job's row is in the accounts database (jobs); what it works through is in the project's own file
// (job_items). Jobs run in this process, one at a time in each queue for the whole site: web (collecting), inkling
// (Inkling 2 Mini answers one request at a time), claude. A scheduled edition and its search have queues of their own
// (QUEUES), so nobody's long job makes a newsletter late. A job that was running when the server stopped is queued
// again at start and carries on from its first item not done.
//
// When a job ends, the code writes a plain report; it is added to the project's notes, and the agent tells the
// conversation the job came from in one short turn (metered to the person who asked for the job).
import { db, now } from './db.mjs'
import { APPROVAL_TOKENS } from './config.mjs'
import { projectById, overLimit, usedThisMonth } from './projects.mjs'
import { userById } from './auth.mjs'
import { storeFor } from './research/store.mjs'
import { busy, startAnswer, endAnswer } from './research/busy.mjs'
import { turn } from './loop.mjs'
import { shortReport } from './research/stories.mjs'

// takes: which jobs a queue holds, as SQL over the jobs table; atOnce: how many of them run side by side. What the web is
// asked is paced for the whole server (lib/research/pace.mjs), whatever runs side by side.
const FOR_EDITION = "(kind = 'stories' AND json_extract(spec, '$.edition') IS NOT NULL)"
const QUEUES = [
  { key: 'web', takes: `lane = 'web' AND NOT ${FOR_EDITION}`, atOnce: 1 },
  { key: 'inkling', takes: "lane = 'inkling'", atOnce: 1 },
  { key: 'claude', takes: "lane = 'claude' AND kind <> 'edition'", atOnce: 1 },
  { key: 'editions', takes: "kind = 'edition'", atOnce: 4 },
  { key: 'edition searches', takes: FOR_EDITION, atOnce: 4 },
]
const queueOf = job => QUEUES.find(q => db.prepare(`SELECT 1 FROM jobs WHERE id = ? AND ${q.takes}`).get(job.id))
const runners = new Map()          // kind -> async function ({ job, store, project, update, stopped, log })
const running = new Map()          // job id -> its queue's key
const stopping = new Set()         // job ids asked to stop
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'job', ...a)

// A job's report is told to the conversation it came from by the agent of the project's type (lib/agents.mjs, loaded
// when a report is told: the agents import this file); a type without one gets the report as a note. A job of any
// kind (a paper search, through lib/fideaux.mjs) can run in any type's project.
const JOB_WORD = { collect: 'Collection', papers: 'Paper search', stories: 'Story search', read: 'Reading job', make: 'Inkling job', review_refs: 'References', review_cites: 'Citing sentences', review_checks: 'Citation check', review_report: 'Review', code: 'Coding job', fetchlist: 'Fetching from a list', edition: 'Scheduled edition', trending: 'Daily briefs', fdarefresh: 'FDA study refresh' }
export const registerRunner = (kind, fn) => runners.set(kind, fn)

// ---- reading
export const jobById = id => db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) || null
export const jobOf = (projectId, n) => db.prepare('SELECT * FROM jobs WHERE project_id = ? AND n = ?').get(projectId, Number(n)) || null
export const jobsOf = (projectId, limit = 50) => db.prepare('SELECT * FROM jobs WHERE project_id = ? ORDER BY id DESC LIMIT ?').all(projectId, limit)

// where a queued job stands in its queue: { ahead (jobs before it, the running one included), seconds (roughly) }
export function placeInLine(job) {
  const before = db.prepare(`SELECT * FROM jobs WHERE ${queueOf(job).takes} AND (status = 'running' OR (status = 'queued' AND id < ?)) ORDER BY id`).all(job.id)
  let seconds = 0
  for (const j of [...before, job]) {
    const each = j.seconds_each || laneAverage(j.lane)
    seconds += each ? each * Math.max(0, j.total - j.done - j.failed) : 0
  }
  return { ahead: before.length, seconds: Math.round(seconds) }
}
// seconds per item on this lane's recent jobs, for a job that has not measured its own yet
function laneAverage(lane) {
  return db.prepare("SELECT avg(seconds_each) AS s FROM (SELECT seconds_each FROM jobs WHERE lane = ? AND seconds_each IS NOT NULL ORDER BY id DESC LIMIT 5)").get(lane).s || null
}

// ---- making one. items: [{ url, proposal_id, doc_id, label }]. Returns the job, or { refused: 'plain words' }.
export function createJob({ project, user, cid, kind, lane, model = null, title, spec, estimate = 0, items }) {
  if (estimate > 0) {
    const left = user ? limitLeft(user) : 0
    if (estimate > left) return { refused: `This would take about ${fmt(estimate)} Claude tokens, and ${user.name} has ${fmt(Math.max(0, left))} left this month. Read fewer documents, choose Inkling 2 Mini for reading each source in the project's settings, or ask an owner (Bart Decrem or Luke Miratrix) to raise the allowance.` }
  }
  const status = estimate > APPROVAL_TOKENS ? 'waiting' : 'queued'
  const job = db.prepare(`INSERT INTO jobs (project_id, n, user_id, conversation_id, kind, lane, model, title, spec, estimate_tokens, status, total, created_at)
    VALUES (?, (SELECT coalesce(max(n), 0) + 1 FROM jobs WHERE project_id = ?), ?,?,?,?,?,?,?,?,?,?,?) RETURNING *`)
    .get(project.id, project.id, user?.id ?? null, cid ?? null, kind, lane, model, title.slice(0, 300), JSON.stringify(spec), Math.round(estimate), status, items.length, now())
  storeFor(project.public_id).addItems(job.id, items)
  log('created', project.public_id, job.n, kind, status, items.length)
  setImmediate(pump)
  return job
}
function limitLeft(user) {
  const u = db.prepare('SELECT claude_limit FROM users WHERE id = ?').get(user.id)
  return u.claude_limit - usedThisMonth(user.id)
}
const fmt = n => n >= 1e6 ? `${(n / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 })} million` : Math.round(n).toLocaleString('en-US')

export function cancelJob(job) {
  if (['queued', 'waiting'].includes(job.status)) {
    db.prepare("UPDATE jobs SET status = 'cancelled', finished_at = ? WHERE id = ? AND status IN ('queued', 'waiting')").run(now(), job.id)
    return true
  }
  if (job.status === 'running') { stopping.add(job.id); return true }
  return false
}

// ---- running
export function startJobs() {
  const n = db.prepare("UPDATE jobs SET status = 'queued' WHERE status = 'running'").run().changes
  if (n) log('requeued after a restart:', n)
  pump()
  // what ended just before the server stopped, and was not told yet
  for (const j of db.prepare("SELECT * FROM jobs WHERE reported = 0 AND status IN ('done', 'failed') AND finished_at > ?").all(new Date(Date.now() - 86400e3).toISOString())) tellConversation(j)
}

export function pump() {
  for (const q of QUEUES) {
    const free = q.atOnce - [...running.values()].filter(k => k === q.key).length
    if (free <= 0) continue
    for (const job of db.prepare(`SELECT * FROM jobs WHERE status = 'queued' AND ${q.takes} ORDER BY id LIMIT ?`).all(free)) {
      if (running.has(job.id)) continue
      running.set(job.id, q.key)
      run(job).catch(e => log('runner error', job.id, e?.stack || e)).finally(() => { running.delete(job.id); stopping.delete(job.id); setImmediate(pump) })
    }
  }
}

async function run(job) {
  const project = projectById(job.project_id)
  if (!project) return
  const runner = runners.get(job.kind)
  db.prepare("UPDATE jobs SET status = 'running', started_at = coalesce(started_at, ?) WHERE id = ?").run(now(), job.id)
  const store = storeFor(project.public_id)
  const update = () => {
    const c = store.itemCounts(job.id)
    const timed = store.db.prepare("SELECT avg(seconds) AS s, count(*) AS n FROM job_items WHERE job_id = ? AND seconds IS NOT NULL").get(job.id)
    db.prepare('UPDATE jobs SET total = ?, done = ?, failed = ?, seconds_each = coalesce(?, seconds_each) WHERE id = ?')
      .run(c.total || 0, c.done || 0, c.failed || 0, timed.n ? timed.s : null, job.id)
  }
  let report, status = 'done'
  try {
    if (!runner) throw new Error(`no runner for ${job.kind}`)
    report = await runner({ job: jobById(job.id), store, project, update, stopped: () => stopping.has(job.id) || !projectById(job.project_id), log: (...a) => log(job.id, ...a) })
    if (stopping.has(job.id)) { status = 'cancelled'; report = `${report} It was stopped before the end.` }
  } catch (e) {
    log('failed', job.id, e?.stack || e)
    status = 'failed'
    report = `It stopped because of a fault on the server (${String(e?.message || e).slice(0, 160)}). What it had done is kept.`
  }
  if (!projectById(job.project_id)) return
  update()
  db.prepare('UPDATE jobs SET status = ?, report = ?, finished_at = ? WHERE id = ?').run(status, report, now(), job.id)
  log('ended', job.id, status)
  tellConversation(jobById(job.id))
}

// ---- the report: a project note, and one short turn of the agent in the conversation the job came from
export function tellConversation(job, tries = 0) {
  const project = projectById(job.project_id)
  if (!project || job.reported) return
  const store = storeFor(project.public_id)
  const what = `${JOB_WORD[job.kind]} ${job.n} (${job.title}) ${job.status === 'done' ? 'has finished' : job.status === 'cancelled' ? 'was stopped' : job.status === 'declined' ? 'was declined' : 'stopped'}.`
  const text = `${what} ${job.report || ''}`.trim()
  // a search for stories says in one line what came of it, linked to its counts; the model gets them all
  const said = job.kind === 'stories' && ['done', 'cancelled'].includes(job.status)
    ? { shown: shortReport(store, job), steps: [{ text: 'Its counts', href: `${project.path}/jobs/${job.n}` }] } : {}
  db.prepare('UPDATE jobs SET reported = 1 WHERE id = ?').run(job.id)
  const cid = job.conversation_id && store.conversation(job.conversation_id) ? job.conversation_id : null
  const user = job.user_id ? userById(job.user_id) : null
  if (!cid || !user) { store.addNote(text); return }
  import('./agents.mjs').then(({ agentFor }) => {
    const agent = agentFor(project.type)
    if (!agent) { store.addNote(text); return }
    const key = `${project.public_id}:${cid}`
    if (busy.has(key) && tries < 120) {           // someone is talking with the agent: wait for that answer
      db.prepare('UPDATE jobs SET reported = 0 WHERE id = ?').run(job.id)
      setTimeout(() => tellConversation(jobById(job.id), tries + 1), 15_000)
      return
    }
    if (overLimit(user) || busy.has(key)) {       // no turn of the agent: the report itself is what people see
      store.addMessage(cid, { role: 'user', kind: 'said', author: agent.name, shown: text, ...said, api: 0 })
      store.addNote(text)
      return
    }
    const emit = startAnswer(key, agent.name)
    let detail = null
    try { detail = agent.jobDetail?.(job, store) || null } catch (e) { log('job detail failed', job.id, e?.message || e) }
    // returned, so what fails after the project was deleted in the middle lands in the catch below, not in the server's lap
    return turn({ agent, store, project, user, cid, text, from: agent.name, emit, detail, ...said })
      .catch(e => log('report turn failed', job.id, e?.stack || e))
      .finally(() => {
        endAnswer(key)
        // the other conversations hear of it at their next turn; this one has just been told
        store.addNote(text)
        store.skipNotes(cid)
      })
  }).catch(e => log('report failed', job.id, e?.stack || e))
}
