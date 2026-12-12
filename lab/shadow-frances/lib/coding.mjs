// A coding run on Inkmini: the researcher's coding sheet applied to each paper, one paper at a time, with the
// Almanac's own coding prompt (hilma apps/almanac/lib/jobs.mjs). Where the Almanac gets JSON from Claude's
// structured output, Inkmini calls a `submit` tool whose arguments are checked here; a refused submit goes back
// to the model with the reason. Every value's quote is checked against the paper's text.
import { chat } from './model.mjs'
import { parseReply } from './staged.mjs'
import { runDb } from './corpus.mjs'
import { checkQuote, findPage, locate } from './quotes.mjs'

function valueSchema(f) {
  if (f.type === 'number') return { type: ['number', 'null'] }
  if (f.type === 'boolean') return { type: ['boolean', 'null'] }
  if (f.type === 'category') {
    const e = { type: 'string', enum: [...f.options, 'not stated'] }
    return f.multiple ? { type: 'array', items: e } : e
  }
  return { type: 'string' }
}
export function outputSchema(spec) {
  const sheet = { type: 'object', required: spec.fields.map(f => f.name),
    properties: Object.fromEntries(spec.fields.map(f => [f.name, { type: 'object', required: ['value', 'quote', 'page'],
      properties: { value: valueSchema(f), quote: { type: 'string' }, page: { type: ['integer', 'null'] } } }])) }
  return spec.unit === 'list'
    ? { type: 'object', required: ['items', 'note'], properties: { items: { type: 'array', items: sheet }, note: { type: 'string' } } }
    : { type: 'object', required: ['sheet', 'note'], properties: { sheet, note: { type: 'string' } } }
}
export function systemFor(spec) {
  const item = spec.item || 'item'
  return [
    'You code one research paper for a systematic review of climate change adaptation. Read the paper, then fill in the coding sheet.',
    '',
    'Rules:',
    '- Every value rests on a passage in the paper. "quote" is copied exactly, character for character, from the paper text you are given: one to three consecutive sentences, no ellipses, no paraphrase, no added words. "page" is the number of the [page N] marker the quote sits under.',
    '- If the paper does not say, the value is "not stated" (text and category fields) or null (number and yes/no fields), with quote "" and page null. Never guess or infer beyond what the text supports.',
    '- Code what the paper itself studies or reports, not what it cites from other studies in its literature review.',
    spec.unit === 'list'
      ? `- Fill one sheet for each distinct ${item} the instructions describe, at most 15. If the paper has none, return an empty list.`
      : '- Fill one sheet for the paper as a whole.',
    '- "note" is one short sentence on anything a reviewer should know (ambiguity, a poor fit with the instructions, a garbled or partial text). Empty if nothing.',
    '- When you are done, call `submit` once with the coding sheet' + (spec.unit === 'list' ? 's (`items`) and the note.' : ' (`sheet`) and the note.'),
    `- In \`submit\`, every field is an object with three keys, never a plain value: {"${spec.fields[0].name}": {"value": ..., "quote": "...", "page": 7}, ...}.`,
    '',
    "The researcher's instructions:",
    spec.instructions.trim(),
    '',
    'Fields:',
    ...spec.fields.map(f => `- ${f.name} (${f.type}${f.type === 'category' ? `: ${f.options.join(' / ')}${f.multiple ? '; one or more' : ''}` : ''}): ${f.description}`),
  ].join('\n')
}
function paperPrompt(meta, pages) {
  const head = [`Paper ${meta.id}: ${meta.title}`, `${meta.authors || 'Unknown authors'} (${meta.year || 'n.d.'}). ${meta.journal || ''}`,
    `GAMI coders' summary: ${meta.summary || '(none)'}`].join('\n')
  return `${head}\n\nFull text:\n\n` + pages.map(p => `[page ${p.page}]\n${p.text}`).join('\n\n')
}

