// Answering a claim, the same way for the Chrome extension and for a story an editor adds (Calm Filter's check
// server, hilma apps/calm-filter/server/server.mjs). In order: an exact repeat of a claim already checked; a stored
// claim Haiku says is the same; a brief of Known knowledge that settles it (Haiku, a few seconds); else a check on the
// web (Sonnet with web search, about half a minute), with the brief as its starting point when there is one. A new
// check is queued (at most CHECKS_AT_ONCE) and the caller gets the claim at once with status "checking". Every call is
// recorded against the member it is for (`who`: the key's maker, or the editor who added it) and refused when they are
// over their allowance.
import * as F from './store.mjs'
import { sameClaim, checkClaim, fromBrief } from './model.mjs'
import { allowance, one } from './door.mjs'

const CHECKS_AT_ONCE = 2
const STALE_UNCONFIRMED_MS = 10 * 60e3
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), 'newscheck', ...a)

export class Refused extends Error {}
const refuseIfOver = async who => { const limit = await allowance(who); if (limit) throw new Refused(limit) }

// ---- the queue
const waiting = [], active = new Set()
let running = 0
function enqueue(id, who) {
  if (!active.has(id)) { active.add(id); waiting.push({ id, who }) }
  pump()
}
function pump() {
  while (running < CHECKS_AT_ONCE && waiting.length) {
    const job = waiting.shift()
    running++
    runCheck(job).catch(e => log(job.id, 'error', e?.message || e)).finally(() => { running--; active.delete(job.id); pump() })
  }
}
async function runCheck({ id, who }) {
  const c = await F.claim(id)
  if (!c) return
  const t = Date.now()
  try {
    await refuseIfOver(who)
    const brief = c.brief_id ? await F.brief(c.brief_id) : null
    const out = await checkClaim(c.claim, c.post, brief, who)
    await F.finish(id, { ...out, seconds: (Date.now() - t) / 1000 })
    log(id, out.verdict, `${((Date.now() - t) / 1000).toFixed(1)} s`, out.dropped ? `${out.dropped} unseen sources dropped` : '')
  } catch (e) {
    await F.fail(id, String(e?.message || e).slice(0, 500), (Date.now() - t) / 1000)
    log(id, 'failed', String(e?.message || e).slice(0, 200))
  }
}
/** An unconfirmed answer older than ten minutes is checked again behind the old one (not when a person has rated it). */
async function refreshIfStale(c, who) {
  if (!c.human_verdict && c.status === 'done' && c.verdict === 'unconfirmed' && F.nowMs() - Date.parse(c.checked_at) > STALE_UNCONFIRMED_MS && !(await allowance(who))) enqueue(c.id, who)
}
/** At start: every check a restart cut off is queued again, for the member it was for. */
export async function resume() {
  const key = await one('SELECT created_by FROM app_keys WHERE id = 1')
  for (const r of await F.unfinished()) { const who = r.meter_user ?? key?.created_by; if (who) enqueue(r.id, who) }
}

/**
 * The answer to a claim: the stored claim it is (finished, or still being checked). { who, claim, post, cameFrom,
 * addedBy }. Throws Refused when the member is over their allowance and a model would be needed.
 */
export async function answerClaim({ who, claim: text, post = {}, cameFrom, addedBy = null }) {
  let found = await F.exact(text)
  if (!found) {
    const rows = await F.candidates(text)
    if (rows.length) {
      await refuseIfOver(who)
      try { found = await sameClaim(text, rows, who) } catch (e) { log('match failed', e?.message || e) }
    }
  }
  if (found) { await refreshIfStale(found, who); return F.claim(found.id) }
  await refuseIfOver(who)
  const brief = await F.briefFor(text)
  if (brief) {
    const t = Date.now()
    try {
      const out = await fromBrief(text, brief, who)
      if (out) {
        const id = await F.addClaim({ claim: text, post, cameFrom, addedBy, briefId: brief.id, meterUser: who })
        await F.finish(id, { ...out, seconds: (Date.now() - t) / 1000 })
        log(id, out.verdict, 'from the brief', brief.topic)
        return F.claim(id)
      }
    } catch (e) { log('brief failed', e?.message || e) }
  }
  const id = await F.addClaim({ claim: text, post, cameFrom, addedBy, briefId: brief?.id ?? null, meterUser: who })
  enqueue(id, who)
  return F.claim(id)
}
/** A failed claim checked again. */
export async function checkAgain(id, who) {
  if (!(await F.retry(id, who))) return false
  enqueue(id, who)
  return true
}
