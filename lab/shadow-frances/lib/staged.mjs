// The staged loop for questions that need reading: code holds the state and the model does one narrow step at a
// time, each in a fresh small context.
//
//   1. plan    what to look for in each paper; 6 to 15 specific full-text searches and words to match in GAMI's
//              coded fields. Code counts every search; a plan with generic searches is sent back once.
//   2. pool    code runs every search and the coded-field match, and scores each paper by what matched where
//              (title or summary, full text, coded fields). The top of that list is the candidate set: wide,
//              and the same on every run for the same plan.
//   3. screen  one short call per candidate: title, GAMI summary and the two best-matching passages: yes, maybe, no
//   4. read    every yes, then every maybe, up to 40, one paper per call: findings with exact quote and page,
//              each marked as what the actors in the paper decide or use, or what the researchers measured
//   5. verify  code checks every quote against its page (page fixed, near miss snapped to the paper's words);
//              a finding without a checked quote is dropped
//   6. write   the answer from verified decision findings only, ending with what the corpus does not answer
//   7. check   code checks the answer's quotes; a failing answer (or one with no quotes) is sent back once,
//              then failing lines are cut. Papers that could not be read are named, loudly, in the log and in
//              the closing part.
//
// Questions answered from the coded fields (counts, lists, named papers) go to the free tool loop instead
// (agent.mjs), which already does them well.
import { chat } from './model.mjs'
import { runDb } from './corpus.mjs'
import { checkQuote, findPage, locate, checkAnswer } from './quotes.mjs'

const call1 = (name, description, properties, required) =>
  [{ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } }]
const short = a => { const s = String(a || '').split(';')[0].split(',')[0].trim(); return s || 'Unknown' }
const cite = m => `${short(m.authors)} ${m.year || 'n.d.'}`

// JSON from a reply's text, also when Inkmini left a quote mark unescaped inside a string (a quoted phrase from
// the paper) or wrote words after the object.
export function looseJson(t) {
  const i = t.indexOf('{')
  if (i < 0) return null
  const ends = []
  for (let j = t.lastIndexOf('}'); j > i && ends.length < 5; j = t.lastIndexOf('}', j - 1)) ends.push(j)
  for (const j of ends) {
    const s = t.slice(i, j + 1)
    try { return JSON.parse(s) } catch {}
    try { return JSON.parse(escapeInnerQuotes(s)) } catch {}
  }
  return null
}
function escapeInnerQuotes(s) {
  let out = '', inStr = false
  for (let k = 0; k < s.length; k++) {
    const c = s[k]
    if (inStr && c === '\\') { out += c + (s[k + 1] ?? ''); k++; continue }
    if (c === '"') {
      if (!inStr) { inStr = true; out += c; continue }
      const rest = s.slice(k + 1).match(/^\s*(.)/)
      if (!rest || ',}]:'.includes(rest[1])) { inStr = false; out += c } else out += '\\"'
      continue
    }
    if (inStr && c === '\n') { out += '\\n'; continue }
    out += c
  }
  return out
}

// The structured result in a model reply, wherever Inkmini put it: a tool call's arguments, or JSON in the text
// (fenced or not), possibly wrapped in the schema's own shell ({"type":"object","properties":{...}}) or in a
// call shell ({"name":"report","args":{...}}). Returns null when there is none.
export function parseReply(message) {
  let a = null
  const c = (message?.tool_calls || [])[0]
  if (c) try { a = typeof c.function.arguments === 'string' ? JSON.parse(c.function.arguments) : c.function.arguments } catch {}
  if (!a && message?.content) a = looseJson(String(message.content))
  for (let k = 0; k < 3 && a && typeof a === 'object'; k++) {
    if (a.type === 'object' && a.properties && typeof a.properties === 'object' && !Array.isArray(a.properties)) {
      // the schema echoed with the values filled in: {"kind": {"type": "string", "value": "reading"}, ...}
      const v = Object.entries(a.properties).map(([k, x]) => {
        if (!x || typeof x !== 'object' || Array.isArray(x) || !('type' in x)) return [k, x]
        const w = ['value', 'const', 'default', 'example'].find(f => f in x)
        return w ? [k, x[w]] : [k, undefined]
      })
      a = Object.fromEntries(v.filter(([, x]) => x !== undefined)); continue
    }
    const w = ['args', 'arguments', 'parameters', 'input'].find(x => a.name && a[x] && typeof a[x] === 'object')
    if (w) { a = a[w]; continue }
    break
  }
  return a && typeof a === 'object' ? a : null
}