// returns an error string or null; repairs what can be repaired without guessing (case of an option name)
function validate(spec, out) {
  const sheets = spec.unit === 'list' ? out?.items : [out?.sheet]
  if (!Array.isArray(sheets)) return spec.unit === 'list' ? '`items` must be a list of sheets (empty if the paper has none).' : '`sheet` is missing.'
  if (sheets.length > 15) return 'At most 15 sheets.'
  const errs = []
  sheets.forEach((s, i) => {
    if (!s || typeof s !== 'object') { errs.push(`sheet ${i + 1} is not an object`); return }
    for (const f of spec.fields) {
      const c = s[f.name]
      if (!c || typeof c !== 'object') { errs.push(`sheet ${i + 1}: field ${f.name} missing (give {value, quote, page})`); continue }
      if (f.type === 'category') {
        const allowed = [...f.options, 'not stated']
        // exact option, or the option's own words before its bracketed gloss ("Voluntary offer" for "Voluntary offer (government offers, households choose)")
        const fix = v => { const t = String(v).trim().toLowerCase(); return allowed.find(o => o.toLowerCase() === t) || (t.length > 3 ? allowed.find(o => o.includes(' (') && o.split(' (')[0].toLowerCase() === t) : undefined) }
        if (f.multiple) {
          const vals = Array.isArray(c.value) ? c.value : [c.value]
          const fixed = vals.map(fix)
          if (fixed.some(v => !v)) errs.push(`sheet ${i + 1}: ${f.name} has a value not in the list (${vals.filter((v, k) => !fixed[k]).join(', ')}); copy the options exactly`)
          else c.value = fixed
        } else {
          const v = fix(c.value)
          if (!v) errs.push(`sheet ${i + 1}: ${f.name} "${c.value}" is not one of the options; copy one exactly`)
          else c.value = v
        }
      }
      if (c.page != null && !Number.isInteger(c.page)) { const n = parseInt(c.page, 10); c.page = Number.isNaN(n) ? null : n }
    }
  })
  return errs.length ? 'Not accepted: ' + errs.slice(0, 8).join('; ') + '. Call submit again with the whole result.' : null
}

