// The FDA study's 2026 reports as recipes (lib/research/recipes.mjs): the two spreadsheets behind
// ola.cx/fda-study/reports/2026, made from the sheets ops/import-fda-study.mjs loads into a project (drugs, trials,
// drug_trials). The originals were written by hilma's apps/fda-study/ingest/year2026/report.py ("FDA novel drugs
// 2026.xlsx": Drugs 2026, Studies, How it was made) and classic_sheet.py ("Robert's layout": the 2016-2024 sheet's 75
// columns, one row per study and one row per drug). Same tabs, columns and counting rules. What the loaded sheets
// do not hold is left empty or rebuilt from what they do hold; NOTE says which, and goes into the notes tab.
// No study data here: only the queries.
import { runQuery } from '../outputs.mjs'
const SHEET = key => `FDA study database: ${key}`
const NEEDS = { drugs: ['id', 'name', 'approval_year', 'listed_approval_date', 'trial_search'], trials: ['nct_id', 'primary_completion_date', 'allocation'], drug_trials: ['drug_id', 'nct_id', 'in_search'] }

function sheets(store) {
  const out = {}
  for (const key of ['drugs', 'trials', 'drug_trials']) {
    const d = store.db.prepare("SELECT sheet_table, columns FROM documents WHERE kind = 'table' AND filename = ? AND sheet_table IS NOT NULL ORDER BY id LIMIT 1").get(SHEET(key))
    if (!d) return null
    const cols = new Set(JSON.parse(d.columns || '[]').map(c => c.name))
    if (NEEDS[key].some(c => !cols.has(c))) return null
    out[key] = d.sheet_table
  }
  return out
}
const needSheets = store => {
  const t = sheets(store)
  if (!t) throw new Error("this project's library does not hold the FDA study's sheets (drugs, trials, drug_trials) as ops/import-fda-study.mjs loads them")
  return t
}

// a date as report.py reads it: a month with no day is the first of the month
const day = c => `(CASE WHEN length(${c}) = 7 THEN ${c} || '-01' ELSE substr(${c}, 1, 10) END)`
// 1 = on or before the approval, 2 = after it, empty = no date (the 2016-2024 sheet's own coding)
const side = c => `(CASE WHEN date(${day(c)}) IS NULL THEN NULL WHEN date(${day(c)}) <= s_approved THEN 1 ELSE 2 END)`
const gap = (a, b) => `CAST(round(julianday(date(${day(a)})) - julianday(date(${day(b)}))) AS INTEGER)`
// Python's quote_plus for the characters a search holds, so the address is the one report.py wrote
const plus = c => [['%', '%25'], ['+', '%2B'], ['&', '%26'], ['=', '%3D'], ['#', '%23'], ['?', '%3F'], ['/', '%2F'], [',', '%2C'], [':', '%3A'], [';', '%3B'],
  ['"', '%22'], ["'", '%27'], ['(', '%28'], [')', '%29'], ['[', '%5B'], [']', '%5D'], ['<', '%3C'], ['>', '%3E'], ['|', '%7C'], [' ', '+']]
  .reduce((e, [a, b]) => `replace(${e}, '${a.replace(/'/g, "''")}', '${b}')`, `coalesce(${c}, '')`)