// The shape of a result with placeholders, for asking for it as text: a schema shown as JSON gets copied back.
function skeleton(x) {
  if (!x || typeof x !== 'object') return '...'
  if (x.enum) return x.enum.join(' or ')
  const t = Array.isArray(x.type) ? x.type[0] : x.type
  if (t === 'object') return Object.fromEntries(Object.entries(x.properties || {}).map(([k, v]) => [k, skeleton(v)]))
  if (t === 'array') return [skeleton(x.items)]
  return { string: 'text', integer: 0, number: 0, boolean: true }[t] ?? '...'
}

// One structured step: a system and a user message, one tool the model should call. Inkmini sometimes ends its
// turn without the call (it writes "Call report once." as text); MTPLX ignores tool_choice. So a missed call is
// retried fresh without tools, asking for the same object as JSON text; a result that fails validation goes back
// with the reason.
async function step(meta, label, system, user, tool, { effort = 'medium', validate = () => null, log, tries = 3, fromText }) {
  const schema = JSON.stringify(skeleton(tool[0].function.parameters))
  let messages = [{ role: 'system', content: system }, { role: 'user', content: user }]
  let useTools = true
  for (let k = 1; k <= tries; k++) {
    const r = await chat(messages, useTools ? { tools: tool, effort } : { effort })
    meta.calls.push({ step: label, seconds: +r.seconds.toFixed(1), prompt: r.usage?.prompt_tokens, wrote: r.usage?.completion_tokens, tools: useTools })
    meta.modelSeconds += r.seconds
    meta.completion += r.usage?.completion_tokens || 0
    const a = parseReply(r.message) || (fromText ? fromText(String(r.message.content || '').trim()) : null)
    const err = a ? validate(a) : 'no result'
    if (!err) return a
    meta.refusals = (meta.refusals || 0) + 1
    log(`  ${label}: refused (${err.slice(0, 100)}); finish ${r.finish}, wrote ${r.usage?.completion_tokens}, text: ${JSON.stringify(String(r.message.content || '').slice(0, 80))}`)
    if (!a) {
      useTools = false
      messages = [{ role: 'system', content: system.replace(/Call \w+ once[^.\n]*\./g, '') + `\n\nReply with only the result as one JSON object, no other text. Fill in this shape with your own values: ${schema}` }, { role: 'user', content: user }]
    } else {
      messages.push({ role: 'assistant', content: r.message.content || '', ...(r.message.tool_calls?.length ? { tool_calls: r.message.tool_calls } : {}) })
      if (r.message.tool_calls?.length) for (const tc of r.message.tool_calls) messages.push({ role: 'tool', tool_call_id: tc.id || '', content: `Not accepted: ${err}` })
      else messages.push({ role: 'user', content: `Not accepted: ${err}` })
    }
  }
  throw new Error(`${label}: no usable result in ${tries} tries`)
}

// ---- 1. plan
const PLAN_SYS = `You plan how to answer a researcher's question from a corpus of studies of climate change adaptation (GAMI). You do not answer it. Decide:
- kind: "data" when the answer comes from the database's coded fields or from listing specific papers (counts, cross-tabs, "the first ten papers", a paper by name); "reading" when it depends on what the papers say about a topic, so papers must be found and read.
- look_for: for "reading", what a reader should pull out of each paper, in one to three sentences: the facts that answer the question, including things a paper might state in passing (a contract length, who voted, a data resolution).
- terms: for "reading", 8 to 15 full-text searches, each a word or short phrase as a paper would write it (a trailing * for word forms is allowed: relocat*); no operators, code searches each one as a phrase. Each must be specific to the question: the names of the thing in the papers' own words, its synonyms, its specific kinds, instruments and programme names, and the specific variables, units or indices the question names. No generic words on their own (climate, adaptation, risk, data, metric, precipitation, temperature, decision); put a generic word in a phrase with a specific one ("rainfall onset", "100-year flood").
- coded: for "reading", 0 to 5 single words to look for in GAMI's coded text fields (response type, implementation tools, summary), e.g. "insurance", "relocation".
- not_coded: what the question asks that GAMI's coded fields do not record (one or two sentences), or "" if they record it.
Call plan once.`

