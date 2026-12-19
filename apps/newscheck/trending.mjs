// Known knowledge, every morning: briefs on the ten news stories trending on X in the US (Calm Filter's trending.mjs,
// hilma apps/calm-filter/server/trending.mjs). On or off on the Known knowledge page (the project's owner), recorded
// against the owner who turned it on (app_daily). A timer claims the day at or after 6:10 in the morning Pacific,
// before anything starts, so a day runs once; the run (app_trend) finds the stories, then writes one brief per story,
// keeping how far it came, so a restart carries on with the stories not yet written. A story that trends again
// refreshes its brief in place. Briefs are kept two weeks.
import { sql, one, allowance } from './door.mjs'
import * as F from './store.mjs'
import { findTrends, writeBrief } from './model.mjs'

export const HOUR = 6, MINUTE = 10       // Pacific
const TICK_MS = process.env.WORKSHOP_CLOCK_FILE ? 300 : 30_000
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'trending', ...a)
const pacific = ms => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms)).map(p => [p.type, p.value]))
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

/** { on, by (name), set_at, last_day } for the Known knowledge page. */
export async function dailyOf() {
  const r = await one('SELECT * FROM app_daily WHERE id = 1')
  return r ? { on: true, by: r.user_name, set_at: r.set_at, last_day: r.last_day } : { on: false }
}
export async function setDaily(user, on) {
  if (!on) return (await sql('DELETE FROM app_daily WHERE id = 1')).changes > 0
  await sql('INSERT INTO app_daily (id, user_id, user_name, set_at) VALUES (1,?,?,?) ON CONFLICT(id) DO UPDATE SET user_id = excluded.user_id, user_name = excluded.user_name, set_at = excluded.set_at', user.id, user.name, F.nowIso())
  setImmediate(() => tick().catch(e => log('tick failed', e?.message || e)))
  return true
}

export function start() {
  setInterval(() => tick().catch(e => log('tick failed', e?.message || e)), TICK_MS)
  tick().catch(e => log('tick failed', e?.message || e))
}
let ticking = false
export async function tick() {
  if (ticking) return
  ticking = true
  try {
    const { day, minutes } = pacific(F.nowMs())
    const d = await one('SELECT * FROM app_daily WHERE id = 1')
    if (d && minutes >= HOUR * 60 + MINUTE && d.last_day !== day) {
      // claimed first: a day runs once, whatever happens after
      if ((await sql('UPDATE app_daily SET last_day = ? WHERE id = 1 AND last_day IS NOT ?', day, day)).changes) {
        const limit = await allowance(d.user_id)
        if (limit) log('skipped:', limit)
        else { await sql('INSERT OR IGNORE INTO app_trend (day, user_id, started_at) VALUES (?,?,?)', day, d.user_id, F.nowIso()); log('started', day) }
      }
    }
    for (const run of await sql('SELECT * FROM app_trend WHERE finished_at IS NULL ORDER BY day')) await carryOn(run)
  } finally { ticking = false }
}

// one step of a morning's run at a time, each saved, until it is done
async function carryOn(run) {
  await F.pruneBriefs()
  for (;;) {
    const r = await one('SELECT * FROM app_trend WHERE day = ?', run.day)
    const stories = r.stories ? JSON.parse(r.stories) : null
    if (stories && r.next >= stories.length) {
      await sql('UPDATE app_trend SET finished_at = ? WHERE day = ?', F.nowIso(), r.day)
      log('done', r.day, `wrote ${r.wrote}`, r.failed ? `${r.failed} did not work` : '')
      return
    }
    const limit = await allowance(r.user_id)
    if (limit) { await sql('UPDATE app_trend SET finished_at = ? WHERE day = ?', F.nowIso(), r.day); log('stopped:', limit); return }
    if (!stories) {
      try {
        const found = await findTrends((await F.currentBriefs()).map(b => ({ id: b.id, topic: b.topic })), r.user_id)
        await sql('UPDATE app_trend SET stories = ? WHERE day = ?', JSON.stringify(found), r.day)
      } catch (e) {
        await sql("UPDATE app_trend SET stories = '[]', failed = failed + 1 WHERE day = ?", r.day)
        log('no stories', String(e?.message || e).slice(0, 200))
      }
      continue
    }
    const s = stories[r.next]
    try {
      const old = s.same_as ? await F.brief(s.same_as) : null
      const b = await writeBrief(s, old, r.user_id)
      await F.saveBrief({ ...b, id: old?.id, made_by: 'trending', trended_on: r.day })
      await sql('UPDATE app_trend SET next = next + 1, wrote = wrote + 1 WHERE day = ?', r.day)
    } catch (e) {
      await sql('UPDATE app_trend SET next = next + 1, failed = failed + 1 WHERE day = ?', r.day)
      log(s.topic, 'failed', String(e?.message || e).slice(0, 200))
    }
  }
}
