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
//   "find the papers in <doc>" -> propose_finding_papers over that sheet (Title, Authors, Year, DOI)
//   "start the paper search <id>" -> start_finding_papers for that proposal
//   "try again the rows of paper search <n>" -> propose_finding_papers with retry_from_job
//   "ask for an Elsevier key" -> ask_for_key
//   "read all"           -> calls start_reading over every document
//   "make a table"       -> make_table (PDFs and their pages)     "make a chart" -> make_chart (documents by kind, bars)
//   "make a bad chart"   -> make_chart naming a column the query does not have (an error back)
//   "make a page with <t> and <c>" -> make_document (a page placing table t and chart c, a quote, and raw HTML)
//   "rename output <n>"  -> revise_output with a new title
//   "log the decision" -> log_decision    "log the earlier decision" -> log_decision quoting an earlier message
//   "write the coding plan" -> save_plan with sections as bold numbered lines and a coding sheet's fields as bullets
//   "mark progress" -> set_plan_progress: section 1 here, its first line done, the other sections todo
//   "mark a wrong step" -> set_plan_progress naming a line the plan does not have (an error back)
//   "log a decision nobody made" -> log_decision quoting words no one wrote (an error back)
//   "write slowly"       -> a long text answer, sent over about 4 seconds
//   a reading request (system "You read one source") -> submit, with one true quote and one that is on no page
//   Reporter's assistant, its designer, art director and concept designers -> the rules in check/fake-reporter.mjs
//   News Check's checks, matcher, briefs and trends (apps/newscheck, through the door) -> the rules in check/fake-newscheck.mjs
//   a job report from the app ("Researcher (the app ...") -> a one-line answer
//   otherwise            -> a short question back
// After a tool result it answers in text; after a search it quotes the first hit's page with a link.
import http from 'node:http'
import { isReporter, isDesigner, isDirector, isConcept, fakeReporter, fakeDesigner, fakeDirector, fakeConcept } from './fake-reporter.mjs'
import { isFcModel, fakeFcModel } from './fake-newscheck.mjs'

// a plan in the shape real ones take: numbered sections as bold lines, things to do under them, and a coding sheet
// whose bullets describe fields (not steps). Made up.
export const CODING_PLAN = `**1. Collect**
- Wage books: uploaded (212 rows). Two rows are the same book; one is kept.
- Ada uploads the scans. Each scan is matched to its row.

**2. Coding sheet (draft, to be refined after the pilot)**
One row per entry. Each field gets a value plus the exact quote.
- **Payer**: who pays
- **Amount**: what is paid
- **Season**: when it is paid

**3. Pilot**
- Code twenty entries by hand and compare.

**4. Full run**
- Code every entry.

**5. Outputs**
- A table of pay by season.`

const IDENTITY = "You are Claude Code, Anthropic's official CLI for Claude."

