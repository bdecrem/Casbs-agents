// FDA's own published lists and files, as a source any project's code can use. No model. Fetching is the caller's
// polite fetcher (fetcher.mjs: robots.txt kept to, a pause per site, a refusal stops the site); this file knows where
// the files are and how to read them.
//
//   novelApprovalsUrl(year), novelApprovals(html)   the year's Novel Drug Approvals page and its table
//   COMPILATION_URL, compilation(xlsx)              every new molecular entity and new biologic since 1985 (CDER)
//   DRUGSFDA_URL, drugsFda(zip)                     openFDA's drugs@FDA file: every application, its submissions, its documents
//   packageFiles(html, base)                        the PDFs a Drugs@FDA review package's contents page lists
//   REVIEW_KINDS                                    the kinds of file in a review package, by the suffix FDA gives them
import { readXlsx, unzip } from '../ingest.mjs'
import { FDA_SOURCES_URL } from '../../config.mjs'

const FDA = FDA_SOURCES_URL ? `${FDA_SOURCES_URL}/fda` : 'https://www.fda.gov'
export const novelApprovalsUrl = year => `${FDA}/drugs/novel-drug-approvals-fda/novel-drug-approvals-${year}`
export const COMPILATION_URL = `${FDA}/media/135307/download`
export const DRUGSFDA_URL = FDA_SOURCES_URL ? `${FDA_SOURCES_URL}/openfda/drug/drugsfda/drug-drugsfda-0001-of-0001.json.zip`
  : 'https://download.open.fda.gov/drug/drugsfda/drug-drugsfda-0001-of-0001.json.zip'

