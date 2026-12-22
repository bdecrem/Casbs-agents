// Thumbs up and thumbs down on a newsletter's stories. Bart, Dec 21, 2026: "i'd like to have thumbs-up and -down actions
// for stories in the newsletter". What they are for: the agent sees them, with the reasons, beside the brief when it
// picks the next edition's stories, and a count per search, from which it may suggest a rule for the brief or a change of
// source. A vote never changes the brief or a search by itself: people approve those.
//
//   1. A drawn edition holds a mark under each story (email.mjs, <!--vote:ID:#colour-->), whatever its design. withVotes
//      puts the two thumbs there for one reader, when the edition is shown to them or emailed to them.
//   2. In the email a thumb is a link, /vote/<project>.<edition>.<story>.<reader>.<signature>?v=up. It works with no
//      sign-in: whoever has the email votes as the person it was sent to. Opening it changes nothing by itself, since mail
//      scanners open every link; the page sends its form (site.js), or shows the button where scripts are off.
//   3. On the edition's page the same links save in place: FRAME_SCRIPT, the one script in the frame, hands the click to
//      site.js, which sends it.
// One vote per person and story; the last one counts, and it can be taken back.
import crypto from 'node:crypto'
import { ORIGIN } from '../config.mjs'
import { picture } from './pictures.mjs'

export const REASONS = { off_topic: 'Off topic', knew_it: 'Already knew it', too_thin: 'Too thin', not_trustworthy: 'Not trustworthy' }
export const VOTES = ['up', 'down']
const now = () => new Date().toISOString()

// ---- a story's address for one reader, signed with the project's own key
const sign = (store, n, story, user) => crypto.createHmac('sha256', store.db.prepare('SELECT key FROM vote_key').get().key).update(`${n}.${story}.${user}`).digest('base64url').slice(0, 22)
export const refOf = (store, pid, n, story, user) => `${pid}.${n}.${story}.${user}.${sign(store, n, story, user)}`
export const REF_RE = /^([\w-]+)\.(\d{1,9})\.(\d{1,12})\.(\d{1,12})\.([\w-]{22})$/
// the parts of an address whose signature is right, or null
export function readRef(store, ref) {
  const m = REF_RE.exec(ref)
  if (!m) return null
  const [n, story, user] = m.slice(2, 5).map(Number)
  const good = Buffer.from(sign(store, n, story, user)), got = Buffer.from(m[5])
  return good.length === got.length && crypto.timingSafeEqual(good, got) ? { n, story, user } : null
}

// the picture at the top of an edition's email, one of ours, for the page a thumb opens: its path on this site, or null
// (a small logo is not one: only a picture as wide as the email)
export function topPicture(html) {
  const img = (/<img\b[^>]*>/.exec(String(html || '')) || [''])[0]
  const src = (/\ssrc="([^"]+)"/.exec(img) || [])[1] || '', wide = Number((/\swidth="(\d+)"/.exec(img) || [])[1]) >= 400
  const at = src.startsWith(`${ORIGIN}/`) ? src.slice(ORIGIN.length) : ''
  return wide && /^\/(static\/reporter|logo)\/[\w.-]+\.png$/.test(at) ? at : null
}

// ---- the votes
export const voteOf = (store, story, user) => store.db.prepare('SELECT * FROM votes WHERE story_id = ? AND user_id = ?').get(story, user) || null
// vote: 'up', 'down' or 'none' (taken back). A reason goes only with a thumbs down.
export function saveVote(store, { n, story, user, name, vote, reason = null }) {
  if (vote === 'none') { store.db.prepare('DELETE FROM votes WHERE story_id = ? AND user_id = ?').run(story, user); return }
  store.db.prepare(`INSERT INTO votes (story_id, user_id, by_name, edition_n, vote, reason, at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(story_id, user_id) DO UPDATE SET by_name = excluded.by_name, edition_n = excluded.edition_n, vote = excluded.vote, reason = excluded.reason, at = excluded.at`)
    .run(story, user, name, n, vote, vote === 'down' ? reason : null, now())
}
export const votesOn = (store, story) => store.db.prepare('SELECT * FROM votes WHERE story_id = ? ORDER BY at').all(story)
// per search label: { up, down }, the votes on the stories it found
export function tally(store) {
  const rows = store.db.prepare(`SELECT label, sum(vote = 'up') AS up, sum(vote = 'down') AS down FROM
    (SELECT DISTINCT r.label AS label, v.story_id, v.user_id, v.vote FROM votes v JOIN story_finds f ON f.story_id = v.story_id JOIN story_runs r ON r.job_id = f.job_id AND r.search_n = f.search_n) GROUP BY label`).all()
  return new Map(rows.map(r => [r.label, { up: r.up, down: r.down }]))
}