export async function startFakeClaude() {
  const calls = [], fake = { calls, refuse: '', window: 0 }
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
    // fake.refuse: every request is refused with these words; fake.window: a longer conversation is refused as the real one does
    const no = fake.refuse || (fake.window && JSON.stringify(body.messages).length > fake.window ? 'prompt is too long: 1000001 tokens > 1000000 maximum' : '')
    if (no) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: no } }))
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    let slow = false
    const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    const msgs = body.messages
    const last = msgs[msgs.length - 1]
    const blocks = Array.isArray(last.content) ? last.content : [{ type: 'text', text: last.content }]
    const result = blocks.find(b => b.type === 'tool_result')
    const out = []
    const system2 = body.system?.[1]?.text || ''
    if (/^You (read the reference list|find the citing sentences|check whether a cited paper|write a referee report|clean up a reviewer's notes|add to a reviewer's notes)/.test(system2)) {
      const first = msgs[0].content.filter(b => b.type === 'text').map(b => b.text).join('\n')
      out.push({ type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 12)}`, ...fakeReview(system2, first, msgs.length > 1) })
    } else if (system2.startsWith('You code one')) {
      const userText = msgs[0].content.filter(b => b.type === 'text').map(b => b.text).join('\n')
      out.push({ type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 12)}`, ...fakeCoding(body.tools.find(t => t.name === 'answer'), userText, msgs.length > 1) })
    } else if (isFcModel(system2)) out.push(...fakeFcModel(system2, msgs))
    else if (isReporter(system2)) out.push(...fakeReporter(msgs, result))
    else if (isDesigner(system2)) out.push(...fakeDesigner(blocks.filter(b => b.type === 'text').map(b => b.text).join('\n')))
    else if (isDirector(system2)) out.push(...fakeDirector(blocks.filter(b => b.type === 'text').map(b => b.text).join('\n')))
    else if (isConcept(system2)) out.push(...fakeConcept(msgs.filter(m => m.role === 'user').flatMap(m => Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]).filter(b => b.type === 'text').map(b => b.text).join('\n')))   // a second try carries the first ask
    else if (system2.startsWith('You read a note for the developers')) {
      // a note for the developers (lib/notes.mjs): a note that says "unclear" gets two questions, any other none; "fail
      // the questions" is an answer without the tool; COPY-SEEN when the copy of the conversation came with it
      const userText = blocks.filter(b => b.type === 'text').map(b => b.text).join('\n')
      const note = (userText.match(/The note:\n~~~~\n([\s\S]*?)\n~~~~/) || [])[1] || ''
      if (/fail the questions/.test(note)) out.push({ type: 'text', text: 'I have no tool for that.' })
      else out.push({ type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 12)}`, name: 'ask_about_note', input: { questions: /unclear/.test(note) ? ['Which line do you mean?', `Is it about this one case or always?${/## The conversation/.test(userText) ? ' COPY-SEEN' : ''}`] : [] } })
    }
    else if (system2.startsWith('You read one source') || system2.startsWith('You fix quotes')) {
      const userText = blocks.filter(b => b.type === 'text').map(b => b.text).join('\n')
      out.push({ type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 12)}`, ...fakeReading(system2, userText) })
    } else if (result) {
      const prev = msgs[msgs.length - 2].content.find(b => b.type === 'tool_use')
      let text = 'Done. What would you like to do next?'
      const saidLast = msgs.filter(m => m.role === 'user').flatMap(m => Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]).reverse().find(b => b.type === 'text' && /^[^:\n]{1,100}: /.test(b.text))?.text || ''
      if (/^[^:\n]{1,100}: do \w+ /.test(saidLast) && !/^Researcher \(the app/.test(saidLast)) text = result.is_error ? `That did not work: ${result.content}` : `Done (${prev?.name}): ${String(result.content).slice(0, 400)}`
      else if (prev?.name === 'search_library') {
        const r = JSON.parse(result.content)
        const h = r.hits?.[0]
        text = h ? `The library has it: "${h.snippet.split(' ').slice(2, 8).join(' ')}" [p. ${h.page}](doc:${h.doc_id}#${h.page}). And "words that are on no page at all" [p. 1](doc:${h.doc_id}#1).`
          : 'The library has nothing on that.'
      } else if (prev?.name === 'start_reading') {
        text = result.is_error ? `I could not start it: ${result.content}` : `The reading job has started. ${JSON.parse(result.content).status}.`
      } else if (prev?.name === 'propose_finding_papers') {
        text = result.is_error ? `I could not propose it: ${result.content}` : `I proposed it: ${JSON.parse(result.content).proposed.rows} rows.`
      } else if (prev?.name === 'ask_for_key') {
        text = result.is_error ? `I could not ask: ${result.content}` : 'I asked for the key.'
      } else if (prev?.name === 'start_finding_papers') {
        text = result.is_error ? `I could not start it: ${result.content}` : `The paper search has started: job ${JSON.parse(result.content).job}.`
      } else if (prev?.name === 'start_collection') {
        text = result.is_error ? `I could not start it: ${result.content}` : 'The collection has started. I will tell you when it ends.'
      } else if (/^(make_|revise_)/.test(prev?.name || '')) {
        const r = result.is_error ? null : JSON.parse(result.content)
        text = result.is_error ? `That did not work: ${result.content}` : r.started ? `Inkling 2 Mini is making it: job ${r.job}.` : 'That answers your question.'
      } else if (prev?.name === 'set_plan_progress') {
        text = result.is_error ? `I could not mark it: ${result.content}` : 'I marked where we are.'
      } else if (prev?.name === 'log_decision') {
        text = result.is_error ? `I could not log it: ${result.content}` : 'I logged that decision.'
      } else if (prev?.name === 'upload_report') {
        const r = JSON.parse(result.content)
        text = `Here is what came in. ${r[0]?.summary || ''}`
      }
      out.push({ type: 'text', text })
    } else {
      const said = msgs.filter(m => m.role === 'user').flatMap(m => Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]).reverse().find(b => b.type === 'text' && /^[^:\n]{1,100}: /.test(b.text))?.text || ''
      const tool = (name, input) => out.push({ type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 12)}`, name, input })
      const online = said.match(/find online (\S+)/i), collect = said.match(/collect (\d+)/i)
      const doIt = /^[^:\n]{1,100}: do (\w+) (\{[\s\S]*\})\s*$/.exec(said)
      if (doIt) tool(doIt[1], JSON.parse(doIt[2]))
      else if (/write slowly/i.test(said)) { slow = true; out.push({ type: 'text', text: Array.from({ length: 8 }, (_, k) => `Sentence ${k + 1} of a long answer, written slowly.`).join(' ') }) }
      else if (/^Researcher \(the app/.test(said)) out.push({ type: 'text', text: `The collection ended. ${said.slice(said.indexOf(':') + 2, said.indexOf(':') + 120)}` })
      else if (online) {
        out.push({ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'harbour wage records' } })
        out.push({ type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [{ type: 'web_search_result', title: 'Wage records', url: online[1], encrypted_content: 'enc', page_age: null }] })
        tool('propose_sources', { sources: [{ title: 'Harbour wage records online', kind: 'website', location: online[1], why: 'Wage tables by year.', estimate: 'a few files', count: 3, online: 'yes', links: [online[1]] }] })
      }
      else if (/try again the rows of paper search (\d+)/i.test(said)) tool('propose_finding_papers', { retry_from_job: Number(said.match(/paper search (\d+)/i)[1]), why: 'Now that we have a key.' })
      else if (/ask for an elsevier key/i.test(said)) tool('ask_for_key', { service: 'Elsevier', unlocks: 'The Elsevier papers the search could not get.', why: 'They have no free copy.' })
      else if (/ask for a wiley key/i.test(said)) tool('ask_for_key', { service: 'Wiley', unlocks: 'The Wiley papers the search could not get.', why: 'They have no free copy.' })
      else if (/find the papers in (\d+)/i.test(said)) tool('propose_finding_papers', { table: Number(said.match(/find the papers in (\d+)/i)[1]), title_column: 'Title', authors_column: 'Authors', year_column: 'Year', doi_column: 'DOI', why: 'To read each study in full.' })
      else if (/start the paper search (\d+)/i.test(said)) tool('start_finding_papers', { proposal: Number(said.match(/start the paper search (\d+)/i)[1]) })
      else if (/log the earlier decision/i.test(said)) tool('log_decision', { decision: 'Fields a record does not give are written as not stated, never inferred.', why: 'Guessing would hide gaps in the records.', quote: 'write not stated rather than infer' })
      else if (/log a decision nobody made/i.test(said)) tool('log_decision', { decision: 'Something else.', why: 'None.', quote: 'words that nobody wrote here' })
      else if (/log the decision/i.test(said)) tool('log_decision', { decision: 'A file that comes in twice is kept once; the second copy is left out.', why: 'The two copies are the same file.' })
      else if (/make a table/i.test(said)) tool('make_table', { title: 'PDFs and their pages', query: `SELECT title AS "Document", pages AS "Pages" FROM documents WHERE kind = 'pdf' ORDER BY title`, note: 'Every PDF in the library.' })
      else if (/make a bad chart/i.test(said)) tool('make_chart', { title: 'Broken', chart_kind: 'bar', query: 'SELECT kind, count(*) AS n FROM documents GROUP BY kind', x: 'nothing', y: ['n'], x_label: 'Kind', y_label: 'Documents', note: 'x' })
      else if (/make a chart/i.test(said) && body.tools?.find(t => t.name === 'make_chart')?.input_schema.properties.brief) tool('make_chart', { title: 'Documents by kind', brief: 'A bar chart of how many documents of each kind the library holds.' })
      else if (/make a chart/i.test(said)) tool('make_chart', { title: 'Documents by kind', chart_kind: 'bar', query: `SELECT kind AS "Kind", count(*) AS "Documents" FROM documents GROUP BY kind ORDER BY kind`, x: 'Kind', y: ['Documents'], x_label: 'Kind', y_label: 'Documents', note: 'How many documents of each kind the library holds.' })
      else if (/make a page with (\d+) and (\d+)/i.test(said)) { const [, t, c] = said.match(/make a page with (\d+) and (\d+)/i); tool('make_document', { kind: 'page', title: 'What the library holds', markdown: `## The documents\n\nThe PDFs, with their pages:\n\n{{table ${t}}}\n\n## By kind\n\n{{chart ${c}}}\n\n## A source\n\nThe wage book says "the dockers earned twice as much" [p. 1](doc:1#1), and "a sentence on no page at all" [p. 1](doc:1#1).\n\n<script>alert(1)</script><b>not bold</b>` }) }
      else if (/rename output (\d+)/i.test(said)) tool('revise_output', { id: Number(said.match(/rename output (\d+)/i)[1]), title: 'Documents of each kind' })
      else if (/read all/i.test(said)) tool('start_reading', { title: 'Dockers and pay', brief: 'Find what each source says about how dockers were paid, by season, and quote it.', documents: { all: true } })
      else if (/write the coding plan/i.test(said)) tool('save_plan', { plan: CODING_PLAN })
      else if (/mark progress/i.test(said)) tool('set_plan_progress', { steps: [{ starts: '1. Collect', state: 'here' }, { starts: 'Wage books', state: 'done' }, { starts: 'Ada uploads the scans', state: 'todo' },
        { starts: '2. Coding sheet', state: 'todo' }, { starts: '3. Pilot', state: 'todo' }, { starts: '4. Full run', state: 'todo' }, { starts: '5. Outputs', state: 'todo' }] })
      else if (/mark a wrong step/i.test(said)) tool('set_plan_progress', { steps: [{ starts: '7. Nothing like this', state: 'here' }] })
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
    for (const [k, b] of out.entries()) {
      const i = k + 1
      if (b.type === 'text') {
        ev('content_block_start', { index: i, content_block: { type: 'text', text: '' } })
        for (const part of b.text.match(/.{1,20}/gs)) { ev('content_block_delta', { index: i, delta: { type: 'text_delta', text: part } }); if (slow) await new Promise(r => setTimeout(r, 100)) }
      } else if (b.type === 'web_search_tool_result') {
        ev('content_block_start', { index: i, content_block: b })
      } else {
        ev('content_block_start', { index: i, content_block: { type: b.type, id: b.id, name: b.name, input: {} } })
        const j = JSON.stringify(b.input)
        for (let x = 0; x < j.length; x += 30) ev('content_block_delta', { index: i, delta: { type: 'input_json_delta', partial_json: j.slice(x, x + 30) } })
      }
      ev('content_block_stop', { index: i })
    }
    ev('message_delta', { delta: { stop_reason: out.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 200 } })
    ev('message_stop', {})
    res.end()
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return Object.assign(fake, { url: `http://127.0.0.1:${server.address().port}/v1/messages`, close: () => server.close() })
}

