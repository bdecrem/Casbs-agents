// Reporter's schedule. Bart, Dec 17, 2026: "A SCHEDULE is a critical part of the process: users needs to say what it
// wants it to be, and then content analysis needs to consider that, and then a crontab or similar scheduler needs to
// be set up." So:
//   1. The agent settles the days and the hour with the people and proposes it (propose_schedule, a proposal of kind
//      'schedule' in the conversation, like a search); a member's Approve sets it, in their browser's time zone unless
//      the agent named one. The member who sets it gets the edition by email, on their Claude allowance, and stays the
//      one who does when another member approves other days or another hour. Any other member can get a copy ("Email me
//      a copy" in Settings, edition_copies; Bart, Dec 23: "i still want to receive a copy of each edition"). Any member
//      can change, pause, resume or stop it on the Editions page or by asking the agent (change_schedule).
//   2. The schedule decides the period an edition covers: from the day of the edition before it (by the schedule)
//      through its own day. The approved searches are run over that period, and the agent may use only what they found
//      that was never used, plus pages it keeps on the way (write_edition checks this; agent.mjs). Nothing new: no
//      model call and no email, and the project says why. Too little that fits: a shorter edition.
//   3. A timer in the server (start()) wakes every SCHEDULE_TICK_MS, finds a schedule that is due, claims the run in
//      the accounts database (one per project and date: never made or sent twice), and starts it as a job of kind
//      'edition' on the claude lane (lib/jobs.mjs), which searches, has the agent write the edition in the
//      conversation the schedule was set in, emails it with lib/mail.mjs to the person it goes to, marks it final, and
//      emails the copies.
//      What is due is stored, not held in memory. Late by less than three hours (the server was down): it runs once;
//      later: it is recorded as missed and the next one counts. A run cut by a restart carries on with its job, or is
//      marked failed and shown. Three failures in a row pause the schedule. SCHEDULED_EDITIONS_PER_DAY caps the server.
// "Now" comes from lib/clock.mjs only, so a check can move it.
import { db, now } from '../db.mjs'
import { nowMs, nowIso } from '../clock.mjs'
import { SCHEDULED_EDITIONS_PER_DAY, SCHEDULE_TICK_MS } from '../config.mjs'
import { createJob, jobById, registerRunner } from '../jobs.mjs'
import { projectById, overLimit } from '../projects.mjs'
import { userById } from '../auth.mjs'
import { storeFor } from '../research/store.mjs'
import { busy, startAnswer, endAnswer } from '../research/busy.mjs'
import { sendOne, mailReady, MailError } from '../mail.mjs'
import * as fideaux from '../fideaux.mjs'
import * as R from './store.mjs'
import { rangeWords, forReader } from './edition.mjs'
import { settled } from './steps.mjs'

const LATE_MS = 3 * 3600e3          // later than this after its time, an edition is skipped
const FAILURES = 3                  // failed editions in a row before the schedule pauses itself
const WAIT_SEARCH_MS = 3 * 3600e3   // the longest a run waits for its search
const WAIT_BUSY_MS = 30 * 60e3      // the longest it waits for someone's answer in the conversation to end
const CANDIDATES = 150              // the most stories named to the agent in the run's message
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'schedule', ...a)

// ---- days, times and zones
export const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const DAY_WORDS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export function isZone(tz) {
  if (typeof tz !== 'string' || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz)) return false
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true } catch { return false }
}
const isTime = t => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
const fmts = new Map()
// the wall clock in a zone at an instant: { date: 'YYYY-MM-DD', hh, mm, ss }
function wall(ms, tz) {
  let f = fmts.get(tz)
  if (!f) fmts.set(tz, f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }))
  const o = {}
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value
  return { date: `${o.year}-${o.month}-${o.day}`, hh: Number(o.hour) % 24, mm: Number(o.minute), ss: Number(o.second) }
}
const asUtc = (date, hh, mm, ss = 0) => { const [y, m, d] = date.split('-').map(Number); return Date.UTC(y, m - 1, d, hh, mm, ss) }
const offset = (ms, tz) => { const w = wall(ms, tz); return asUtc(w.date, w.hh, w.mm, w.ss) - Math.floor(ms / 1000) * 1000 }
// the instant a wall-clock time on a day happens in a zone
function instant(date, time, tz) {
  const [hh, mm] = time.split(':').map(Number)
  const guess = asUtc(date, hh, mm)
  const t = guess - offset(guess, tz)
  return guess - offset(t, tz)
}
export const addDays = (date, n) => new Date(asUtc(date, 12, 0) + n * 86400e3).toISOString().slice(0, 10)
const dow = date => new Date(asUtc(date, 12, 0)).getUTCDay()

