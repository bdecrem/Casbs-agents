// Teams, their members and invitation links. Every read here is filtered by the person asking: a team someone is not
// in does not exist for them (the server answers 404).
import crypto from 'node:crypto'
import { db, tx, now, later } from './db.mjs'
import { sha256, randomToken, normEmail } from './auth.mjs'
import { INVITE_DAYS } from './config.mjs'

const publicId = () => crypto.randomBytes(9).toString('base64url')   // 12 characters
export const cleanTeamName = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)

export function createTeam(userId, name) {
  return tx(() => {
    const id = publicId(), t = now()
    const r = db.prepare('INSERT INTO teams (public_id, name, owner_id, created_at) VALUES (?,?,?,?)').run(id, name, userId, t)
    db.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?,?,'owner',?)").run(Number(r.lastInsertRowid), userId, t)
    return id
  })
}

// the teams a person is in, with their role and the member count
export function teamsOf(userId) {
  return db.prepare(`SELECT t.public_id, t.name, m.role,
      (SELECT count(*) FROM team_members x WHERE x.team_id = t.id) AS members
    FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.user_id = ? ORDER BY t.name COLLATE NOCASE`).all(userId)
}

// one team as seen by a member, or null when the id is unknown or the person is not in it
export function teamFor(userId, pid) {
  if (typeof pid !== 'string' || pid.length > 40) return null
  const t = db.prepare(`SELECT t.*, m.role FROM teams t JOIN team_members m ON m.team_id = t.id AND m.user_id = ?
    WHERE t.public_id = ?`).get(userId, pid)
  return t || null
}
export function membersOf(teamId) {
  return db.prepare(`SELECT u.id, u.name, u.email, u.affiliation, m.role, m.joined_at FROM team_members m JOIN users u ON u.id = m.user_id
    WHERE m.team_id = ? ORDER BY m.role = 'owner' DESC, u.name COLLATE NOCASE`).all(teamId)
}
export const renameTeam = (teamId, name) => db.prepare('UPDATE teams SET name = ? WHERE id = ?').run(name, teamId)
export const deleteTeam = teamId => db.prepare('DELETE FROM teams WHERE id = ?').run(teamId)
export const memberCount = teamId => db.prepare('SELECT count(*) AS n FROM team_members WHERE team_id = ?').get(teamId).n
const isMember = (teamId, userId) => !!db.prepare('SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, userId)

export function removeMember(team, userId) {
  if (userId === team.owner_id) return false
  return db.prepare("DELETE FROM team_members WHERE team_id = ? AND user_id = ? AND role = 'member'").run(team.id, userId).changes > 0
}
export function handOver(team, toUserId) {
  if (!isMember(team.id, toUserId) || toUserId === team.owner_id) return false
  tx(() => {
    db.prepare("UPDATE team_members SET role = 'member' WHERE team_id = ? AND user_id = ?").run(team.id, team.owner_id)
    db.prepare("UPDATE team_members SET role = 'owner' WHERE team_id = ? AND user_id = ?").run(team.id, toUserId)
    db.prepare('UPDATE teams SET owner_id = ? WHERE id = ?').run(toUserId, team.id)
  })
  return true
}
// a member (not the owner) leaves
export function leave(team, userId) {
  if (userId === team.owner_id) return false
  return db.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').run(team.id, userId).changes > 0
}

// ---- invitations. Only the token's hash is stored, so the link is shown once, when it is made.
export function createInvitation(team, byUserId, email) {
  const token = randomToken()
  db.prepare('INSERT INTO invitations (token_hash, team_id, email, created_by, created_at, expires_at) VALUES (?,?,?,?,?,?)')
    .run(sha256(token), team.id, email ? normEmail(email) : null, byUserId, now(), later(INVITE_DAYS * 864e5))
  return token
}
// the invitations still open on a team (not used, withdrawn or expired)
export function openInvitations(teamId) {
  return db.prepare(`SELECT i.id, i.email, i.created_at, i.expires_at, u.name AS by_name FROM invitations i LEFT JOIN users u ON u.id = i.created_by
    WHERE i.team_id = ? AND i.used_at IS NULL AND i.withdrawn_at IS NULL AND i.expires_at > ? ORDER BY i.created_at DESC`).all(teamId, now())
}
export function withdrawInvitation(teamId, invitationId) {
  return db.prepare('UPDATE invitations SET withdrawn_at = ? WHERE id = ? AND team_id = ? AND used_at IS NULL AND withdrawn_at IS NULL')
    .run(now(), invitationId, teamId).changes > 0
}
// an invitation that can still be used, with its team, or null
export function invitationFor(token) {
  if (typeof token !== 'string' || !token || token.length > 100) return null
  const i = db.prepare(`SELECT i.*, t.public_id AS team_pid, t.name AS team_name, o.name AS owner_name
    FROM invitations i JOIN teams t ON t.id = i.team_id JOIN users o ON o.id = t.owner_id WHERE i.token_hash = ?`).get(sha256(token))
  if (!i || i.used_at || i.withdrawn_at || i.expires_at < now()) return null
  return i
}
export const invitationFits = (inv, user) => !inv.email || inv.email === user.email
export const alreadyIn = (inv, userId) => isMember(inv.team_id, userId)
// use the invitation: the person joins the team as a member. Returns the team's public id, or null when it was not usable.
export function accept(inv, user) {
  return tx(() => {
    const fresh = db.prepare('SELECT used_at, withdrawn_at, expires_at FROM invitations WHERE id = ?').get(inv.id)
    if (!fresh || fresh.used_at || fresh.withdrawn_at || fresh.expires_at < now()) return null
    if (!invitationFits(inv, user)) return null
    if (!isMember(inv.team_id, user.id)) {
      db.prepare("INSERT INTO team_members (team_id, user_id, role, joined_at) VALUES (?,?,'member',?)").run(inv.team_id, user.id, now())
      db.prepare('UPDATE invitations SET used_at = ?, used_by = ? WHERE id = ?').run(now(), user.id, inv.id)
    }
    return inv.team_pid
  })
}