// what the stand-ins answer to a reading request: one quote copied from the first page, one that is on no page
export function fakeReading(system, text) {
  // an output job: a chart or table over the documents table, or a short page
  if (/^You make a (chart|table)/.test(system)) return { name: 'submit', input: { chart_kind: 'bar', query: `SELECT kind AS "Kind", count(*) AS "Documents" FROM documents GROUP BY kind ORDER BY kind`,
    x: 'Kind', y: ['Documents'], x_label: 'Kind', y_label: 'Documents', note: 'Made by the fake Inkling.' } }
  if (/^You make a (document|page)/.test(system)) return { name: 'submit', input: { markdown: '## Made by the fake Inkling\n\nA short page.' } }
  if (system.startsWith('You fix quotes')) return { name: 'fix_quotes', input: { quotes: [{ quote: '', page: 1 }] } }
  const first = (text.split('[page 1]')[1] || '').split('[page ')[0].replace(/\s+/g, ' ').trim()
  const words = first.split(' ').slice(0, 9).join(' ')
  return { name: 'submit', input: { relevant: words ? 'yes' : 'no', summary: `It says: ${words}.`, note: '',
    findings: words ? [{ point: 'What the first page says.', quote: words, page: 1 }, { point: 'A point made up.', quote: 'words that are on no page at all here', page: 1 }] : [] } }
}