// ---- 3. screen
const SCREEN_SYS = `You screen one paper for a researcher's question, from its title, the GAMI coders' summary and its best-matching passages. Answer "yes" if the paper itself reports evidence that answers the question (its own case, data, programme or analysis of it), "maybe" if it might, and "no" if the match is a passing word, the topic only appears in a list of options or in the literature review, or the paper is about something else. Call screen once.`

// ---- 4. read
const READ_SYS = `You read one research paper for a researcher's question and report what this paper says that bears on it. Rules:
- Each finding is one fact the paper states, in your words, one or two sentences, with the passage that shows it.
- "quote" is copied exactly, character for character, from the paper text: one to three consecutive sentences, no ellipses, no added words. "page" is the number of the [page N] marker the quote sits under. A finding without a quote is not a finding.
- "source": "own" when the paper reports it from its own study, data or case; "cited" when it reports other studies or gives background.
- "kind": "decision" when the fact is about the decision itself: who decides, what they decide, the terms, timing, variable or metric the decision-makers in the paper use or are bound by. "researcher" when it is something the authors themselves measured, modelled or recorded for their study (their instruments, sensors, survey design, statistics, model outputs), which the people deciding did not use.
- Report what the paper does not state too, when the question asks for it and you looked for it: put it in "not_stated". Only say something is not stated after reading the whole text you were given.
- Up to 6 findings, the most useful first. If the paper has nothing that bears on the question, set relevant false and give no findings.
- Never use the GAMI coders' summary as a finding: only the paper's own text.
- "answer": one sentence that answers the question for this paper alone, as specifically as the text allows (who, what, where, the number or term it states), and says which part the paper does not state.
Call report once.`

// ---- 6. write
const WRITE_SYS = `You write the answer to a researcher's question from what readers found in the papers. Every finding comes with a checked quote and its link. Rules:
- Use only the findings, counts and notes given. No facts, papers or numbers of your own.
- Shape, in this order:
  1. The answer in two to four sentences: what the papers show, with the count of matching papers from the main search (say what it counts). If the corpus cannot answer the question as asked, say so first.
  2. A table with one row per paper whose findings answer the question (at most 30 rows, each row on one line, no line breaks inside a cell): the paper as its link, who decides or acts and what, and the specific answer to the question for that paper (the place, actor, number or term it states, or "not stated"). Every row carries one short quote, the one that answers the question best, copied exactly from the quotes given, followed by its link.
     Papers read whose findings do not answer the question (the topic only named as an option, or a different subject) are left out of the table and named in one line after it.
  3. Two to four bullets on the pattern across papers, each saying how many papers it rests on. Keep papers' own studies apart from what they cite as background.
  4. A section headed exactly "## What the corpus does not answer", with short bullets: what GAMI's coded fields do not record here; what the papers read did not state; and, when answering properly needs every matching paper read, a proposed coding run (the fields to record, one short line each).
- Quotes: in double quotes, copied exactly from the quotes given, with the link given for that quote right after it on the same line: [Author Year, p. N](paper:ID#N). Never quote anything else.
- Plain words for a researcher, no preamble, no recap of how you worked. About 600 to 1,000 words.`

const GENERIC_SHARE = 0.25  // a search matching more than a quarter of the full texts is too generic to choose papers by

