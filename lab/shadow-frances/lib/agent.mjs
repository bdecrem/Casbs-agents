// The agent loop: Inkmini with three read-only tools over the corpus (sql, search, read_document), a budget of
// tool calls, old tool results shortened when the context fills up, and every step logged.
import { chat } from './model.mjs'
import { runDb } from './corpus.mjs'

const fn = (name, description, properties, required) =>
  ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } })

export const TOOLS = [
  fn('sql', 'Run one read-only SQL query (SQLite) against the corpus: counts, filters, cross-tabs, looking papers up by their coded fields. Long text cells are cut; aggregate in SQL.',
    { query: { type: 'string', description: 'one SELECT (or WITH ... SELECT) statement' },
      max_rows: { type: 'integer', description: 'default 100, at most 300' } }, ['query']),
  fn('search', 'Full-text keyword search over every paper (title, GAMI summary and full text). SQLite FTS5 syntax: "exact phrase", AND, OR, NOT, prefix*, NEAR(a b, 10) (NEAR takes plain words or phrases, not OR groups). Stemmed. Returns papers by relevance with the best-matching page and a snippet.',
    { query: { type: 'string' },
      where: { type: 'string', description: "extra SQL condition on the papers table, alias p, e.g. p.year >= 2018 or p.id IN ('6714408','7964639')" },
      limit: { type: 'integer', description: 'default 20, at most 60' } }, ['query']),
  fn('read_document', "Read a paper: its metadata, the GAMI coders' summary and its full text page by page ([page N] markers). Ask for the pages you need; a call returns at most about 30,000 characters.",
    { id: { type: 'string', description: 'paper id (GAMI Article.ID)' },
      pages: { type: 'string', description: 'e.g. "1-3,9"; default: from the first page until the limit' } }, ['id']),
]

const READ_CHARS = 30000
const SQL_CHARS = 20000

async function runTool(name, a) {
  if (name === 'sql') {
    const max = Math.min(Math.max(Number(a.max_rows) || 100, 1), 300)
    const r = await runDb('sql', { query: a.query, maxRows: max })
    let s = JSON.stringify({ columns: r.columns, rows: r.rows })
    if (s.length > SQL_CHARS) s = s.slice(0, SQL_CHARS) + '…[cut: aggregate in SQL or ask for fewer rows]'
    return `${r.rows.length} rows${r.more ? ' shown; more exist' : ''}\n${s}`
  }
  if (name === 'search') {
    const r = await runDb('search', { query: String(a.query || ''), where: a.where || '1=1', limit: Math.min(Math.max(Number(a.limit) || 20, 1), 60) })
    const lines = r.papers.map(p => `${p.id} | ${p.year ?? 'n.d.'} | ${p.title} | ${(p.authors || '').split(';')[0]} | pages with hits: ${p.hits} | best page ${p.page ?? '-'}: ${p.snippet}`)
    return `${r.total} papers match; showing ${r.papers.length}\n${lines.join('\n')}`
  }
  if (name === 'read_document') {
    const { meta: m, total, pages } = await runDb('paper', { id: String(a.id || ''), pages: a.pages })
    const head = [`${m.title} (${m.year ?? 'n.d.'}). ${m.authors || ''}. ${m.journal || ''}. id ${m.id}, ${total} pages of text${m.doi ? `, doi ${m.doi}` : ''}`,
      `Coded: region ${m.region || '-'}; country ${m.country || '-'}; sector ${m.sector || '-'}; hazards ${m.hazards || '-'}; response ${m.response_type || '-'}; actors ${m.actors || '-'}; stage ${m.implementation_stage || '-'}`,
      `GAMI summary: ${String(m.summary || '-').slice(0, 1500)}`].join('\n')
    if (!total) return `${head}\n\n(No full text for this paper: only the coded fields and summary above.)`
    let body = '', shown = []
    for (const p of pages) {
      const block = `[page ${p.page}]\n${p.text}\n\n`
      if (body.length + block.length > READ_CHARS && shown.length) break
      body += block.length > READ_CHARS ? block.slice(0, READ_CHARS) + '…[page cut]\n\n' : block
      shown.push(p.page)
    }
    const rest = pages.length - shown.length
    return `${head}\n\nPages ${shown[0]}-${shown[shown.length - 1]} of ${total}${rest ? ` (${rest} more requested pages not shown: ask for them)` : ''}\n\n${body}`
  }
  throw new Error(`there is no tool named ${name}`)
}