// what the stand-in answers to a coding call (lib/coding/): each field's value is read from a "<field>=<value>" in the
// row's text, null when there is none; the quote is the line it stands on, except for a field whose line also says
// "misquote", whose quote is words the document does not have. The first answer of a row that says "badly shaped" leaves
// out a field, so the app must send it back once.
export function fakeCoding(tool, text, retry) {
  const fields = Object.keys(tool.input_schema.properties).filter(k => k !== 'note')
  const lines = text.split('\n')
  const input = { note: '' }
  for (const f of fields) {
    const line = lines.find(l => new RegExp(`\\b${f}=`).test(l))
    const raw = line ? line.match(new RegExp(`\\b${f}=([\\w.-]+)`))[1] : null
    const number = [].concat(tool.input_schema.properties[f].properties.value.type).includes('number')
    const value = raw === null ? null : number ? Number(raw) : raw
    const page = Number((text.slice(0, text.indexOf(line ?? '\u0000')).match(/\[page (\d+)\]/g) || ['[page 1]']).at(-1).match(/\d+/)[0])
    input[f] = { value, ...(tool.input_schema.properties[f].properties.quote ? { quote: value === null ? '' : /misquote/.test(line) ? 'words this document never had in it' : line.trim(), page } : {}) }
  }
  if (!retry && /badly shaped/.test(text)) delete input[fields[0]]
  return { name: 'answer', input }
}

