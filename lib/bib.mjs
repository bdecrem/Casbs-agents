// A bibliography of references, as a BibTeX file a person downloads and opens in Zotero, JabRef, BibDesk or LaTeX
// (Luke, 2026-12-16: "whenever we are grabbing a bunch of references, make a bib file of all those references").
// For any part of the site that gathers references: a paper search (Fideaux), the paper spider, any project type.
// No dependencies and no I/O: references in, text out.
//
// A reference is a plain object; every field but title is optional:
//   { title, authors: ['Ada Lovelace' | 'Lovelace, Ada' | { given, family }], year, doi, journal, booktitle,
//     volume, issue, pages, publisher, url, type: 'article' | 'book' | 'chapter' | 'thesis' | 'report' | 'other',
//     note, key }
// fromOpenAlex(), fromCrossref() and fromRow() make one from what those services or a sheet of studies give.
// bibEntries() keeps one entry per work (same DOI, or same title and year) and gives each a stable citation key,
// so a caller can store the key next to its own row; toBibtex() writes the file.

export const BIB_TYPE = 'application/x-bibtex; charset=utf-8'

// ---- small text helpers
const plainLetters = s => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
const squash = s => String(s ?? '').replace(/\s+/g, ' ').trim()
export const cleanDoi = s => {
  const m = /10\.\d{4,9}\/\S+/.exec(String(s ?? '').trim())
  return m ? m[0].replace(/[.,;)\]]+$/, '').toLowerCase() : ''
}
const titleKey = t => plainLetters(t).toLowerCase().replace(/[^a-z0-9]+/g, '')