// "every day", "every weekday", "every Monday", "Mondays and Thursdays"
export function daysWords(days) {
  const d = [...new Set(days)].sort()
  if (d.length === 7) return 'every day'
  if (d.join() === '1,2,3,4,5') return 'every weekday'
  if (d.join() === '0,6') return 'every Saturday and Sunday'
  if (d.length === 1) return `every ${DAY_WORDS[d[0]]}`
  const w = d.map(x => `${DAY_WORDS[x]}s`)
  return `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`
}
export function timeWords(time) {
  const [h, m] = time.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
export function zoneWords(tz) {
  try {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longGeneric' }).formatToParts(new Date()).find(x => x.type === 'timeZoneName')?.value
    return p && !/^GMT/.test(p) ? p : tz.replace(/_/g, ' ')
  } catch { return tz }
}
const dayLong = date => `${DAY_WORDS[dow(date)]}, ${dayShort(date)}`
const dayShort = date => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8))}`
// the whole rule in words: "Every weekday at 7:00 AM Pacific Time"
const low = t => t[0].toLowerCase() + t.slice(1)
export const ruleWords = s => { const w = `${daysWords(s.days)} at ${timeWords(s.time)}${s.tz ? ` ${zoneWords(s.tz)}` : ''}`; return w[0].toUpperCase() + w.slice(1) }

// ---- the schedule's own rows
const row = r => r && { ...r, days: JSON.parse(r.days) }
export const scheduleOf = projectId => row(db.prepare('SELECT * FROM schedules WHERE project_id = ?').get(projectId) || null)
const runRow = id => db.prepare('SELECT * FROM schedule_runs WHERE id = ?').get(id) || null
export const lastRun = projectId => db.prepare('SELECT * FROM schedule_runs WHERE project_id = ? ORDER BY date DESC, id DESC LIMIT 1').get(projectId) || null

// the newest time the schedule was due, at or before now and not before it was set or resumed: { date, ms } or null
export function lastDue(s, at = nowMs()) {
  const today = wall(at, s.tz).date, from = Date.parse(s.from_at)
  for (let i = 0; i <= 7; i++) {
    const date = addDays(today, -i)
    if (!s.days.includes(dow(date))) continue
    const ms = instant(date, s.time, s.tz)
    if (ms > at) continue
    return ms >= from ? { date, ms } : null
  }
  return null
}
// the next time it is due after now: { date, ms }
export function nextDue(s, at = nowMs()) {
  const today = wall(at, s.tz).date, from = Date.parse(s.from_at)
  for (let i = 0; i <= 8; i++) {
    const date = addDays(today, i)
    if (!s.days.includes(dow(date))) continue
    const ms = instant(date, s.time, s.tz)
    if (ms > at && ms >= from && !db.prepare('SELECT 1 FROM schedule_runs WHERE project_id = ? AND date = ?').get(s.project_id, date)) return { date, ms }
  }
  return null
}
// the period an edition covers: from the day of the edition before it, by the schedule, through its own day. A daily
// edition looks at yesterday and today (what came in since the last one), a weekly one at the week since the last.
export function periodOf(s, date) {
  for (let i = 1; i <= 7; i++) { const d = addDays(date, -i); if (s.days.includes(dow(d))) return { since: d, until: date } }
  return { since: addDays(date, -7), until: date }
}

// ---- setting it: the agent proposes, a member approves (routes.mjs)
// input: { days: ['monday', ...], time: 'HH:MM', tz?, why? }. Returns the proposal's id; throws with the reason.
export function proposeSchedule({ store, cid, input }) {
  const names = Array.isArray(input.days) ? input.days.map(d => String(d).toLowerCase()) : []
  const days = [...new Set(names.map(d => DAY_NAMES.indexOf(d)))].sort()
  if (!days.length || days.includes(-1)) throw new Error(`give the days as names of the week (${DAY_NAMES.join(', ')})`)
  if (!isTime(input.time)) throw new Error('give the time as HH:MM on a 24-hour clock, e.g. 07:00')
  if (input.tz != null && input.tz !== '' && !isZone(input.tz)) throw new Error(`"${input.tz}" is not a time zone; give one like America/Los_Angeles, or leave it out to use the zone of whoever approves it`)
  const spec = { days, time: input.time, tz: input.tz || null }
  const id = store.addProposal({ conversation_id: cid, title: ruleWords(spec), kind: 'schedule', why: String(input.why ?? '').trim().slice(0, 600) || null, spec })
  return { id, spec }
}
export const scheduleProposal = (store, id) => { const p = store.db.prepare("SELECT * FROM proposals WHERE kind = 'schedule' AND id = ?").get(Number(id)); return p ? { ...p, spec: JSON.parse(p.spec) } : null }

// a member approved the proposal: the schedule is set (replacing one there was), in tz. Returns the line for the page.
export function setSchedule({ store, project, user, proposal, tz }) {
  const spec = proposal.spec
  const to = recipientOf(project.id) || user
  const zone = spec.tz || tz
  const at = nowIso()
  db.prepare(`INSERT INTO schedules (project_id, user_id, conversation_id, days, time, tz, status, paused_why, failures, from_at, set_by, changed_by, created_at, changed_at)
    VALUES (?,?,?,?,?,?, 'active', NULL, 0, ?,?, NULL, ?,?)
    ON CONFLICT(project_id) DO UPDATE SET user_id = excluded.user_id, conversation_id = excluded.conversation_id, days = excluded.days, time = excluded.time, tz = excluded.tz,
      status = 'active', paused_why = NULL, failures = 0, from_at = excluded.from_at, set_by = excluded.set_by, changed_by = NULL, changed_at = excluded.changed_at`)
    .run(project.id, to.id, proposal.conversation_id ?? null, JSON.stringify(spec.days), spec.time, zone, at, user.name, at, at)
  db.prepare('DELETE FROM edition_copies WHERE project_id = ? AND user_id = ?').run(project.id, to.id)
  const s = scheduleOf(project.id)
  // the proposal keeps the zone it was approved in, so the conversation shows the hour as it was set
  store.db.prepare('UPDATE proposals SET title = ?, spec = ? WHERE id = ?').run(ruleWords(s), JSON.stringify({ ...spec, tz: zone }), proposal.id)
  const next = nextDue(s)
  store.addNote(`${user.name} approved the schedule: ${low(ruleWords(s))} (${zone}). ${next ? `The first edition comes ${dayLong(next.date)}` : 'No edition is due yet'}, by email to ${to.name} at ${to.email}. From then on each edition is made at its time and emailed, once the steps before the first edition are settled.`)
  return s
}

// pause, resume, stop, or new days and time (a member on the Editions page, or the agent when a member asks)
export function changeSchedule({ store, project, by, act, days, time }) {
  const s = scheduleOf(project.id)
  if (!s || s.status === 'stopped') throw new Error('there is no schedule')
  const at = nowIso()
  let said
  if (act === 'pause') {
    if (s.status === 'paused') throw new Error('it is already paused')
    db.prepare("UPDATE schedules SET status = 'paused', paused_why = NULL, changed_by = ?, changed_at = ? WHERE project_id = ?").run(by, at, project.id)
    said = `${by} paused the schedule; no edition comes until it is resumed.`
  } else if (act === 'resume') {
    if (s.status === 'active') throw new Error('it is not paused')
    db.prepare("UPDATE schedules SET status = 'active', paused_why = NULL, failures = 0, from_at = ?, changed_by = ?, changed_at = ? WHERE project_id = ?").run(at, by, at, project.id)
    said = `${by} resumed the schedule.`
  } else if (act === 'stop') {
    db.prepare("UPDATE schedules SET status = 'stopped', changed_by = ?, changed_at = ? WHERE project_id = ?").run(by, at, project.id)
    said = `${by} stopped the schedule; no edition comes on its own until a new schedule is approved.`
  } else if (act === 'change') {
    const d = [...new Set((days || []).map(Number))].filter(x => x >= 0 && x <= 6).sort()
    if (!d.length) throw new Error('choose at least one day')
    if (!isTime(time)) throw new Error('give the time as HH:MM')
    db.prepare('UPDATE schedules SET days = ?, time = ?, from_at = ?, changed_by = ?, changed_at = ? WHERE project_id = ?').run(JSON.stringify(d), time, at, by, at, project.id)
    said = `${by} changed the schedule to ${low(ruleWords({ ...s, days: d, time }))}.`
  } else throw new Error(`unknown change ${act}`)
  store.addNote(said)
  return scheduleOf(project.id)
}

// ---- who gets the editions by email: the one person the schedule names, and the members who asked for a copy
const andWords = list => list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`
/** The id of the person the schedule emails, while there is one. */
export const goesTo = projectId => { const s = scheduleOf(projectId); return s && s.status !== 'stopped' ? s.user_id : null }
export const recipientOf = projectId => { const id = goesTo(projectId); return id ? userById(id) || null : null }
export const copiesOf = projectId => db.prepare(`SELECT u.id, u.name, u.email FROM edition_copies c JOIN users u ON u.id = c.user_id
  WHERE c.project_id = ? AND c.user_id IS NOT (SELECT user_id FROM schedules WHERE project_id = c.project_id) ORDER BY u.name COLLATE NOCASE`).all(projectId)