export async function codePaper(spec, paperId, { effort = 'medium', screen = true, log = () => {} } = {}) {
  const { meta, pages } = await runDb('paper', { id: paperId })
  const tools = [{ type: 'function', function: { name: 'submit', description: 'Your coding of this paper, once, when done.', parameters: outputSchema(spec) } }]
  const messages = [{ role: 'system', content: systemFor(spec) }, { role: 'user', content: paperPrompt(meta, pages) }]
  const run = { paper_id: paperId, turns: [], rejected: 0, out: null, error: null }
  const t0 = Date.now()
  for (let turn = 1; turn <= 6 && !run.out; turn++) {
    const r = await chat(messages, { tools, effort })
    const u = r.usage || {}
    const m = r.message
    run.turns.push({ seconds: +r.seconds.toFixed(1), prompt_tokens: u.prompt_tokens, completion_tokens: u.completion_tokens, finish: r.finish,
      reasoning_chars: (m.reasoning_content || m.reasoning || '').length, content: (m.content || '').slice(0, 2000) })
    log(`  ${paperId} turn ${turn}: ${r.seconds.toFixed(0)} s, prompt ${u.prompt_tokens}, wrote ${u.completion_tokens}`)
    const call = (m.tool_calls || []).find(c => c.function?.name === 'submit')
    messages.push({ role: 'assistant', content: m.content || '', ...(m.tool_calls?.length ? { tool_calls: m.tool_calls } : {}) })
    if (!call) {
      messages.push({ role: 'user', content: r.finish === 'length' ? 'Your reply was cut off at the length limit. Think briefly and call `submit` now.' : 'Call `submit` with the coding sheet now.' })
      continue
    }
    let out, err
    try { out = typeof call.function.arguments === 'string' ? JSON.parse(call.function.arguments) : call.function.arguments } catch (e) { err = `The arguments were not valid JSON (${e.message}).` }
    if (!err) err = validate(spec, out)
    for (const tc of m.tool_calls) messages.push({ role: 'tool', tool_call_id: tc.id || '', content: tc === call ? (err || 'Accepted.') : 'Only submit is available.' })
    if (err) { run.rejected++; log(`  ${paperId}: ${err.slice(0, 200)}`) } else run.out = out
  }
  if (!run.out) { run.seconds = Math.round((Date.now() - t0) / 1000); run.error = 'no accepted submit in 6 turns'; return { run, rows: [] } }
  let sheets = spec.unit === 'list' ? run.out.items : [run.out.sheet]

  // 1. Quotes. Each quote that is not on its cited page is fixed in code where that is certain (the right page;
  // a near miss snapped to the paper's own words), then the rest go back to the model once, then any still
  // failing are emptied: no unverified quote is kept.
  run.quotes = { given: 0, as_given: 0, page_fixed: 0, snapped: 0, reasked_fixed: 0, dropped: 0 }
  const failing = []
  const fixCell = (c) => {
    if (!c || !String(c.quote || '').trim()) return true
    if (checkQuote(c.quote, c.page, pages, '') === 1) return true
    const pg = findPage(c.quote, pages)
    if (pg != null) { c.page = pg; run.quotes.page_fixed++; return true }
    const hit = locate(c.quote, pages)
    if (hit) { c.quote = hit.quote; c.page = hit.page; run.quotes.snapped++; return true }
    return false
  }
  sheets.forEach((sh, i) => spec.fields.forEach(f => {
    const c = sh?.[f.name]
    if (!c || !String(c.quote || '').trim()) return
    run.quotes.given++
    if (checkQuote(c.quote, c.page, pages, '') === 1) { run.quotes.as_given++; return }
    if (!fixCell(c)) failing.push({ i, f: f.name, c })
  }))
  if (failing.length) {
    const ask = failing.map((x, k) => `${k + 1}. sheet ${x.i + 1}, ${x.f}, page ${x.c.page}: "${x.c.quote}"`).join('\n')
    const tools2 = [{ type: 'function', function: { name: 'fix_quotes', description: 'Exact replacements for the quotes listed, in the same order.',
      parameters: { type: 'object', required: ['quotes'], properties: { quotes: { type: 'array', items: { type: 'object', required: ['quote', 'page'],
        properties: { quote: { type: 'string', description: 'copied exactly from the paper, or "" if no passage supports the value' }, page: { type: ['integer', 'null'] } } } } } } } }]
    const msgs = [{ role: 'system', content: 'You fix quotes in a coding of one research paper. Each quote below is not in the paper text as written (words changed, added or joined from different places). For each, copy from the paper the passage, one to three consecutive sentences, character for character, that supports the same value, with the number of the [page N] marker it sits under. If no passage supports it, give quote "" and page null. Call fix_quotes once.' },
      { role: 'user', content: `${paperPrompt(meta, pages)}\n\nQuotes to fix:\n${ask}` }]
    try {
      const r = await chat(msgs, { tools: tools2, effort })
      run.turns.push({ seconds: +r.seconds.toFixed(1), prompt_tokens: r.usage?.prompt_tokens, completion_tokens: r.usage?.completion_tokens, finish: r.finish, step: 'fix_quotes' })
      log(`  ${paperId} fix ${failing.length} quotes: ${r.seconds.toFixed(0)} s`)
      const call = (r.message.tool_calls || []).find(c => c.function?.name === 'fix_quotes')
      const got = call ? (typeof call.function.arguments === 'string' ? JSON.parse(call.function.arguments) : call.function.arguments).quotes || [] : []
      failing.forEach((x, k) => {
        const g = got[k]
        if (g && String(g.quote || '').trim()) {
          const c2 = { quote: g.quote, page: Number.isInteger(g.page) ? g.page : parseInt(g.page, 10) || null }
          if (fixCell(c2) ) { x.c.quote = c2.quote; x.c.page = c2.page; run.quotes.reasked_fixed++; x.fixed = true }
        }
      })
    } catch (e) { log(`  ${paperId} fix_quotes failed: ${String(e.message).slice(0, 120)}`) }
    for (const x of failing.filter(x => !x.fixed)) { x.c.quote = ''; x.c.page = null; run.quotes.dropped++ }
  }

  // 2. The case screen (list runs): one narrow question per item, in a fresh small context, with its passages in
  // front of the model: is this something the paper itself studies, or a passing or background mention?
  run.screen = []
  if (spec.unit === 'list' && sheets.length && screen) {
    const keep = []
    for (let i = 0; i < sheets.length; i++) {
      const v = await screenItem(spec, meta, pages, sheets, i, { effort, log })
      run.screen.push({ item: i + 1, label: v.label, keep: v.keep, kind: v.kind, reason: v.reason, seconds: v.seconds })
      if (v.keep) keep.push(sheets[i])
    }
    // a paper in the run is there because it is about the topic: when the screen would drop every item it found,
    // the screen is the likelier mistake (round 3 lost Greece and the New Zealand cases this way), so all stay
    if (!keep.length && sheets.length) {
      log(`  ${paperId} screen: would drop all ${sheets.length}; all kept`)
      for (const s of run.screen) if (!s.keep) { s.keep = true; s.reason = `kept: the screen would have dropped every item (${s.reason})` }
      keep.push(...sheets)
    }
    log(`  ${paperId} screen: kept ${keep.length} of ${sheets.length}`)
    run.dropped_items = sheets.length - keep.length
    sheets = keep
  }
  run.seconds = Math.round((Date.now() - t0) / 1000)
  const rows = []
  sheets.forEach((sheet, item) => {
    for (const f of spec.fields) {
      const c = sheet?.[f.name] || {}
      const value = c.value == null ? null : Array.isArray(c.value) ? c.value.join(' | ') : String(c.value)
      const page = Number.isInteger(c.page) ? c.page : null
      rows.push({ paper_id: paperId, item: item + 1, field: f.name, value, quote: c.quote || '', page, quote_found: checkQuote(c.quote, page, pages, meta.summary) })
    }
  })
  run.note = run.out.note || ''
  return { run, rows }
}

