// A stand-in for the Claude Messages API, for checks: the app is pointed at it with CASBS_AGENTS_CLAUDE_URL and a
// token file holding "fake-token". It answers in the same server-sent events as the real API, from a few fixed
// rules on the last message, and records every request so a check can look at what the app sent.
//   import { startFakeClaude } from './fake-claude.mjs'
//   const fake = await startFakeClaude(); ... fake.url, fake.calls, fake.close()
// Rules, on the last message the person wrote (the newest text block that starts with "<Name>: "):
//   contains "question"  -> calls save_question            contains "plan"   -> calls save_plan
//   contains "propose"   -> calls propose_sources          contains "search" -> calls search_library for "dockers"
//   contains "added"     -> calls upload_report (the message the app writes after an upload)
//   contains "query"     -> calls sql
//   "find online <url>"  -> a web search (server tool, with its result), then propose_sources with that address
//   "collect <id>"       -> calls start_collection for that source
//   a job report from the app ("Researcher (the app ...") -> a one-line answer
//   otherwise            -> a short question back
// After a tool result it answers in text; after a search it quotes the first hit's page with a link.
import http from 'node:http'

const IDENTITY = "You are Claude Code, Anthropic's official CLI for Claude."

export async function startFakeClaude() {
  const calls = []
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    let body
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { res.writeHead(400); return res.end('{}') }
    calls.push({ headers: req.headers, body })
    if (req.headers.authorization !== 'Bearer fake-token' || body.system?.[0]?.text !== IDENTITY || !String(req.headers['anthropic-beta'] || '').includes('oauth')) {
      res.writeHead(401, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'bad token or system' } }))
    }
    if ('temperature' in body || 'thinking' in body || body.tool_choice?.type === 'any' || body.tool_choice?.type === 'tool') {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'field not allowed on this model' } }))
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    const msgs = body.messages
    const last = msgs[msgs.length - 1]
    const blocks = Array.isArray(last.content) ? last.content : [{ type: 'text', text: last.content }]
    const result = blocks.find(b => b.type === 'tool_result')
    const out = []
    if (result) {
      const prev = msgs[msgs.length - 2].content.find(b => b.type === 'tool_use')
      let text = 'Done. What would you like to do next?'
      if (prev?.name === 'search_library') {
        const r = JSON.parse(result.content)
        const h = r.hits?.[0]
        text = h ? `The library has it: "${h.snippet.split(' ').slice(2, 8).join(' ')}" [p. ${h.page}](doc:${h.doc_id}#${h.page}). And "words that are on no page at all" [p. 1](doc:${h.doc_id}#1).`
          : 'The library has nothing on that.'
      } else if (prev?.name === 'start_collection') {
        text = result.is_error ? `I could not start it: ${result.content}` : 'The collection has started. I will tell you when it ends.'
      } else if (prev?.name === 'upload_report') {
        const r = JSON.parse(result.content)
        text = `Here is what came in. ${r[0]?.summary || ''}`
      }
      out.push({ type: 'text', text })
    } else {
      const said = msgs.filter(m => m.role === 'user').flatMap(m => Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]).reverse().find(b => b.type === 'text' && /^[^:\n]{1,100}: /.test(b.text))?.text || ''
      const tool = (name, input) => out.push({ type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 12)}`, name, input })
      const online = said.match(/find online (\S+)/i), collect = said.match(/collect (\d+)/i)
      if (/^Researcher \(the app/.test(said)) out.push({ type: 'text', text: `The collection ended. ${said.slice(said.indexOf(':') + 2, said.indexOf(':') + 120)}` })
      else if (online) {
        out.push({ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'harbour wage records' } })
        out.push({ type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [{ type: 'web_search_result', title: 'Wage records', url: online[1], encrypted_content: 'enc', page_age: null }] })
        tool('propose_sources', { sources: [{ title: 'Harbour wage records online', kind: 'website', location: online[1], why: 'Wage tables by year.', estimate: 'a few files', count: 3, online: 'yes', links: [online[1]] }] })
      }
      else if (collect) tool('start_collection', { sources: [Number(collect[1])], max_files: 10 })
      else if (/question/i.test(said)) tool('save_question', { question: 'How did dockers in harbour towns earn next to farm hands, 1890-1910, for a book chapter on seasonal labour?' })
      else if (/plan/i.test(said)) tool('save_plan', { plan: '- Collect the quay wage books.\n- Read each for weekly pay by season.\n- Make a table by year.' })
      else if (/propose/i.test(said)) tool('propose_sources', { sources: [
        { title: 'Quay wage books, 1891-1908', kind: 'archive', location: 'City archive, harbour office collection', why: 'Weekly pay by name and season.', estimate: 'about 40 volumes' },
        { title: 'Census of 1900, occupations', kind: 'dataset', location: 'https://example.org/census-1900', why: 'How many men worked the quays.', estimate: 'one table' }] })
      else if (/search/i.test(said)) tool('search_library', { query: 'dockers' })
      else if (/added/i.test(said)) tool('upload_report', {})
      else if (/query/i.test(said)) tool('sql', { query: 'SELECT count(*) AS n FROM documents' })
      else out.push({ type: 'text', text: 'Tell me more: what do you want to find out, and what material do you have?' })
    }
    ev('message_start', { message: { id: `msg_${calls.length}`, type: 'message', role: 'assistant', model: body.model, content: [], usage: { input_tokens: 1000, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } })
    // a thinking block first, as the current models send it (empty text, a signature), so the app must pass it back
    ev('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '' } })
    ev('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: `sig-${calls.length}` } })
    ev('content_block_stop', { index: 0 })
    out.forEach((b, k) => {
      const i = k + 1
      if (b.type === 'text') {
        ev('content_block_start', { index: i, content_block: { type: 'text', text: '' } })
        for (const part of b.text.match(/.{1,20}/gs)) ev('content_block_delta', { index: i, delta: { type: 'text_delta', text: part } })
      } else if (b.type === 'web_search_tool_result') {
        ev('content_block_start', { index: i, content_block: b })
      } else {
        ev('content_block_start', { index: i, content_block: { type: b.type, id: b.id, name: b.name, input: {} } })
        const j = JSON.stringify(b.input)
        for (let x = 0; x < j.length; x += 30) ev('content_block_delta', { index: i, delta: { type: 'input_json_delta', partial_json: j.slice(x, x + 30) } })
      }
      ev('content_block_stop', { index: i })
    })
    ev('message_delta', { delta: { stop_reason: out.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 200 } })
    ev('message_stop', {})
    res.end()
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${server.address().port}/v1/messages`, calls, close: () => server.close() }
}

// A one-page PDF with the given lines of text, written by hand (no package), for upload checks.
export function tinyPdf(lines) {
  const esc = s => s.replace(/[\\()]/g, '\\$&')
  const stream = `BT /F1 12 Tf 72 720 Td 16 TL ${lines.map(l => `(${esc(l)}) Tj T*`).join(' ')} ET`
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let out = '%PDF-1.4\n'
  const offsets = []
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = Buffer.byteLength(out)
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out)
}
