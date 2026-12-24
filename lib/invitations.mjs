// Adding someone to a project by email. Bart, Dec 23, 2026: "we're going to get rid of the concept of teams, and we're
// going to instead liven up the concept of members": the owner types an address under Members in the project's Settings,
// the site emails a link, the person shows there as pending, and once they accept they are in it, as the member or
// editor the owner chose. The link works once,
// for that address only, and for INVITE_DAYS; only its hash is stored. Someone new makes their account through it (their
// own name and password); someone with an account signs in. The page never says whether an address has an account.
import { db, tx, now, later } from './db.mjs'
import { sha256, randomToken, normEmail, checkEmail } from './auth.mjs'
import { ORIGIN, INVITE_DAYS, INVITES_PER_DAY } from './config.mjs'
import * as projects from './projects.mjs'
import { sendOne, mailReady, MailError } from './mail.mjs'
import { html } from './html.mjs'

export class InviteError extends Error {}

/** The people invited to a project who have not accepted yet, newest first. */
export const pending = projectId => db.prepare(`SELECT id, email, role, created_at, expires_at FROM invitations
  WHERE project_id = ? AND used_at IS NULL AND withdrawn_at IS NULL AND expires_at > ? ORDER BY id DESC`).all(projectId, now())
export const withdraw = (projectId, id) => db.prepare('UPDATE invitations SET withdrawn_at = ? WHERE id = ? AND project_id = ? AND used_at IS NULL AND withdrawn_at IS NULL')
  .run(now(), id, projectId).changes > 0

/** Emails the invitation. The same address again gets a new link, and the one before stops working. Returns the address. */
export async function invite(project, by, address, role) {
  const email = normEmail(address)
  const wrong = checkEmail(email)
  if (wrong) throw new InviteError(wrong)
  if (!Object.hasOwn(projects.ROLES, role)) throw new InviteError('Choose member or editor.')
  const member = projects.membersOf(project.id).find(m => m.email === email)
  if (member) throw new InviteError(member.id === by.id ? 'That is your own address.' : `${member.name} is already in the project.`)
  if (!mailReady()) throw new InviteError('Email is not set up on this server yet.')
  const sent = db.prepare("SELECT count(*) AS n FROM mail_sent WHERE user_id = ? AND kind = 'invitation' AND sent_at > ?").get(by.id, later(-864e5)).n
  if (sent >= INVITES_PER_DAY) throw new InviteError(`You have sent ${INVITES_PER_DAY} invitations in the last day, the most there can be. Try again tomorrow.`)
  // counted before it is sent, so many at once cannot go past the limit
  db.prepare("INSERT INTO mail_sent (user_id, sent_at, kind) VALUES (?,?,'invitation')").run(by.id, now())
  const token = randomToken(), expires = later(INVITE_DAYS * 864e5)
  const id = Number(db.prepare('INSERT INTO invitations (token_hash, project_id, email, role, created_by, created_at, expires_at) VALUES (?,?,?,?,?,?,?)')
    .run(sha256(token), project.id, email, role, by.id, now(), expires).lastInsertRowid)
  try { await sendOne({ to: email, fromName: `${by.name} via The Workshop`, replyTo: by.email, track: false, ...letter({ project, by, email, expires, link: `${ORIGIN}/join/${token}` }) }) }
  catch (e) {
    db.prepare('DELETE FROM invitations WHERE id = ?').run(id)
    throw e instanceof MailError ? new InviteError(e.message) : e
  }
  db.prepare('UPDATE invitations SET withdrawn_at = ? WHERE project_id = ? AND email = ? AND id < ? AND used_at IS NULL AND withdrawn_at IS NULL').run(now(), project.id, email, id)
  return email
}

/** The email itself: { subject, text, html }. */
export function letter({ project, by, email, expires, link }) {
  const until = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'long', day: 'numeric' }).format(new Date(expires))
  const what = project.type === 'reporter' ? `the newsletter ${project.name}` : project.name
  const lines = [`${by.name} invited you to work on ${what} in The Workshop, a set of AI assistants for research and writing.`,
    `If you are new to The Workshop, you will enter your name and choose your own password. The link is only for ${email} and works until ${until}.`,
    `Questions? Reply to this email and it goes to ${by.name}.`]
  const p = 'margin:0 0 20px;font:17px/1.5 -apple-system,Helvetica,Arial,sans-serif;color:#1d1d1f'
  return {
    subject: `${by.name} invited you to ${project.name}`,
    text: `${lines[0]}\n\nAccept the invitation:\n${link}\n\n${lines[1]}\n\n${lines[2]}\n`,
    html: String(html`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;background:#ffffff"><div style="max-width:560px;padding:32px 24px">
<p style="${p}">${lines[0]}</p>
<p style="${p}"><a href="${link}" style="display:inline-block;padding:12px 22px;border-radius:6px;background:#1d1d1f;color:#ffffff;font-weight:600;text-decoration:none">Accept the invitation</a></p>
<p style="${p}">${lines[1]}</p>
<p style="${p}">${lines[2]}</p>
</div></body></html>`),
  }
}

/** An invitation that can still be used, with its project and who sent it, or null. */
export function invitationFor(token) {
  if (typeof token !== 'string' || !token || token.length > 100) return null
  const i = db.prepare(`SELECT i.*, p.name AS project_name, p.type AS project_type, u.name AS by_name
    FROM invitations i JOIN projects p ON p.id = i.project_id JOIN users u ON u.id = i.created_by WHERE i.token_hash = ?`).get(sha256(token))
  return !i || i.used_at || i.withdrawn_at || i.expires_at < now() ? null : i
}
export const fits = (inv, user) => inv.email === user.email
export const alreadyIn = (inv, user) => !!projects.roleOf(inv.project_id, user.id)
/** Where the project is for this person: its address, its website when they may not see such a project, or their own page. */
export function placeOf(projectId, user) {
  const p = projects.projectById(projectId)
  return projects.canOpen(p, user) ? p.path : projects.websiteOf(p)?.path || `/${user.handle}`
}
/** Uses the invitation: the person becomes a member. False when it was not theirs or can no longer be used. */
export function accept(inv, user) {
  return tx(() => {
    const fresh = db.prepare('SELECT used_at, withdrawn_at, expires_at FROM invitations WHERE id = ?').get(inv.id)
    if (!fresh || fresh.used_at || fresh.withdrawn_at || fresh.expires_at < now() || !fits(inv, user)) return false
    if (!alreadyIn(inv, user)) db.prepare("INSERT INTO project_members (project_id, user_id, role, added_at) VALUES (?,?,?,?)").run(inv.project_id, user.id, inv.role, now())
    db.prepare('UPDATE invitations SET used_at = ? WHERE id = ?').run(now(), inv.id)
    return true
  })
}
