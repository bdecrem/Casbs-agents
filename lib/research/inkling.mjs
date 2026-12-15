// One request to Inkling 2 Mini over its OpenAI-style address on the Studio. It answers one request at a time, so
// every reading job on Inkling runs in one lane for the whole site (lib/jobs.mjs). node:http, not fetch: fetch
// gives up after 300 s without response headers, and a long reply with thinking can take longer. The key is read
// from its file at each call and never printed.
import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import { INKLING_URL, INKLING_KEY_FILE, INKLING_MODEL } from '../config.mjs'

export const MODEL_NAME = 'inkling-2-mini'            // as the usage ledger records it
export const inklingConnected = () => !!INKLING_KEY_FILE && fs.existsSync(INKLING_KEY_FILE)

function post(body, timeoutMs) {
  const u = new URL(INKLING_URL)
  const key = fs.readFileSync(INKLING_KEY_FILE, 'utf8').trim()
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body))
    const req = (u.protocol === 'https:' ? https : http).request({
      hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': data.length, authorization: `Bearer ${key}` },
    }, res => {
      const chunks = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        if (res.statusCode !== 200) return reject(new Error(`Inkling answered ${res.statusCode}`))
        try { resolve(JSON.parse(text)) } catch { reject(new Error('Inkling sent a reply that is not JSON')) }
      })
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`Inkling did not answer in ${Math.round(timeoutMs / 60000)} minutes`)))
    req.on('error', reject)
    req.end(data)
  })
}

// messages and tools in OpenAI form. Returns { message, usage, finish, seconds }; three tries.
export async function inkling(messages, { tools, effort = 'medium', maxTokens = 24000, timeoutMs = 30 * 60000 } = {}) {
  if (!inklingConnected()) throw new Error('Inkling 2 Mini is not connected on this server')
  const body = { model: INKLING_MODEL, messages, max_tokens: maxTokens, reasoning_effort: effort, ...(tools?.length ? { tools } : {}) }
  let last
  for (let attempt = 1; attempt <= 3; attempt++) {
    const t0 = Date.now()
    try {
      const j = await post(body, timeoutMs)
      const c = j.choices?.[0] || {}
      return { message: c.message || {}, usage: j.usage || {}, finish: c.finish_reason, seconds: (Date.now() - t0) / 1000 }
    } catch (e) { last = e; await new Promise(r => setTimeout(r, 10000 * attempt)) }
  }
  throw last
}
