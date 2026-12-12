// The staged loop for questions that need reading: code holds the state and the model does one narrow step at a
// time, each in a fresh small context.
//
//   1. plan    what to look for in each paper, full-text searches that could find it, what GAMI does not code
//   2. search  code runs the searches, counts the matches, and pools the candidates
//   3. screen  title, summary and best passage of each candidate, ten at a time: worth reading or not
//   4. read    one paper at a time: what this paper itself says, as findings with exact quotes and pages
//   5. verify  code checks every quote against its page; near misses are snapped to the paper's words,
//              the rest go back once, then are dropped
//   6. write   the answer, from verified findings only, ending with what the corpus does not answer
//   7. check   code checks the answer's quotes; a failing answer is sent back once, then failing lines are cut
//
// Questions answered from the coded fields (counts, lists, named papers) go to the free tool loop instead
// (agent.mjs), which already does them well.
import { chat } from './model.mjs'
import { runDb } from './corpus.mjs'
import { checkQuote, findPage, locate, checkAnswer } from './quotes.mjs'

const call1 = (name, description, properties, required) =>
  [{ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } }]
const args = m => {
  const c = (m.tool_calls || [])[0]
  if (!c) return null
  try { return typeof c.function.arguments === 'string' ? JSON.parse(c.function.arguments) : c.function.arguments } catch { return null }
}
const short = a => { const s = String(a || '').split(';')[0].split(',')[0].trim(); return s || 'Unknown' }
const cite = m => `${short(m.authors)} ${m.year || 'n.d.'}`

// One structured step: a system and a user message, one tool the model must call. Inkmini sometimes ends its
// turn without the call (it writes "Call report once." as text); MTPLX ignores tool_choice. So a missed call is
// retried fresh without tools, asking for the same object as JSON text; a call that fails validation goes back
// with the reason.
async function step(meta, label, system, user, tool, { effort = 'medium', validate = () => null, log }) {
  const schema = JSON.stringify(tool[0].function.parameters)
  let messages = [{ role: 'system', content: system }, { role: 'user', content: user }]
  let useTools = true
  for (let k = 1; k <= 3; k++) {
    const r = await chat(messages, useTools ? { tools: tool, effort } : { effort })
    meta.calls.push({ step: label, seconds: +r.seconds.toFixed(1), prompt: r.usage?.prompt_tokens, wrote: r.usage?.completion_tokens, tools: useTools })
    meta.modelSeconds += r.seconds
    meta.completion += r.usage?.completion_tokens || 0
    let a = args(r.message)
    if (!a && r.message.content) { const t = String(r.message.content); const i = t.indexOf('{'), j = t.lastIndexOf('}'); if (i >= 0 && j > i) try { a = JSON.parse(t.slice(i, j + 1)) } catch {} }
    // it sometimes wraps the object in the schema's own shell: {"type":"object","properties":{...the result...}}
    if (a && a.type === 'object' && a.properties && typeof a.properties === 'object' && !Array.isArray(a.properties)) a = a.properties
    // or in a call's shell: {"name":"report","args":{...}} / "arguments" / "parameters"
    for (const k of ['args', 'arguments', 'parameters']) if (a && a.name && a[k] && typeof a[k] === 'object') a = a[k]
    const err = a ? validate(a) : 'no result'
    if (!err) return a
    meta.refusals = (meta.refusals || 0) + 1
    log(`  ${label}: refused (${err.slice(0, 100)}); finish ${r.finish}, wrote ${r.usage?.completion_tokens}, text: ${JSON.stringify(String(r.message.content || '').slice(0, 80))}`)
    if (!a) {
      useTools = false
      messages = [{ role: 'system', content: system.replace(/Call \w+ once[^.\n]*\./g, '') + `\n\nReply with only the result as one JSON object, no other text. Its keys and types (this is a description, not something to copy): ${schema}` }, { role: 'user', content: user }]
    } else {
      messages.push({ role: 'assistant', content: r.message.content || '', ...(r.message.tool_calls?.length ? { tool_calls: r.message.tool_calls } : {}) })
      if (r.message.tool_calls?.length) for (const tc of r.message.tool_calls) messages.push({ role: 'tool', tool_call_id: tc.id || '', content: `Not accepted: ${err}` })
      else messages.push({ role: 'user', content: `Not accepted: ${err}` })
    }
  }
  throw new Error(`${label}: no usable result in 3 tries`)
}