/** For "Email me a copy" in a newsletter's Settings: 'theirs' when the schedule emails them already, else on or off. */
export const copyFor = (projectId, userId) => goesTo(projectId) === userId ? 'theirs' : db.prepare('SELECT 1 FROM edition_copies WHERE project_id = ? AND user_id = ?').get(projectId, userId) ? 'on' : 'off'
export function setCopy(projectId, userId, on) {
  if (on) db.prepare('INSERT OR IGNORE INTO edition_copies (project_id, user_id) VALUES (?,?)').run(projectId, userId)
  else db.prepare('DELETE FROM edition_copies WHERE project_id = ? AND user_id = ?').run(projectId, userId)
}

// ---- what the project shows: one line on when the next edition comes and to whom, and one on the last that did not
export function view(project) {
  const s = scheduleOf(project.id)
  if (!s || s.status === 'stopped') return null
  const copies = copiesOf(project.id)
  const v = { status: s.status, days: s.days, time: s.time, tz: s.tz, zone: zoneWords(s.tz), rule: ruleWords(s), to: andWords([userById(s.user_id), ...copies].filter(Boolean).map(u => u.email)) }
  if (s.status === 'paused') {
    const r = lastRun(project.id)
    v.line = s.paused_why === 'failures'
      ? `The newsletter is paused: the last ${FAILURES} editions could not be made${r?.reason ? ` (${r.reason.replace(/\.$/, '')})` : ''}. Resume it to try again.`
      : 'The newsletter is paused. No edition comes until you resume it.'
  } else {
    const n = nextDue(s)
    if (!settled(storeFor(project.public_id), project)) v.line = `${v.rule}, by email to ${v.to}. The first one comes once the steps before it are settled; the Brief page lists them.`
    else if (n) v.next = `${DAY_WORDS[dow(n.date)].slice(0, 3)}, ${MONTHS[Number(n.date.slice(5, 7)) - 1].slice(0, 3)} ${Number(n.date.slice(8))}, ${timeWords(s.time)}`
    if (v.next || !v.line) v.line = n ? `The next edition comes ${dayLong(n.date)} at ${timeWords(s.time)} ${zoneWords(s.tz)}, by email to ${v.to}.` : `${v.rule}, by email to ${v.to}.`
  }
  const r = lastRun(project.id)
  if (r && r.status !== 'sent' && r.status !== 'running' && !(s.status === 'paused' && s.paused_why === 'failures')) v.last = `No edition came on ${dayLong(r.date)}: ${r.reason}`
  if (r?.status === 'running') v.last = `The edition of ${dayLong(r.date)} is being made now.`
  return v
}
// the day it is for the people of a newsletter: by its schedule's zone, or Stanford's before there is one. (The server's
// clock is UTC, where a Pacific evening is already the next day.)
export const todayFor = project => wall(nowMs(), scheduleOf(project.id)?.tz || 'America/Los_Angeles').date
// a draft for the day the next edition is due is the one that goes out (runEdition)
export function goesOut(project, e) {
  const s = scheduleOf(project.id)
  if (!s || s.status !== 'active' || !settled(storeFor(project.public_id), project)) return ''
  return nextDue(s)?.date === e.date ? `It goes out at ${timeWords(s.time)} that day, as you leave it.` : ''
}
// what the agent hears when a design is chosen before the first edition. Bart, Dec 22: "i was not given an opportunity to
// make CHANGES to the theme after selecting one. Have the agent ask me if i want to make any tweaks to the theme before
// moving on to the next item". So it asks first (write_edition is held until they answer: needTweaks in steps.mjs), and
// it has here what it needs to write the draft once they are happy: the day, and the stories there are.
export const designChosenNote = (project, store) => `Now ask whether they want any tweaks to this design before you go on, in one or two sentences: name two or three things that can change in this one, such as the colors, the picture at the top or the type. End there and do nothing else in this answer. If they want changes, make them (change_design), then ask if it is right now. Once they are happy with it, go on without asking again. ${firstDraft(project, store)}`.trim()
function firstDraft(project, store) {
  if (!settled(store, project)) return ''
  const s = scheduleOf(project.id), due = s && s.status !== 'stopped' ? nextDue(s) : null
  const have = R.listStories(store, { used: 'unused', limit: 0 }).total
  return `What comes next is the first draft: everything else is settled, so write it then, at once.${due ? ` It is for ${due.date}, the next day the schedule gives.` : ''} ${have} unused stories are already kept from the test: pick from those (list_stories, read_stories) and do not search again unless too few fit.`
}
// for the agent, with the brief
export function standingLine(project) {
  const s = scheduleOf(project.id)
  if (!s || s.status === 'stopped') return 'There is no schedule: no edition is made or sent on its own until a member approves one you propose (propose_schedule).'
  const to = userById(s.user_id)
  const n = s.status === 'active' ? nextDue(s) : null
  const r = lastRun(project.id), copies = copiesOf(project.id)
  return `The schedule: ${low(ruleWords(s))} (${s.tz}), by email to ${to?.name} (${to?.email})${copies.length ? `, with a copy to ${andWords(copies.map(c => c.name))}` : ''}; ${s.status === 'paused' ? `paused${s.paused_why === 'failures' ? ` after ${FAILURES} editions in a row could not be made` : ''}` : n ? `the next edition is due ${n.date}` : 'active'}.${r ? ` The last scheduled day, ${r.date}: ${{ sent: `edition ${r.edition_n} was sent`, running: 'being made now', empty: `no edition (${r.reason})`, failed: `failed (${r.reason})`, missed: `missed (${r.reason})`, held: `held back (${r.reason})` }[r.status]}.` : ''}`
}

