// Known knowledge, every morning: briefs on the ten news stories trending on X in the US (Calm Filter's trending.mjs,
// hilma apps/calm-filter/server/trending.mjs, which ran from launchd at 6:10 Pacific). Here it is a project's choice,
// on or off on its Known knowledge page, metered to the member who turned it on (accounts table newscheck_daily). A
// timer (start(), every SCHEDULE_TICK_MS, on lib/clock.mjs's "now") claims the day for a project at or after 6:10 in the
// morning Pacific, before anything starts, so a day runs once, and starts a job of kind "trending" on the claude lane
// (lib/jobs.mjs). The job's first item finds the stories; each story is then an item of its own, so a restart carries
// on with the stories not yet written. A story that trends again refreshes its brief in place. Briefs are kept two weeks.
import { db, now } from '../db.mjs'
import { createJob, registerRunner } from '../jobs.mjs'
import { recordUsage, overLimit, projectById } from '../projects.mjs'
import { userById } from '../auth.mjs'
import { SCHEDULE_TICK_MS } from '../config.mjs'
import { nowMs } from '../clock.mjs'
import * as F from './store.mjs'
import { findTrends, writeBrief } from './model.mjs'

export const HOUR = 6, MINUTE = 10       // Pacific
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'trending', ...a)
const pacific = ms => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms)).map(p => [p.type, p.value]))
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

/** { on, by (name), set_at, last_day } for the project's Known knowledge page. */
export function dailyOf(project) {
  const r = db.prepare('SELECT d.*, u.name AS by_name FROM newscheck_daily d JOIN users u ON u.id = d.user_id WHERE d.project_id = ?').get(project.id)
  return r ? { on: true, by: r.by_name, set_at: r.set_at, last_day: r.last_day } : { on: false }
}
export function setDaily(project, user, on) {
  if (!on) return db.prepare('DELETE FROM newscheck_daily WHERE project_id = ?').run(project.id).changes > 0
  db.prepare('INSERT INTO newscheck_daily (project_id, user_id, set_at) VALUES (?,?,?) ON CONFLICT(project_id) DO UPDATE SET user_id = excluded.user_id, set_at = excluded.set_at').run(project.id, user.id, now())
  setImmediate(() => tick().catch(e => log('tick failed', e?.stack || e)))
  return true
}

export function start() {
  setInterval(() => tick().catch(e => log('tick failed', e?.stack || e)), SCHEDULE_TICK_MS).unref()
}
let ticking = false
export async function tick() {
  if (ticking) return
  ticking = true
  try {
    const { day, minutes } = pacific(nowMs())
    if (minutes < HOUR * 60 + MINUTE) return
    for (const d of db.prepare('SELECT * FROM newscheck_daily WHERE last_day IS NOT ?').all(day)) {
      // claimed first: a day runs once, whatever happens after
      if (!db.prepare('UPDATE newscheck_daily SET last_day = ? WHERE project_id = ? AND last_day IS NOT ?').run(day, d.project_id, day).changes) continue
      const project = projectById(d.project_id), user = userById(d.user_id)
      if (!project || !user) continue
      const limit = overLimit(user)
      if (limit) { log(project.public_id, 'skipped:', limit); continue }
      const job = createJob({ project, user, cid: null, kind: 'trending', lane: 'claude', title: `Briefs on the stories trending on ${day}`, spec: { day }, items: [{ label: 'Find the day\'s ten stories' }] })
      log(project.public_id, 'started', job.n ?? job.refused)
    }
  } finally { ticking = false }
}

async function runTrending({ job, store, project, update, stopped }) {
  const spec = JSON.parse(job.spec)
  const user = userById(job.user_id)
  const meter = (model, usage) => recordUsage({ userId: job.user_id, projectId: project.id, step: 'sources', model, usage })
  const key = `nc_trends_${job.id}`
  F.pruneBriefs(store)
  let wrote = 0, failed = 0
  for (let item; (item = store.nextItem(job.id));) {
    if (stopped()) break
    const limit = user && overLimit(user)
    if (limit || !user) { store.finishItem(item.id, 'skipped', limit || 'The person who turned this on has left.'); continue }
    const t = Date.now()
    try {
      if (item.row == null) {
        const stories = await findTrends(F.currentBriefs(store).map(b => ({ id: b.id, topic: b.topic })), meter)
        store.set(key, JSON.stringify(stories), 'trending')
        store.addItems(job.id, stories.map((s, i) => ({ row: i, label: s.topic })))
      } else {
        const s = JSON.parse(store.get(key).value)[item.row]
        const old = s.same_as ? F.brief(store, s.same_as) : null
        const b = await writeBrief(s, old, meter)
        F.saveBrief(store, { ...b, id: old?.id, made_by: 'trending', trended_on: spec.day, job_id: job.id })
        wrote++
      }
      store.finishItem(item.id, 'done', null, (Date.now() - t) / 1000)
    } catch (e) {
      failed++
      store.finishItem(item.id, 'failed', String(e?.message || e).slice(0, 300), (Date.now() - t) / 1000)
    }
    update()
  }
  return `Wrote ${wrote} ${wrote === 1 ? 'brief' : 'briefs'} on the day's trending stories${failed ? `; ${failed} did not work` : ''}.`
}

export const register = () => registerRunner('trending', runTrending)
