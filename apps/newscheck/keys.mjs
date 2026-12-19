// The key the Chrome extension sends (header x-calm-key, or Authorization: Bearer; the contract of Calm Filter's check
// server). One per project, made by the project's owner on the Extension page and shown once; only its SHA-256 and last
// four characters are kept (app_keys). The checks it asks for are recorded against the owner who made it.
import crypto from 'node:crypto'
import { sql, one } from './door.mjs'
import { nowIso } from './store.mjs'

const sha = k => crypto.createHash('sha256').update(String(k)).digest()
/** A new key, replacing any before it. Returns the key itself: the only time it exists in full. */
export async function makeKey(user) {
  const key = `nc_${crypto.randomBytes(24).toString('base64url')}`
  await sql(`INSERT INTO app_keys (id, hash, last4, created_by, created_by_name, created_at) VALUES (1,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET hash = excluded.hash, last4 = excluded.last4, created_by = excluded.created_by,
    created_by_name = excluded.created_by_name, created_at = excluded.created_at, used_at = NULL`,
  sha(key).toString('hex'), key.slice(-4), user.id, user.name, nowIso())
  return key
}
export const removeKey = async () => (await sql('DELETE FROM app_keys WHERE id = 1')).changes > 0
/** { last4, created_by, created_by_name, created_at, used_at } or null. */
export const keyOf = () => one('SELECT last4, created_by, created_by_name, created_at, used_at FROM app_keys WHERE id = 1')
/** The member the key's checks are recorded against when the key matches, else null. Compared in constant time. */
export async function keyUser(given) {
  if (typeof given !== 'string' || !given || given.length > 200) return null
  const row = await one('SELECT hash, created_by FROM app_keys WHERE id = 1')
  if (!row) return null
  if (!crypto.timingSafeEqual(sha(given), Buffer.from(row.hash, 'hex'))) return null
  await sql('UPDATE app_keys SET used_at = ? WHERE id = 1', nowIso())
  return row.created_by
}