// ---- the run's period, for write_edition: while a scheduled edition is being written for this date, only what its
// search found (and pages kept since it started) may go in it
export const writingRun = (projectId, date) => db.prepare("SELECT * FROM schedule_runs WHERE project_id = ? AND date = ? AND status = 'running' AND step = 'writing'").get(projectId, date) || null
export function checkPeriod(store, run, input) {
  const ok = new Set(candidates(store, run, 100000).map(s => s.id))
  for (const sec of Array.isArray(input.sections) ? input.sections : []) for (const it of Array.isArray(sec.items) ? sec.items : []) {
    for (const id of [it.story, ...(Array.isArray(it.coverage) ? it.coverage : [])].map(Number)) {
      if (ok.has(id)) continue
      const s = store.story(id)
      if (s && s.kind === 'page' && s.first_found_at >= run.writing_from) continue
      throw new Error(`story ${id} did not come in between ${run.since} and ${run.until}; this edition covers only that period`)
    }
  }
}
export const wrote = (runId, n) => db.prepare('UPDATE schedule_runs SET edition_n = ? WHERE id = ?').run(n, runId)

// the unused stories with kept text the run's search found
function candidates(store, run, limit = CANDIDATES) {
  if (!run.stories_job_id) return []
  const used = R.usedIds(store)
  return store.db.prepare(`SELECT DISTINCT s.id, s.title, s.source, s.date, s.kind FROM story_finds f JOIN stories s ON s.id = f.story_id
    WHERE f.job_id = ? AND s.summary IS NOT NULL AND s.summary != '' ORDER BY coalesce(s.date, '') DESC, s.id DESC`).all(run.stories_job_id).filter(s => !used.has(s.id)).slice(0, limit)
}