// FDA's own addresses go over https; openFDA still lists many as http
export const secure = u => String(u || '').replace(/^http:\/\/((?:[\w-]+\.)*fda\.gov)(?=[/:?#]|$)/i, 'https://$1')
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201c', rdquo: '\u201d', ndash: '\u2013', mdash: '\u2014' }
const unhtml = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m)
// a cell as text: tags out, entities read, no-break spaces and the "External Link Disclaimer" FDA puts after a link out
export const cellText = s => unhtml(String(s ?? '').replace(/<[^>]*>/g, ' ')).replace(/\u00a0/g, ' ').replace(/External Link Disclaimer/gi, ' ').replace(/\s+/g, ' ').trim()

// a date as FDA writes it on its pages (12/17/2026), in a sheet (an Excel day number) or in openFDA (20261217): YYYY-MM-DD
export function isoDate(v) {
  if (v == null) return null
  const s = String(v).trim()
  if (!s) return null
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`
  let m = s.match(/^(\d{4}-\d{2}(-\d{2})?)/)
  if (m) return m[1]
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
  if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400e3).toISOString().slice(0, 10)
  return null
}

// ---- the year's Novel Drug Approvals page: [{ no, name, ingredient, approved, use }]
export function novelApprovals(html) {
  const table = String(html).match(/<table\b[^>]*>[\s\S]*?<\/table>/i)?.[0]
  if (!table) throw new Error("FDA's page has no table of approvals")
  const head = [...(table.match(/<thead[\s\S]*?<\/thead>/i)?.[0] || '').matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map(m => cellText(m[1]).toLowerCase())
  const at = re => head.findIndex(h => re.test(h))
  const col = { no: at(/^no/), name: at(/drug name/), ingredient: at(/active ingredient/), approved: at(/approval date/), use: at(/approved use/) }
  if (col.name < 0 || col.approved < 0) throw new Error("FDA's table of approvals does not have the columns it had (drug name, approval date)")
  const body = table.match(/<tbody[\s\S]*?<\/tbody>/i)?.[0] || table
  const out = []
  for (const r of body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m => cellText(m[1]))
    if (!cells.length) continue
    const name = cells[col.name], approved = isoDate(cells[col.approved])
    if (!name || !approved) continue
    out.push({ no: col.no >= 0 ? Number.parseInt(cells[col.no], 10) || null : null, name, ingredient: col.ingredient >= 0 ? cells[col.ingredient] || null : null,
      approved, use: col.use >= 0 ? cells[col.use] || null : null })
  }
  return out
}

// ---- the compilation of every NME and new biologic since 1985 (ingest/fda.py in hilma): rows in the columns of the
// study's fda_approvals table, in the order of the sheet
// line breaks inside a cell as the study read them (openpyxl: \n, where the file has \r\n)
export function compilation(data) {
  const sheet = readXlsx(data)[0]
  if (!sheet) throw new Error("FDA's compilation has no rows")
  const head = sheet.rows[0].map(h => cellText(h))
  const get = (r, name) => { const k = head.findIndex(h => h && h.startsWith(name)); const v = k < 0 ? '' : String(r[k] ?? '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').trim(); return v || null }
  const out = []
  for (const r of sheet.rows.slice(1)) {
    if (!get(r, 'Proprietary') && !get(r, 'Active Ingredient')) continue
    const approved = isoDate(get(r, 'FDA Approval Date'))
    const year = get(r, 'Approval Year')
    out.push({ id: out.length + 1, name: get(r, 'Proprietary'), active_ingredient: get(r, 'Active Ingredient'), applicant: get(r, 'Applicant'),
      application_type: get(r, 'NDA/BLA'), application_number: get(r, 'Application Number(1)'), application_number_2: get(r, 'Application Number(2)'),
      application_number_3: get(r, 'Application Number(3)'), dosage_form: get(r, 'Dosage Form(1)'), route: get(r, 'Route of Administration(1)'),
      receipt_date: isoDate(get(r, 'FDA Receipt Date')), approval_date: approved,
      approval_year: year && /^\d{4}/.test(year) ? Math.trunc(Number(year)) : approved ? Number(approved.slice(0, 4)) : null,
      indication_short: get(r, 'Abbreviated Indication'), approved_use: get(r, 'Approved Use'), review_designation: get(r, 'Review Designation'),
      orphan: get(r, 'Orphan'), accelerated_approval: get(r, 'Accelerated Approval'), breakthrough: get(r, 'Breakthrough'), fast_track: get(r, 'Fast Track'),
      qidp: get(r, 'Qualified Infectious'), prv_issued: get(r, 'Issued a Priority'), prv_redeemed: get(r, 'Redeemed a Priority'), notes: get(r, 'Notes') })
  }
  return out
}

// ---- openFDA's drugs@FDA file: the applications, as openFDA gives them
export function drugsFda(zip) {
  let files
  try { files = unzip(zip) } catch { throw new Error("openFDA's drugs@FDA file is not a zip file that can be read") }
  const first = [...files.keys()].find(n => n.endsWith('.json'))
  if (!first) throw new Error("openFDA's drugs@FDA file holds no JSON")
  const results = JSON.parse(files.get(first)().toString('utf8')).results
  if (!Array.isArray(results)) throw new Error("openFDA's drugs@FDA file has no list of applications")
  return results
}

// ---- a review package (ingest/documents.py in hilma): the kinds of file, and the files a contents page lists
// kind key -> [what it is, taken by default]; the approval letter and the label are the two files drugs@FDA links directly
export const REVIEW_KINDS = {
  sumr: ['summary review', true], medr: ['clinical review', true], statr: ['statistical review', true],
  multidiscipliner: ['multi-discipline review', true], integratedr: ['integrated review', true],
  crossr: ['cross-discipline team leader review', true], memo: ['office director memo', true],
  odmemo: ['office director memo', true], clinpharmr: ['clinical pharmacology review', true],
  micror: ['clinical microbiology review', true], riskr: ['risk assessment review', true],
  otherr: ['other reviews', true], otheractionltrs: ['other action letters', true],
  approv: ['approval letter', false], lbl: ['label', false],
  chemr: ['product quality review', false], pharmr: ['non-clinical review', false],
  namer: ['proprietary name review', false], oelist: ['officer and employee list', false],
  admincorres: ['administrative correspondence', false], rems: ['REMS', false], remsr: ['REMS review', false], rems1: ['REMS program', false],
}

// the PDFs a contents page lists: [{ url, key }]. The page FDA has used since about 2021 builds its links in the browser
// from one file name stem, a table of which files exist (pdfFiles = { approv: 1, clinPharmR: 0, ... }) and a link
// template per file; older pages link each PDF.
export function packageFiles(html, base) {
  const here = base.replace(/[^/]*$/, '')
  const https = secure
  const name = html.match(/var pdfBaseName\s*=\s*"([^"]+)"/)
  if (name) {
    const folder = html.match(/var pdfBaseUrl\s*=\s*"([^"]*)"/)
    const table = html.match(/pdfFiles\s*=\s*\{([\s\S]*?)\}/)
    const there = new Set([...(table ? table[1] : '').matchAll(/(\w+)\s*:\s*(\d)/g)].filter(m => m[2] === '1').map(m => m[1].toLowerCase()))
    let stem = ((folder && folder[1]) || here) + name[1]
    if (!/^https?:/.test(stem)) stem = here + stem.replace(/^[./]+/, '')
    const suffixes = [...new Set([...html.matchAll(/pdfBaseName \+ '(\w+)\.pdf/g)].map(m => m[1]))]
    return suffixes.filter(s => there.has(s.toLowerCase())).map(s => ({ url: https(`${stem}${s}.pdf`), key: s.toLowerCase() }))
  }
  let names = new Set([...html.matchAll(/["'>]([^"'<>\s]+\.pdf)/gi)].map(m => m[1]))
  if (html.includes('pdfFiles')) names = new Set([...names].filter(n => !/^[A-Za-z]+\d?\.pdf$/.test(n)))
  return [...names].sort().map(n => {
    const file = n.split('/').pop()
    const m = file.match(/s\d{3}_?([A-Za-z]+)\.pdf$/i) || file.match(/_?([A-Za-z]+)\.pdf$/i)
    const url = /^https?:/.test(n) ? n : here + n.replace(/^[./]+/, '')
    return { url: https(url), key: m ? m[1].toLowerCase() : '' }
  })
}