// question: the user's message. Returns { answer, steps, meta, messages }.
export async function ask(question, { system, budget = 40, maxTurns = 60, effort = 'medium', trimAt = 90000, log = () => {} }) {
  const messages = [{ role: 'system', content: system }, { role: 'user', content: question }]
  const steps = []
  const meta = { turns: 0, calls: 0, byTool: {}, promptPeak: 0, promptTotal: 0, completion: 0, reasoningChars: 0, modelSeconds: 0, toolSeconds: 0, trims: 0, nudges: 0, errors: 0, effort, budget }
  const t0 = Date.now()
  let answer = null
  while (meta.turns < maxTurns) {
    meta.turns++
    const r = await chat(messages, { tools: TOOLS, effort })
    const u = r.usage || {}
    meta.promptPeak = Math.max(meta.promptPeak, u.prompt_tokens || 0)
    meta.promptTotal += u.prompt_tokens || 0
    meta.completion += u.completion_tokens || 0
    meta.modelSeconds += r.seconds
    const m = r.message
    const reasoning = m.reasoning_content || m.reasoning || ''
    meta.reasoningChars += reasoning.length
    const calls = m.tool_calls || []
    const step = { turn: meta.turns, seconds: +r.seconds.toFixed(1), prompt_tokens: u.prompt_tokens, completion_tokens: u.completion_tokens,
      finish: r.finish, reasoning_chars: reasoning.length, content: m.content || '', tools: [] }
    steps.push(step)
    const keep = { role: 'assistant', content: m.content || '' }
    if (calls.length) keep.tool_calls = calls
    messages.push(keep)
    log(`turn ${meta.turns}: ${r.seconds.toFixed(0)} s, prompt ${u.prompt_tokens}, wrote ${u.completion_tokens}, ${calls.length} tool calls${r.finish === 'length' ? ' (cut at the limit)' : ''}`)

    if (!calls.length) {
      const text = (m.content || '').trim()
      if (text && r.finish !== 'length') { answer = text; break }
      meta.nudges++
      if (meta.nudges > 4) throw new Error('five turns without an answer or a tool call')
      messages.push({ role: 'user', content: r.finish === 'length'
        ? 'Your reply was cut off at the length limit. Think briefly, then either call a tool or write the final answer.'
        : 'Go on: call a tool, or write the final answer.' })
      continue
    }
    for (const tc of calls) {
      const f = tc.function || {}
      let args, out, ok = true
      const ts = Date.now()
      try { args = typeof f.arguments === 'string' ? JSON.parse(f.arguments || '{}') : (f.arguments || {}) } catch (e) { args = null; out = `The arguments were not valid JSON (${e.message}). Call it again.`; ok = false }
      if (args) {
        if (meta.calls >= budget) { out = 'The budget of tool calls is used up. Write the final answer now with what you have; say what you could not check.'; ok = false }
        else {
          meta.calls++
          meta.byTool[f.name] = (meta.byTool[f.name] || 0) + 1
          try { out = await runTool(f.name, args) } catch (e) { out = `Error: ${String(e.message || e).slice(0, 400)}`; ok = false; meta.errors++ }
          const left = budget - meta.calls
          if ([10, 5, 2].includes(left)) out += `\n\n(${left} tool calls left.)`
        }
      }
      const secs = (Date.now() - ts) / 1000
      meta.toolSeconds += secs
      step.tools.push({ name: f.name, args, ok, seconds: +secs.toFixed(2), result_chars: out.length, result_head: out.split('\n')[0].slice(0, 200) })
      log(`  ${f.name} ${JSON.stringify(args).slice(0, 160)} -> ${out.split('\n')[0].slice(0, 100)}`)
      messages.push({ role: 'tool', tool_call_id: tc.id || '', content: out })
    }
    // room: shorten the oldest big tool results in one go when the context fills up (the MRD loop's rule)
    if ((u.prompt_tokens || 0) > trimAt) {
      meta.trims++
      const big = messages.filter(x => x.role === 'tool' && x.content.length > 1600)
      for (const x of big.slice(0, Math.max(1, Math.floor(big.length * 2 / 3))))
        x.content = x.content.slice(0, 1200) + '\n[the rest of this result was dropped to save room; call the tool again if you need it]'
      log(`  context at ${u.prompt_tokens} tokens: old tool results shortened`)
    }
  }
  meta.seconds = Math.round((Date.now() - t0) / 1000)
  if (answer == null) meta.error = `${maxTurns} turns without a final answer`
  return { answer, steps, meta, messages }
}
