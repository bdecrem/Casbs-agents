// One request to Inkling 2 Mini ("Inkmini") over its OpenAI-style endpoint on the Studio, one at a time.
// Plain node:http, not fetch: fetch gives up after 300 s without response headers, and a long reply with
// thinking can take longer than that. The key is read from its file here and never printed.
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'

const URL_ = new URL(process.env.SF_MODEL_URL || 'http://127.0.0.1:8080/v1/chat/completions')
const KEY_FILE = process.env.SF_KEY_FILE || `${os.homedir()}/.ola/model-key`
const MODEL = process.env.SF_MODEL || 'inkling'
let key = null
const getKey = () => (key ??= fs.readFileSync(KEY_FILE, 'utf8').trim())

function post(body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body))
    const req = http.request({
      hostname: URL_.hostname, port: URL_.port, path: URL_.pathname, method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': data.length, authorization: `Bearer ${getKey()}` },
    }, res => {
      const chunks = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}: ${text.slice(0, 300)}`))
        try { resolve(JSON.parse(text)) } catch (e) { reject(new Error(`bad JSON from the model: ${text.slice(0, 200)}`)) }
      })
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`no answer in ${timeoutMs / 1000} s`)))
    req.on('error', reject)
    req.end(data)
  })
}

// messages and tools in OpenAI form. Returns { message, usage, finish, seconds }.
export async function chat(messages, { tools, effort = 'medium', maxTokens = 24000, timeoutMs = 45 * 60000, toolChoice } = {}) {
  const body = { model: MODEL, messages, max_tokens: maxTokens, reasoning_effort: effort }
  if (tools?.length) body.tools = tools
  if (toolChoice) body.tool_choice = toolChoice
  let last
  for (let attempt = 1; attempt <= 3; attempt++) {
    const t0 = Date.now()
    try {
      const j = await post(body, timeoutMs)
      const c = j.choices?.[0] || {}
      return { message: c.message || {}, usage: j.usage || {}, finish: c.finish_reason, seconds: (Date.now() - t0) / 1000 }
    } catch (e) {
      last = e
      console.error(`model call failed (${String(e.message).slice(0, 200)}); try ${attempt} of 3`)
      await new Promise(r => setTimeout(r, 15000 * attempt))
    }
  }
  throw new Error(`the model did not answer: ${last?.message}`)
}

export const keyTail = () => getKey().slice(-4)