// BibTeX's special characters. Text stays UTF-8 (biber, Zotero and JabRef read it); only these would break a file.
const ESC = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '&': '\\&', '%': '\\%', $: '\\$', '#': '\\#', _: '\\_', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' }
export const escapeBib = s => squash(s).replace(/[\\{}&%$#_~^]/g, c => ESC[c])

// one author as "Family, Given"; a name with no comma is read as given names then the family name, keeping
// particles (van, de, von, da, di, du, le, la, del, der, den) with the family name
const PARTICLES = new Set(['van', 'von', 'de', 'der', 'den', 'del', 'della', 'da', 'di', 'du', 'le', 'la', 'dos', 'das', 'ter', 'ten'])
export function authorName(a) {
  if (a && typeof a === 'object') {
    const family = squash(a.family || a.last || ''), given = squash(a.given || a.first || '')
    if (family) return given ? `${family}, ${given}` : family
    return squash(a.name || a.display_name || '')
  }
  const s = squash(a)
  if (!s || s.includes(',')) return s
  const parts = s.split(' ')
  if (parts.length === 1) return s
  let i = parts.length - 1
  while (i > 1 && PARTICLES.has(parts[i - 1].toLowerCase())) i--
  return `${parts.slice(i).join(' ')}, ${parts.slice(0, i).join(' ')}`
}
const familyOf = a => authorName(a).split(',')[0]

// ---- from the services
const OPENALEX_TYPE = { article: 'article', review: 'article', letter: 'article', editorial: 'article', book: 'book',
  'book-chapter': 'chapter', dissertation: 'thesis', report: 'report', preprint: 'other', dataset: 'other' }
export function fromOpenAlex(w) {
  if (!w) return null
  const src = w.primary_location?.source || {}
  const b = w.biblio || {}
  const pages = b.first_page ? (b.last_page && b.last_page !== b.first_page ? `${b.first_page}--${b.last_page}` : b.first_page) : ''
  return {
    title: squash(w.title || w.display_name),
    authors: (w.authorships || []).map(x => x.author?.display_name).filter(Boolean),
    year: w.publication_year || '',
    doi: cleanDoi(w.doi),
    journal: src.type === 'journal' ? squash(src.display_name) : '',
    booktitle: src.type === 'book series' || src.type === 'conference' ? squash(src.display_name) : '',
    volume: b.volume || '', issue: b.issue || '', pages,
    publisher: squash(src.host_organization_name || ''),
    url: w.primary_location?.landing_page_url || '',
    type: OPENALEX_TYPE[w.type] || 'other',
  }
}

const CROSSREF_TYPE = { 'journal-article': 'article', 'proceedings-article': 'chapter', 'book-chapter': 'chapter',
  book: 'book', monograph: 'book', 'edited-book': 'book', dissertation: 'thesis', report: 'report', 'posted-content': 'other' }
export function fromCrossref(m) {
  if (!m) return null
  const first = v => Array.isArray(v) ? v[0] : v
  const year = m.issued?.['date-parts']?.[0]?.[0] || m.published?.['date-parts']?.[0]?.[0] || ''
  const type = CROSSREF_TYPE[m.type] || 'other'
  const container = squash(first(m['container-title']) || '')
  return {
    title: squash(first(m.title) || ''),
    authors: (m.author || []).map(a => a.family ? { family: a.family, given: a.given } : { name: a.name }),
    year, doi: cleanDoi(m.DOI),
    journal: type === 'article' ? container : '',
    booktitle: type === 'chapter' ? container : '',
    volume: m.volume || '', issue: m.issue || '', pages: String(m.page || '').replace(/-+/g, '--'),
    publisher: squash(m.publisher || ''), url: m.URL || '', type,
  }
}

// a row of a sheet of studies: authors as one string, split on ";" or " and " (or "," between "Family, G." pairs
// is ambiguous, so a string with commas but no ";" or " and " is kept as one author)
export function fromRow(row) {
  const raw = squash(row.authors ?? row.author ?? '')
  const authors = !raw ? [] : /;| and /i.test(raw) ? raw.split(/;| and /i).map(squash).filter(Boolean) : [raw]
  return {
    title: squash(row.title), authors, year: String(row.year ?? '').match(/\d{4}/)?.[0] || '',
    doi: cleanDoi(row.doi), journal: squash(row.journal ?? row.source ?? ''), volume: row.volume ?? '',
    issue: row.issue ?? '', pages: String(row.pages ?? '').replace(/-+/g, '--'), url: row.url ?? '', type: row.type || 'article',
    note: squash(row.note ?? ''),
  }
}

// ---- entries
const BIBTEX_TYPE = { article: 'article', book: 'book', chapter: 'incollection', thesis: 'phdthesis', report: 'techreport', other: 'misc' }
const STOP = new Set(['a', 'an', 'the', 'on', 'of', 'in', 'and', 'for', 'to', 'from', 'with', 'by', 'at', 'is', 'are', 'how', 'what', 'why', 'do', 'does'])

function baseKey(r) {
  const who = plainLetters(r.authors?.length ? familyOf(r.authors[0]) : 'anon').toLowerCase().replace(/[^a-z]/g, '') || 'anon'
  const word = plainLetters(r.title).toLowerCase().split(/[^a-z0-9]+/).find(w => w && !STOP.has(w)) || ''
  return `${who}${r.year || 'nd'}${word}`
}

// one entry per work: the same DOI, or (without DOIs) the same title and year, is one work. A later copy fills the
// fields the first one lacked. Keys are unique: a second "smith2020trust" becomes "smith2020trustb".
export function bibEntries(refs) {
  const byId = new Map(), out = []
  for (const r0 of refs || []) {
    if (!r0 || !squash(r0.title)) continue
    const r = { ...r0, doi: cleanDoi(r0.doi), title: squash(r0.title), authors: (r0.authors || []).filter(a => authorName(a)) }
    const ids = [r.doi && `doi:${r.doi}`, `t:${titleKey(r.title)}:${r.year || ''}`].filter(Boolean)
    const seen = ids.map(i => byId.get(i)).find(Boolean)
    if (seen) {
      for (const [k, v] of Object.entries(r)) if (!seen[k] || (Array.isArray(seen[k]) && !seen[k].length)) seen[k] = v
      for (const i of ids) byId.set(i, seen)
      continue
    }
    out.push(r)
    for (const i of ids) byId.set(i, r)
  }
  const used = new Set()
  for (const r of out) {
    let key = r.key && /^[A-Za-z0-9:_-]+$/.test(r.key) ? r.key : baseKey(r)
    if (used.has(key)) { let n = 1; while (used.has(key + String.fromCharCode(97 + n))) n++; key += String.fromCharCode(97 + n) }
    used.add(key)
    r.key = key
  }
  return out
}

function entryText(r) {
  const type = BIBTEX_TYPE[r.type] || 'misc'
  const fields = [
    ['author', r.authors.map(a => escapeBib(authorName(a))).join(' and ')],
    ['title', escapeBib(r.title)],
    [type === 'incollection' ? 'booktitle' : 'journal', escapeBib(type === 'incollection' ? r.booktitle || r.journal : r.journal)],
    ['year', r.year], ['volume', r.volume], ['number', r.issue], ['pages', r.pages],
    ['publisher', type === 'article' ? '' : escapeBib(r.publisher)],
    ['doi', r.doi], ['url', r.doi ? '' : r.url], ['note', escapeBib(r.note)],
  ].filter(([, v]) => squash(v))
  return `@${type}{${r.key},\n${fields.map(([k, v]) => `  ${k} = {${squash(v)}}`).join(',\n')}\n}`
}

// the whole file. A heading comment says where it came from (a line of text from the caller, e.g. the job's name).
export function toBibtex(refs, { from = '' } = {}) {
  const entries = bibEntries(refs)
  const head = `% ${entries.length} ${entries.length === 1 ? 'reference' : 'references'}${from ? `: ${squash(from).replace(/[\r\n]/g, ' ')}` : ''}\n% Made by The Workshop. Open it in Zotero, JabRef or BibDesk, or cite from it in LaTeX.\n`
  return head + '\n' + entries.map(entryText).join('\n\n') + (entries.length ? '\n' : '')
}

// a file name for the download: letters, digits and hyphens only
export const bibFilename = name => `${plainLetters(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'references'}.bib`