// what the stand-in answers to the Reviewer (lib/reviewer/citations.mjs) for the made-up paper of the checks. The first
// answer of each request is wrong in a way the app must catch and send back; the second (retry) is right.
export function fakeReview(system, text, retry) {
  // writing a review (lib/reviewer/report.mjs). Without notes: a review with a heading, one quotation the made-up paper
  // has, one it does not, and a page it does not have, the same again after being sent back; SAMPLEFORM when the form
  // given is a sample review. Merging: the notes and the points to add, as given, under one heading.
  if (system.startsWith('You write a referee report')) {
    const merged = text.match(/^The reviewer's own notes:\n\n([\s\S]*?)\n\nPoints to add:\n\n([\s\S]*?)\n\nThe paper:/)
    if (merged) return { name: 'submit_review', input: { review: `I read the paper with my notes beside it.\n\n# What the notes say\n\n${merged[1].replace(/\n\nWhat the reviewer answered[\s\S]*$/, '')}\n\n${merged[2]}` } }
    return { name: 'submit_review', input: { review: `${system.includes('SAMPLEFORM') ? 'SAMPLEFORM ' : ''}I read this made-up paper with interest.\n\n# A made-up heading\n\nYou write “The tide sets the hours of work” and I agree. But “words that are on no page at all” puzzles me, as does Page 99.${/Findings of a citation check/.test(text) ? ' CITATIONSUSED' : ''}\n\n# Smaller things\n\nPage 1: the title is long.` } }
  }
  // cleaning up notes: "soot" is mended to SUTVA with one question about it; "fail the notes" is an answer the app cannot use
  if (system.startsWith("You clean up a reviewer's notes")) {
    const notes = (text.match(/^The reviewer's notes:\n\n([\s\S]*?)\n\nThe paper:/) || [])[1] || ''
    if (/fail the notes/.test(notes)) return { name: 'submit_notes', input: { notes: '', questions: [] } }
    return { name: 'submit_notes', input: { notes: notes.replace(/\bum\b\s*/g, '').replace(/soot/g, 'SUTVA'), questions: /soot/.test(notes) ? [{ question: 'Do you mean SUTVA?', about: 'the soot assumption' }] : [] } }
  }
  if (system.startsWith("You add to a reviewer's notes")) return { name: 'submit_added', input: { added: 'REVIEWER-POINT-A: on page 2 the tide is not explained.\n\nREVIEWER-POINT-B: the wages on page 1 have no source.' } }
  if (system.startsWith('You read the reference list')) {
    const hope = { label: '1', text: '[1] A. Hope (1901). Ships of the harbour. Harbour Notes 3, 10-20.', title: 'Ships of the harbour', authors: ['A. Hope'], year: '1901', venue: 'Harbour Notes', doi: '' }
    return { name: 'submit', input: { references: retry ? [hope] : [hope, { ...hope, text: '[1] Hope again.', title: 'Hope again' }] } }
  }
  if (system.startsWith('You find the citing sentences')) {
    const cites = []
    if (/\[page 1\]/.test(text)) cites.push({ page: 1, sentence: 'Ships sail at dawn [1].', refs: [{ label: '1', marker: '[1]' }] },
      { page: 1, sentence: 'Wages rose (Hope, 1901).', refs: [{ label: '1', marker: retry ? '(Hope, 1901)' : '(Smith, 2001)' }] })
    // a sentence the paper does not have, with a marker that is not its reference's: still sent after the retry
    if (/\[page 1\]/.test(text)) cites.push({ page: 1, sentence: 'A sentence that is in no paper (Smith, 2001).', refs: [{ label: '1', marker: '(Smith, 2001)' }] })
    // and one the paper does not have, with a marker that does point to its reference
    if (/\[page 1\]/.test(text)) cites.push({ page: 1, sentence: 'Hope showed that wages doubled [1].', refs: [{ label: '1', marker: '[1]' }] })
    return { name: 'submit', input: { cites } }
  }
  // checking: every sentence given is "supported" by the cited paper's opening words; the first answer quotes
  // something the paper does not say for the second sentence
  // (the retry too: the quote then stays unfound)
  const ids = [...text.matchAll(/^\[sentence (\d+)\]/gm)].map(m => Number(m[1]))
  const lines = (text.split('[page 1]')[1] || '').split('[page ')[0].split('\n').map(l => l.trim()).filter(Boolean)
  const quote = lines.find(l => /dawn/.test(l)) || lines.slice(0, 2).join(' ')
  return { name: 'submit', input: { checks: ids.map((id, i) => ({ cite_id: id, verdict: 'supported', page: 1, note: '',
    quote: i === 1 ? 'The harbour was closed all winter long that year.' : quote })) } }
}

// A stand-in for Inkling 2 Mini (OpenAI-style chat completions): answers every request with a call to the tool it
// was given, from fakeReading. The first reply of each reading is badly shaped (the arguments as JSON in the text,
// no tool call), as the real model sometimes sends, so the app must accept it.
export async function startFakeInkling() {
  const calls = []
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    calls.push(body)
    if (req.headers.authorization !== 'Bearer fake-inkling-key') { res.writeHead(401); return res.end('{}') }
    const system = body.messages[0].content, text = body.messages[1].content
    const r = fakeReading(system, text)
    const message = calls.length % 2 ? { role: 'assistant', content: `Here it is: ${JSON.stringify(r.input)}` }
      : { role: 'assistant', content: '', tool_calls: [{ id: `call_${calls.length}`, type: 'function', function: { name: r.name, arguments: JSON.stringify(r.input) } }] }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 900, completion_tokens: 120 } }))
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${server.address().port}/v1/chat/completions`, calls, close: () => server.close() }
}

// A one-page PDF with the given lines of text, written by hand (no package), for upload checks.
export function tinyPdf(lines, pages = 1) {
  // lines: the text of every page, or (a list of lists) the text of each page in turn
  const esc = s => s.replace(/[\\()]/g, '\\$&')
  const perPage = Array.isArray(lines[0]) ? lines : Array.from({ length: pages }, () => lines)
  const n = perPage.length
  const streams = perPage.map(ls => `BT /F1 12 Tf 72 720 Td 16 TL ${ls.map(l => `(${esc(l)}) Tj T*`).join(' ')} ET`)
  // 1 catalog, 2 pages, 3 font, then each page's contents (4, 6, ...) and the page itself (5, 7, ...)
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${Array.from({ length: n }, (_, i) => `${5 + 2 * i} 0 R`).join(' ')}] /Count ${n} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...streams.flatMap((st, i) => [`<< /Length ${Buffer.byteLength(st)} >>\nstream\n${st}\nendstream`,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${4 + 2 * i} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`]),
  ]
  let out = '%PDF-1.4\n'
  const offsets = []
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = Buffer.byteLength(out)
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out)
}
