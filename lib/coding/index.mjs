// Coding documents, as a component any project type can use (docs/BUILDER.md, component 3; Luke, Dec 17: "the key is
// to keep these components clearly articulated and modular"). This file is its one door, in the shape of
// lib/fideaux.mjs:
//   a. a type's agent offers the tools: spread TOOLS into its tools, and put GUIDE in its system prompt;
//   b. it sends a tool call to run(name, input, ctx) when has(name), with ctx = { store, project, user, cid,
//      proposals: [], jobs: [], made: [] }; shows STEP_NOTE[name](input) as the step, ERROR_LINE[name] when it fails,
//      and meters the round under USAGE_STEP[name] when it names one;
//   c. register() is called once when the server starts (the job runner for kind 'code').
// Code with no model in the loop calls proposeCoding, proposeRest and startCoding (lib/coding/coding.mjs) directly.
// A proposal of kind 'coding' is shown with approve and decline buttons on Researcher's conversation page; another
// type shows its proposals on its own page.
import { registerRunner, placeInLine } from '../jobs.mjs'
import { CODING_MAX_ROWS, CODING_TRIAL_ROWS, CODING_MAX_FIELDS } from '../config.mjs'
import { compareWithHumanCodes, comparisonOutput, comparisonCounts, OUTCOMES, RULE } from './validate.mjs'
import { proposeCoding, proposeRest, startCoding, runCoding, setOf, codingCsv, codingQuery, codingTable, cleanFields, FIELD_KINDS } from './coding.mjs'

export { compareWithHumanCodes, comparisonOutput, comparisonCounts, OUTCOMES, RULE }
export { proposeCoding, proposeRest, startCoding, setOf, codingCsv, codingQuery, codingTable, cleanFields, FIELD_KINDS }
// the comparisons made of a set, as outputs: [{ id, title }]
export const comparisonsOf = (store, setId) => store.db.prepare(`SELECT o.id, o.title FROM outputs o JOIN validations v ON v.id = json_extract(o.spec, '$.comparison') WHERE v.set_id = ? ORDER BY o.id`).all(setId)
export const register = () => registerRunner('code', runCoding)

// ---- what an agent's system prompt needs to use the tools well
// for coding (propose_coding, start_coding) and for validation (compare_with_human_codes); GUIDE is both, for an agent
// that offers all three
export const CODING_GUIDE = `When the person wants the same questions answered for many documents or many rows of a sheet (which laws each document names, a rating on a scale, a label with the quote it rests on), offer to code them: propose it (propose_coding) with the instruction, the fields of the answer (a label from a list, a number in a range, yes or no, short text) and, for documents, whether each answer must quote its passage. Claude answers each row on its own, one call per row, with no other tools. The app runs a trial on the first ${CODING_TRIAL_ROWS} rows once a member approves the proposal (start_coding); show them what the trial found and what to change, then propose the rest of the set (propose_coding with rest_of) and start it once approved. Quotes are checked against the document by the app.`
export const VALIDATION_GUIDE = `A sheet that holds codes people made is never coded and never shown to the coding calls; when the person has one, compare the set with it (compare_with_human_codes) and show them the counts and the differences.`
export const GUIDE = `${CODING_GUIDE} ${VALIDATION_GUIDE}`

// ---- the tools an agent offers
const FIELD = { type: 'object', properties: {
  name: { type: 'string', description: 'A short name, lower case, e.g. "names_a_court"' },
  label: { type: 'string', description: 'The question as people will read it, e.g. "Names a court"' },
  kind: { type: 'string', enum: Object.keys(FIELD_KINDS), description: 'label: one of a list of options; number: a number, optionally in a range; yes_no: yes or no; text: a few words' },
  options: { type: 'array', items: { type: 'string' }, description: 'For a label: the options, 2 to 30' },
  min: { type: 'number', description: 'For a number: the smallest allowed' },
  max: { type: 'number', description: 'For a number: the largest allowed' },
  about: { type: 'string', description: 'How to decide, in a sentence or two' },
}, required: ['name', 'label', 'kind'], additionalProperties: false }

