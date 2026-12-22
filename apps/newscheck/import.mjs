// Puts what Calm Filter's first server kept (hilma apps/calm-filter/server, ~/calm-filter/claims.db on the mini) into
// this project: the claims, what people said about them, the rating changes and the briefs. Runs in the project's
// computer, through the door like everything else here, and reads one JSON object on its input:
//   { claims, reviews, rating_changes, knowledge }  rows of those tables, as they are there
//   users   { id: name }                            who added, reviewed and rated
//   owner   { id, name }                            the project's owner in the Workshop: the key's and the briefs' allowance
//   key     { hash, last4 }                         the SHA-256 of the key the extension already has (never the key)
//   daily   "YYYY-MM-DD" (optional)                 turns the morning briefs on; the last day already written
// Safe to run again: a claim, a review or a brief already here is left as it is. Prints counts only.
// The AI's own reviews are not copied: they hold what the claim itself holds (its rating, summary and sources).
import { sql, one, batch } from './door.mjs'
import * as F from './store.mjs'

const chunks = []
for await (const c of process.stdin) chunks.push(c)
const d = JSON.parse(Buffer.concat(chunks).toString('utf8'))
const iso = ms => ms ? new Date(ms).toISOString() : null
const nameOf = id => id == null ? null : d.users[id] || 'Someone'
await F.setUp()
const n = { claims: 0, reviews: 0, changes: 0, briefs: 0 }

for (const b of [...d.knowledge].sort((a, z) => a.updated_at - z.updated_at)) {
  if (await one('SELECT id FROM app_briefs WHERE uid = ?', b.id)) continue
  const id = await F.saveBrief({ topic: b.topic, story: b.story, names: JSON.parse(b.names), established: JSON.parse(b.established), unknown: JSON.parse(b.unknown), misleading: JSON.parse(b.misleading), made_by: 'trending', trended_on: b.trended_on })
  await sql('UPDATE app_briefs SET uid = ?, created_at = ?, updated_at = ?, edited_by = ?, edited_at = ? WHERE id = ?', b.id, iso(b.created_at), iso(b.updated_at), nameOf(b.edited_by), iso(b.edited_at), id)
  n.briefs++
}
const briefId = async uid => uid ? (await one('SELECT id FROM app_briefs WHERE uid = ?', uid))?.id ?? null : null

for (const c of [...d.claims].sort((a, z) => a.created_at - z.created_at)) {
  if (await one('SELECT id FROM app_claims WHERE uid = ?', c.id)) continue
  await batch([
    [`INSERT INTO app_claims (uid, claim, norm, status, verdict, summary, sources, checked_at, seconds, error, post, came_from, added_by, brief_id,
        human_verdict, human_summary, human_by, human_at, created_at, meter_user) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    c.id, c.claim, F.norm(c.claim), c.status, c.verdict, c.summary, c.sources || '[]', iso(c.checked_at), c.seconds, c.error, c.post || '{}', c.added_by == null ? 'extension' : 'person', nameOf(c.added_by), await briefId(c.brief_id),
    c.human_verdict, c.human_summary, c.human_verdict ? nameOf(c.human_by) : null, iso(c.human_at), iso(c.created_at), d.owner.id],
    ['INSERT INTO app_claims_fts (rowid, claim) SELECT id, claim FROM app_claims WHERE uid = ?', c.id],
  ])
  n.claims++
}
const claimId = async uid => (await one('SELECT id FROM app_claims WHERE uid = ?', uid))?.id

for (const r of d.reviews.filter(r => r.by_kind !== 'ai')) {
  const id = await claimId(r.claim_id)
  if (!id || await one('SELECT 1 AS x FROM app_reviews WHERE claim_id = ? AND at = ? AND note IS ?', id, iso(r.at), r.note)) continue
  await sql('INSERT INTO app_reviews (claim_id, by_kind, by_name, verdict, note, link, at) VALUES (?,?,?,?,?,?,?)', id, r.by_kind, nameOf(r.user_id), r.verdict, r.note, r.link, iso(r.at))
  n.reviews++
}
for (const r of d.rating_changes) {
  const id = await claimId(r.claim_id)
  if (!id || await one('SELECT 1 AS x FROM app_rating_changes WHERE claim_id = ? AND at = ?', id, iso(r.at))) continue
  await sql('INSERT INTO app_rating_changes (claim_id, by_name, from_verdict, to_verdict, reason, at) VALUES (?,?,?,?,?,?)', id, nameOf(r.user_id), r.from_verdict, r.to_verdict, r.reason, iso(r.at))
  n.changes++
}
if (d.key) await sql('INSERT INTO app_keys (id, hash, last4, created_by, created_by_name, created_at) VALUES (1,?,?,?,?,?) ON CONFLICT(id) DO NOTHING', d.key.hash, d.key.last4, d.owner.id, d.owner.name, F.nowIso())
if (d.daily) await sql('INSERT INTO app_daily (id, user_id, user_name, set_at, last_day) VALUES (1,?,?,?,?) ON CONFLICT(id) DO NOTHING', d.owner.id, d.owner.name, F.nowIso(), d.daily)
console.log(`added: ${n.claims} claims, ${n.reviews} reviews by people, ${n.changes} rating changes, ${n.briefs} briefs`)
const [c, b, r] = await Promise.all(['app_claims', 'app_briefs', 'app_reviews'].map(t => one(`SELECT count(*) AS n FROM ${t}`)))
console.log(`now here: ${c.n} claims, ${b.n} briefs, ${r.n} reviews`)