// ---- the timer
let ticking = false
export function start() {
  const t = setInterval(() => tick().catch(e => log('tick failed', e?.stack || e)), SCHEDULE_TICK_MS)
  t.unref()
  setTimeout(() => tick().catch(e => log('tick failed', e?.stack || e)), Math.min(5000, SCHEDULE_TICK_MS)).unref()
}

export async function tick() {
  if (ticking) return
  ticking = true
  try {
    reconcile()
    const at = nowMs()
    for (const s of db.prepare("SELECT * FROM schedules WHERE status = 'active'").all().map(row)) {
      const due = lastDue(s, at)
      if (!due || db.prepare('SELECT 1 FROM schedule_runs WHERE project_id = ? AND date = ?').get(s.project_id, due.date)) continue
      const project = projectById(s.project_id)
      if (!project || project.type !== 'reporter') continue
      if (!settled(storeFor(project.public_id), project)) continue      // the schedule starts once the steps are settled
      const { since, until } = periodOf(s, due.date)
      const base = [s.project_id, due.date, new Date(due.ms).toISOString(), since, until, s.user_id]
      const ins = (status, reason) => db.prepare(`INSERT INTO schedule_runs (project_id, date, due_at, since, until, user_id, status, step, reason, claimed_at, finished_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(project_id, date) DO NOTHING RETURNING *`).get(...base, status, status === 'running' ? 'search' : null, reason, nowIso(), status === 'running' ? null : nowIso())
      if (at - due.ms > LATE_MS) {
        ins('missed', `it was more than three hours past its time, ${timeWords(s.time)}, when it could be made, so it was skipped.`)
        log('missed', project.public_id, due.date)
        continue
      }
      const dayStart = new Date(at).toISOString().slice(0, 10) + 'T00:00:00.000Z'
      const made = db.prepare("SELECT count(*) AS n FROM schedule_runs WHERE claimed_at >= ? AND status IN ('running', 'sent', 'empty', 'failed')").get(dayStart).n
      if (made >= SCHEDULED_EDITIONS_PER_DAY) {
        ins('held', 'it was held back because the site had already made all the newsletters it makes in a day.')
        log('held', project.public_id, due.date)
        continue
      }
      const run = ins('running', null)
      if (!run) continue
      startRun(run, project)
    }
  } finally { ticking = false }
}
function startRun(run, project) {
  const user = userById(run.user_id)
  if (!user) return finish(run, 'failed', 'the person it goes to no longer has an account.')
  const job = createJob({ project, user, cid: null, kind: 'edition', lane: 'claude', title: `The edition of ${dayShort(run.date)}`, spec: { run: run.id }, items: [{ label: run.date }] })
  if (job.refused) return finish(run, 'failed', job.refused)
  db.prepare('UPDATE schedule_runs SET job_id = ? WHERE id = ?').run(job.id, run.id)
  log('started', project.public_id, run.date, 'job', job.n)
}
// a run whose job ended without finishing it (the runner broke) is failed; one claimed without a job gets one
function reconcile() {
  for (const r of db.prepare("SELECT * FROM schedule_runs WHERE status = 'running'").all()) {
    if (!r.job_id) {        // claimed, and the server stopped before its job was made
      const p = projectById(r.project_id)
      if (p) startRun(r, p); else finish(r, 'failed', 'the project is gone.')
      continue
    }
    const j = jobById(r.job_id)
    if (!j || ['done', 'failed', 'cancelled', 'declined'].includes(j.status)) finish(runRow(r.id), 'failed', 'it stopped before the end.')
  }
}