// Text around a passage on its page, for the screen.
function around(pages, quote, page, width = 1400) {
  const p = pages.find(x => x.page === page)
  if (!p) return null
  const words = String(quote).split(/\s+/).filter(w => w.length > 3).slice(0, 6)
  let at = -1
  for (let k = words.length; k >= 2 && at < 0; k--) at = p.text.indexOf(words.slice(0, k).join(' '))
  if (at < 0) at = Math.floor(p.text.length / 2)
  return p.text.slice(Math.max(0, at - width), at + width).replace(/\s+/g, ' ')
}

async function screenItem(spec, meta, pages, sheets, i, { effort, log }) {
  const sh = sheets[i]
  const textF = spec.fields.filter(f => f.type === 'text').map(f => f.name)
  const label = textF.map(f => sh[f]?.value).filter(Boolean).join(' / ').slice(0, 300)
  const quotes = [...new Map(spec.fields.map(f => sh[f.name]).filter(c => c?.quote).map(c => [c.quote, c])).values()].slice(0, 4)
  const total = pages.length ? pages[pages.length - 1].page : 0
  const ctx = quotes.map(c => `Page ${c.page} of ${total}:\n…${around(pages, c.quote, c.page) || c.quote}…`).join('\n\n')
  const others = sheets.map((s, k) => k === i ? null : textF.map(f => s[f]?.value).filter(Boolean).join(' / ').slice(0, 120)).filter(Boolean)
  const firstPage = (pages[0]?.text || '').slice(0, 1800).replace(/\s+/g, ' ')
  // how much of the paper is about this item: the pages that name it (its capitalised names, from the label)
  const STOP = new Set(['The', 'This', 'That', 'With', 'From', 'After', 'Before', 'Government', 'National', 'Local', 'State', 'Council', 'County', 'City', 'Village', 'Programme', 'Program', 'Policy', 'Plan', 'Relocation', 'Paper', 'Households', 'Community'])
  const names = [...new Set((label.match(/\b[A-Z][a-zA-Z'’-]{3,}\b/g) || []).filter(w => !STOP.has(w)))].slice(0, 6)
  const named = names.length ? pages.filter(p => names.some(n => p.text.includes(n))).map(p => p.page) : []
  // for the keep-without-asking rule, the item's most specific name: the one on the fewest pages ("Twin Streams,
  // Auckland" is about Twin Streams, not about every page that says Auckland)
  const onPages = n => pages.filter(p => p.text.includes(n)).length
  const rarest = names.length ? Math.min(...names.map(onPages).filter(k => k > 0), Infinity) : 0
  // a case named on a large share of the paper's pages is what the paper is about: kept without asking
  if (total >= 4 && Number.isFinite(rarest) && rarest >= Math.max(3, 0.3 * pages.length)) {
    log(`    item ${i + 1} keep (named on ${rarest} of ${pages.length} pages): ${label.slice(0, 70)}`)
    return { label, keep: true, kind: 'studied', reason: `named on ${rarest} of ${pages.length} pages`, seconds: 0 }
  }
  const tool = [{ type: 'function', function: { name: 'verdict', description: 'Your decision on this item.',
    parameters: { type: 'object', required: ['kind', 'reason'], properties: {
      kind: { type: 'string', enum: ['studied', 'described', 'mention'], description: 'studied: the paper\'s own study or main subject. described: the paper gives a concrete account of this case (what was done, where, by or for whom), even in a few sentences, as part of its own analysis or evidence. mention: named in a list, a sentence of history or background, or an example from the literature, with no account of what was done.' },
      reason: { type: 'string', description: 'one short sentence' } } } } }]
  const msgs = [{ role: 'system', content: `You check one item in a coding of a research paper for a systematic review. An item belongs in the coding only if the paper itself studies or describes it with substance: its own data or fieldwork, or a detailed account of the case. It does not belong if the paper only mentions it: named in a list, a sentence of history or background, or an example taken from the literature with no account of what was done. A case the paper gives a concrete account of, or analyses as evidence for its own argument (as a review or legal analysis does with its cases), does belong, even if the account is short. Judge from the passages and from how much of the paper is about the item, not from how important the topic is. When in doubt between described and mention, answer described: losing a real case costs more than keeping a background one. Call verdict once.\n\nThe researcher's instructions for this coding:\n${spec.instructions.trim()}` },
    { role: 'user', content: `Paper: ${meta.title} (${meta.year || 'n.d.'}), ${meta.authors || ''}\nStart of the paper:\n${firstPage}\n\nOther items coded in this paper: ${others.length ? others.join('; ') : 'none'}\n\nThe item to check: ${label}\n${names.length ? `Pages of the paper (${total} in all) that name it (${names.join(', ')}): ${named.length ? named.join(', ') : 'none found'}\n` : ''}\nThe passages it rests on:\n${ctx || '(no passage quoted)'}` }]
  try {
    const r = await chat(msgs, { tools: tool, effort })
    const a = parseReply(r.message)
    if (!a || !['studied', 'described', 'mention'].includes(a.kind)) return { label, keep: true, kind: null, reason: 'no verdict; kept', seconds: r.seconds }
    const keep = a.kind !== 'mention'
    log(`    item ${i + 1} ${keep ? 'keep' : 'DROP'} (${a.kind}): ${label.slice(0, 70)} (${r.seconds.toFixed(0)} s)`)
    return { label, keep, kind: a.kind, reason: a.reason || '', seconds: +r.seconds.toFixed(1) }
  } catch (e) { return { label, keep: true, reason: `screen failed (${String(e.message).slice(0, 80)}); kept`, seconds: 0 } }
}
