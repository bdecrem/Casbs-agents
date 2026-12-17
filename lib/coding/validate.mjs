// Validation: the machine's codes beside the codes people made on the same documents (docs/BUILDER.md, component 4).
// Luke, Dec 17, the first version: "start with just telling the number of points of comparison and what happened, along
// with a table that is color-coded with rows of the comparison, group by document".
//
// Fed: a coding set (lib/coding/coding.mjs) with its answers, a sheet of human codes in the library, and which of its
// columns name the document and the question (long form: one row per document and question, with the code in another
// column) or which column holds each field (wide form: one row per document). No model is called: this is a plain
// comparison in code, and the human codes never reach a coding call (the coding job is built from its set alone).
//
// A point of comparison is one document (or row) and one question. What happened to it:
//   agree       the human code and the machine's are the same (labels and yes/no: after trimming and ignoring case;
//               numbers: the same number)
//   differ      they are not
//   no_answer   the machine could not answer (the text does not say, or the row was not coded)
//   no_human    there is no human code for it
//   to_read     a free-text field: shown side by side, for a person to read
//
// Interface (lib/coding/index.mjs re-exports it):
//   compareWithHumanCodes({ store, project, cid, user, input }) -> { id: output id, counts, unmatched }
//   OUTCOMES, RULE, comparisonCounts(result)
import { setOf } from './coding.mjs'
import { runQuery } from '../research/outputs.mjs'

export const OUTCOMES = { agree: 'agree', differ: 'differ', no_answer: 'machine could not answer', no_human: 'no human code', to_read: 'to read' }
export const RULE = 'Labels and yes or no agree when they are the same after trimming spaces and ignoring capitals; numbers agree when they are the same number; free text is shown side by side to read.'

