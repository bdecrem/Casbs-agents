// A coding run on Inkmini: the researcher's coding sheet applied to each paper, one paper at a time, with the
// Almanac's own coding prompt (hilma apps/almanac/lib/jobs.mjs). Where the Almanac gets JSON from Claude's
// structured output, Inkmini calls a `submit` tool whose arguments are checked here; a refused submit goes back
// to the model with the reason. Every value's quote is checked against the paper's text.
import { chat } from './model.mjs'
import { runDb } from './corpus.mjs'
import { checkQuote } from './quotes.mjs'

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
        const fix = v => allowed.find(o => o.toLowerCase() === String(v).trim().toLowerCase())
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

export async function codePaper(spec, paperId, { effort = 'medium', log = () => {} } = {}) {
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
  run.seconds = Math.round((Date.now() - t0) / 1000)
  if (!run.out) { run.error = 'no accepted submit in 6 turns'; return { run, rows: [] } }
  const sheets = spec.unit === 'list' ? run.out.items : [run.out.sheet]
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
