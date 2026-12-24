// Sources that stop working. A feed is tried before it is proposed (propose_search in agent.mjs), but an approved one can
// stop later: the site bars programs, the address moves. Bart, Dec 23, 2026, told that one of a newsletter's searches would
// fail every time and asked whether to replace it: "i want our 'machine' to get better". So nobody has to notice: once a
// source failed in two runs for different days, the assistant looks for another way to it and proposes it in the
// conversation, and the person the newsletter goes to gets one email (lookAfterSources in schedule.mjs). A member approves
// it as they would any source; until then the newsletter goes on without it.
import * as fideaux from '../fideaux.mjs'
import * as R from './store.mjs'
import { now } from '../db.mjs'
import { turn } from '../loop.mjs'

// a failure that says something about the source: not the service being down or busy, and not a fault of ours
const ITS_OWN = r => r.service === 'feed' ? r.reason !== 'a fault on the server' : /^(PubMed|OpenAlex): |answered 4\d\d/.test(r.reason || '')
const sameSearch = (a, b) => a.service === b.service && (a.url ?? null) === (b.url ?? null) && (a.query ?? null) === (b.query ?? null)
/** Why a source failed, for people. */
export const plainReason = r => String(r || 'it could not be read').replace(/^the feed could not be read: /, '').replace(/, so (work there stopped|the site was left alone)$/, '')
  .replace("the site's robots.txt asks robots not to read this address", 'the site does not let programs read it')

// the approved sources that failed in every run since they last worked, two or more, for different days; one that works
// again is no longer marked. Each once: a source marked before (broken_at) is left out.
export function broken(store) {
  const out = []
  for (const s of R.approvedSearches(store)) {
    const runs = store.db.prepare('SELECT * FROM story_runs WHERE label = ? ORDER BY job_id DESC LIMIT 20').all(s.spec.label).filter(r => sameSearch(JSON.parse(r.search), s.spec))
    if (s.broken_at) { if (runs[0]?.status === 'done') mark(store, s.id, null); continue }
    const since = runs.findIndex(r => r.status === 'done'), failed = (since < 0 ? runs : runs.slice(0, since)).filter(ITS_OWN)
    if (new Set(failed.map(r => Object.keys(JSON.parse(r.by_day || '{}')).at(-1))).size >= 2) out.push({ ...s, reason: plainReason(failed[0].reason) })
  }
  return out
}
const mark = (store, id, at) => store.db.prepare('UPDATE proposals SET broken_at = ? WHERE id = ?').run(at, id)

/**
 * Asks the agent for another way to each of these sources, in the conversation cid. One that can be read after all is left
 * out. Returns { gone: [{ label, reason }], ready: [label] } (ready: what was proposed in their place), or null when there
 * was nothing to do; throws when the agent could not answer.
 */
export async function findAnother({ store, project, user, cid, list, agent, emit }) {
  const tryFeed = fideaux.feedTrier(), gone = []
  for (const s of list) {
    const bad = s.spec.service === 'feed' ? await tryFeed(s.spec.url) : s.reason
    if (bad) gone.push({ ...s, reason: plainReason(bad) })
  }
  if (!gone.length) return null
  const last = Math.max(0, ...R.searches(store).map(s => s.id))
  const text = gone.length === 1 ? `${gone[0].spec.label} can no longer be read: ${gone[0].reason}.` : `These sources can no longer be read: ${gone.map(s => `${s.spec.label} (${s.reason})`).join('; ')}.`
  const detail = `Find another way to each of them and propose it with propose_search, with replaces set to its id. Look first for another address of the same feed, then for the same journal or outlet through PubMed or OpenAlex (a journal in PubMed: "Its Name"[Journal]), then for a source that covers the same ground. One for each. When nothing works for one, propose nothing for it, and say so in one sentence and that the newsletter goes on without it. Everything else stays as it is: write no edition and look for no stories now.
${gone.map(s => `- id ${s.id} "${s.spec.label}" (${s.spec.service}: ${s.spec.query ?? s.spec.url}): ${s.reason}`).join('\n')}`
  await turn({ agent, store, project, user, cid, text, from: agent.name, emit, detail })
  const end = store.db.prepare('SELECT kind, shown FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1').get(cid)
  const ids = new Set(gone.map(s => s.id)), ready = R.searches(store).filter(s => s.id > last && ids.has(s.spec.replaces)).map(s => s.spec.label)
  if (end?.kind === 'error' && !ready.length) throw new Error(end.shown || 'the answer stopped')
  for (const s of gone) mark(store, s.id, now())
  return { gone: gone.map(s => ({ label: s.spec.label, reason: s.reason })), ready }
}
