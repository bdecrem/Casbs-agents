// clinicaltrials.gov's API (version 2), as a source any project's code can use: the studies a search finds, page by page,
// one study by its number, and a study's main fields as one flat row. No model.
//
// It is an API, so it is asked the way Fideaux asks the other lookup services (papers.mjs): at the site's own rate, not
// read like a web page. One request at a time for the whole server, at least GAP_MS apart (the site's robots.txt asks for
// a second between requests; its API is documented at about 50 requests a minute per address). A 403, 429 or 503 stops
// the caller: it is thrown as Refused, never worked around. The User-Agent is the fetcher's generic one.
//
//   studies({ intr, cond, term, updatedSince, pageSize })  async iterator of study records, as the site gives them
//   study(nct)                                              one study's record, or null when there is none
//   trialRow(record)                                        the main fields, named as the FDA study's trials table
import { checkUrl, request, Refused, NotGot, USER_AGENT } from '../fetcher.mjs'
import { FDA_SOURCES_URL } from '../../config.mjs'

const BASE = FDA_SOURCES_URL ? `${FDA_SOURCES_URL}/ctgov/api/v2/studies` : 'https://clinicaltrials.gov/api/v2/studies'
const GAP_MS = FDA_SOURCES_URL ? 0 : 1300
const MAX_BYTES = 150e6          // a page of 100 studies with posted results can be large
let next = 0                      // when the next request may go, for the whole server

const wait = ms => new Promise(r => setTimeout(r, ms))
async function turn() {
  for (;;) {
    const now = Date.now()
    if (next <= now) { next = now + GAP_MS; return }
    await wait(next - now)
  }
}

// one GET, answered as JSON; null for 404. A network fault or a 5xx other than 503 is tried twice more, after a pause.
async function getJson(url) {
  for (let attempt = 0; ; attempt++) {
    await turn()
    let r
    try { r = await request(await checkUrl(url), MAX_BYTES, { Accept: 'application/json', 'User-Agent': USER_AGENT }) }
    catch (e) {
      if (attempt < 2 && e instanceof NotGot) { await wait(3000 * (attempt + 1)); continue }
      throw e
    }
    if ([403, 429, 503].includes(r.status)) throw new Refused(`clinicaltrials.gov answered ${r.status}${r.status === 429 ? ' (asked us to slow down)' : ''}, so the work there stopped`)
    if (r.status === 404) return null
    if (r.status >= 500 && attempt < 2) { await wait(3000 * (attempt + 1)); continue }
    if (r.status !== 200) throw new NotGot(`clinicaltrials.gov answered ${r.status}`)
    if (r.cut) throw new NotGot('clinicaltrials.gov sent more than the limit for one page')
    try { return JSON.parse(r.body.toString('utf8')) } catch { throw new NotGot('clinicaltrials.gov sent something that is not JSON') }
  }
}

// a search: intr (the interventions field), cond (the condition field), term (any field), each in the site's own
// syntax; updatedSince (YYYY-MM-DD) keeps only records changed on or after that day
export async function* studies({ intr = null, cond = null, term = null, updatedSince = null, pageSize = 100 }) {
  if (!intr && !cond && !term) throw new Error('a search needs an intervention, a condition or terms')
  let token = null
  for (;;) {
    const p = new URLSearchParams()
    if (intr) p.set('query.intr', intr)
    if (cond) p.set('query.cond', cond)
    if (term) p.set('query.term', term)
    if (updatedSince) p.set('filter.advanced', `AREA[LastUpdatePostDate]RANGE[${updatedSince},MAX]`)
    p.set('pageSize', String(pageSize))
    if (token) p.set('pageToken', token)
    const page = await getJson(`${BASE}?${p}`)
    for (const s of page?.studies || []) yield s
    token = page?.nextPageToken
    if (!token) return
  }
}

export const study = nct => /^NCT\d{8}$/.test(nct) ? getJson(`${BASE}/${nct}`) : Promise.resolve(null)

const dateOf = (m, k) => m?.[k]?.date ?? null
// as the study's Python loader joined them (an empty name stays an empty part), so an unchanged record reads the same
const joined = (list, f) => (list || []).map(f).join(' | ') || null

// a record's main fields (the FDA study's trials table, ingest/common.py save_trial in hilma): null without a number
export function trialRow(s) {
  const p = s?.protocolSection || {}
  const ident = p.identificationModule || {}, status = p.statusModule || {}, design = p.designModule || {}
  const spons = p.sponsorCollaboratorsModule || {}, out = p.outcomesModule || {}, info = design.designInfo || {}
  if (!ident.nctId) return null
  const measures = k => joined(out[k], o => `${o.measure || ''}${o.timeFrame ? ` (${o.timeFrame})` : ''}`)
  return {
    nct_id: ident.nctId, title: ident.briefTitle ?? null, official_title: ident.officialTitle ?? null, acronym: ident.acronym ?? null,
    status: status.overallStatus ?? null, why_stopped: status.whyStopped ?? null, study_type: design.studyType ?? null,
    phases: (design.phases || []).join('|') || null, allocation: info.allocation ?? null, intervention_model: info.interventionModel ?? null,
    masking: info.maskingInfo?.masking ?? null, primary_purpose: info.primaryPurpose ?? null,
    enrollment: design.enrollmentInfo?.count ?? null, enrollment_type: design.enrollmentInfo?.type ?? null,
    sponsor: spons.leadSponsor?.name ?? null, sponsor_class: spons.leadSponsor?.class ?? null,
    collaborators: joined(spons.collaborators, c => c.name || ''),
    start_date: dateOf(status, 'startDateStruct'), primary_completion_date: dateOf(status, 'primaryCompletionDateStruct'),
    completion_date: dateOf(status, 'completionDateStruct'), first_posted: dateOf(status, 'studyFirstPostDateStruct'),
    results_first_posted: dateOf(status, 'resultsFirstPostDateStruct'), last_update_posted: dateOf(status, 'lastUpdatePostDateStruct'),
    has_results: s.hasResults ? 1 : 0,
    conditions: joined(p.conditionsModule?.conditions, c => c),
    interventions: joined(p.armsInterventionsModule?.interventions, i => `${i.type || ''}: ${i.name || ''}`),
    primary_outcomes: measures('primaryOutcomes'), secondary_outcomes: measures('secondaryOutcomes'),
    brief_summary: p.descriptionModule?.briefSummary ?? null,
  }
}