// the drugs of 2026 (d), each of their studies (s), and each drug's counts (c)
function base(t) {
  const split = "instr(trial_search, ' | Other terms: ')"
  return `WITH d AS (
  SELECT id AS d_id, name AS d_name, active_ingredient AS d_ingredient, coalesce(listed_approval_date, approval_date) AS d_approved, indication AS d_use,
    CASE WHEN ${split} > 0 THEN substr(trial_search, 12, ${split} - 12) END AS d_condition,
    CASE WHEN ${split} > 0 THEN substr(trial_search, ${split} + 16) END AS d_terms,
    boxed_at_approval AS d_boxed, withdrawn AS d_withdrawn, ac_vote AS d_ac_vote, ac_notes AS d_ac_notes, ac_source AS d_ac_source,
    ROW_NUMBER() OVER (ORDER BY coalesce(listed_approval_date, approval_date), id) AS d_order
  FROM ${t.drugs} WHERE approval_year = 2026),
s0 AS (
  SELECT d.*, d_approved AS s_approved, x.* FROM d JOIN ${t.drug_trials} dt ON dt.drug_id = d.d_id AND dt.in_search = 1 JOIN ${t.trials} x ON x.nct_id = dt.nct_id),
s AS (
  SELECT s0.*, ${side('primary_completion_date')} AS s_pc, ${side('completion_date')} AS s_cc, ${side('results_first_posted')} AS s_rp,
    CASE WHEN allocation = 'RANDOMIZED' THEN 1 ELSE 0 END AS s_rct,
    ${gap('results_first_posted', 'primary_completion_date')} AS s_days_pc, ${gap('results_first_posted', 'completion_date')} AS s_days_cc,
    ROW_NUMBER() OVER (PARTITION BY d_id ORDER BY coalesce(primary_completion_date, '9999'), nct_id) AS s_n
  FROM s0),
c AS (
  SELECT d_id AS c_id, count(*) AS n,
    sum(s_pc = 1) AS pc1, sum(s_pc = 2) AS pc2, sum(s_cc = 1) AS cc1, sum(s_cc = 2) AS cc2, sum(s_rp = 1) AS rp1, sum(s_rp = 2) AS rp2,
    sum(s_rct) AS rct, sum(s_rct AND s_pc = 1) AS rpc1, sum(s_rct AND s_pc = 2) AS rpc2, sum(s_rct AND s_cc = 1) AS rcc1, sum(s_rct AND s_cc = 2) AS rcc2,
    sum(s_rct AND s_rp = 1) AS rrp1, sum(s_rct AND s_rp = 2) AS rrp2
  FROM s GROUP BY d_id)`
}
const q = name => `"${name.replace(/"/g, '""')}"`
const select = cols => cols.map(([h, e]) => `${e ?? 'NULL'} AS ${q(h)}`).join(',\n  ')

const DRUG = [['Year', '2026'], ['Approval Order', 'd_order'], ['Drug Name', 'd_name'], ['Active Ingredient', 'd_ingredient'], ['Approval Date', 'd_approved']]
const SEARCH = [['Used for (directly from FDA website)', 'd_use'], ['Used for search terms in clinicaltrials.gov', 'd_condition'], ['Drug name search terms in clinicaltrials.gov', 'd_terms']]
const COUNTS = [['NumberOfTrials', 'n'], ['NumPrimCompBeforeApproved', 'pc1'], ['NumPrimCompAfterApproved', 'pc2'], ['NumCompBeforeApproved', 'cc1'], ['NumCompAfterApproved', 'cc2'],
  ['NumResultsPostedBefore', 'rp1'], ['NumResultsPostedAfter', 'rp2'], ['NumberOfRCT', 'rct'], ['NumPrimCompBeforeApprovedRCT', 'rpc1'], ['NumPrimCompAfterApprovedRCT', 'rpc2'],
  ['NumCompBeforeApprovedRCT', 'rcc1'], ['NumCompAfterApprovedRCT', 'rcc2'], ['NumResultsPostedBeforeRCT', 'rrp1'], ['NumResultsPostedAfterRCT', 'rrp2']].map(([h, e]) => [h, `coalesce(${e}, 0)`])
