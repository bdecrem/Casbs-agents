#!/usr/bin/env node
// Shadow Frances lab: Inkmini answering research questions over a copy of the GAMI corpus, and the same
// coding run the Claude agent ran, for a side-by-side. Runs on the Studio, one model request at a time.
//
//   node run.mjs ask     --db gami.db --questions q.json --out DIR [--only q1,q2] [--project project.md] [--budget 40]
//                        [--mode auto|staged|loop] [--read 40]   auto: questions that need reading go through the staged loop
//   node run.mjs pool    --db gami.db --questions q.json --only q3 [--expect ids.json]  (plan and candidate pool only; recall
//                        of the papers in ids.json: { "q3": ["id", ...] })
//   node run.mjs check   --db gami.db --file answer.md                      (quote check of any Markdown answer)
//   node run.mjs code    --db gami.db --reference almanac.db --job ID --out DIR [--limit 20] [--skip id,id] [--ids id,id] [--no-screen]
//   node run.mjs compare --db gami.db --reference almanac.db --job ID --out DIR
//
// q.json: [{ "id": "q1", "author": "Name", "question": "..." }]. Nothing here holds questions or answers.
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { useCorpus, runDb } from './lib/corpus.mjs'
import { systemPrompt } from './lib/prompt.mjs'
import { ask } from './lib/agent.mjs'
import { research, planAndPool } from './lib/staged.mjs'
import { checkAnswer, checkQuote } from './lib/quotes.mjs'
import { codePaper } from './lib/coding.mjs'
import { keyTail } from './lib/model.mjs'

const [cmd, ...rest] = process.argv.slice(2)
const opt = {}
for (let i = 0; i < rest.length; i++) if (rest[i].startsWith('--')) opt[rest[i].slice(2)] = rest[i + 1]?.startsWith('--') || rest[i + 1] == null ? true : rest[++i]
if (!opt.db) { console.error('give --db <gami.db>'); process.exit(1) }
useCorpus(path.resolve(opt.db))
const say = s => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const write = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 1)) }

function reference(file, job) {
  const db = new DatabaseSync(file, { readOnly: true })
  const j = db.prepare('SELECT * FROM jobs WHERE id = ?').get(job)
  if (!j) throw new Error(`no run ${job} in ${file}`)
  return { spec: JSON.parse(j.spec), codings: db.prepare('SELECT * FROM codings WHERE job_id = ?').all(job),
    papers: db.prepare('SELECT * FROM job_papers WHERE job_id = ?').all(job) }
}

