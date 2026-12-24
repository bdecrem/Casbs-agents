// Accounts, passwords, sessions, the sign-in lockout and password resets.
import crypto from 'node:crypto'
import { db, tx, now, later } from './db.mjs'
import { SESSION_DAYS, RESET_HOURS, LOCK_TRIES, LOCK_MINUTES, MIN_PASSWORD } from './config.mjs'
import { checkHandle, normHandle, suggestHandle } from './names.mjs'

// ---- passwords: scrypt with a per-user salt, compared in constant time
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const hashPassword = (password, salt) => crypto.scryptSync(String(password).normalize('NFKC'), salt, 64, SCRYPT).toString('base64url')
function newPassword(password) {
  const salt = crypto.randomBytes(16).toString('base64url')
  return { salt, hash: hashPassword(password, salt) }
}
function passwordMatches(user, password) {
  const a = Buffer.from(hashPassword(password, user.password_salt))
  const b = Buffer.from(user.password_hash)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}
// spent on an unknown email so that the answer takes as long as for a wrong password
const DUMMY = newPassword(crypto.randomBytes(12).toString('hex'))

export const sha256 = s => crypto.createHash('sha256').update(s).digest('base64url')
export const randomToken = () => crypto.randomBytes(32).toString('base64url')

// ---- checking what people type. Each returns an error message for the form, or ''.
export const normEmail = e => String(e || '').trim().toLowerCase()
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
export function checkPassword(p) {
  p = String(p || '')
  if (p.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters for the password.`
  if (p.length > 200) return 'Use at most 200 characters for the password.'
  return ''
}
export function checkEmail(e) {
  if (!e) return 'Type your email address.'
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return 'That email address does not look right. Check it for a typo.'
  return ''
}
// "2026-27" (also 2026–27 or 2026/27); empty is fine
export function normYear(y) {
  const s = clean(y, 20)
  if (!s) return { year: null }
  const m = s.match(/^(\d{4})\s*[-–/]\s*(\d{2}|\d{4})$/)
  if (!m) return { error: 'Write the fellowship year like 2026-27.' }
  const first = Number(m[1]), second = Number(m[2].slice(-2))
  if (first < 1954 || first > 2100 || second !== (first + 1) % 100) return { error: 'Write the fellowship year like 2026-27.' }
  return { year: `${first}-${String(second).padStart(2, '0')}` }
}
export function profileInput(form) {
  const name = clean(form.name, 100)
  const affiliation = clean(form.affiliation, 200) || null
  const y = normYear(form.fellowship_year)
  const errors = {}
  if (!name) errors.name = 'Type your name.'
  if (y.error) errors.fellowship_year = y.error
  return { name, affiliation, fellowship_year: y.year ?? null, errors }
}

// ---- users
export const userById = id => db.prepare('SELECT * FROM users WHERE id = ?').get(id)
export const userByEmail = email => db.prepare('SELECT * FROM users WHERE email = ?').get(normEmail(email))

// Who may have an account. Phase 1: everyone who signs up is active. When CASBS affiliation is checked, this is the
// one place that decides: return 'pending' for an account that waits for approval (or refuse here), and the rest of
// the app already treats any status but 'active' as not yet let in (see requireUser in server.mjs).
function admissionFor(/* { email, affiliation, fellowship_year, invitation } */) {
  return 'active'
}

export function createUser({ email, name, password, fellowship_year, affiliation, handle, invitation = null }) {
  const { salt, hash } = newPassword(password)
  const status = admissionFor({ email, affiliation, fellowship_year, invitation })
  const t = now()
  const r = db.prepare(`INSERT INTO users (email, name, password_salt, password_hash, fellowship_year, affiliation, status, handle, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(normEmail(email), name, salt, hash, fellowship_year, affiliation, status, handle || suggestFor(name), t, t)
  return userById(Number(r.lastInsertRowid))
}

// ---- handles: the person's name in addresses. A former handle stays reserved for the person who had it.
export const userByHandle = h => db.prepare('SELECT * FROM users WHERE handle = ?').get(normHandle(h)) || null
const handleOwner = h => db.prepare(`SELECT id FROM users WHERE handle = ? UNION SELECT user_id FROM former_names WHERE kind = 'handle' AND name = ?`).get(h, h)?.id ?? null
export const suggestFor = name => suggestHandle(name, h => handleOwner(h) !== null)
// '' when the handle is fine for this person (userId null: a new account), else a message
export function handleProblem(raw, userId = null) {
  const h = normHandle(raw)
  const e = checkHandle(h)
  if (e) return e
  const owner = handleOwner(h)
  if (owner !== null && owner !== userId) return 'Someone else has that name. Choose another.'
  return ''
}
// the person a former handle belonged to, or null
export const userByFormerHandle = h => {
  const r = db.prepare("SELECT user_id FROM former_names WHERE kind = 'handle' AND name = ?").get(normHandle(h))
  return r ? userById(r.user_id) : null
}
export function setHandle(userId, raw) {
  const h = normHandle(raw)
  tx(() => {
    const old = userById(userId).handle
    if (old === h) return
    db.prepare("DELETE FROM former_names WHERE kind = 'handle' AND user_id = ? AND name = ?").run(userId, h)
    if (old) db.prepare("INSERT INTO former_names (kind, user_id, name, created_at) VALUES ('handle', ?, ?, ?)").run(userId, old, now())
    db.prepare('UPDATE users SET handle = ?, updated_at = ? WHERE id = ?').run(h, now(), userId)
  })
}
export function updateProfile(userId, { name, affiliation, fellowship_year }) {
  db.prepare('UPDATE users SET name = ?, affiliation = ?, fellowship_year = ?, updated_at = ? WHERE id = ?').run(name, affiliation, fellowship_year, now(), userId)
}
export function updateEmail(userId, email) {
  db.prepare('UPDATE users SET email = ?, updated_at = ? WHERE id = ?').run(normEmail(email), now(), userId)
}
// a new password ends every session but the one given (null ends all)
export function setPassword(userId, password, keepSessionId = null) {
  const { salt, hash } = newPassword(password)
  tx(() => {
    db.prepare('UPDATE users SET password_salt = ?, password_hash = ?, updated_at = ? WHERE id = ?').run(salt, hash, now(), userId)
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND id IS NOT ?').run(userId, keepSessionId)
    db.prepare('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL').run(userId)
  })
}
export const checkCurrentPassword = (user, password) => passwordMatches(user, String(password || ''))
export const listUsers = () => db.prepare('SELECT email, name, handle, fellowship_year, status, created_at FROM users ORDER BY created_at').all()

// ---- sign-in with the lockout: LOCK_TRIES wrong tries for one email or from one address within LOCK_MINUTES lock
// that email or address until the tries are LOCK_MINUTES old.
const WINDOW = LOCK_MINUTES * 60e3
function recentFailures(field, value) {
  if (!value) return 0
  return db.prepare(`SELECT count(*) AS n FROM login_failures WHERE ${field} = ? AND at > ?`).get(value, Date.now() - WINDOW).n
}
export const isLocked = (email, ip) => recentFailures('email', email) >= LOCK_TRIES || recentFailures('ip', ip) >= LOCK_TRIES
// { user } on success, { error: 'locked' | 'wrong' } otherwise
export function signIn(emailRaw, password, ip) {
  const email = normEmail(emailRaw)
  db.prepare('DELETE FROM login_failures WHERE at < ?').run(Date.now() - 24 * 3600e3)
  if (isLocked(email, ip)) return { error: 'locked' }
  const user = email ? userByEmail(email) : null
  const ok = user ? passwordMatches(user, String(password || '')) : (hashPassword(String(password || ''), DUMMY.salt), false)
  if (!ok) {
    db.prepare('INSERT INTO login_failures (email, ip, at) VALUES (?,?,?)').run(email || null, ip || null, Date.now())
    return { error: isLocked(email, ip) ? 'locked' : 'wrong' }
  }
  db.prepare('DELETE FROM login_failures WHERE email = ?').run(email)
  return { user }
}

// ---- sessions: the cookie holds a random token; the database holds only its SHA-256
const DAY = 864e5
export function createSession(userId, { userAgent, ip }) {
  const token = randomToken()
  const t = now()
  const r = db.prepare(`INSERT INTO sessions (token_hash, user_id, csrf, created_at, last_used_at, expires_at, user_agent, ip)
    VALUES (?,?,?,?,?,?,?,?)`).run(sha256(token), userId, randomToken(), t, t, later(SESSION_DAYS * DAY), String(userAgent || '').slice(0, 300), ip || null)
  return { token, id: Number(r.lastInsertRowid) }
}
// the session for a cookie token, renewed for another SESSION_DAYS when it was last renewed over an hour ago.
// Returns { session, user, renewed } or null.
export function sessionFor(token) {
  if (!token || token.length > 100) return null
  const s = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(sha256(token))
  if (!s) return null
  if (s.expires_at < now()) { db.prepare('DELETE FROM sessions WHERE id = ?').run(s.id); return null }
  const user = userById(s.user_id)
  if (!user) return null
  let renewed = false
  if (Date.now() - Date.parse(s.last_used_at) > 3600e3) {
    db.prepare('UPDATE sessions SET last_used_at = ?, expires_at = ? WHERE id = ?').run(now(), later(SESSION_DAYS * DAY), s.id)
    renewed = true
  }
  return { session: s, user, renewed }
}
// Someone did something: opened a page, pressed a button, opened the app. Not a page left open that asks for news by itself
// (the routes marked quiet). Written at most once a minute.
export function seen(user) {
  if (user.seen_at && Date.now() - Date.parse(user.seen_at) < 60e3) return
  db.prepare('UPDATE users SET seen_at = ? WHERE id = ?').run(now(), user.id)
}
export const activeSince = iso => db.prepare('SELECT name, seen_at FROM users WHERE seen_at >= ? ORDER BY seen_at DESC').all(iso)
export const endSession = id => db.prepare('DELETE FROM sessions WHERE id = ?').run(id)
export const endOtherSessions = (userId, keepId) => db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, keepId).changes
export const sessionsOf = userId => db.prepare('SELECT id, created_at, last_used_at, user_agent, ip FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_used_at DESC').all(userId, now())
export function setFlash(sessionId, msg) { db.prepare('UPDATE sessions SET flash = ? WHERE id = ?').run(JSON.stringify(msg), sessionId) }
export function takeFlash(session) {
  if (!session.flash) return null
  db.prepare('UPDATE sessions SET flash = NULL WHERE id = ?').run(session.id)
  try { return JSON.parse(session.flash) } catch { return null }
}

// ---- password resets: made by the admin command, one use, RESET_HOURS long
export function createReset(userId) {
  const token = randomToken()
  db.prepare('INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)').run(sha256(token), userId, now(), later(RESET_HOURS * 3600e3))
  return token
}
export function resetFor(token) {
  if (!token || token.length > 100) return null
  const r = db.prepare('SELECT * FROM password_resets WHERE token_hash = ?').get(sha256(token))
  if (!r || r.used_at || r.expires_at < now()) return null
  return r
}
export function useReset(reset, password) {
  db.prepare('UPDATE password_resets SET used_at = ? WHERE id = ?').run(now(), reset.id)
  setPassword(reset.user_id, password, null)
}

// ---- deleting an account. Refused while the person owns a project that has other members (lib/account-routes.mjs).
export const deleteUser = userId => db.prepare('DELETE FROM users WHERE id = ?').run(userId)
