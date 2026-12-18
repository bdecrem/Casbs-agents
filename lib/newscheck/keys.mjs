// The key a project's Chrome extension sends (header x-calm-key, the contract of Calm Filter's check server). One per
// project, made by the project's owner in its settings and shown once; only its SHA-256 and last four characters are
// kept (accounts migration 16, newscheck_keys). The checks it asks for are metered to the person who made it.
import crypto from 'node:crypto'
import { db, now } from '../db.mjs'

const sha = k => crypto.createHash('sha256').update(String(k)).digest()
/** A new key for the project, replacing any before it. Returns the key itself: the only time it exists in full. */
export function makeKey(project, userId) {
  const key = `nc_${crypto.randomBytes(24).toString('base64url')}`
  db.prepare(`INSERT INTO newscheck_keys (project_id, hash, last4, created_by, created_at) VALUES (?,?,?,?,?)
    ON CONFLICT(project_id) DO UPDATE SET hash = excluded.hash, last4 = excluded.last4, created_by = excluded.created_by, created_at = excluded.created_at, used_at = NULL`)
    .run(project.id, sha(key).toString('hex'), key.slice(-4), userId, now())
  return key
}
export const removeKey = project => db.prepare('DELETE FROM newscheck_keys WHERE project_id = ?').run(project.id).changes > 0
/** { last4, created_by, created_by_name, created_at, used_at } or null. */
export const keyOf = project => db.prepare('SELECT k.last4, k.created_by, u.name AS created_by_name, k.created_at, k.used_at FROM newscheck_keys k JOIN users u ON u.id = k.created_by WHERE k.project_id = ?').get(project.id) || null
/** The user the key's checks are metered to when the key matches the project's, else null. Compared in constant time. */
export function keyUser(project, given) {
  if (typeof given !== 'string' || !given || given.length > 200) return null
  const row = db.prepare('SELECT hash, created_by FROM newscheck_keys WHERE project_id = ?').get(project.id)
  if (!row) return null
  const a = sha(given), b = Buffer.from(row.hash, 'hex')
  if (!crypto.timingSafeEqual(a, b)) return null
  db.prepare('UPDATE newscheck_keys SET used_at = ? WHERE project_id = ?').run(now(), project.id)
  return row.created_by
}
