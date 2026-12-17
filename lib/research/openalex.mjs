// OpenAlex's API key, for every request the suite sends to OpenAlex (the paper search's lookups, the Reviewer's,
// the story search). The key goes in an Authorization header (OpenAlex takes `Authorization: Bearer <key>` or
// `?api_key=`, help.openalex.org/api/authentication), never in the address, so it cannot end up in a logged or
// stored URL, an error message, a job's reason or a page. The file is read at each request, never at start and
// never logged. When OpenAlex refuses the key (401, or 403 with the code key_not_activated: a new key works only
// once its owner clicks the link in OpenAlex's email), the caller asks once more without it and carries on; for
// ten minutes after that the key is left out, then tried again, so an activated key is picked up by itself.
import fs from 'node:fs'
import { OPENALEX_KEY_FILE } from '../config.mjs'

const REST_MS = 10 * 60_000
let refusedUntil = 0
let unreadable = false

// the headers that carry the key, or {} when there is none to send
export function openalexAuth() {
  if (!OPENALEX_KEY_FILE || Date.now() < refusedUntil) return {}
  let key = ''
  try { key = fs.readFileSync(OPENALEX_KEY_FILE, 'utf8').trim() } catch {}
  if (!key) {
    if (!unreadable) { unreadable = true; console.error(new Date().toISOString().slice(0, 19), 'openalex: the key file cannot be read or is empty; asking without a key') }
    return {}
  }
  unreadable = false
  return { Authorization: `Bearer ${key}` }
}

// Did OpenAlex refuse the key itself? 401, or 403 whose body names key_not_activated (or another key error).
export function keyRefused(status, body) {
  if (status === 401) return true
  if (status !== 403) return false
  const text = Buffer.isBuffer(body) ? body.toString('utf8', 0, 4000) : String(body ?? '').slice(0, 4000)
  return /key_not_activated|api[_ ]?key/i.test(text)
}

// note a refusal: the next ten minutes go without the key
export function keyWasRefused(status) {
  refusedUntil = Date.now() + REST_MS
  console.error(new Date().toISOString().slice(0, 19), `openalex: the key was refused (${status}); asking without it for ten minutes`)
}

// for checks: forget an earlier refusal
export function resetOpenalexKey() { refusedUntil = 0; unreadable = false }