// ---- 1. plan
const PLAN_SYS = `You plan how to answer a researcher's question from a corpus of studies of climate change adaptation (GAMI). You do not answer it. Decide:
- kind: "data" when the answer comes from the database's coded fields or from listing specific papers (counts, cross-tabs, "the first ten papers", a paper by name); "reading" when it depends on what the papers say about a topic, so papers must be found and read.
- look_for: for "reading", what a reader should pull out of each paper, in one to three sentences: the facts that answer the question, including things the question asks about that a paper might state in passing (a contract length, who voted, a data resolution).
- queries: for "reading", 4 to 8 full-text searches (SQLite FTS5: plain words, "exact phrase", OR, AND, NEAR(a b, 10), prefix*), each with a short label. Search the full text, not the coded labels. Exact technical phrases miss papers that describe the same thing in ordinary words, so include broad searches with the everyday words and their forms (relocat* OR resettl*, insur*), as well as the specific forms, programme names and sub-topics the question names.
- not_coded: what the question asks that GAMI's coded fields do not record (one or two sentences), or "" if they record it.
Call plan once.`

// ---- 3. screen
const SCREEN_SYS = `You screen papers for a researcher's question: for each paper, from its title, the coders' summary and the best-matching passage, say how likely its full text holds evidence that answers the question. 2 = likely: the paper itself studies or reports a specific case or instance that answers the question. 1 = possible: it may report one, or discusses the topic in general. 0 = unlikely: the match is a passing word, the topic only appears as an option in a list, or the paper is about something else. Use 2 sparingly. Call screen once with every paper.`

// ---- 4. read
const READ_SYS = `You read one research paper for a researcher's question and report what this paper says that bears on it. Rules:
- Each finding is one fact the paper states, in your words, one or two sentences, with the passage that shows it.
- "quote" is copied exactly, character for character, from the paper text: one to three consecutive sentences, no ellipses, no added words. "page" is the number of the [page N] marker the quote sits under.
- "source": "own" when the paper reports it from its own study, data or case; "cited" when it reports other studies or gives background.
- Report what the paper does not state too, when the question asks for it and you looked for it: put it in "not_stated" (for example "no contract length given"). Only say something is not stated after reading the whole text you were given.
- Up to 8 findings, the most useful first. If the paper has nothing that bears on the question, set relevant false and give no findings.
- Never use the GAMI coders' summary as a finding: only the paper's own text.
- "answer": one sentence that answers the question for this paper alone, as specifically as the text allows (who, what, where, the number or term it states), and says which part the paper does not state.
Call report once.`

// ---- 6. write
const WRITE_SYS = `You write the answer to a researcher's question from what readers found in the papers. Every finding comes with a checked quote and its link. Rules:
- Use only the findings, counts and notes given. No facts, papers or numbers of your own.
- Shape, in this order:
  1. The answer in two to four sentences: what the papers show, with the count of matching papers from the main search (say what it counts).
  2. A table with one row per paper whose findings answer the question (at most 25 rows, each row on one line, no line breaks inside a cell): the paper as its link, who decides or acts and what, and the specific answer to the question for that paper (the place, actor, number or term it states, or "not stated"). Put at most one short quote in a row, the one that answers the question best, copied exactly from the quotes given, followed by its link.
     Papers read whose findings do not answer the question (the topic only named as an option, or a different subject) are left out of the table and named in one line after it.
  3. Two to four bullets on the pattern across papers, each saying how many papers it rests on. Keep papers' own studies apart from what they cite as background.
  4. A section headed exactly "## What the corpus does not answer", with short bullets: what GAMI's coded fields do not record here; what the papers read did not state; and, when answering properly needs every matching paper read, a proposed coding run (the fields to record, one short line each).
- Quotes: in double quotes, copied exactly from the quotes given, with the link given for that quote right after it on the same line: [Author Year, p. N](paper:ID#N). Never quote anything else.
- Plain words for a researcher, no preamble, no recap of how you worked. About 500 to 800 words.`

