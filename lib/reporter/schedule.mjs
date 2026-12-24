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
//      'edition' in a queue of its own (lib/jobs.mjs), which searches, has the agent write the edition in the
//      conversation the schedule was set in, emails it with lib/mail.mjs to the person it goes to, marks it final, and
//      emails the copies.
//      What is due is stored, not held in memory. A run cut by a restart carries on with its job.
//   4. Nothing that goes wrong once costs an edition, and no count does (Bart, Dec 23, of a limit of 20 searches: "that
//      is a TERRIBLE BUG to have some limit that just breaks the entire thing, unbeknownst at due to no fault by the
//      user"). A try that fails is made again after AGAIN_MIN, from the step it had reached, until the day is over; an
//      hour late, its readers get an email that says why, and another if the day ends without it. The next edition covers
//      the days that had none. A newsletter never pauses itself.
//   5. A source that stopped working is seen to without anyone noticing it first (lib/reporter/sources.mjs).
// "Now" comes from lib/clock.mjs only, so a check can move it.
import { db, now } from '../db.mjs'
import { nowMs, nowIso } from '../clock.mjs'
import { SCHEDULE_TICK_MS, ORIGIN } from '../config.mjs'
import { createJob, jobById, registerRunner } from '../jobs.mjs'
import { projectById, overLimit } from '../projects.mjs'
import { userById } from '../auth.mjs'
import { storeFor } from '../research/store.mjs'
import { busy, startAnswer, endAnswer } from '../research/busy.mjs'
import { sendOne, mailReady } from '../mail.mjs'
import { html } from '../html.mjs'
import * as fideaux from '../fideaux.mjs'
import * as R from './store.mjs'
import { broken, findAnother } from './sources.mjs'
import { rangeWords, forReader } from './edition.mjs'
import { settled } from './steps.mjs'

const LATE_MS = 3 * 3600e3          // an edition is tried until its day is over, and at least this long after its time
const AGAIN_MIN = [5, 15, 60, 120]  // minutes from a try that failed to the next one; the last holds for the rest of the day
const TELL_MS = 3600e3              // an edition that is not out this long after its time: its readers are told by email
const TELL_AGAIN_MS = Math.min(15 * 60e3, SCHEDULE_TICK_MS * 15)     // and when that email does not go out, tried again after this
const BUSY_MS = 10 * 60e3           // someone is talking with the assistant this long: the edition is tried again later
const CATCH_UP_DAYS = 31            // the furthest back an edition goes for days that had none
const NAMED = 1000                  // the stories named to the agent in the run's message; it is told how many more there are
const SOURCES_AGAIN_MS = 3600e3    // from a look for another source that did not work out to the next one
const COPY_AGAIN_MS = Math.min(20_000, SCHEDULE_TICK_MS)             // between two tries to send a copy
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
// edition looks at yesterday and today (what came in since the last one), a weekly one at the week since the last. Days
// since the last edition that got none are covered too, so a day that failed costs a day, never its stories.
export function periodOf(s, date) {
  let since = addDays(date, -7)
  for (let i = 1; i <= 7; i++) { const d = addDays(date, -i); if (s.days.includes(dow(d))) { since = d; break } }
  for (const r of db.prepare('SELECT * FROM schedule_runs WHERE project_id = ? AND date < ? ORDER BY date DESC').all(s.project_id, date)) {
    const none = ['failed', 'missed', 'held'].includes(r.status)
    // the last edition there was: from its day, unless the newsletter was paused or its days changed since
    const from = none ? r.since : Date.parse(s.from_at) <= Date.parse(r.due_at) ? r.date : since
    if (from < since) since = from
    if (!none) break
  }
  const furthest = addDays(date, -CATCH_UP_DAYS)
  return { since: since < furthest ? furthest : since, until: date }
}
// when an edition is given up: the end of its day in the schedule's zone, or three hours after its time when that is later
const overAt = (dueMs, date, tz) => Math.max(dueMs + LATE_MS, instant(addDays(date, 1), '00:00', tz))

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
    v.line = 'The newsletter is paused. No edition comes until you resume it.'
  } else {
    const n = nextDue(s)
    if (!settled(storeFor(project.public_id), project)) v.line = `${v.rule}, by email to ${v.to}. The first one comes once the steps before it are settled; the Brief page lists them.`
    else if (n) v.next = `${DAY_WORDS[dow(n.date)].slice(0, 3)}, ${MONTHS[Number(n.date.slice(5, 7)) - 1].slice(0, 3)} ${Number(n.date.slice(8))}, ${timeWords(s.time)}`
    if (v.next || !v.line) v.line = n ? `The next edition comes ${dayLong(n.date)} at ${timeWords(s.time)} ${zoneWords(s.tz)}, by email to ${v.to}.` : `${v.rule}, by email to ${v.to}.`
  }
  const r = lastRun(project.id)
  if (r && r.status !== 'sent' && r.status !== 'running') v.last = `No edition came on ${dayLong(r.date)}: ${r.reason}${r.status === 'empty' ? '' : ' What came in goes into the next one.'}`
  if (r?.status === 'running') v.last = r.try_at ? `The edition of ${dayLong(r.date)} is late: ${r.reason} It is tried again at ${clockIn(r.try_at, s.tz)}.` : `The edition of ${dayLong(r.date)} is being made now.`
  return v
}
// an instant as the hour people read: "9:05 AM"
const clockIn = (iso, tz) => { const w = wall(Date.parse(iso), tz); return timeWords(`${String(w.hh).padStart(2, '0')}:${String(w.mm).padStart(2, '0')}`) }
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
  return `The schedule: ${low(ruleWords(s))} (${s.tz}), by email to ${to?.name} (${to?.email})${copies.length ? `, with a copy to ${andWords(copies.map(c => c.name))}` : ''}; ${s.status === 'paused' ? 'paused' : n ? `the next edition is due ${n.date}` : 'active'}.${r ? ` The last scheduled day, ${r.date}: ${{ sent: `edition ${r.edition_n} was sent`, running: r.try_at ? `late (${r.reason}), tried again at ${clockIn(r.try_at, s.tz)}` : 'being made now', empty: `no edition (${r.reason})`, failed: `failed (${r.reason})`, missed: `missed (${r.reason})`, held: `held back (${r.reason})` }[r.status]}.` : ''}`
}

