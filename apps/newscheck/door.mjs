// The Workshop's door, from inside the project's computer (lib/builder/door.mjs on the Workshop's side): the project's
// own data (tables named app_*) and Claude on the Workshop's sign-in, through the socket in WORKSHOP_DOOR. Nothing here
// holds a key or a token.
import http from 'node:http'

const SOCK = process.env.WORKSHOP_DOOR
if (!SOCK) { console.error('WORKSHOP_DOOR is not set'); process.exit(1) }

/** What the door said no with: status, and busy when it only had too many calls at that moment. */
export class DoorError extends Error { constructor(message, status, busy) { super(message); this.status = status; this.busy = busy } }
function post(path, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body))
    const req = http.request({ socketPath: SOCK, path, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': data.length }, timeout: timeoutMs }, res => {
      const chunks = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        let out
        try { out = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return reject(new Error(`the door answered ${res.statusCode} without JSON`)) }
        if (res.statusCode !== 200) return reject(new DoorError(out.error || `the door answered ${res.statusCode}`, res.statusCode, out.busy === true || res.statusCode === 503))
        resolve(out)
      })
    })
    req.on('timeout', () => req.destroy(new Error('the door did not answer in time')))
    req.on('error', reject)
    req.end(data)
  })
}

/** Rows of a SELECT, or { changes, lastId } of anything else. */
export async function sql(text, ...params) {
  const { results } = await post('/db', { sql: text, params }, 30_000)
  return results[0].rows ?? results[0]
}
export const one = async (text, ...params) => (await sql(text, ...params))[0] || null
/** Several statements in one transaction: [[sql, ...params], ...]. Returns their results. */
export async function batch(list) {
  const { results } = await post('/db', { batch: list.map(([s, ...p]) => ({ sql: s, params: p })) }, 30_000)
  return results.map(r => r.rows ?? r)
}

/** One call to Claude, recorded against `user` (a member of the project): { content, stop_reason, usage, model }. */
export const claude = (user, request) => post('/claude', { user, step: 'sources', request }, 15 * 60_000)
/** null when the member may still use Claude this month, else the sentence saying why not. */
export async function allowance(user) {
  try { await post('/claude', { user, check: true }, 30_000); return null } catch (e) { if (e.status === 429 || e.status === 403) return e.message; throw e }
}