// a run's end: the outcome, and the schedule's count of failures in a row (three pause it)
function finish(run, status, reason = null, editionN = null) {
  const done = db.prepare("UPDATE schedule_runs SET status = ?, reason = ?, edition_n = coalesce(?, edition_n), step = NULL, finished_at = ? WHERE id = ? AND status = 'running'").run(status, reason, editionN, nowIso(), run.id).changes
  if (!done) return
  if (status === 'failed') {
    const s = db.prepare('UPDATE schedules SET failures = failures + 1 WHERE project_id = ? RETURNING *').get(run.project_id)
    if (s && s.failures >= FAILURES && s.status === 'active') {
      db.prepare("UPDATE schedules SET status = 'paused', paused_why = 'failures', changed_by = NULL, changed_at = ? WHERE project_id = ?").run(nowIso(), run.project_id)
      log('paused after failures', run.project_id)
    }
  } else if (status === 'sent' || status === 'empty') db.prepare('UPDATE schedules SET failures = 0 WHERE project_id = ?').run(run.project_id)
  log('run', run.project_id, run.date, status, reason || '')
}

// ---- the job: search the period, the agent writes the edition, email it, mark it final
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function runEdition({ job, store, project, update, stopped }) {
  const runId = JSON.parse(job.spec).run
  let run = runRow(runId)
  const item = store.nextItem(job.id)
  const end = (status, reason, n = null, to = '') => {
    finish(run, status, reason, n)
    if (item) store.finishItem(item.id, status === 'failed' ? 'failed' : 'done', status === 'failed' ? reason : null)
    update()
    const cid = convOf(store, run)
    const line = status === 'sent' ? `Edition ${n} went out by email to ${to}.` : `No edition went out for ${dayLong(run.date)}: ${reason}`
    if (cid) store.addMessage(cid, { role: 'user', kind: 'said', author: 'Reporter', shown: line, api: 0 })
    return line
  }
  if (!run || run.status !== 'running') return 'There was nothing to do.'
  const user = userById(run.user_id)
  if (!user) return end('failed', 'the person it goes to no longer has an account.')

  // a draft people already have for this day is the edition: it goes out as they left it, never written over
  // (Bart, Dec 21, once the first draft came by itself and was changed in the conversation)
  if (run.step === 'search' && !run.stories_job_id) {
    const ready = R.editionForDate(store, run.date)
    if (ready) { db.prepare("UPDATE schedule_runs SET step = 'writing', edition_n = ? WHERE id = ?").run(ready.n, run.id); run = runRow(run.id) }
  }

  // 1. the approved searches over the period
  if (run.step === 'search') {
    if (!run.stories_job_id) {
      const searches = R.approvedSearches(store)
      if (!searches.length) return end('failed', 'no search is approved, so there was nowhere to look for stories.')
      let sj
      try { sj = fideaux.startStorySearch({ store, project, user, cid: null, searches: searches.map(R.forFideaux), since: run.since, until: run.until, title: `Stories for the edition of ${dayShort(run.date)}` }).job }
      catch (e) { return end('failed', `the search could not start: ${e.message}.`) }
      db.prepare('UPDATE schedule_runs SET stories_job_id = ? WHERE id = ?').run(sj.id, run.id)
      run = runRow(run.id)
    }
    const t0 = Date.now()
    for (;;) {
      const sj = jobById(run.stories_job_id)
      if (!sj) return end('failed', 'the search for stories was lost.')
      if (['done', 'failed', 'cancelled', 'declined'].includes(sj.status)) break
      if (stopped()) return 'It was stopped.'
      if (Date.now() - t0 > WAIT_SEARCH_MS) return end('failed', 'the search for stories took too long.')
      await sleep(1000)
    }
    const runs = store.storyRuns(run.stories_job_id)
    if (runs.length && runs.every(r => r.status === 'failed')) return end('failed', `the searches could not be reached (${runs.map(r => `${r.label}: ${r.reason}`).join('; ')}).`)
    if (!candidates(store, run).length) return end('empty', `nothing new came in from ${rangeWords(run.since, run.until)}.`)
    db.prepare("UPDATE schedule_runs SET step = 'writing' WHERE id = ?").run(run.id)
    run = runRow(run.id)
  }

  // 2. the agent writes it, in the conversation the schedule was set in
  if (run.step === 'writing' && !run.edition_n) {
    if (run.tries >= 2) return end('failed', 'the site restarted twice while it was being written.')
    const cid = convOf(store, run)
    if (!cid) return end('failed', 'the conversation the schedule was set in is gone.')
    if (overLimit(user)) return end('failed', `${user.name}'s allowance for this month is used up.`)
    const key = `${project.public_id}:${cid}`
    const t0 = Date.now()
    while (busy.has(key)) { if (Date.now() - t0 > WAIT_BUSY_MS) return end('failed', 'the conversation was busy for too long.'); await sleep(2000) }
    db.prepare('UPDATE schedule_runs SET tries = tries + 1, writing_from = ? WHERE id = ?').run(now(), run.id)
    run = runRow(run.id)
    const s = scheduleOf(project.id)
    const list = candidates(store, run)
    const text = `It is time for the edition of ${dayLong(run.date)} (${s ? low(ruleWords(s)) : 'as scheduled'}).`
    const detail = `Write it now with write_edition for the date ${run.date}, from the stories that came in between ${run.since} and ${run.until}; nothing else may go in it. These are the ones not used before that have kept text (id: title, source, date):\n${list.map(x => `${x.id}: ${x.title.slice(0, 160)}, ${x.source || 'no source'}, ${x.date || 'no date'}`).join('\n')}\nRead the ones worth a closer look (read_stories), pick by the brief and follow its mix. If fewer fit than the brief asks for, write fewer and say so in the account; if none fits, write nothing and say why in one sentence. It is emailed to ${user.name} as soon as you have written it, so do not ask anything first.`
    const { agentFor } = await import('../agents.mjs')
    const { turn } = await import('../loop.mjs')
    const agent = agentFor('reporter')
    const emit = startAnswer(key, agent.name)
    try { await turn({ agent, store, project, user, cid, text, from: agent.name, emit, detail }) }
    finally { endAnswer(key) }
    run = runRow(run.id)
    if (!run.edition_n) {
      const last = store.db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1').get(cid)
      if (last?.kind === 'error') return end('failed', String(last.shown || 'the answer stopped.').replace(/\s+/g, ' ').trim())
      const said = last?.role === 'assistant' && last.content ? JSON.parse(last.content).filter(b => b.type === 'text').map(b => b.text).join(' ').replace(/\s+/g, ' ').trim() : ''
      return end('empty', said ? `${said.slice(0, 300)}${said.length > 300 ? '…' : ''}` : 'nothing that came in fit the brief.')
    }
  }

  // 3. email it to the person the schedule names, once, and mark it final; then the copies, each with its own thumbs
  const e = R.edition(store, run.edition_n)
  if (run.step === 'sending') return e?.status === 'final' ? end('sent', null, e.n, user.email)      // it had gone out, and the site restarted during the copies
    : end('failed', 'the site restarted while it was being emailed, so it may not have arrived; it was not sent again.')
  if (!e) return end('failed', 'the edition it wrote is gone.')
  if (!mailReady()) return end('failed', 'email is not set up on this server.')
  db.prepare("UPDATE schedule_runs SET step = 'sending' WHERE id = ?").run(run.id)
  const send = u => sendOne({ to: u.email, fromName: R.nameOf(store) || 'Reporter', subject: e.subject, html: forReader(store, project, e, u.id, true), text: e.text })
  try { await send(user) }
  catch (err) { if (err instanceof MailError) return end('failed', err.message); throw err }
  R.markFinal(store, e.n, 'the schedule')
  const got = [user.email], not = []
  for (const u of copiesOf(project.id).filter(u => u.id !== user.id)) {
    try { await send(u); got.push(u.email) } catch (err) { if (!(err instanceof MailError)) log('copy failed', run.project_id, err?.stack || err); not.push(u.email) }
  }
  return end('sent', null, e.n, `${andWords(got)}${not.length ? `. The copy for ${andWords(not)} could not be sent` : ''}`)
}
function convOf(store, run) {
  const s = scheduleOf(run.project_id)
  return s?.conversation_id && store.conversation(s.conversation_id) ? s.conversation_id : null
}

export const register = () => registerRunner('edition', runEdition)