// ---- the run's period, for write_edition: while a scheduled edition is being written for this date, only what its
// search found (and pages kept since it started) may go in it
export const writingRun = (projectId, date) => db.prepare("SELECT * FROM schedule_runs WHERE project_id = ? AND date = ? AND status = 'running' AND step = 'writing'").get(projectId, date) || null
export function checkPeriod(store, run, input) {
  const ok = new Set(candidates(store, run).map(s => s.id))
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
function candidates(store, run) {
  if (!run.stories_job_id) return []
  const used = R.usedIds(store)
  return store.db.prepare(`SELECT DISTINCT s.id, s.title, s.source, s.date, s.kind FROM story_finds f JOIN stories s ON s.id = f.story_id
    WHERE f.job_id = ? AND s.summary IS NOT NULL AND s.summary != '' ORDER BY coalesce(s.date, '') DESC, s.id DESC`).all(run.stories_job_id).filter(s => !used.has(s.id))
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
  // each newsletter by itself: a fault in one never keeps the others from their time
  const each = (rows, what, fn) => { for (const r of rows) { try { fn(r) } catch (e) { log(what, r.project_id, e?.stack || e) } } }
  try {
    each(db.prepare("SELECT * FROM schedule_runs WHERE status = 'running'").all(), 'could not go on', goOn)
    each(db.prepare("SELECT * FROM schedules WHERE status = 'active'").all().map(row), 'could not start', begin)
    await tellReaders()
    each(db.prepare("SELECT * FROM schedules WHERE status = 'active'").all().map(row), 'could not look after the sources', lookAfterSources)
  } finally { ticking = false }
}
// a newsletter whose time has come: its day is claimed, and its job started
function begin(s) {
  const at = nowMs(), due = lastDue(s, at)
  if (!due || db.prepare('SELECT 1 FROM schedule_runs WHERE project_id = ? AND date = ?').get(s.project_id, due.date)) return
  const project = projectById(s.project_id)
  if (!project || project.type !== 'reporter') return
  if (!settled(storeFor(project.public_id), project)) return      // the schedule starts once the steps are settled
  const { since, until } = periodOf(s, due.date)
  const ins = (status, reason) => db.prepare(`INSERT INTO schedule_runs (project_id, date, due_at, since, until, user_id, status, step, reason, claimed_at, finished_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(project_id, date) DO NOTHING RETURNING *`)
    .get(s.project_id, due.date, new Date(due.ms).toISOString(), since, until, s.user_id, status, status === 'running' ? 'search' : null, reason, nowIso(), status === 'running' ? null : nowIso())
  if (at >= overAt(due.ms, due.date, s.tz)) {
    ins('missed', `The Workshop was not running from ${timeWords(s.time)} until the day was over.`)
    return log('missed', project.public_id, due.date)
  }
  const run = ins('running', null)
  if (run) startRun(run, project)
}
// who it goes to now: the person may have changed since the day was claimed
const readerOf = (run, project) => recipientOf(project.id) || (run.user_id && userById(run.user_id)) || userById(project.owner_id) || null
function startRun(run, project) {
  const user = readerOf(run, project)
  const job = createJob({ project, user, cid: null, kind: 'edition', lane: 'claude', title: `The edition of ${dayShort(run.date)}`, spec: { run: run.id }, items: [{ label: run.date }] })
  if (job.refused) return notYet(run.id, job.refused)
  db.prepare('UPDATE schedule_runs SET job_id = ?, user_id = ?, try_at = NULL, tries = 0 WHERE id = ?').run(job.id, user?.id ?? null, run.id)
  log('started', project.public_id, run.date, 'job', job.n)
}
// a run under way: its next try when that is due, and a try whose job ended without saying how
function goOn(r) {
  const project = projectById(r.project_id)
  if (!project) return finish(r, 'failed', 'the project is gone.')
  if (r.try_at) {
    if (Date.parse(r.try_at) > nowMs()) return
    const s = scheduleOf(r.project_id)
    if (s?.status !== 'active') return finish(r, 'held', `the newsletter was ${s?.status || 'stopped'} before it could be made.`)
    if (nowMs() >= overAt(Date.parse(r.due_at), r.date, s.tz)) {
      const store = storeFor(project.public_id)
      finish(r, 'failed', r.reason)
      return store.addMessage(convOf(store, r), { role: 'user', kind: 'said', author: 'Reporter', shown: `No edition went out for ${dayLong(r.date)}: ${r.reason} What came in goes into the next one.`, api: 0 })
    }
    return startRun(r, project)
  }
  if (!r.job_id) return startRun(r, project)        // claimed, and the server stopped before its job was made
  const j = jobById(r.job_id)
  if (j?.status === 'cancelled') return finish(r, 'held', 'someone stopped its job.')
  if (j && !['done', 'failed', 'declined'].includes(j.status)) return
  if (r.step === 'sending') return finish(r, 'failed', MAYBE_SENT)
  notYet(r.id, 'the work on it broke off.')
}
const MAYBE_SENT = 'the site restarted while it was being emailed, so it may not have arrived; it was not sent again. It is on the Editions page.'

// a try that did not make it: another one later in the day, or the end when the day is over by then. Nothing that stops
// an edition ends the newsletter, and nothing is given up at the first try (Bart, Dec 23). Returns what people read.
function notYet(runId, reason) {
  const run = runRow(runId), s = scheduleOf(run.project_id), tz = s?.tz || 'America/Los_Angeles'
  const next = nowMs() + AGAIN_MIN[Math.min(run.fails, AGAIN_MIN.length - 1)] * 60e3
  if (next >= overAt(Date.parse(run.due_at), run.date, tz)) {
    finish(run, 'failed', reason)
    return { line: `No edition went out for ${dayLong(run.date)}: ${reason} What came in goes into the next one.`, first: true }
  }
  const at = new Date(next).toISOString()
  db.prepare("UPDATE schedule_runs SET fails = fails + 1, try_at = ?, reason = ? WHERE id = ? AND status = 'running'").run(at, reason, run.id)
  log('run', run.project_id, run.date, 'not yet', reason, 'again at', at)
  return { line: `The edition of ${dayLong(run.date)} is not out yet: ${reason} I will try again at ${clockIn(at, tz)}.`, first: !run.fails }
}
// a run's end, with its outcome
function finish(run, status, reason = null, editionN = null) {
  const done = db.prepare("UPDATE schedule_runs SET status = ?, reason = ?, edition_n = coalesce(?, edition_n), step = NULL, try_at = NULL, finished_at = ? WHERE id = ? AND status = 'running'").run(status, reason, editionN, nowIso(), run.id).changes
  if (done) log('run', run.project_id, run.date, status, reason || '')
}

// ---- telling the people who get it, by email, that an edition is late or did not come: they never find out by its absence
const tellAfter = new Map()         // a run whose email did not go out -> when to try it again
async function tellReaders() {
  const at = nowMs(), hourAgo = new Date(at - TELL_MS).toISOString(), dayAgo = new Date(at - 86400e3).toISOString()
  const late = db.prepare("SELECT *, 'late' AS tell FROM schedule_runs WHERE status = 'running' AND noticed IS NULL AND due_at <= ? AND (fails > 0 OR claimed_at <= ?)").all(hourAgo, hourAgo)
  const none = db.prepare("SELECT *, 'none' AS tell FROM schedule_runs WHERE status IN ('failed', 'missed') AND coalesce(noticed, '') <> 'none' AND finished_at >= ?").all(dayAgo)
  for (const run of [...late, ...none]) {
    const project = projectById(run.project_id), s = scheduleOf(run.project_id)
    if (!project || !s || (tellAfter.get(run.id) || 0) > Date.now()) continue
    const to = [readerOf(run, project), ...copiesOf(project.id)].filter(Boolean)
    try {
      for (const u of to) await sendOne({ to: u.email, fromName: 'The Workshop', track: false, ...noticeOf(run, project, s) })
      db.prepare('UPDATE schedule_runs SET noticed = ? WHERE id = ?').run(run.tell, run.id)
      tellAfter.delete(run.id)
      log('told', run.project_id, run.date, run.tell)
    } catch (e) { tellAfter.set(run.id, Date.now() + TELL_AGAIN_MS); log('could not tell', run.project_id, run.date, e?.message || e) }
  }
}
// ---- a source that stopped working: the agent proposes another way to it, and the person who gets the newsletter is told
const seeing = new Map()            // a newsletter whose sources are being seen to -> when they may be looked at again
function lookAfterSources(s) {
  if ((seeing.get(s.project_id) || 0) > Date.now()) return
  const project = projectById(s.project_id)
  if (!project || project.type !== 'reporter' || db.prepare("SELECT 1 FROM schedule_runs WHERE project_id = ? AND status = 'running'").get(s.project_id)) return
  const store = storeFor(project.public_id), list = broken(store)
  if (!list.length) return
  const user = readerOf({ user_id: s.user_id }, project), cid = convOf(store, { project_id: s.project_id }), key = `${project.public_id}:${cid}`
  if (!user || overLimit(user) || busy.has(key)) return
  seeing.set(s.project_id, Infinity)
  let wait = SOURCES_AGAIN_MS
  seeTo({ store, project, user, cid, key, list })
    .then(seen => { if (seen) wait = 0 }, e => log('could not see to the sources', project.public_id, e?.stack || e))
    .finally(() => seeing.set(s.project_id, Date.now() + wait))
}
async function seeTo({ store, project, user, cid, key, list }) {
  const { agentFor } = await import('../agents.mjs')
  const agent = agentFor('reporter'), emit = startAnswer(key, agent.name)
  let done
  try { done = await findAnother({ store, project, user, cid, list, agent, emit }) } finally { endAnswer(key) }
  if (!done) return false            // they can be read after all: looked at again later, not at the next tick
  log('sources', project.public_id, 'gone', done.gone.length, 'proposed', done.ready.length)
  const mail = sourcesMail(store, project, cid, done)
  for (let k = 0; k < 3; k++) {
    if (k) await sleep(COPY_AGAIN_MS)
    try { await sendOne({ to: user.email, fromName: 'The Workshop', track: false, ...mail }); break } catch (e) { log('could not tell of the sources', project.public_id, e?.message || e) }
  }
  return true
}
function sourcesMail(store, project, cid, { gone, ready }) {
  const name = R.nameOf(store) || project.name, one = gone.length === 1
  return letter({
    subject: ready.length ? `${name}: a new source needs your OK` : `${name}: ${one ? 'a source' : `${gone.length} sources`} can no longer be read`,
    lines: [one ? `${gone[0].label} can no longer be read: ${gone[0].reason}.` : `These sources can no longer be read: ${gone.map(g => `${g.label} (${g.reason})`).join('; ')}.`,
      ready.length ? `${andWords(ready)} can take ${ready.length === 1 && one ? 'its' : 'their'} place from the next edition, once you approve ${ready.length === 1 ? 'it' : 'them'}.` : `Nothing was found to take ${one ? 'its' : 'their'} place. The newsletter goes on without ${one ? 'it' : 'them'}.`],
    link: `${ORIGIN}${project.path}/chat/${cid}`, linkWords: ready.length ? `Approve ${ready.length === 1 ? 'it' : 'them'}` : 'Open the conversation',
  })
}

/** The email about an edition that is late or did not come: { subject, text, html }. */
export function noticeOf(run, project, s) {
  const name = R.nameOf(storeFor(project.public_id)) || project.name, late = run.tell === 'late'
  const next = s.status === 'active' ? nextDue(s) : null
  const why = run.reason || 'it is taking longer than it should.'
  const lines = late
    ? [`The edition of ${dayLong(run.date)} was due at ${clockIn(run.due_at, s.tz)} and is not out yet: ${why}`, 'It is tried again through the day, and comes by email as soon as it is made.']
    : [`There was no edition of ${name} on ${dayLong(run.date)}: ${why}`, `What came in goes into the next one${next ? `, on ${dayLong(next.date)} at ${timeWords(s.time)}` : ''}.`]
  return letter({ subject: late ? `${name}: the edition of ${dayShort(run.date)} is late` : `${name}: no edition on ${dayShort(run.date)}`,
    lines, link: `${ORIGIN}${project.path}/editions`, linkWords: 'See the editions' })
}
// a short email from The Workshop itself: a few lines and one link
function letter({ subject, lines, link, linkWords }) {
  const p = 'margin:0 0 20px;font:17px/1.5 -apple-system,Helvetica,Arial,sans-serif;color:#1d1d1f'
  return {
    subject,
    text: `${lines.join('\n\n')}\n\n${linkWords}:\n${link}\n`,
    html: String(html`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;background:#ffffff"><div style="max-width:560px;padding:32px 24px">
${lines.map(l => html`<p style="${p}">${l}</p>
`)}<p style="${p}"><a href="${link}" style="color:#1d1d1f">${linkWords}</a></p>
</div></body></html>`),
  }
}

// ---- the job: search the period, the agent writes the edition, email it, mark it final
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function runEdition({ job, store, project, update, stopped }) {
  let run = runRow(JSON.parse(job.spec).run)
  const item = store.nextItem(job.id)
  if (!run || run.status !== 'running') return 'There was nothing to do.'
  const over = overAt(Date.parse(run.due_at), run.date, scheduleOf(project.id)?.tz || 'America/Los_Angeles')
  const set = (cols, ...v) => { db.prepare(`UPDATE schedule_runs SET ${cols} WHERE id = ?`).run(...v, run.id); run = runRow(run.id) }
  const say = (line, failed = null) => {
    if (item) store.finishItem(item.id, failed ? 'failed' : 'done', failed)
    update()
    return line
  }
  const inConversation = line => store.addMessage(convOf(store, run), { role: 'user', kind: 'said', author: 'Reporter', shown: line, api: 0 })
  // the run is over: sent, or nothing to send
  const end = (status, reason, line) => { finish(run, status, reason, run.edition_n); inConversation(line); return say(line) }
  // this try did not make it: the next one is set (notYet), and the conversation hears of the first and of the end
  const again = reason => { const r = notYet(run.id, reason); if (r.first) inConversation(r.line); return say(r.line, reason) }

  const user = readerOf(run, project)
  if (!user) return again('there is nobody to send it to.')

  // a draft people already have for this day is the edition: it goes out as they left it, never written over
  // (Bart, Dec 21, once the first draft came by itself and was changed in the conversation)
  if (run.step === 'search') {
    const ready = R.editionForDate(store, run.date)
    if (ready) set("step = 'writing', edition_n = ?", ready.n)
  }

  // 1. the approved searches over the period
  if (run.step === 'search') {
    if (!run.stories_job_id) {
      const searches = R.approvedSearches(store)
      if (!searches.length) return again('no search is approved, so there was nowhere to look for stories.')
      let sj
      try { sj = fideaux.startStorySearch({ store, project, user, cid: null, searches: searches.map(R.forFideaux), since: run.since, until: run.until, title: `Stories for the edition of ${dayShort(run.date)}`, edition: run.id }).job }
      catch (e) { return again(`the search could not start: ${e.message}.`) }
      set('stories_job_id = ?', sj.id)
    }
    let sj
    for (;;) {
      sj = jobById(run.stories_job_id)
      if (!sj || ['done', 'failed', 'cancelled', 'declined'].includes(sj.status)) break
      if (stopped()) return 'It was stopped.'
      if (nowMs() >= over) return again('the search for stories was still running when the day was over.')
      await sleep(1000)
    }
    // a search that broke off, or reached nothing at all, is made again; one that keeps breaking off gives what it found
    const runs = store.storyRuns(run.stories_job_id), failed = runs.filter(r => r.status === 'failed'), found = candidates(store, run).length
    if ((sj?.status !== 'done' && (run.fails < 3 || !found)) || (runs.length && failed.length === runs.length)) {
      set('stories_job_id = NULL')
      return again(sj?.status === 'done' ? `the searches could not be reached (${failed.slice(0, 3).map(r => `${r.label}: ${r.reason}`).join('; ')}${failed.length > 3 ? `; and ${failed.length - 3} more` : ''}).` : 'the search for stories broke off.')
    }
    if (!found) { const why = `nothing new came in from ${rangeWords(run.since, run.until)}.`; return end('empty', why, `No edition went out for ${dayLong(run.date)}: ${why}${unread(store, run)}`) }
    set("step = 'writing'")
  }

  // 2. the agent writes it, in the conversation the schedule was set in
  if (run.step === 'writing' && !run.edition_n) {
    if (run.tries >= 2) return again('the site restarted twice while it was being written.')
    const cid = convOf(store, run)
    if (overLimit(user)) return again(`${user.name}'s Claude allowance for this month is used up. Bart Decrem or Luke Miratrix can raise it.`)
    const key = `${project.public_id}:${cid}`
    const t0 = Date.now()
    while (busy.has(key)) { if (Date.now() - t0 > BUSY_MS) return again('the conversation was busy.'); await sleep(2000) }
    set('tries = tries + 1, writing_from = ?', now())
    const s = scheduleOf(project.id)
    const all = candidates(store, run), list = all.slice(0, NAMED), missing = unread(store, run)
    const text = `It is time for the edition of ${dayLong(run.date)} (${s ? low(ruleWords(s)) : 'as scheduled'}).${run.fails ? ` An earlier try today did not finish: ${run.reason}` : ''}`
    const detail = `Write it now with write_edition for the date ${run.date}, from the stories that came in between ${run.since} and ${run.until}; nothing else may go in it. These are the ones not used before that have kept text (id: title, source, date):\n${list.map(x => `${x.id}: ${x.title.slice(0, 160)}, ${x.source || 'no source'}, ${x.date || 'no date'}`).join('\n')}${all.length > list.length ? `\nand ${all.length - list.length} more, which list_stories gives` : ''}\nRead the ones worth a closer look (read_stories), pick by the brief and follow its mix. If fewer fit than the brief asks for, write fewer and say so in the account; if none fits, write nothing and say why in one sentence.${missing ? `${missing} Say so in the account.` : ''} It is emailed to ${user.name} as soon as you have written it, so do not ask anything first.`
    const { agentFor } = await import('../agents.mjs')
    const { turn } = await import('../loop.mjs')
    const agent = agentFor('reporter')
    const emit = startAnswer(key, agent.name)
    try { await turn({ agent, store, project, user, cid, text, from: agent.name, emit, detail }) }
    finally { endAnswer(key) }
    run = runRow(run.id)
    if (!run.edition_n) {
      const last = store.db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1').get(cid)
      if (last?.kind === 'error') return again(saidOf(last.shown || 'the answer stopped.'))
      const said = last?.role === 'assistant' && last.content ? JSON.parse(last.content).filter(b => b.type === 'text').map(b => b.text).join(' ').replace(/\s+/g, ' ').trim() : ''
      const why = said ? `${said.slice(0, 300)}${said.length > 300 ? '…' : ''}` : 'nothing that came in fit the brief.'
      return end('empty', why, `No edition went out for ${dayLong(run.date)}: ${why}`)
    }
  }

  // 3. email it to the person the schedule names, once, and mark it final; then the copies, each with its own thumbs
  const e = R.edition(store, run.edition_n)
  if (run.step === 'sending') {        // the site restarted here: it had gone out and the copies were under way, or nobody can tell
    if (e?.status === 'final') return end('sent', null, `Edition ${e.n} went out by email to ${user.email}.`)
    finish(run, 'failed', MAYBE_SENT)
    const line = `The edition of ${dayLong(run.date)}: ${MAYBE_SENT}`
    inConversation(line)
    return say(line, MAYBE_SENT)
  }
  if (!e) { set("edition_n = NULL, step = 'writing'"); return again('the edition that was written is gone.') }
  if (!mailReady()) return again('email is not set up on this server.')
  const send = async u => {
    const mail = { to: u.email, fromName: R.nameOf(store) || 'Reporter', subject: e.subject, html: forReader(store, project, e, u.id, true), text: e.text }
    if (u.id === user.id) set("step = 'sending'")
    return sendOne(mail)
  }
  try { await send(user) }
  catch (err) { set("step = 'writing'"); log('not sent', run.project_id, err?.stack || err); return again(saidOf(err?.message || 'it could not be emailed.')) }
  R.markFinal(store, e.n, 'the schedule')
  const got = [user.email]
  let left = copiesOf(project.id).filter(u => u.id !== user.id)
  for (let k = 0; k < 3 && left.length; k++) {
    if (k) await sleep(COPY_AGAIN_MS)
    const not = []
    for (const u of left) { try { await send(u); got.push(u.email) } catch (err) { log('copy failed', run.project_id, err?.stack || err); not.push(u) } }
    left = not
  }
  return end('sent', null, `Edition ${e.n} went out by email to ${andWords(got)}.${left.length ? ` The copy for ${andWords(left.map(u => u.email))} could not be sent.` : ''}${unread(store, run)}`)
}
// an error as a reason: without its "try again", which the schedule does itself
const saidOf = text => String(text).replace(/\s+/g, ' ').replace(/ Try again[^.]*\./g, '').trim()
// the searches of a run that could not be read, in a sentence with a space before it, or nothing
function unread(store, run) {
  const not = run.stories_job_id ? store.storyRuns(run.stories_job_id).filter(r => r.status === 'failed') : []
  const gone = new Set(R.approvedSearches(store).filter(s => s.broken_at).map(s => s.spec.label))
  const now1 = not.filter(r => !gone.has(r.label)), still = not.filter(r => gone.has(r.label))
  return `${now1.length ? ` Could not read ${andWords(now1.map(r => r.label))} this time.` : ''}${still.length ? ` ${andWords(still.map(r => r.label))} can no longer be read.` : ''}`
}
// the conversation the schedule was set in; when that is gone, the newest there is, or a new one
function convOf(store, run) {
  const s = scheduleOf(run.project_id)
  if (s?.conversation_id && store.conversation(s.conversation_id)) return s.conversation_id
  const id = store.conversations()[0]?.id ?? store.newConversation('Reporter')
  db.prepare('UPDATE schedules SET conversation_id = ? WHERE project_id = ?').run(id, run.project_id)
  return id
}

export const register = () => registerRunner('edition', runEdition)
