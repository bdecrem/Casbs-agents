// One streamed call to the Claude Messages API, with no package: fetch and the server-sent events read by hand.
// The token is Bart's Claude plan token, read from CASBS_AGENTS_CLAUDE_TOKEN_FILE at every call and never printed.
// With this kind of token the first system block must be exactly the Claude Code line; the app's own instructions
// go in a second block. Thinking is always on in the current models (no `thinking` field is sent), effort goes in
// output_config, and no sampling settings are sent.
import fs from 'node:fs'
import { CLAUDE_TOKEN_FILE, CLAUDE_URL } from '../config.mjs'

// the longest answer every model we offer allows. Thinking counts toward it, so a lower limit cuts long work off: a
// newsletter design by Opus 5.6 came to 31,202 on Dec 22, under the 32,000 there was then
export const MAX_TOKENS = 128000

export const IDENTITY = "You are Claude Code, Anthropic's official CLI for Claude."

export class ClaudeError extends Error {
  constructor(message, { status, retry, tooLong } = {}) { super(message); this.status = status; this.retry = !!retry; this.tooLong = !!tooLong }
}
export const connected = () => !!CLAUDE_TOKEN_FILE && fs.existsSync(CLAUDE_TOKEN_FILE)

// { model, effort, system (string), tools, messages, maxTokens (MAX_TOKENS unless set), onText(delta), onBlock(block), signal }
// Returns { content, stop_reason, usage, model, id }. Throws ClaudeError with a message fit to show a person.
export async function callClaude(req) {
  for (let attempt = 1; ; attempt++) {
    try { return await once(req) }
    catch (e) {
      if (!(e instanceof ClaudeError) || !e.retry || e.started || attempt >= 3) throw e
      await new Promise(r => setTimeout(r, 4000 * attempt))
    }
  }
}

async function once({ model, effort, system, tools, messages, maxTokens = MAX_TOKENS, onText, onBlock, signal }) {
  if (!connected()) throw new ClaudeError('I am not connected on this server yet.')
  const token = fs.readFileSync(CLAUDE_TOKEN_FILE, 'utf8').trim()
  // the cache mark goes on the last block of the last message, on a copy: what is stored stays as the API sent it
  const msgs = messages.map((m, i) => {
    if (i !== messages.length - 1) return m
    const content = (typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content).map(b => ({ ...b }))
    content[content.length - 1].cache_control = { type: 'ephemeral' }
    return { ...m, content }
  })
  const body = {
    model, max_tokens: maxTokens, stream: true,
    system: [{ type: 'text', text: IDENTITY }, { type: 'text', text: system }],
    messages: msgs,
    ...(tools?.length ? { tools } : {}),
    ...(effort ? { output_config: { effort } } : {}),
  }
  let res
  try {
    res = await fetch(CLAUDE_URL, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'oauth-2025-04-20' },
      body: JSON.stringify(body),
    })
  } catch (e) { throw new ClaudeError('Claude could not be reached. Try again in a minute.', { retry: true }) }
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    let detail = ''
    try { detail = JSON.parse(text).error?.message || '' } catch {}
    console.error(new Date().toISOString().slice(0, 19), 'claude', res.status, detail.slice(0, 300))
    if (res.status === 429) throw new ClaudeError('Claude is busy right now. Try again in a minute.', { status: 429, retry: true })
    if (res.status === 529 || res.status >= 500) throw new ClaudeError('Claude is overloaded right now. Try again in a minute.', { status: res.status, retry: true })
    if (res.status === 401 || res.status === 403) throw new ClaudeError('The server could not sign in to Claude. Tell Bart Decrem.', { status: res.status })
    if (/too long/i.test(detail)) throw new ClaudeError('This is more than Claude can read at once. Ask for one part at a time.', { status: res.status, tooLong: true })
    throw new ClaudeError(`Claude refused the request${detail ? `: ${detail}` : ''}.`, { status: res.status })
  }

  const blocks = [], usage = {}
  let stop_reason = null, id = null, modelUsed = model, buf = ''
  const decoder = new TextDecoder()
  const handle = ev => {
    switch (ev.type) {
      case 'message_start': id = ev.message?.id; modelUsed = ev.message?.model || model; Object.assign(usage, ev.message?.usage || {}); break
      case 'content_block_start': {
        const b = { ...ev.content_block }
        if (b.type === 'tool_use' || b.type === 'server_tool_use') { b._json = ''; b.input = {} }
        blocks[ev.index] = b
        break
      }
      case 'content_block_delta': {
        const b = blocks[ev.index], d = ev.delta
        if (!b) break
        if (d.type === 'text_delta') { b.text = (b.text || '') + d.text; onText?.(d.text) }
        else if (d.type === 'thinking_delta') b.thinking = (b.thinking || '') + d.thinking
        else if (d.type === 'signature_delta') b.signature = (b.signature || '') + d.signature
        else if (d.type === 'input_json_delta') b._json += d.partial_json
        else if (d.type === 'citations_delta') (b.citations ||= []).push(d.citation)
        break
      }
      case 'content_block_stop': {
        const b = blocks[ev.index]
        if (b?.type === 'tool_use' || b?.type === 'server_tool_use') {
          try { b.input = b._json ? JSON.parse(b._json) : {} } catch { b.input = {}; b._bad = true }
          delete b._json
        }
        if (b) onBlock?.(b)
        break
      }
      case 'message_delta': if (ev.delta?.stop_reason) stop_reason = ev.delta.stop_reason; Object.assign(usage, ev.usage || {}); break
      case 'error': throw new ClaudeError(ev.error?.type === 'overloaded_error' ? 'Claude is overloaded right now. Try again in a minute.' : `Claude stopped with an error: ${ev.error?.message || 'unknown'}.`)
    }
  }
  try {
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true })
      let i
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const raw = buf.slice(0, i); buf = buf.slice(i + 2)
        const data = raw.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('\n')
        if (data) handle(JSON.parse(data))
      }
    }
  } catch (e) {
    if (e instanceof ClaudeError) { e.started = true; e.usage = usage; throw e }
    const err = new ClaudeError('The connection to Claude broke off. Try again.'); err.started = true; err.usage = usage; throw err
  }
  return { id, model: modelUsed, content: blocks.filter(Boolean), stop_reason, usage }
}
