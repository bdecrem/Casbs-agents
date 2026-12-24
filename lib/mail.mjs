// One email, through SendGrid's v3 mail send (POST /v3/mail/send, a bearer key, 202 when accepted). Its callers are
// Reporter (an edition to a member of its project: "Email it to me" and the schedule) and an invitation to a project
// (lib/invitations.mjs). One recipient in one call; there is no way to give more than one address. The key is read from its file at send time and never logged.
import fs from 'node:fs'
import { SENDGRID_KEY_FILE, MAIL_FROM, MAIL_URL } from './config.mjs'

export class MailError extends Error {}
// whether email can be sent from this server at all
export const mailReady = () => !!SENDGRID_KEY_FILE && fs.existsSync(SENDGRID_KEY_FILE)

// to: one address. fromName: who it is from, as the reader sees it. html and text: the two parts. replyTo: where an
// answer goes. track: false keeps the mail service from rewriting the links (an invitation's link is a key).
export async function sendOne({ to, fromName, subject, html, text, replyTo = '', track = true }) {
  if (!mailReady()) throw new MailError('Email is not set up on this server yet.')
  if (typeof to !== 'string' || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)) throw new MailError('That is not an address an email can go to.')
  const key = fs.readFileSync(SENDGRID_KEY_FILE, 'utf8').trim()
  if (!key) throw new MailError('Email is not set up on this server yet.')
  const body = {
    personalizations: [{ to: [{ email: to }] }],
    from: { email: MAIL_FROM, name: String(fromName).replace(/[\r\n"]/g, ' ').slice(0, 80) },
    subject: String(subject).replace(/[\r\n]+/g, ' ').slice(0, 200),
    content: [{ type: 'text/plain', value: text }, { type: 'text/html', value: html }],
    ...(replyTo ? { reply_to: { email: replyTo } } : {}),
    ...(track ? {} : { tracking_settings: { click_tracking: { enable: false, enable_text: false }, open_tracking: { enable: false } } }),
  }
  let res
  try {
    res = await fetch(MAIL_URL, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) })
  } catch { throw new MailError('The mail service could not be reached. Try again in a minute.') }
  if (res.status !== 202 && res.status !== 200) {
    const detail = await res.text().catch(() => '')
    console.error(new Date().toISOString().slice(0, 19), 'mail', res.status, detail.replace(/\s+/g, ' ').slice(0, 200))
    throw new MailError('The mail service did not take the email. Try again later.')
  }
}