if (cmd === 'ask') {
  const qs = JSON.parse(fs.readFileSync(opt.questions, 'utf8')).filter(q => !opt.only || opt.only.split(',').includes(q.id))
  const project = opt.project ? fs.readFileSync(opt.project, 'utf8') : undefined
  const budget = Number(opt.budget || 40)
  const system = systemPrompt(await runDb('stats', {}, { timeout: 60000 }), { project, budget })
  say(`model key ends ${keyTail()}; ${qs.length} questions; system prompt ${system.length} chars`)
  for (const q of qs) {
    say(`${q.id}: start`)
    let r, staged = null
    const mode = opt.mode || 'auto'
    if (mode !== 'loop') {
      for (let k = 1; k <= 2 && (!staged || staged.kind === 'error'); k++) {
        try { staged = await research(q.question, { project, log: say, readMax: Number(opt.read || 40) }) }
        catch (e) { staged = { kind: 'error', meta: { error: String(e.message || e) } }; say(`${q.id}: staged loop failed (try ${k} of 2): ${staged.meta.error}`) }
      }
    }
    if (staged?.kind === 'reading') r = { answer: staged.answer, steps: staged.meta.calls, meta: { ...staged.meta, calls: staged.meta.calls.length, turns: staged.meta.calls.length, promptPeak: Math.max(...staged.meta.calls.map(c => c.prompt || 0)) }, messages: [], read: staged.read }
    else {
      try { r = await ask(`${q.author}: ${q.question}`, { system, budget, log: say }) }
      catch (e) { r = { answer: null, steps: [], meta: { error: String(e.message || e) }, messages: [] } }
      if (staged) r.meta.plan = staged.meta?.plan
    }
    const check = r.answer ? await checkAnswer(r.answer) : null
    write(path.join(opt.out, `${q.id}.md`), r.answer ?? `(no answer: ${r.meta.error})`)
    write(path.join(opt.out, `${q.id}.transcript.json`), { question: q, meta: r.meta, steps: r.steps, quote_check: check, messages: r.messages, read: r.read })
    say(`${q.id}: ${r.answer ? 'answered' : 'NO ANSWER'} in ${r.meta.seconds} s, ${r.meta.turns} turns, ${r.meta.calls} tool calls, ${r.meta.completion} tokens written, peak prompt ${r.meta.promptPeak}` +
      (check ? `; quotes ${check.on_page} on page, ${check.other_page} other page, ${check.no_page_cited} no page, ${check.not_found} not found, ${check.no_link} no link` : ''))
  }
} else if (cmd === 'pool') {
  const qs = JSON.parse(fs.readFileSync(opt.questions, 'utf8')).filter(q => !opt.only || opt.only.split(',').includes(q.id))
  const project = opt.project ? fs.readFileSync(opt.project, 'utf8') : undefined
  const expect = opt.expect ? JSON.parse(fs.readFileSync(opt.expect, 'utf8')) : {}
  for (const q of qs) {
    const meta = { calls: [], modelSeconds: 0, completion: 0 }
    const P = await planAndPool(q.question, { project, log: say, meta })
    if (P.plan.kind !== 'reading') { say(`${q.id}: data question`); continue }
    const want = new Set(expect[q.id] || [])
    const rank = new Map(P.ranked.map((p, i) => [String(p.id), i]))
    const inPool = [...want].filter(id => rank.has(id)), inTop = [...want].filter(id => rank.get(id) < P.cands.length)
    if (opt.detail) { const T = P.pool.counts.map(c => c.term); for (const id of want) { const x = P.ranked.find(p => String(p.id) === id); say(`  ${id} rank ${rank.get(id) ?? '-'} score ${x?.score ?? '-'} body [${(x?.body || []).map(i => T[i]).join(', ')}] ts [${(x?.ts || []).map(i => T[i]).join(', ')}] coded ${x?.coded?.length ?? 0}`) }; for (const x of P.ranked.slice(0, 5)) say(`  top ${x.id} score ${x.score} body ${x.body.length} ts ${x.ts.length}`); say('  terms: ' + P.pool.counts.map(c => `${c.term} ${c.papers}`).join('; ')) }
    say(`${q.id}: ${P.ranked.length} papers match, top ${P.cands.length} to screen; of ${want.size} expected: ${inPool.length} match, ${inTop.length} in the top ${P.cands.length}, ${[...want].filter(id => rank.get(id) < 80).length} in the top 80; ranks ${[...want].map(id => rank.has(id) ? rank.get(id) : '-').join(' ')}`)
  }
} else if (cmd === 'check') {
  const r = await checkAnswer(fs.readFileSync(opt.file, 'utf8'))
  console.log(JSON.stringify(r, null, 1))
} else if (cmd === 'code') {
  const ref = reference(opt.reference, opt.job)
  const skip = new Set(String(opt.skip || '').split(',').filter(Boolean))
  const ids = opt.ids ? String(opt.ids).split(',') : (ref.spec.ids || ref.papers.map(p => p.paper_id)).filter(id => !skip.has(id)).slice(0, Number(opt.limit || 1e9))
  const spec = { ...ref.spec, ids }
  write(path.join(opt.out, 'spec.json'), spec)
  say(`model key ends ${keyTail()}; coding ${ids.length} papers, unit ${spec.unit || 'paper'}, ${spec.fields.length} fields`)
  const all = [], runs = []
  for (const id of ids) {
    const file = path.join(opt.out, 'papers', `${id}.json`)
    if (fs.existsSync(file) && !opt.redo) { const d = JSON.parse(fs.readFileSync(file, 'utf8')); runs.push(d.run); all.push(...d.rows); continue }
    let res
    try { res = await codePaper(spec, id, { log: say, screen: !opt['no-screen'] }) } catch (e) { res = { run: { paper_id: id, error: String(e.message || e) }, rows: [] } }
    write(file, res)
    runs.push(res.run); all.push(...res.rows)
    const q = res.rows.filter(r => r.quote_found != null)
    say(`${id}: ${res.run.error ? 'ERROR ' + res.run.error : `${new Set(res.rows.map(r => r.item)).size} items`} in ${res.run.seconds} s; quotes ${q.filter(r => r.quote_found === 1).length}/${q.length} on page, ${q.filter(r => r.quote_found === 2).length} elsewhere`)
  }
  write(path.join(opt.out, 'codings.json'), all)
  write(path.join(opt.out, 'runs.json'), runs.map(({ turns, ...r }) => ({ ...r, out: undefined, turns: turns?.length,
    prompt_tokens: turns?.reduce((a, t) => a + (t.prompt_tokens || 0), 0), completion_tokens: turns?.reduce((a, t) => a + (t.completion_tokens || 0), 0) })))
} else if (cmd === 'compare') {
  // cell-by-cell agreement with the reference run on the papers both coded. List runs: items are matched within
  // a paper by the overlap of words in their text fields (greedy, best pair first).
  const ref = reference(opt.reference, opt.job)
  const spec = JSON.parse(fs.readFileSync(path.join(opt.out, 'spec.json'), 'utf8'))
  const mine = JSON.parse(fs.readFileSync(path.join(opt.out, 'codings.json'), 'utf8'))
  const ids = spec.ids
  const textFields = spec.fields.filter(f => f.type === 'text').map(f => f.name)
  const catFields = spec.fields.filter(f => f.type !== 'text').map(f => f.name)
  const toks = s => new Set(String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w.length > 3))
  const jacc = (a, b) => { const i = [...a].filter(x => b.has(x)).length; return i / ((a.size + b.size - i) || 1) }
  const group = rows => { const g = {}; for (const r of rows) ((g[r.paper_id] ||= {})[r.item] ||= {})[r.field] = r; return g }
  const gm = group(mine), gr = group(ref.codings.filter(c => ids.includes(c.paper_id)))
  const pages = {}
  for (const id of ids) { try { pages[id] = await runDb('paper', { id }) } catch { pages[id] = null } }
  const recheck = rows => rows.map(r => ({ ...r, recheck: pages[r.paper_id] ? checkQuote(r.quote, r.page, pages[r.paper_id].pages, pages[r.paper_id].meta.summary) : null }))
  const perPaper = [], pairs = []
  for (const id of ids) {
    const a = Object.entries(gr[id] || {}), b = Object.entries(gm[id] || {})
    const cand = []
    for (const [ia, fa] of a) for (const [ib, fb] of b) {
      const s = jacc(toks(textFields.map(f => fa[f]?.value).join(' ')), toks(textFields.map(f => fb[f]?.value).join(' ')))
      cand.push({ ia, ib, s })
    }
    cand.sort((x, y) => y.s - x.s)
    const usedA = new Set(), usedB = new Set()
    for (const c of cand) if (c.s >= 0.12 && !usedA.has(c.ia) && !usedB.has(c.ib)) { usedA.add(c.ia); usedB.add(c.ib); pairs.push({ id, ref: gr[id][c.ia], ink: gm[id][c.ib], score: +c.s.toFixed(2) }) }
    perPaper.push({ id, ref_items: a.length, ink_items: b.length, matched: usedA.size })
  }
  const cells = {}
  for (const f of catFields) {
    let same = 0, n = 0
    for (const p of pairs) {
      n++
      const v = x => (x[f]?.value == null ? 'null' : String(x[f].value).split(' | ').sort().join(' | ').toLowerCase())
      if (v(p.ref) === v(p.ink)) same++
    }
    cells[f] = { same, of: n }
  }
  const rate = rows => { const q = rows.filter(r => r.recheck != null); return { quotes: q.length, on_page: q.filter(r => r.recheck === 1).length, other_page: q.filter(r => r.recheck === 2).length, not_found: q.filter(r => r.recheck === 0).length } }
  const refRows = recheck(ref.codings.filter(c => ids.includes(c.paper_id))), myRows = recheck(mine)
  const result = { papers: ids.length, perPaper, items: { ref: perPaper.reduce((a, p) => a + p.ref_items, 0), ink: perPaper.reduce((a, p) => a + p.ink_items, 0), matched: pairs.length },
    cells, quotes: { ref: rate(refRows), ink: rate(myRows), ref_stored: { found_on_page: refRows.filter(r => r.quote_found === 1).length, elsewhere: refRows.filter(r => r.quote_found === 2).length, not_found: refRows.filter(r => r.quote_found === 0).length } },
    pairs: pairs.map(p => ({ id: p.id, score: p.score, ...Object.fromEntries(spec.fields.map(f => [f.name, { ref: p.ref[f.name]?.value ?? null, ink: p.ink[f.name]?.value ?? null }])) })) }
  write(path.join(opt.out, 'compare.json'), result)
  console.log(JSON.stringify({ ...result, pairs: `${result.pairs.length} pairs in compare.json` }, null, 1))
} else {
  console.error('commands: ask, check, code, compare'); process.exit(1)
}