const norm = s => String(s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
// the forms a document goes by in a sheet: its title, its file name with or without the extension, its id
const docKeys = d => [d.title, d.filename, String(d.filename || '').replace(/\.[a-z0-9]{1,5}$/i, ''), String(d.id)].map(norm).filter(Boolean)

function sheetRows(store, docId, what) {
  const doc = store.document(docId)
  if (!doc?.sheet_table) throw new Error(`no spreadsheet with id ${docId} for the ${what}; library_overview lists them`)
  const columns = JSON.parse(doc.columns || '[]').map(c => typeof c === 'string' ? { name: c, header: c } : c)
  const rows = store.db.prepare(`SELECT * FROM ${doc.sheet_table} ORDER BY _row`).all()
  // a column as people name it: its heading, matched without regard to case or spaces
  const col = (name, label) => {
    if (name == null || name === '') return null
    const hit = columns.find(c => norm(c.header) === norm(name)) || columns.find(c => norm(c.name) === norm(name))
    if (!hit) throw new Error(`"${doc.title}" has no column "${name}" (${label}); its columns are ${columns.map(c => c.header).join(', ')}`)
    return hit.name
  }
  return { doc, rows, col }
}

export function compareWithHumanCodes({ store, project, cid = null, user, input }) {
  const set = setOf(store, Number(input.coding_set))
  if (!set) throw new Error(`no coding set with id ${input.coding_set}`)
  const answers = store.codingAnswers(set.id)
  if (!answers.length) throw new Error('that coding set has no answers yet: run its trial first')
  if (Number(input.human_codes) === set.sheet_doc_id) throw new Error('the human codes must be a sheet of their own, not the sheet that was coded')
  const human = sheetRows(store, Number(input.human_codes), 'human codes')
  const docCol = human.col(input.document_column, 'the document')
  const long = input.question_column != null
  const qCol = long ? human.col(input.question_column, 'the question') : null
  const cCol = long ? human.col(input.code_column, 'the code') : null
  if (long && !cCol) throw new Error('with question_column, give code_column too')
  const wide = long ? null : Object.entries(input.columns || {})
  if (!long && !wide.length) throw new Error('say where the human codes are: question_column and code_column, or columns (a column for each field)')
  const fieldOf = q => set.fields.find(f => norm(f.name) === norm(q) || norm(f.label) === norm(q))
  if (wide) for (const [f] of wide) if (!fieldOf(f)) throw new Error(`"${f}" is not a field of this set; its fields are ${set.fields.map(x => x.name).join(', ')}`)
  const wideCols = wide ? wide.map(([f, c]) => [fieldOf(f).name, human.col(c, `the field ${f}`)]) : null

  // which coded row a human row is about: by the document's title, file name or id; for a coded sheet, by a column of it
  const byKey = new Map()
  if (set.source === 'sheet') {
    const coded = sheetRows(store, set.sheet_doc_id, 'coded rows')
    const mCol = input.match_column ? coded.col(input.match_column, 'the match') : null
    const bySheetRow = new Map(coded.rows.map(r => [r._row, r]))
    for (const a of answers) {
      const r = bySheetRow.get(a.row)
      for (const k of [String(a.row), mCol ? r?.[mCol] : null].map(norm).filter(Boolean)) if (!byKey.has(k)) byKey.set(k, a)
    }
  } else for (const a of answers) { const d = store.document(a.doc_id); for (const k of d ? docKeys(d) : [String(a.doc_id)]) if (!byKey.has(k)) byKey.set(k, a) }

  const codes = new Map()  // answer id -> { field: human code }
  const unmatched = new Set(), unknownQuestions = new Set()
  for (const r of human.rows) {
    const key = norm(r[docCol])
    if (!key) continue
    const a = byKey.get(key)
    if (!a) { unmatched.add(String(r[docCol]).trim()); continue }
    if (!codes.has(a.id)) codes.set(a.id, {})
    const put = (field, v) => { if (v !== null && v !== undefined && String(v).trim() !== '') codes.get(a.id)[field] = String(v).trim() }
    if (long) { const f = fieldOf(r[qCol]); if (!f) { if (norm(r[qCol])) unknownQuestions.add(String(r[qCol]).trim()); continue } put(f.name, r[cCol]) }
    else for (const [field, c] of wideCols) put(field, r[c])
  }
  if (!codes.size) throw new Error(`none of the ${human.rows.length} rows of "${human.doc.title}" names a ${set.source === 'sheet' ? 'row' : 'document'} of this set by its ${set.source === 'sheet' ? 'row number or match_column' : 'title, file name or id'}${unmatched.size ? `; for example "${[...unmatched][0]}"` : ''}`)

  // the points: every coded row and every field
  const points = []
  for (const a of answers) {
    for (const f of set.fields) {
      const h = codes.get(a.id)?.[f.name] ?? null
      const m = a.status === 'answered' ? a.values[f.name] || {} : {}
      const mv = m.value ?? null
      let outcome
      if (h === null) outcome = 'no_human'
      else if (mv === null) outcome = 'no_answer'
      else if (f.kind === 'text') outcome = 'to_read'
      else if (f.kind === 'number') { const n = Number(h.replace(/,/g, '')); outcome = Number.isFinite(n) && n === Number(mv) ? 'agree' : 'differ' }
      else outcome = norm(h) === norm(mv) ? 'agree' : 'differ'
      points.push({ answer_id: a.id, doc_id: a.doc_id, row: a.row, label: a.label, field: f.name, question: f.label, human: h, machine: mv,
        quote: m.quote || null, page: m.page ?? null, found: m.found || null, outcome })
    }
  }
  const counts = Object.fromEntries(Object.keys(OUTCOMES).map(k => [k, points.filter(p => p.outcome === k).length]))
  const vid = store.addValidation({ set_id: set.id, sheet_doc_id: human.doc.id, spec: { input, unmatched: [...unmatched].slice(0, 50), unmatched_count: unmatched.size, unknown_questions: [...unknownQuestions].slice(0, 20) },
    counts, created_by: user?.name || 'Researcher' }, points)
  return { vid, set, human: human.doc, counts, points: points.length, unmatched: [...unmatched], unknownQuestions: [...unknownQuestions] }
}

// the comparison as a table output: its query reads the stored points, so "Run it again" shows the same comparison
export const comparisonQuery = vid => `SELECT label AS "Document", question AS "Question", human AS "Human code", machine AS "Machine code",
  quote AS "Quote", page AS "Page", CASE outcome ${Object.entries(OUTCOMES).map(([k, w]) => `WHEN '${k}' THEN '${w}'`).join(' ')} END AS "What happened"
FROM validation_points WHERE validation_id = ${Number(vid)} ORDER BY sort`
export async function comparisonOutput({ store, cid, vid, title, created_by }) {
  const r = await runQuery(store, comparisonQuery(vid))
  if (r.error) throw new Error(r.error)
  return store.addOutput({ kind: 'table', title, spec: { query: comparisonQuery(vid), comparison: vid }, result: r.result, conversation_id: cid, created_by })
}
// the counts, from a comparison output's rows (its last column says what happened)
export function comparisonCounts(result) {
  const k = result.columns.indexOf('What happened')
  const words = Object.fromEntries(Object.entries(OUTCOMES).map(([o, w]) => [w, o]))
  const counts = Object.fromEntries(Object.keys(OUTCOMES).map(o => [o, 0]))
  for (const r of result.rows) if (words[r[k]]) counts[words[r[k]]]++
  return counts
}
