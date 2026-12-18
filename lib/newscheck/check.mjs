// Answering a claim, the same way for the Chrome extension, a story a person adds and the assistant in the conversation
// (Calm Filter's check server, hilma apps/calm-filter/server/server.mjs). In order: an exact repeat of a claim the
// project already checked; a stored claim Haiku says is the same; a brief of Known knowledge that settles it (Haiku, a
// few seconds); else a check on the web (Sonnet with web search, about half a minute), with the brief as its starting
// point when there is one. A new check is queued (at most CHECKS_AT_ONCE across the site) and the caller gets the
// claim at once with status "checking"; wait() gives the finished claim to a caller that waits (the conversation).
// Every call is metered to the person it is for and refused when they are over their allowance.
import * as F from './store.mjs'
import { sameClaim, checkClaim, fromBrief } from './model.mjs'
import { storeFor } from '../research/store.mjs'
import { db } from '../db.mjs'
import { recordUsage, overLimit, projectByPid } from '../projects.mjs'
import { userById } from '../auth.mjs'
import { nowMs } from '../clock.mjs'

const CHECKS_AT_ONCE = 2
const STALE_UNCONFIRMED_MS = 10 * 60e3
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'newscheck', ...a)

export class Refused extends Error {}

// the meter for one person on one project: every call of a check is recorded under the step 'sources'
const meterFor = (project, user) => (model, usage) => recordUsage({ userId: user.id, projectId: project.id, step: 'sources', model, usage })

// ---- the queue
const waiting = [], active = new Map()      // key -> { pid, id, userId, waiters: [] }
let running = 0
const keyOf = (pid, id) => `${pid}:${id}`
function enqueue(project, id, user) {
  const key = keyOf(project.public_id, id)
  if (!active.has(key)) { active.set(key, { pid: project.public_id, id, userId: user.id, waiters: [] }); waiting.push(key) }
  pump()
  return key
}
function pump() {
  while (running < CHECKS_AT_ONCE && waiting.length) {
    const key = waiting.shift(), job = active.get(key)
    running++
    runCheck(job).finally(() => { running--; active.delete(key); for (const w of job.waiters) w(); pump() })
  }
}
async function runCheck({ pid, id, userId }) {
  const project = projectByPid(pid), user = userById(userId)
  if (!project || !user) return
  const store = storeFor(pid)
  const c = F.claim(store, id)
  if (!c) return
  const t = Date.now()
  try {
    const limit = overLimit(user)
    if (limit) throw new Refused(limit)
    const brief = c.brief_id ? F.brief(store, c.brief_id) : null
    const out = await checkClaim(c.claim, c.post, brief, meterFor(project, user))
    F.finish(store, id, { ...out, seconds: (Date.now() - t) / 1000 })
    log(project.public_id, id, out.verdict, `${((Date.now() - t) / 1000).toFixed(1)} s`, out.dropped ? `${out.dropped} unseen sources dropped` : '')
  } catch (e) {
    F.fail(store, id, String(e?.message || e).slice(0, 500), (Date.now() - t) / 1000)
    log(project.public_id, id, 'failed', String(e?.message || e).slice(0, 200))
  }
}
/** Resolves when the claim's check (if one is queued or running) has ended. */
export function wait(project, id) {
  const job = active.get(keyOf(project.public_id, id))
  return job ? new Promise(r => job.waiters.push(r)) : Promise.resolve()
}
/** An unconfirmed answer older than ten minutes is checked again behind the old one (not when a person has rated it). */
function refreshIfStale(project, store, c, user) {
  if (!c.human_verdict && c.status === 'done' && c.verdict === 'unconfirmed' && nowMs() - Date.parse(c.checked_at) > STALE_UNCONFIRMED_MS && !overLimit(user)) enqueue(project, c.id, user)
}
/** At start: every check a restart cut off is queued again, for the person it was for. */
export function resume() {
  for (const p of db.prepare("SELECT p.*, coalesce(k.created_by, p.owner_id) AS meter_user FROM projects p LEFT JOIN newscheck_keys k ON k.project_id = p.id WHERE p.type = 'newscheck'").all()) {
    const user = userById(p.meter_user)
    if (user) for (const id of F.unfinished(storeFor(p.public_id))) enqueue(p, id, user)
  }
}

/**
 * The answer to a claim: the stored claim it is (finished, or still being checked). { project, user (metered),
 * claim, post, cameFrom, addedBy, conversationId }. Throws Refused when the person is over their allowance and a
 * model would be needed.
 */
export async function answerClaim({ project, user, claim: text, post = {}, cameFrom, addedBy = null, conversationId = null }) {
  const store = storeFor(project.public_id)
  const meter = meterFor(project, user)
  let found = F.exact(store, text)
  if (!found) {
    const rows = F.candidates(store, text)
    if (rows.length) {
      const limit = overLimit(user)
      if (limit) throw new Refused(limit)
      try { found = await sameClaim(text, rows, meter) } catch (e) { log(project.public_id, 'match failed', e?.message || e) }
    }
  }
  if (found) { refreshIfStale(project, store, found, user); return F.claim(store, found.id) }
  const limit = overLimit(user)
  if (limit) throw new Refused(limit)
  const brief = F.briefFor(store, text)
  if (brief) {
    const t = Date.now()
    try {
      const out = await fromBrief(text, brief, meter)
      if (out) {
        const id = F.addClaim(store, { claim: text, post, cameFrom, addedBy, conversationId, briefId: brief.id })
        F.finish(store, id, { ...out, seconds: (Date.now() - t) / 1000 })
        log(project.public_id, id, out.verdict, 'from the brief', brief.topic)
        return F.claim(store, id)
      }
    } catch (e) { log(project.public_id, 'brief failed', e?.message || e) }
  }
  const id = F.addClaim(store, { claim: text, post, cameFrom, addedBy, conversationId, briefId: brief?.id ?? null })
  enqueue(project, id, user)
  return F.claim(store, id)
}
/** A failed claim checked again. */
export function checkAgain(project, user, id) {
  const store = storeFor(project.public_id)
  if (!F.retry(store, id)) return false
  enqueue(project, id, user)
  return true
}