// ---- what the agent sees with the brief: the newest votes one by one, then the count per search over all of them
const SHOWN = 80
export function standing(store) {
  const total = store.db.prepare('SELECT count(*) AS n FROM votes').get().n
  if (!total) return null
  const rows = store.db.prepare('SELECT v.*, s.title, s.source FROM votes v JOIN stories s ON s.id = v.story_id ORDER BY v.at DESC LIMIT ?').all(SHOWN)
  const found = store.db.prepare('SELECT DISTINCT r.label FROM story_finds f JOIN story_runs r ON r.job_id = f.job_id AND r.search_n = f.search_n WHERE f.story_id = ?')
  const L = [`Readers' votes on stories in past editions (${total}${total > rows.length ? `, the newest ${rows.length} shown` : ''}, newest first):`]
  for (const v of rows) {
    const by = found.all(v.story_id).map(r => `"${r.label}"`).join(', ')
    L.push(`- thumbs ${v.vote}${v.reason ? ` (${REASONS[v.reason].toLowerCase()})` : ''}: "${v.title.slice(0, 200)}"${v.source ? `, ${v.source}` : ''}${by ? `, found by ${by}` : ''}; ${v.by_name}, edition ${v.edition_n}`)
  }
  const t = tally(store)
  if (t.size) L.push(`Votes per search: ${[...t].map(([label, c]) => `"${label}" ${c.up} up, ${c.down} down`).join('; ')}.`)
  return L.join('\n')
}

// ---- the thumbs in the email, for one reader. The pictures come dark and light (the summary's own colour decides) and
// filled for the vote there is; in an email (mailed) never, since it stays as it was sent.
const MARK = /<!--vote:(\d+):(#[0-9a-f]{6})?-->/g
const isLight = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return r * 0.299 + g * 0.587 + b * 0.114 > 150 }
export const hasMarks = html => html.search(MARK) >= 0
export const withoutVotes = html => html.replace(MARK, '')
export function withVotes(store, pid, n, html, user, mailed = false) {
  return html.replace(MARK, (_, story, colour) => {
    const url = `${ORIGIN}/vote/${refOf(store, pid, n, Number(story), user)}`, v = mailed ? null : voteOf(store, Number(story), user)?.vote
    const ground = colour && isLight(colour) ? 'light' : 'dark'
    const thumb = way => `<a href="${url}?v=${way}" title="Thumbs ${way}" style="display:inline-block;padding:${way === 'up' ? '10px 10px 10px 0' : '10px'};font-size:14px;line-height:24px;text-decoration:none;${colour ? `color:${colour};` : ''}"><img src="${picture(`thumb-${way}-${ground}${v === way ? '-on' : ''}`)}" width="24" height="24" alt="Thumbs ${way}" style="display:inline-block;max-width:100%;border:0;vertical-align:middle;"></a>`
    return `<span style="display:block;margin:0 0 6px 0;">${thumb('up')}${thumb('down')}</span>`
  })
}

// ---- the one script in the frame on the edition's page. The frame has no origin of its own (sandbox), so it can read and
// send nothing: it tells the page which thumb was pressed and shows what the page answers.
export const FRAME_SCRIPT = `(() => {
if (parent === window) return
const REASONS = ${JSON.stringify(REASONS)}
const state = new Map()
const refOf = a => { const m = /\\/vote\\/([\\w.-]+)\\?v=(up|down)$/.exec(a.getAttribute('href') || ''); return m && { ref: m[1], way: m[2] } }
const thumbs = ref => [...document.querySelectorAll('a[href*="/vote/' + ref + '?"]')]
const on = a => /-on\\.png$/.test(a.firstElementChild.src)
function show(ref, vote, reason) {
  for (const a of thumbs(ref)) { const i = a.firstElementChild, w = refOf(a).way; i.src = i.src.replace(/(-on)?\\.png$/, (w === vote ? '-on' : '') + '.png'); a.setAttribute('aria-pressed', String(w === vote)) }
  const box = thumbs(ref)[0].parentElement
  box.querySelector('[data-why]')?.remove()
  if (vote !== 'down') return
  const why = document.createElement('span')
  why.dataset.why = ''; why.style.cssText = 'display:block;font-size:14px;line-height:20px;color:' + (thumbs(ref)[0].style.color || 'inherit')
  if (reason) why.textContent = REASONS[reason] + '. Saved.'
  else { why.append('What was wrong? '); for (const [k, label] of Object.entries(REASONS)) { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.style.cssText = 'font:inherit;color:inherit;background:none;border:0;padding:6px 12px 6px 0;text-decoration:underline;cursor:pointer'; b.onclick = () => send(ref, 'down', k); why.append(b) } }
  box.append(why)
}
const send = (ref, vote, reason) => parent.postMessage({ vote: { ref, vote, reason: reason || '' } }, '*')
document.addEventListener('click', e => {
  const a = e.target.closest('a'), r = a && refOf(a)
  if (!r) return
  e.preventDefault()
  send(r.ref, on(a) ? 'none' : r.way)
})
addEventListener('message', e => { if (e.source === parent && e.data && e.data.voted) show(e.data.voted.ref, e.data.voted.vote, e.data.voted.reason) })
})()`