// the tools of coding, then of validation; TOOLS is both, in that order
export const CODING_TOOLS = [
  { name: 'propose_coding', description: `Propose coding many documents, or the rows of a sheet, with the same questions: one call to Claude per row, answered in fixed fields. Shown with approve and decline buttons and what it will cost; a member's approval lets the trial on the first ${CODING_TRIAL_ROWS} rows start (start_coding). At most ${CODING_MAX_ROWS.toLocaleString('en-US')} rows and ${CODING_MAX_FIELDS} fields. After the trial, propose the rest of the set with rest_of alone (and why).`,
    input_schema: { type: 'object', properties: {
      rest_of: { type: 'integer', description: 'Only after a trial: the id of the set (the proposal of the trial); proposes its rows not coded yet' },
      title: { type: 'string', description: 'A short name for the set, e.g. "Courts named in the statutes"' },
      instruction: { type: 'string', description: 'What to look for in each row, written for this project: the question, what counts, what to leave out. Several paragraphs if needed.' },
      fields: { type: 'array', items: FIELD, description: 'The answer, field by field' },
      quote: { type: 'boolean', description: 'Only for documents: each answer quotes the passage it rests on, and the app checks the quote' },
      documents: { type: 'object', description: 'The rows as documents: all of them (spreadsheets are left out), those matching a search, or a list of ids', properties: {
        all: { type: 'boolean' }, search: { type: 'string', description: 'Words every chosen document must contain somewhere' }, ids: { type: 'array', items: { type: 'integer' } } }, additionalProperties: false },
      sheet: { type: 'object', description: 'The rows as the rows of a sheet in the library', properties: {
        table: { type: 'integer', description: 'The id of the spreadsheet document' }, rows: { type: 'string', description: 'Optional: which rows, e.g. "2-41"; row 1 is the headings' } }, required: ['table'], additionalProperties: false },
      why: { type: 'string', description: 'One sentence on why, in the person\'s terms' },
    }, required: ['why'], additionalProperties: false } },
  { name: 'start_coding', description: 'Start a coding a member approved: the trial on its first rows, or the rest of the set. Runs in the background; you get a note when it ends, with the results as a table.',
    input_schema: { type: 'object', properties: { proposal: { type: 'integer', description: 'The id of the approved proposal' } }, required: ['proposal'], additionalProperties: false } },
]
export const VALIDATION_TOOLS = [{ name: 'compare_with_human_codes', description: 'Compare a coding set\'s answers with codes people made on the same documents, from a sheet in the library. Makes a table among the outputs: how many points (a document and a question) agree, differ, the machine could not answer, or have no human code, and one row per point grouped by document. No model is called. Give the sheet\'s columns by their headings: the one naming the document (its title or file name), and either question_column and code_column (one row per document and question) or columns (one column per field).',
  input_schema: { type: 'object', properties: {
    coding_set: { type: 'integer', description: 'The id of the coding set (the proposal of its trial)' },
    human_codes: { type: 'integer', description: 'The id of the sheet of human codes' },
    document_column: { type: 'string', description: 'The heading of the column that names the document (or, for a coded sheet, the row)' },
    question_column: { type: 'string', description: 'Long form: the heading of the column that names the question (a field\'s name or label)' },
    code_column: { type: 'string', description: 'Long form: the heading of the column with the human code' },
    columns: { type: 'object', additionalProperties: { type: 'string' }, description: 'Wide form: for each field\'s name, the heading of the column with its human code' },
    match_column: { type: 'string', description: 'Only when the coded rows are a sheet\'s: a column of that sheet whose values the document column holds (else row numbers)' },
    title: { type: 'string', description: 'Optional: a title for the comparison' },
  }, required: ['coding_set', 'human_codes', 'document_column'], additionalProperties: false } }]
export const TOOLS = [...CODING_TOOLS, ...VALIDATION_TOOLS]
const NAMES = new Set(TOOLS.map(t => t.name))
export const has = name => NAMES.has(name)

export const STEP_NOTE = {
  propose_coding: i => i.rest_of != null ? 'Proposed coding the rest of the set.' : 'Proposed coding the documents.',
  start_coding: () => 'Started the coding.',
  compare_with_human_codes: () => 'Compared the coding with the human codes.',
}
export const ERROR_LINE = {
  propose_coding: 'Could not propose the coding.',
  start_coding: 'The coding could not start.',
  compare_with_human_codes: 'Could not compare the coding with the human codes.',
}
export const USAGE_STEP = {}

// ---- the tools' handlers: the result a model gets, or an Error with the reason
export async function run(name, input, ctx) {
  const { store, cid, user, project } = ctx
  switch (name) {
    case 'propose_coding': {
      if (input.rest_of != null) {
        const r = proposeRest({ store, project, cid, set: Number(input.rest_of), why: input.why })
        ctx.proposals.push(r.id)
        return { proposed: { id: r.id, title: r.title, rows: r.count, claude_tokens_estimate: r.estimate }, note: 'It is shown with approve and decline buttons. Start it with start_coding once a member approves it.' }
      }
      const r = proposeCoding({ store, project, cid, input })
      ctx.proposals.push(r.id)
      return { proposed: { id: r.id, set: r.id, title: r.title, rows: r.count, trial_rows: r.trial, claude_tokens_estimate: r.estimate },
        note: `It is shown with the instruction, the fields and approve and decline buttons. Once a member approves it, start the trial with start_coding. The set's id (for rest_of) is ${r.id}.` }
    }
    case 'start_coding': {
      const { job, rows } = startCoding({ store, project, user, cid, proposal: Number(input.proposal) })
      ctx.jobs.push(job.n)
      const line = placeInLine(job)
      return { started: true, job: job.n, rows, status: job.status === 'waiting' ? 'waiting for an owner to approve it, because it is large' : 'queued', jobs_ahead_in_line: line.ahead,
        note: 'It runs in the background; the people see each row on the job page. You get a note when it ends.' }
    }
    case 'compare_with_human_codes': {
      const c = compareWithHumanCodes({ store, project, cid, user, input })
      const title = String(input.title || '').trim().slice(0, 200) || `${c.set.title}: machine and human codes`
      const id = await comparisonOutput({ store, cid, vid: c.vid, title, created_by: user?.name || 'Researcher' })
      const o = store.output(id)
      ctx.made.push(o)
      return { output: id, title, points: c.points, ...Object.fromEntries(Object.entries(c.counts).map(([k, n]) => [OUTCOMES[k].replace(/ /g, '_'), n])),
        human_rows_matching_no_document: c.unmatched.length, examples: c.unmatched.slice(0, 5), questions_not_in_the_set: c.unknownQuestions,
        note: `It is output ${id}, shown in the conversation with the counts and the table. Say what the numbers are in one or two sentences; do not repeat the table.` }
    }
  }
  throw new Error(`unknown tool ${name}`)
}