export async function research(question, { project = '', log = () => {}, readMax = 18, candMax = 45, effort = 'medium' } = {}) {
  const t0 = Date.now()
  const meta = { mode: 'staged', calls: [], modelSeconds: 0, completion: 0 }
  const stats = await runDb('stats', {}, { timeout: 60000 })
  const fields = [...new Set(stats.tags.map(t => t.field))]
  const corpusLine = `${stats.totals.papers} coded studies, ${stats.totals.full_text} with full text. GAMI's coded fields: summary, region, country, sector, actors who carry out the response, response type, implementation tools, hazards, exposure, implementation stage, finance, costs, limits, equity, depth/scope/speed of change, maladaptation, co-benefits, indicators of reduced risk. Multi-value fields with fixed values: ${fields.join(', ')}.`

  // 1. plan
  const plan = await step(meta, 'plan', PLAN_SYS, `${project ? `The research project: ${project.trim().slice(0, 1500)}\n\n` : ''}The corpus: ${corpusLine}\n\nThe question: ${question}`,
    call1('plan', 'Your plan.', {
      kind: { type: 'string', enum: ['data', 'reading'] }, look_for: { type: 'string' },
      queries: { type: 'array', items: { type: 'object', required: ['query', 'label'], properties: { query: { type: 'string' }, label: { type: 'string' } } } },
      not_coded: { type: 'string' } }, ['kind', 'look_for', 'queries', 'not_coded']),
    { effort, log, validate: a => a.kind === 'reading' && !(a.queries?.length >= 2) ? 'give 3 to 8 queries' : null })
  meta.plan = plan
  log(`plan: ${plan.kind}; ${plan.queries?.length || 0} queries; look for: ${String(plan.look_for).slice(0, 160)}`)
  if (plan.kind !== 'reading') return { kind: 'data', meta }

  // 2. search: count each query, pool candidates round-robin so every query is represented
  const counts = [], lists = []
  for (const q of plan.queries.slice(0, 8)) {
    try {
      const r = await runDb('search', { query: q.query, where: 'p.body IS NOT NULL', limit: 30 })
      counts.push({ label: q.label, query: q.query, papers: r.total })
      lists.push({ q, papers: r.papers.filter(p => p.hits > 0) })
      log(`  search ${q.query} -> ${r.total}`)
    } catch (e) { counts.push({ label: q.label, query: q.query, error: String(e.message).slice(0, 120) }); log(`  search ${q.query} -> error ${String(e.message).slice(0, 80)}`) }
  }
  const pool = new Map()
  for (let rank = 0; pool.size < candMax && lists.some(l => l.papers[rank]); rank++)
    for (const l of lists) { const p = l.papers[rank]; if (p && !pool.has(p.id) && pool.size < candMax) pool.set(p.id, { ...p, queries: [l.q.query] }); else if (p && pool.has(p.id)) pool.get(p.id).queries.push(l.q.query) }
  const cands = [...pool.values()]
  meta.candidates = cands.length

  // 3. screen, ten at a time
  const summaries = {}
  for (const c of cands) { const r = await runDb('sql', { query: `SELECT summary FROM papers WHERE id = '${c.id.replace(/'/g, '')}'`, maxRows: 1, cellMax: 500 }); summaries[c.id] = r.rows[0]?.[0] || '' }
  const score = {}
  for (let i = 0; i < cands.length; i += 10) {
    const batch = cands.slice(i, i + 10)
    const list = batch.map(c => `id ${c.id}: ${c.title} (${c.year || 'n.d.'})\n  Summary: ${summaries[c.id]}\n  Best passage (p. ${c.page}): ${c.snippet}`).join('\n\n')
    const a = await step(meta, 'screen', SCREEN_SYS, `The question: ${question}\nWhat to look for: ${plan.look_for}\n\nPapers:\n\n${list}`,
      call1('screen', 'A score for every paper.', { scores: { type: 'array', items: { type: 'object', required: ['id', 'score'], properties: { id: { type: 'string' }, score: { type: 'integer', enum: [0, 1, 2] } } } } }, ['scores']),
      { effort, log, validate: a => Array.isArray(a.scores) ? null : 'give scores' })
    for (const s of a.scores) score[String(s.id)] = s.score
  }
  const order = cands.map((c, i) => ({ c, i, s: score[c.id] ?? 1 })).filter(x => x.s > 0).sort((a, b) => b.s - a.s || b.c.queries.length - a.c.queries.length || a.i - b.i)
  const toRead = order.slice(0, readMax).map(x => x.c)
  meta.screened = { likely: order.filter(x => x.s === 2).length, possible: order.filter(x => x.s === 1).length, unlikely: cands.length - order.length }
  log(`screen: ${meta.screened.likely} likely, ${meta.screened.possible} possible, ${meta.screened.unlikely} unlikely; reading ${toRead.length}`)

  // 4-5. read paper by paper, then verify
  const union = plan.queries.slice(0, 8).map(q => `(${q.query})`).join(' OR ')
  const read = []
  meta.quotes = { given: 0, as_given: 0, page_fixed: 0, snapped: 0, reasked_fixed: 0, dropped: 0 }
  for (const c of toRead) {
    const { meta: m, pages } = await runDb('paper', { id: c.id })
    let show = pages
    if (pages.reduce((a, p) => a + p.text.length, 0) > 110000) {
      let hit = []
      try { hit = await runDb('hits', { id: c.id, query: union }) } catch { hit = c.page ? [c.page] : [] }
      const keep = new Set([1, 2, ...hit.flatMap(p => [p - 1, p, p + 1])])
      show = pages.filter(p => keep.has(p.page))
      while (show.reduce((a, p) => a + p.text.length, 0) > 110000 && show.length > 3) show = show.filter((p, k) => k !== show.length - 1)
    }
    const text = show.map(p => `[page ${p.page}]\n${p.text}`).join('\n\n')
    const user = `The question: ${question}\nWhat to look for: ${plan.look_for}\n\nPaper ${m.id}: ${m.title}. ${m.authors || ''} (${m.year || 'n.d.'}). ${m.journal || ''}\n${show.length < pages.length ? `(Pages shown: the ones that match the searches and their neighbours, ${show.length} of ${pages.length}.)\n` : ''}\n${text}`
    const tool = call1('report', 'What this paper says that bears on the question.', {
      relevant: { type: 'boolean' },
      findings: { type: 'array', items: { type: 'object', required: ['finding', 'quote', 'page', 'source'], properties: {
        finding: { type: 'string' }, quote: { type: 'string' }, page: { type: ['integer', 'null'] }, source: { type: 'string', enum: ['own', 'cited'] } } } },
      not_stated: { type: 'string' }, answer: { type: 'string' } }, ['relevant', 'findings', 'not_stated', 'answer'])
    let a
    const ts = Date.now()
    try { a = await step(meta, 'read', READ_SYS, user, tool, { effort, log, validate: a => Array.isArray(a.findings) ? null : 'findings must be a list (empty if none)' }) }
    catch (e) { log(`  read ${c.id}: ${e.message}`); continue }
    // verify each quote
    const fails = []
    for (const f of a.findings) {
      meta.quotes.given++
      f.page = Number.isInteger(f.page) ? f.page : parseInt(f.page, 10) || null
      if (checkQuote(f.quote, f.page, pages) === 1) { meta.quotes.as_given++; continue }
      const pg = findPage(f.quote, pages)
      if (pg != null) { f.page = pg; meta.quotes.page_fixed++; continue }
      const hit = locate(f.quote, pages)
      if (hit) { f.quote = hit.quote; f.page = hit.page; meta.quotes.snapped++; continue }
      fails.push(f)
    }
    if (fails.length) {
      try {
        const b = await step(meta, 'fix', 'Each quote below is not in the paper text as written. For each, copy from the paper the passage, one to three consecutive sentences, character for character, that shows the same finding, with the number of the [page N] marker it sits under. If no passage shows it, give quote "". Call fix_quotes once, in the same order.',
          (() => { const near = new Set(fails.flatMap(f => f.page ? [f.page - 1, f.page, f.page + 1] : []));
            const sub = near.size ? show.filter(p => near.has(p.page)) : show
            return `Paper ${m.id}: ${m.title}\n\n${sub.map(p => `[page ${p.page}]\n${p.text}`).join('\n\n')}\n\nQuotes to fix:\n${fails.map((f, k) => `${k + 1}. ${f.finding} (page ${f.page}): "${f.quote}"`).join('\n')}` })(),
          call1('fix_quotes', 'Replacements, same order.', { quotes: { type: 'array', items: { type: 'object', required: ['quote', 'page'], properties: { quote: { type: 'string' }, page: { type: ['integer', 'null'] } } } } }, ['quotes']),
          { effort, log, validate: b => Array.isArray(b.quotes) ? null : 'quotes must be a list' })
        fails.forEach((f, k) => {
          const g = b.quotes[k]; if (!g || !String(g.quote || '').trim()) return
          const pg = Number.isInteger(g.page) ? g.page : parseInt(g.page, 10) || null
          if (checkQuote(g.quote, pg, pages) === 1) { f.quote = g.quote; f.page = pg; f.ok = true }
          else { const p2 = findPage(g.quote, pages) ?? locate(g.quote, pages); if (p2 != null) { f.quote = typeof p2 === 'object' ? p2.quote : g.quote; f.page = typeof p2 === 'object' ? p2.page : p2; f.ok = true } }
          if (f.ok) meta.quotes.reasked_fixed++
        })
      } catch (e) { log(`  fix ${c.id}: ${e.message}`) }
    }
    const findings = a.findings.filter(f => !fails.includes(f) || f.ok)
    meta.quotes.dropped += a.findings.length - findings.length
    read.push({ id: m.id, cite: cite(m), title: m.title, relevant: findings.length > 0, findings, not_stated: a.not_stated || '', answer: a.answer || '', partial: show.length < pages.length })
    log(`  read ${c.id} ${cite(m)}: ${findings.length} findings (${fails.length} quotes needed a second try) in ${((Date.now() - ts) / 1000).toFixed(0)} s`)
  }

  // 6. write, from verified findings only
  const useful = read.filter(r => r.relevant)
  const noFind = read.filter(r => !r.relevant)
  const notRead = order.slice(readMax).map(x => x.c)
  const findingsText = useful.map(r => `Paper ${r.id}: ${r.cite}, "${r.title}"${r.partial ? ' (read in part)' : ''}; link [${r.cite}](paper:${r.id})\n` +
    (r.answer ? `- Reader's one-line answer for this paper: ${r.answer}\n` : '') +
    r.findings.slice(0, 5).map(f => `- [${f.source === 'own' ? 'own study' : 'cited/background'}] ${f.finding}\n  quote with its link: "${f.quote.replace(/\s+/g, ' ')}" [${r.cite}, p. ${f.page}](paper:${r.id}#${f.page})`).join('\n') +
    (r.not_stated ? `\n- Not stated in this paper: ${r.not_stated}` : '')).join('\n\n')
  const countText = counts.map(c => `- "${c.query}" (${c.label}): ${c.error ? 'search failed' : `${c.papers} papers with full text match`}`).join('\n')
  const notesText = [`Full texts in the corpus: ${stats.totals.full_text} of ${stats.totals.papers} studies.`,
    `What GAMI's coded fields do not record for this question (the planner's note): ${plan.not_coded || 'nothing noted'}`,
    `Papers pooled from the searches: ${cands.length}; judged worth reading: ${order.length}; read: ${read.length}; with findings: ${useful.length}.`,
    noFind.length ? `Read, nothing that bears on the question: ${noFind.map(r => `${r.cite} (paper:${r.id})`).join('; ')}.` : '',
    notRead.length ? `Judged worth reading but not read (limit of ${readMax}): ${notRead.map(c => `${short(c.authors)} ${c.year || 'n.d.'} (paper:${c.id})`).join('; ')}.` : ''].filter(Boolean).join('\n')
  const writeUser = `${project ? `The research project: ${project.trim().slice(0, 1500)}\n\n` : ''}The question: ${question}\n\nCounts from full-text search:\n${countText}\n\nNotes:\n${notesText}\n\nFindings, by paper:\n\n${findingsText || '(none)'}`
  let answer = null, check = null
  const msgs = [{ role: 'system', content: WRITE_SYS }, { role: 'user', content: writeUser }]
  for (let k = 1; k <= 2; k++) {
    const r = await chat(msgs, { effort })
    meta.calls.push({ step: 'write', seconds: +r.seconds.toFixed(1), prompt: r.usage?.prompt_tokens, wrote: r.usage?.completion_tokens })
    meta.modelSeconds += r.seconds; meta.completion += r.usage?.completion_tokens || 0
    answer = String(r.message.content || '').trim()
    ;(meta.drafts ||= []).push(answer)
    check = await checkAnswer(answer)
    const bad = check.rows.filter(x => x.result !== 'found on page')
    const hasEnd = /^(#+\s*|\*\*)What the corpus does not answer/mi.test(answer)
    log(`write ${k}: ${r.seconds.toFixed(0)} s, ${check.total} quotes, ${bad.length} not on their cited page, closing part ${hasEnd ? 'there' : 'missing'}`)
    if (!bad.length && hasEnd && r.finish !== 'length') break
    if (k === 2) break
    msgs.push({ role: 'assistant', content: answer })
    msgs.push({ role: 'user', content: `Not accepted. ${bad.length ? `These quotes are not, word for word, on the page their link gives:\n${bad.map(b => `- "${b.quote}" (${b.result}${b.id ? `, linked to paper:${b.id}#${b.page ?? ''}` : ', no link on its line'})`).join('\n')}\nUse only the quotes given with the findings, copied exactly, each with its own link on the same line.` : ''}${hasEnd ? '' : ' End with the section "## What the corpus does not answer".'} Write the whole answer again.` })
  }
  // 7. never show an unverified quote: cut the lines that still carry one
  const bad = new Set(check.rows.filter(x => x.result !== 'found on page').map(x => x.quote))
  if (bad.size) {
    const lines = answer.split('\n')
    const kept = lines.filter(l => ![...bad].some(q => l.includes(q)))
    meta.linesCut = lines.length - kept.length
    answer = kept.join('\n')
    check = await checkAnswer(answer)
  }
  // the coverage line is written by code, so its numbers are exact
  const coverage = `- Coverage: searches of the full text found ${counts.filter(c => !c.error).map(c => `${c.label}: ${c.papers} papers`).join('; ')}. Of ${cands.length} candidates pooled from ${counts.length} searches, ${order.length} looked worth reading and ${read.length} were read in full or in their matching pages; ${useful.length} had something that bears on the question.${notRead.length ? ` Not read: ${notRead.length} more that looked worth reading.` : ''}`
  const endAt = answer.search(/^(#+\s*|\*\*)What the corpus does not answer.*$/mi)
  if (endAt >= 0) { const nl = answer.indexOf('\n', endAt); answer = nl < 0 ? `${answer}\n${coverage}` : `${answer.slice(0, nl + 1)}${coverage}\n${answer.slice(nl + 1)}` }
  else answer += `\n\n## What the corpus does not answer\n${coverage}`
  meta.seconds = Math.round((Date.now() - t0) / 1000)
  meta.read = read.map(r => ({ id: r.id, cite: r.cite, findings: r.findings.length, relevant: r.relevant, partial: r.partial }))
  meta.counts = counts
  return { kind: 'reading', answer, check, meta, read }
}