const bars = c => `nullif(replace(${c}, ' | ', '|'), '')`
const design = `nullif(trim(coalesce('Allocation: ' || allocation || ' | ', '') || coalesce('Intervention Model: ' || intervention_model || ' | ', '') || coalesce('Masking: ' || masking || ' | ', '') || coalesce('Primary Purpose: ' || primary_purpose || ' | ', ''), ' |'), '')`
// the columns of clinicaltrials.gov's own CSV download, in its order, from the trials sheet (null: not in it)
const STUDY = [['NCT Number', 'nct_id'], ['Study Title', 'title'], ['Study URL', "'https://clinicaltrials.gov/study/' || nct_id"], ['Acronym', 'acronym'], ['Study Status', 'status'],
  ['Brief Summary', 'brief_summary'], ['Study Results', "CASE WHEN has_results = 1 THEN 'YES' ELSE 'NO' END"], ['Conditions', bars('conditions')], ['Interventions', bars('interventions')],
  ['Primary Outcome Measures', bars('primary_outcomes')], ['Secondary Outcome Measures', bars('secondary_outcomes')], ['Other Outcome Measures'], ['Sponsor', 'sponsor'],
  ['Collaborators', bars('collaborators')], ['Sex'], ['Age'], ['Phases', 'phases'], ['Enrollment', 'enrollment'], ['Funder Type', 'sponsor_class'], ['Study Type', 'study_type'],
  ['Study Design', design], ['Other IDs'], ['Start Date', 'start_date'], ['Primary Completion Date', 'primary_completion_date'], ['Completion Date', 'completion_date'],
  ['First Posted', 'first_posted'], ['Results First Posted', 'results_first_posted'], ['Last Update Posted', 'last_update_posted'], ['Locations'], ['Study Documents']]
const STUDY_EXTRA = [['Study Design Filtered', "CASE WHEN s_rct = 1 THEN 'Randomized' END"], ['PrimCompBeforeAfterApproved', 's_pc'], ['CompBeforeAfterApproved', 's_cc'],
  ['ResultsPostedBeforeAfterApproved', 's_rp'], ['DaysFromPostedToPrimComp', 's_days_pc'], ['DaysFromPostedToComp', 's_days_cc']]
const pick = (list, h) => list.find(c => c[0] === h)

// what the loaded sheets cannot give, said once for the notes tab and the agent
export const NOTE = [
  'Rebuilt in The Workshop from the project\'s sheets drugs, trials and drug_trials, with the counting rules of the original. The trials sheet does not hold every column of clinicaltrials.gov\'s download, so Sex, Age, Other IDs, Locations, Study Documents and Other Outcome Measures are empty; Primary and Secondary Outcome Measures give each measure with its time frame but not its description; Study Design is put together from allocation, intervention model, masking and primary purpose (masking without who is masked, nothing for observational studies).',
  'The search details are not in the sheets either: Found by the ingredient name (alone), Found without the condition and the Note are empty. Drugs approved on the same day are in alphabetical order; FDA\'s list has its own order for them.',
]

async function counts(store, t) {
  const r = await runQuery(store, `${base(t)} SELECT (SELECT count(*) FROM d) AS drugs, (SELECT count(*) FROM s) AS pairs, (SELECT count(DISTINCT nct_id) FROM s) AS studies,
    (SELECT count(DISTINCT nct_id) FROM s WHERE has_results = 1) AS posted`)
  if (r.error) throw new Error(r.error)
  const [drugs, pairs, studies, posted] = r.result.rows[0]
  return { drugs, pairs, studies, posted }
}