// Every term becomes a plain phrase: words in order, a trailing * kept for word forms. Inkmini's own FTS5
// syntax was often invalid (NEAR with |, hyphens read as column filters), and loose words without quotes are an
// AND that matches almost every long paper. "a OR b" and "a | b" become separate terms.
export function asPhrases(t) {
  return String(t).split(/\s+OR\s+|\|/).map(part => {
    const star = /\*["')\s]*$/.test(part)
    const words = part.replace(/\b(AND|NOT|NEAR)\b/g, ' ').split(/[\s\-\u2010-\u2013\/,;:()"]+/).map(w => w.replace(/[^\p{L}\p{N}']/gu, '')).filter(Boolean)
    if (!words.length) return ''
    return words.length > 1 || star ? `"${words.join(' ')}"${star ? '*' : ''}` : words[0]
  }).filter(Boolean)
}

const WIDEN_SYS = `You help search a corpus of climate change adaptation studies for a researcher's question. You get the question and the searches already planned. Give 6 to 10 more searches the list misses: other words, spellings and phrasings papers use for the same things, specific kinds and instruments, programme and policy names, and the specific variables or terms a paper would state. Each is a word or short phrase as a paper would write it (a trailing * for word forms is allowed); no operators. Nothing generic on its own (climate, adaptation, risk, data, policy). Call widen once.`

export async function planAndPool(question, { project = '', log = () => {}, effort = 'medium', meta, poolMax = 120 }) {
  const stats = await runDb('stats', {}, { timeout: 60000 })
  const fields = [...new Set(stats.tags.map(t => t.field))]
  const corpusLine = `${stats.totals.papers} coded studies, ${stats.totals.full_text} with full text. GAMI's coded fields: summary, region, country, sector, actors who carry out the response, response type, implementation tools, hazards, exposure, implementation stage, finance, costs, limits, equity, depth/scope/speed of change, maladaptation, co-benefits, indicators of reduced risk. Multi-value fields with fixed values: ${fields.join(', ')}.`
  const tool = call1('plan', 'Your plan.', {
    kind: { type: 'string', enum: ['data', 'reading'] }, look_for: { type: 'string' },
    terms: { type: 'array', items: { type: 'string' } }, coded: { type: 'array', items: { type: 'string' } },
    not_coded: { type: 'string' } }, ['kind', 'look_for', 'terms', 'not_coded'])
  let user = `${project ? `The research project: ${project.trim().slice(0, 1500)}\n\n` : ''}The corpus: ${corpusLine}\n\nThe question: ${question}`
  let plan, pool
  for (let round = 1; round <= 2; round++) {
    plan = await step(meta, 'plan', PLAN_SYS, user, tool, { effort, log, validate: a => a.kind === 'reading' && !(Array.isArray(a.terms) && a.terms.length >= 4) ? 'give 6 to 15 terms' : null })
    log(`plan ${round}: ${plan.kind}; ${plan.terms?.length || 0} terms; look for: ${String(plan.look_for).slice(0, 160)}`)
    if (plan.kind !== 'reading') return { plan }
    let terms = [...new Set(plan.terms.flatMap(asPhrases))].slice(0, 15)
    // a second call widens the list: the union of two lists is steadier from run to run than one
    try {
      const w = await step(meta, 'plan', WIDEN_SYS, `The question: ${question}\nWhat a reader looks for: ${plan.look_for}\n\nSearches already planned: ${terms.join('; ')}`,
        call1('widen', 'More searches.', { terms: { type: 'array', items: { type: 'string' } } }, ['terms']),
        { effort, log, validate: a => Array.isArray(a.terms) && a.terms.length ? null : 'give 6 to 10 terms' })
      terms = [...new Set([...terms, ...w.terms.flatMap(asPhrases)])].slice(0, 25)
    } catch (e) { log(`  widen: ${e.message}`) }
    pool = await runDb('pool', { terms, coded: (plan.coded || []).map(String).filter(w => w.length >= 4).slice(0, 5) }, { timeout: 120000 })
    const generic = pool.counts.filter(c => !c.error && c.papers > GENERIC_SHARE * pool.full_text)
    const broken = pool.counts.filter(c => c.error)
    for (const c of pool.counts) log(`  term ${c.term} -> ${c.error ? 'error ' + c.error.slice(0, 60) : `${c.papers} papers (${c.title_or_summary} in title or summary)`}`)
    if ((!generic.length && !broken.length) || round === 2) break
    user += `\n\nYour last plan had searches that cannot choose papers: ${[...generic.map(c => `"${c.term}" matches ${c.papers} of ${pool.full_text} full texts (too generic)`), ...broken.map(c => `"${c.term}" is not valid FTS5 (${c.error.slice(0, 80)})`)].join('; ')}. Replace them with specific words or phrases and call plan again.`
  }
  // drop what is still generic or broken; score the rest
  const good = new Set(pool.counts.map((c, i) => (!c.error && c.papers <= GENERIC_SHARE * pool.full_text) ? i : -1).filter(i => i >= 0))
  // a rare search counts more than a common one (weight log(N / papers matched)); a match in the title or the
  // coders' summary counts three times; a coded-field match counts like a rare search
  const idf = pool.counts.map(c => c.papers ? Math.log(pool.full_text / c.papers) : 0)
  for (const p of pool.papers) {
    p.body = p.body.filter(i => good.has(i)); p.ts = p.ts.filter(i => good.has(i))
    p.score = +(p.body.reduce((a, i) => a + idf[i], 0) + 2 * p.ts.reduce((a, i) => a + idf[i], 0) + 3 * p.coded.length).toFixed(2)
  }
  const ranked = pool.papers.filter(p => p.score > 0).sort((a, b) => b.score - a.score || a.best - b.best || String(a.id).localeCompare(String(b.id)))
  return { plan, pool, terms: pool.counts.filter((c, i) => good.has(i)), ranked, cands: ranked.slice(0, poolMax), stats }
}

export async function research(question, { project = '', log = () => {}, readMax = 40, poolMax = 120, effort = 'medium', screenEffort = 'low' } = {}) {
  const t0 = Date.now()
  const meta = { mode: 'staged', calls: [], modelSeconds: 0, completion: 0, unread: [] }
  const timeOf = label => meta.calls.filter(c => c.step === label).reduce((a, c) => a + c.seconds, 0)

  // 1-2. plan and pool
  const P = await planAndPool(question, { project, log, effort, meta, poolMax })
  meta.plan = P.plan
  if (P.plan.kind !== 'reading') return { kind: 'data', meta }
  const { plan, terms, ranked, cands, stats } = P
  meta.pool = { matched: ranked.length, screened: cands.length }
  log(`pool: ${ranked.length} papers match; screening the top ${cands.length}`)

  // 3. screen, one short call per candidate
  const union = terms.map(t => `(${t.term})`).join(' OR ')
  const verdict = {}
  for (const c of cands) {
    let snips = []
    try { snips = await runDb('snips', { id: c.id, query: union, n: 2 }) } catch {}
    const user = `The question: ${question}\nWhat to look for: ${plan.look_for}\n\nPaper: ${c.title} (${c.year || 'n.d.'})\nGAMI summary: ${String(c.summary || '').slice(0, 700)}\nBest-matching passages:\n${snips.map(s => `p. ${s.page}: …${s.text}…`).join('\n') || '(none)'}`
    try {
      const a = await step(meta, 'screen', SCREEN_SYS, user, call1('screen', 'Your verdict.', { verdict: { type: 'string', enum: ['yes', 'maybe', 'no'] } }, ['verdict']),
        { effort: screenEffort, log, fromText: t => { const m = t.match(/^\W*(yes|maybe|no)\W*$/i); return m ? { verdict: m[1] } : null }, validate: a => ['yes', 'maybe', 'no'].includes(String(a.verdict).toLowerCase()) ? null : 'verdict must be yes, maybe or no' })
      verdict[c.id] = String(a.verdict).toLowerCase()
    } catch (e) { verdict[c.id] = 'maybe'; log(`  screen ${c.id}: ${e.message}; counted as maybe`) }
  }
  // the ten best-matching papers are never screened out: a "no" there counts as maybe (one trial said no to the
  // paper the question was most about)
  cands.slice(0, 10).forEach(c => { if (verdict[c.id] === 'no') { verdict[c.id] = 'maybe'; c.overruled = true } })
  const yes = cands.filter(c => verdict[c.id] === 'yes'), maybe = cands.filter(c => verdict[c.id] === 'maybe')
  const toRead = [...yes, ...maybe].slice(0, readMax)
  const notRead = [...yes, ...maybe].slice(readMax)
  meta.screened = { yes: yes.length, maybe: maybe.length, no: cands.length - yes.length - maybe.length, seconds: Math.round(timeOf('screen')) }
  log(`screen: ${yes.length} yes, ${maybe.length} maybe, ${meta.screened.no} no in ${meta.screened.seconds} s; reading ${toRead.length}`)

  // 4-5. read paper by paper, then verify in code
  const read = []
  meta.quotes = { given: 0, as_given: 0, page_fixed: 0, snapped: 0, dropped: 0, no_quote: 0 }
  for (const c of toRead) {
    const { meta: m, pages } = await runDb('paper', { id: c.id })
    let show = pages
    if (pages.reduce((a, p) => a + p.text.length, 0) > 110000) {
      let hit = []
      try { hit = await runDb('hits', { id: c.id, query: union }) } catch {}
      const keep = new Set([1, 2, ...hit.flatMap(p => [p - 1, p, p + 1])])
      show = pages.filter(p => keep.has(p.page))
      while (show.reduce((a, p) => a + p.text.length, 0) > 110000 && show.length > 3) show = show.slice(0, -1)
    }
    const text = show.map(p => `[page ${p.page}]\n${p.text}`).join('\n\n')
    const user = `The question: ${question}\nWhat to look for: ${plan.look_for}\n\nPaper ${m.id}: ${m.title}. ${m.authors || ''} (${m.year || 'n.d.'}). ${m.journal || ''}\n${show.length < pages.length ? `(Pages shown: the ones that match the searches and their neighbours, ${show.length} of ${pages.length}.)\n` : ''}\n${text}`
    const tool = call1('report', 'What this paper says that bears on the question.', {
      relevant: { type: 'boolean' },
      findings: { type: 'array', items: { type: 'object', required: ['finding', 'quote', 'page', 'source', 'kind'], properties: {
        finding: { type: 'string' }, quote: { type: 'string' }, page: { type: ['integer', 'null'] }, source: { type: 'string', enum: ['own', 'cited'] }, kind: { type: 'string', enum: ['decision', 'researcher'] } } } },
      not_stated: { type: 'string' }, answer: { type: 'string' } }, ['relevant', 'findings', 'not_stated', 'answer'])
    let a
    const ts = Date.now()
    try { a = await step(meta, 'read', READ_SYS, user, tool, { effort, log, tries: 4, validate: a => Array.isArray(a.findings) ? null : 'findings must be a list (empty if none)' }) }
    catch (e) { meta.unread.push({ id: c.id, cite: cite(m), reason: e.message }); log(`  UNREAD ${c.id} ${cite(m)}: ${e.message}`); continue }
    const findings = []
    for (const f of a.findings.slice(0, 8)) {
      if (!String(f.quote || '').trim()) { meta.quotes.no_quote++; continue }
      meta.quotes.given++
      f.page = Number.isInteger(f.page) ? f.page : parseInt(f.page, 10) || null
      if (checkQuote(f.quote, f.page, pages) === 1) { meta.quotes.as_given++; findings.push(f); continue }
      const pg = findPage(f.quote, pages)
      if (pg != null) { f.page = pg; meta.quotes.page_fixed++; findings.push(f); continue }
      const hit = locate(f.quote, pages)
      if (hit) { f.quote = hit.quote; f.page = hit.page; meta.quotes.snapped++; findings.push(f); continue }
      meta.quotes.dropped++
    }
    const decision = findings.filter(f => f.kind !== 'researcher')
    read.push({ id: m.id, cite: cite(m), title: m.title, relevant: decision.length > 0, findings: decision, researcher: findings.length - decision.length, not_stated: a.not_stated || '', answer: a.answer || '', partial: show.length < pages.length })
    log(`  read ${c.id} ${cite(m)}: ${decision.length} decision findings, ${findings.length - decision.length} researcher, ${a.findings.length - findings.length} dropped, in ${((Date.now() - ts) / 1000).toFixed(0)} s`)
  }

  // 6. write, from verified decision findings only
  const useful = read.filter(r => r.relevant)
  const noFind = read.filter(r => !r.relevant)
  const findingsText = useful.map(r => `Paper ${r.id}: ${r.cite}, "${r.title}"${r.partial ? ' (read in part)' : ''}; link [${r.cite}](paper:${r.id})\n` +
    (r.answer ? `- Reader's one-line answer for this paper: ${r.answer}\n` : '') +
    r.findings.slice(0, 4).map(f => `- [${f.source === 'own' ? 'own study' : 'cited/background'}] ${f.finding}\n  quote with its link: "${f.quote.replace(/\s+/g, ' ')}" [${r.cite}, p. ${f.page}](paper:${r.id}#${f.page})`).join('\n') +
    (r.not_stated ? `\n- Not stated in this paper: ${r.not_stated}` : '')).join('\n\n')
  const countText = terms.map(c => `- ${c.term}: ${c.papers} papers with full text match`).join('\n')
  const notesText = [`Full texts in the corpus: ${stats.totals.full_text} of ${stats.totals.papers} studies.`,
    `What GAMI's coded fields do not record for this question (the planner's note): ${plan.not_coded || 'nothing noted'}`,
    `Papers matching any search: ${ranked.length}; screened: ${cands.length}; yes ${yes.length}, maybe ${maybe.length}; read: ${read.length}; with findings that answer the question: ${useful.length}.`,
    noFind.length ? `Read, nothing that answers the question: ${noFind.map(r => `${r.cite} (paper:${r.id})`).join('; ')}.` : ''].filter(Boolean).join('\n')
  const writeUser = `${project ? `The research project: ${project.trim().slice(0, 1500)}\n\n` : ''}The question: ${question}\n\nCounts from full-text search:\n${countText}\n\nNotes:\n${notesText}\n\nFindings, by paper:\n\n${findingsText || '(none)'}`
  let answer = null, check = null
  const needQuotes = Math.min(5, useful.length)
  const msgs = [{ role: 'system', content: WRITE_SYS }, { role: 'user', content: writeUser }]
  for (let k = 1; k <= 2; k++) {
    const r = await chat(msgs, { effort })
    meta.calls.push({ step: 'write', seconds: +r.seconds.toFixed(1), prompt: r.usage?.prompt_tokens, wrote: r.usage?.completion_tokens })
    meta.modelSeconds += r.seconds; meta.completion += r.usage?.completion_tokens || 0
    answer = String(r.message.content || '').trim()
    ;(meta.drafts ||= []).push(answer)
    check = await checkAnswer(answer)
    const bad = check.rows.filter(x => x.result !== 'found on page')
    const ok = check.rows.length - bad.length
    const hasEnd = /^(#+\s*|\*\*)What the corpus does not answer/mi.test(answer)
    log(`write ${k}: ${r.seconds.toFixed(0)} s, ${check.total} quotes, ${bad.length} not on their cited page, closing part ${hasEnd ? 'there' : 'missing'}`)
    if (!bad.length && hasEnd && ok >= needQuotes && r.finish !== 'length') break
    if (k === 2) break
    msgs.push({ role: 'assistant', content: answer })
    msgs.push({ role: 'user', content: `Not accepted. ${bad.length ? `These quotes are not, word for word, on the page their link gives:\n${bad.map(b => `- "${b.quote}" (${b.result}${b.id ? `, linked to paper:${b.id}#${b.page ?? ''}` : ', no link on its line'})`).join('\n')}\nUse only the quotes given with the findings, copied exactly, each with its own link on the same line.` : ''}${ok < needQuotes ? ` The answer quotes the papers ${ok} times: every table row needs its quote, copied exactly from the quotes given, with its link.` : ''}${hasEnd ? '' : ' End with the section "## What the corpus does not answer".'} Write the whole answer again.` })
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
  // the coverage lines are written by code, so their numbers are exact and an unread paper is never silent
  const coverage = [`- Coverage: ${terms.length} full-text searches matched ${ranked.length} papers; the ${cands.length} best-matching were screened (${yes.length} yes, ${maybe.length} maybe); ${read.length} were read; ${useful.length} have findings that answer the question.${notRead.length ? ` Not read (over the limit of ${readMax}): ${notRead.length} that looked relevant.` : ''}`]
  if (meta.unread.length) coverage.push(`- **Could not be read** (the model's reply failed ${meta.unread.length === 1 ? 'for this paper' : 'for these papers'}; nothing above comes from ${meta.unread.length === 1 ? 'it' : 'them'}): ${meta.unread.map(u => `[${u.cite}](paper:${u.id})`).join('; ')}.`)
  const endAt = answer.search(/^(#+\s*|\*\*)What the corpus does not answer.*$/mi)
  if (endAt >= 0) { const nl = answer.indexOf('\n', endAt); answer = nl < 0 ? `${answer}\n${coverage.join('\n')}` : `${answer.slice(0, nl + 1)}${coverage.join('\n')}\n${answer.slice(nl + 1)}` }
  else answer += `\n\n## What the corpus does not answer\n${coverage.join('\n')}`
  meta.seconds = Math.round((Date.now() - t0) / 1000)
  meta.time = Object.fromEntries(['plan', 'screen', 'read', 'write'].map(k => [k, Math.round(timeOf(k))]))
  meta.read = read.map(r => ({ id: r.id, cite: r.cite, findings: r.findings.length, researcher: r.researcher, relevant: r.relevant, partial: r.partial }))
  meta.toRead = toRead.map(c => c.id)
  meta.cands = cands.map(c => ({ id: c.id, score: c.score, verdict: verdict[c.id] }))
  meta.counts = terms
  if (meta.unread.length) log(`UNREAD PAPERS: ${meta.unread.map(u => `${u.id} ${u.cite}`).join('; ')}`)
  return { kind: 'reading', answer, check, meta, read }
}