const REPORT = {
  title: 'FDA novel drugs 2026',
  what: 'the FDA study\'s 2026 report: Drugs 2026 (one row per drug with its study counts), Studies (one row per drug and study) and How it was made',
  fits: store => !!sheets(store),
  async build(store) {
    const t = needSheets(store), n = await counts(store, t)
    const drugs = `${base(t)}
SELECT ${select([...DRUG, ...SEARCH, ...COUNTS, ['Found by the ingredient name alone'], ['Found without the condition'], ['Note'],
  ['The search on clinicaltrials.gov', `'https://clinicaltrials.gov/search?cond=' || ${plus('d_condition')} || '&term=' || ${plus('d_terms')}`]])}
FROM d LEFT JOIN c ON c.c_id = d.d_id ORDER BY d_order`
    const studies = `${base(t)}
SELECT ${select([...DRUG, ...STUDY, ...STUDY_EXTRA, ['Found by the ingredient name']])}
FROM s ORDER BY d_order, s_n`
    return {
      title: this.title,
      tabs: [{ name: 'Drugs 2026', query: drugs, freeze_columns: 3 }, { name: 'Studies', query: studies, freeze_columns: 3, link_from: { 'NCT Number': 'Study URL' } }],
      about_name: 'How it was made',
      about: [
        'How this was made',
        `The drugs are the ${n.drugs} novel drugs of 2026 in the project's FDA study, each with the studies its search on clinicaltrials.gov returned (by the condition in FDA's approved use and the drug's names): ${n.studies} different studies and ${n.pairs} drug-and-study rows. A study of two of these drugs is on two rows. ${n.posted} of the studies have posted results.`,
        'The counts are the ones in the 2016-2024 sheet, under the same names. A date counts as before when it is on or before the drug\'s approval date, coded 1. After is coded 2. A date with no day is read as the first of the month. A study with no such date is in neither count, so before and after can add up to less than the number of trials. A date still in the future, such as a planned completion, counts as after.',
        'RCT means the study\'s allocation is RANDOMIZED.',
        'DaysFromPostedToPrimComp is the number of days from the primary completion date to the day results were first posted. DaysFromPostedToComp is the same, counted from the completion date.',
        ...NOTE,
      ].join('\n'),
    }
  },
}

const HEAD = [...DRUG, ...SEARCH, ['Number of trials in approval'], ['In FDA approval'], ['Comment'], ['Rank'],
  ...['NCT Number', 'Study Title', 'Study URL', 'Acronym', 'Study Status', 'Brief Summary', 'Study Results', 'Conditions', 'Interventions', 'Primary Outcome Measures',
    'Secondary Outcome Measures', 'Other Outcome Measures', 'Sponsor', 'Collaborators', 'Sex', 'Age', 'Phases', 'Enrollment', 'Funder Type'].map(h => pick(STUDY, h)),
  ['Funder Type Filtered'], pick(STUDY, 'Study Type'), pick(STUDY, 'Study Design'), pick(STUDY_EXTRA, 'Study Design Filtered'), ['Study Randomized'],
  ...['Other IDs', 'Start Date', 'Primary Completion Date', 'Completion Date', 'First Posted', 'Results First Posted', 'Last Update Posted', 'Locations', 'Study Documents'].map(h => pick(STUDY, h)),
  ['URL'], ['Cost'], ['Highlighted'], ...STUDY_EXTRA.filter(c => c[0] !== 'Study Design Filtered'), ...COUNTS,
  ['Drug Name', 'd_name'], ['boxed warning', 'd_boxed'], ['Withdrawn', 'coalesce(d_withdrawn, 0)'], [''], ['Drug Name', 'd_name'],
  ['Advisory Committee Vote', 'd_ac_vote'], ['Advisory Committee Notes', 'd_ac_notes'], ['AC Source', 'd_ac_source']]
if (HEAD.length !== 75) throw new Error(`the 2016-2024 layout has 75 columns, not ${HEAD.length}`)

const LAYOUT = {
  title: "FDA novel drugs 2026, Robert's layout",
  what: 'the 2026 drugs in the 2016-2024 sheet\'s 75 columns: One row per study, and One row per drug (the drug\'s first study by primary completion on its row)',
  fits: store => !!sheets(store),
  async build(store) {
    const t = needSheets(store)
    const rows = where => `${base(t)}
SELECT ${select(HEAD)}
FROM s JOIN c ON c.c_id = s.d_id${where} ORDER BY d_order, s_n`
    return {
      title: this.title,
      tabs: [{ name: 'One row per study', query: rows(''), freeze_columns: 3, link_from: { 'NCT Number': 'Study URL' } },
        { name: 'One row per drug', query: rows(' WHERE s_n = 1'), freeze_columns: 3, link_from: { 'NCT Number': 'Study URL' } }],
    }
  },
}

export const FDA_RECIPES = { 'fda-2026': REPORT, 'fda-2026-layout': LAYOUT }
