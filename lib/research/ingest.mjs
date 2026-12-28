// Bringing uploaded files into a project's library: PDFs as text page by page, spreadsheets (CSV, XLSX) as rows and
// as a table of their own. Then a report in plain words: how many came in, duplicates, files with no readable text,
// rows that look wrong. PDF text comes from pdftotext (poppler); there is no OCR on this server, so a scanned PDF is
// listed as having no readable text.
import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

const FEW_WORDS = 5             // a page with fewer words than this has no usable text (a scan gives 0, a page number 1)
const PDF_TOOLS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']
const tool = name => PDF_TOOLS.map(d => path.join(d, name)).find(f => fs.existsSync(f)) || null

function run(cmd, args, timeout = 120e3) {
  return new Promise((resolve, reject) => execFile(cmd, args, { timeout, maxBuffer: 512 * 1024 * 1024, encoding: 'utf8' },
    (err, stdout, stderr) => err ? reject(new Error(String(stderr || err.message).trim().split('\n')[0].slice(0, 200))) : resolve(stdout)))
}
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
const tidy = s => s.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()

// files: [{ filename, data: Buffer, mime, url, read, title }]. Returns { uploadId, summary, details }.
// read and title only for a PDF a paper search fetched: its text already read (pdfPages), and the study's title.
// collected: { job_id } for files a collection fetched: each document records its address and the job, and there is
// no upload report or note (the collection reports when it ends).
export async function ingest(store, files, byName, collected = null) {
  const details = []
  for (const f of files) {
    const name = String(f.filename || 'file').replace(/[\\/]/g, '_').slice(0, 200)
    const ext = path.extname(name).toLowerCase()
    const sha = crypto.createHash('sha256').update(f.data).digest('hex')
    const dup = store.fileBySha(sha)
    if (dup) { details.push({ file: name, result: 'duplicate', same_as: dup.filename, sha256: sha }); continue }
    const origin = collected ? { source_url: f.url ?? null, job_id: collected.job_id } : {}
    try {
      if (ext === '.pdf' || f.data.subarray(0, 5).toString() === '%PDF-') details.push(await pdf(store, name, sha, f.data, origin, f.read, f.title))
      else if (collected && (ext === '.html' || ext === '.htm' || /html/.test(f.mime || ''))) details.push(webPage(store, name, sha, f.data, origin))
      else if (ext === '.csv' || ext === '.tsv' || ext === '.txt' && /,|\t/.test(f.data.subarray(0, 2000).toString())) details.push(table(store, name, sha, f.data, csvRows(f.data.toString('utf8'), ext === '.tsv' ? '\t' : null), null, origin))
      else if (ext === '.xlsx') details.push(...xlsx(store, name, sha, f.data, origin))
      else details.push({ file: name, result: 'not_taken', why: 'Only PDF, CSV and XLSX files can be added.' })
    } catch (e) {
      details.push({ file: name, result: 'failed', why: String(e.message || e).slice(0, 200) })
    }
  }
  const summary = summarize(details)
  if (collected) return { uploadId: null, summary, details }
  const uploadId = store.addUpload(byName, summary, details)
  for (const d of details) if (d.doc_id) store.updateDocument(d.doc_id, { upload_id: uploadId })
  store.addNote(`${byName} uploaded ${plural(files.length, 'file')}. ${summary}`)
  return { uploadId, summary, details }
}

// ---- PDF
// The text of a PDF, page by page, and the title in its metadata when it looks like one: the same reading every PDF in
// the library gets (the paper search checks a file's first pages with it before the file is kept).
// layout: keep the page's columns as laid out (pdftotext -layout), the way the FDA study's documents were read
export async function pdfPages(data, { layout = false } = {}) {
  const pdftotext = tool('pdftotext'), pdfinfo = tool('pdfinfo')
  if (!pdftotext) throw new Error('This server cannot read PDFs (pdftotext is missing).')
  const tmp = path.join(os.tmpdir(), `casbs-up-${crypto.randomBytes(6).toString('hex')}.pdf`)
  fs.writeFileSync(tmp, data, { mode: 0o600 })
  try {
    let title = ''
    if (pdfinfo) {
      const info = await run(pdfinfo, [tmp]).catch(() => '')
      const t = (info.match(/^Title:\s*(.+)$/m) || [])[1]?.trim() || ''
      if (t.length > 3 && !/^(untitled|microsoft word|document\d*|title)\b/i.test(t) && !/\.(docx?|pdf|indd)$/i.test(t)) title = t
    }
    const text = await run(pdftotext, ['-enc', 'UTF-8', ...(layout ? ['-layout'] : []), tmp, '-'])
    const pages = text.split('\f')
    if (pages.length > 1 && !pages[pages.length - 1].trim()) pages.pop()
    return { title, pages }
  } finally { fs.rmSync(tmp, { force: true }) }
}
// read: { title, pages } from pdfPages when the caller has it already; title: the document's title when the caller
// knows it better than the file does (a paper search: the study's title from its row)
async function pdf(store, name, sha, data, origin = {}, read = null, knownTitle = null) {
  const r = read || await pdfPages(data)
  const title = knownTitle || r.title, pages = r.pages
  return store.tx(() => {
    const fileId = store.addFile({ sha256: sha, filename: name, mime: 'application/pdf', data })
    const docId = store.addDocument({ file_id: fileId, kind: 'pdf', title: title || name.replace(/\.pdf$/i, ''), filename: name, status: 'ok', ...origin })
    const s = addPages(store, docId, pages.map((t, i) => ({ page: i + 1, text: tidy(t) })))
    store.updateDocument(docId, { pages: pages.length, words: s.words, status: s.status, note: s.note })
    return { file: name, result: 'added', kind: 'pdf', doc_id: docId, title: title || null, pages: pages.length, words: s.words, empty_pages: s.empty, status: s.status }
  })
}
// a document's pages, and what they say about it: { words, empty, status, note }
function addPages(store, docId, pages) {
  let words = 0, empty = 0
  for (const p of pages) { const w = store.addPage(docId, p.page, p.text); words += w; if (w < FEW_WORDS) empty++ }
  const status = !pages.length || empty === pages.length || words < FEW_WORDS ? 'no_text' : empty > pages.length / 2 ? 'partly' : 'ok'
  const note = status === 'no_text' ? 'No readable text: it is probably a scan.' : status === 'partly' ? `${plural(empty, 'page')} of ${pages.length} have no readable text.` : null
  return { words, empty, status, note }
}

// A document whose text was already read elsewhere, page by page (a study's own library brought in whole by an ops
// script): no file, the pages with the numbers they had there, the address it came from. The same page statuses as an
// uploaded PDF. d: { title, filename, source_url, note, pages: [{ page, text }] }; note, when given, is kept beside
// the status's own. Returns the document's id and what it found.
export function addTextDocument(store, d) {
  return store.tx(() => {
    const docId = store.addDocument({ kind: 'pdf', title: d.title, filename: d.filename, status: 'ok', source_url: d.source_url ?? null })
    const s = addPages(store, docId, d.pages)
    store.updateDocument(docId, { pages: d.pages.length, words: s.words, status: s.status, note: [s.note, d.note].filter(Boolean).join(' ') || null })
    return { doc_id: docId, pages: d.pages.length, words: s.words, empty_pages: s.empty, status: s.status }
  })
}

// A table whose rows come ready from another database, kept with its own column names and types (so numbers stay
// numbers in a query). t: { title, filename, note, columns: [{ name, type }], rows: an iterable of arrays in that
// order, pageOf: null, or (row array) => the row's text for the keyword search and read_document }. Without pageOf
// the rows are only in the table (sheet_<id>), for queries. Returns { doc_id, table, rows }.
export function addTable(store, t) {
  const columns = columnNames(t.columns.map(c => c.name)).map((c, i) => ({ ...c, header: t.columns[i].name, type: t.columns[i].type }))
  return store.tx(() => {
    const docId = store.addDocument({ kind: 'table', title: t.title, filename: t.filename, status: 'ok', note: t.note ?? null, columns: columns.map(({ name, header }) => ({ name, header })) })
    const tbl = `sheet_${docId}`
    const type = c => /^(INTEGER|REAL|TEXT|NUMERIC)$/i.test(c.type || '') ? c.type.toUpperCase() : ''
    store.db.exec(`CREATE TABLE ${tbl} (_row INTEGER PRIMARY KEY, ${columns.map(c => `"${c.name}" ${type(c)}`.trim()).join(', ')})`)
    const ins = store.db.prepare(`INSERT INTO ${tbl} (_row, ${columns.map(c => `"${c.name}"`).join(', ')}) VALUES (?, ${columns.map(() => '?').join(', ')})`)
    let n = 0
    for (const r of t.rows) {
      n++
      ins.run(n + 1, ...columns.map((_, k) => r[k] ?? null))       // numbered as in a spreadsheet, header = row 1
      if (t.pageOf) store.addPage(docId, n + 1, t.pageOf(r))
    }
    store.updateDocument(docId, { pages: n, sheet_table: tbl })
    return { doc_id: docId, table: tbl, rows: n }
  })
}

// column names safe for SQL from a sheet's headers: lower case, letters, digits and _, unique, never _row
export function columnNames(headers) {
  const used = new Set(['_row'])
  return headers.map((raw, i) => {
    const h = String(raw).trim()
    let n = h.toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || `column_${i + 1}`
    if (/^\d/.test(n)) n = `c_${n}`
    let u = n, k = 2
    while (used.has(u)) u = `${n}_${k++}`
    used.add(u)
    return { name: u, header: h || `Column ${i + 1}` }
  })
}

// ---- a web page (collected only): its text, cut into pages of about PAGE_WORDS words at paragraph breaks, so a
// quote can still point at a page
const PAGE_WORDS = 1500
function webPage(store, name, sha, data, origin) {
  const html = data.toString('utf8')
  const title = htmlToText((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').replace(/\s+/g, ' ').trim().slice(0, 300)
  const paras = htmlToText(html).split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
  const pages = []; let cur = [], n = 0
  for (const p of paras) {
    const w = (p.match(/\S+/g) || []).length
    if (n && n + w > PAGE_WORDS) { pages.push(cur.join('\n\n')); cur = []; n = 0 }
    cur.push(p); n += w
  }
  if (cur.length) pages.push(cur.join('\n\n'))
  return store.tx(() => {
    const fileId = store.addFile({ sha256: sha, filename: name, mime: 'text/html', data })
    const docId = store.addDocument({ file_id: fileId, kind: 'web', title: title || name, filename: name, status: 'ok', ...origin })
    let words = 0
    pages.forEach((t, i) => { words += store.addPage(docId, i + 1, t) })
    const status = words < 50 ? 'no_text' : 'ok'
    store.updateDocument(docId, { pages: pages.length, words, status, note: status === 'no_text' ? 'The page has almost no text of its own.' : null })
    return { file: name, result: 'added', kind: 'web', doc_id: docId, title, pages: pages.length, words, status }
  })
}
// the readable text of an HTML page: scripts, styles, navigation and forms left out, blocks as paragraphs
export function htmlToText(html) {
  return unxml(String(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<head\b[\s\S]*?<\/head>/gi, '')
    .replace(/<(script|style|noscript|template|svg|nav|header|footer|form|iframe|select|button)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|table|section|article|blockquote|pre|dd|dt|figure|figcaption|main|aside)>/gi, '\n\n')
    .replace(/<(li)\b[^>]*>/gi, '\n- ')
    .replace(/<\/t[dh]>/gi, '\t')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

// ---- spreadsheets: rows as arrays of strings, the first row the header
function table(store, name, sha, data, rows, sheet = null, origin = {}) {
  while (rows.length && rows[rows.length - 1].every(c => !String(c).trim())) rows.pop()
  if (rows.length < 1) return { file: name, sheet, result: 'failed', why: 'The sheet is empty.' }
  const header = rows[0].map(h => String(h).trim())
  const width = header.length
  const body = rows.slice(1)
  const columns = columnNames(header)
  const blank = [], ragged = [], sparse = [], seen = new Map(), dupRows = []
  const idCol = columns.findIndex(c => /^(id|doi|isbn|url|link|title)$/i.test(c.name) || /\b(doi|identifier)\b/i.test(c.header))
  const idSeen = new Map(), dupIds = []
  return store.tx(() => {
    const fileId = sheet && store.fileBySha(sha) ? store.fileBySha(sha).id : store.addFile({ sha256: sha, filename: name,
      mime: /\.xlsx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv', data })
    const docId = store.addDocument({ file_id: fileId, kind: 'table', title: sheet ? `${name.replace(/\.\w+$/, '')}: ${sheet}` : name.replace(/\.\w+$/, ''),
      filename: name, sheet, status: 'ok', columns, ...origin })
    const tbl = `sheet_${docId}`
    store.db.exec(`CREATE TABLE ${tbl} (_row INTEGER PRIMARY KEY, ${columns.map(c => `"${c.name}" TEXT`).join(', ')})`)
    const ins = store.db.prepare(`INSERT INTO ${tbl} (_row, ${columns.map(c => `"${c.name}"`).join(', ')}) VALUES (?, ${columns.map(() => '?').join(', ')})`)
    let n = 0
    body.forEach((r, i) => {
      const rowNo = i + 2                               // as numbered in the spreadsheet, header = row 1
      const cells = r.map(c => String(c ?? '').trim())
      if (cells.every(c => !c)) { blank.push(rowNo); return }
      if (cells.length !== width) ragged.push(rowNo)
      const vals = columns.map((_, k) => cells[k] ?? '')
      if (vals.filter(Boolean).length <= Math.max(1, Math.floor(width / 5)) && width >= 5) sparse.push(rowNo)
      const key = vals.join('\u0000')
      const exact = seen.has(key)
      if (exact) dupRows.push([rowNo, seen.get(key)]); else seen.set(key, rowNo)
      if (idCol >= 0 && vals[idCol] && !exact) {
        const v = vals[idCol].toLowerCase()
        if (idSeen.has(v)) dupIds.push([rowNo, idSeen.get(v)]); else idSeen.set(v, rowNo)
      }
      ins.run(rowNo, ...vals)
      store.addPage(docId, rowNo, columns.map((c, k) => vals[k] ? `${c.header}: ${vals[k]}` : '').filter(Boolean).join('\n'))
      n++
    })
    store.updateDocument(docId, { pages: n, sheet_table: tbl })
    return { file: name, sheet, result: 'added', kind: 'table', doc_id: docId, table: tbl, rows: n, columns: columns.map(c => c.header),
      blank_rows: blank.length, ragged_rows: ragged.slice(0, 50), ragged_count: ragged.length, sparse_rows: sparse.slice(0, 50), sparse_count: sparse.length,
      duplicate_rows: dupRows.slice(0, 50), duplicate_count: dupRows.length,
      id_column: idCol >= 0 ? columns[idCol].header : null, duplicate_ids: dupIds.slice(0, 50), duplicate_id_count: dupIds.length }
  })
}

// RFC 4180 CSV (quotes, doubled quotes, line breaks inside quotes). The separator is guessed from the first line.
export function csvRows(text, sep = null) {
  text = text.replace(/^﻿/, '')
  if (!sep) {
    const first = text.slice(0, text.indexOf('\n') + 1 || undefined)
    const count = c => first.split(c).length
    sep = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0]
  }
  const rows = []; let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else q = false }
      else cell += ch
    } else if (ch === '"' && cell === '') q = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}

// ---- XLSX: a zip of XML files. Every sheet with rows becomes its own table. Dates come through as Excel's day
// numbers (e.g. 45292 for 2024-01-01), since telling a date from a number needs the cell styles; the report says so.
// max: the most a part may unpack to (a sample review, lib/reviewer/samples.mjs); over it, reading the part throws
export function unzip(buf, { max = 0 } = {}) {
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('This XLSX file is damaged or is not an XLSX file.')
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  const out = new Map()
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('This XLSX file is damaged.')
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8')
    p += 46 + nameLen + extraLen + commentLen
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const raw = buf.subarray(start, start + csize)
    out.set(name, () => method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw, max ? { maxOutputLength: max } : undefined) : (() => { throw new Error('This XLSX file uses a packing this server cannot read.') })())
  }
  return out
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', mdash: '\u2014', ndash: '\u2013', rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201c', rdquo: '\u201d', hellip: '\u2026', copy: '\u00a9' }
const unxml = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m)
const texts = s => [...s.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unxml(m[1])).join('')
const colIndex = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1 }

// every sheet of a workbook as rows of text cells, padded to the sheet's width: [{ name, rows }], sheets without any
// text left out. Also for code that reads a workbook it fetched (an FDA list) without adding it to the library.
export function readXlsx(data) {
  const z = unzip(data)
  const read = f => z.has(f) ? z.get(f)().toString('utf8') : ''
  const shared = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]))
  const rels = new Map([...read('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map(m => [
    (m[0].match(/\bId="([^"]+)"/) || [])[1], (m[0].match(/\bTarget="([^"]+)"/) || [])[1]]))
  const sheets = [...read('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)].map(m => ({
    name: unxml((m[0].match(/\bname="([^"]*)"/) || [])[1] || 'Sheet'), rid: (m[0].match(/\br:id="([^"]+)"/) || [])[1] }))
  const out = []
  for (const s of sheets) {
    let target = rels.get(s.rid) || ''
    target = target.startsWith('/') ? target.slice(1) : `xl/${target}`
    const xml = read(target)
    const rows = []
    for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const r = Number((rm[1].match(/\br="(\d+)"/) || [])[1] || rows.length + 1) - 1
      const cells = []
      for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = (cm[1].match(/\br="([A-Z]+\d+)"/) || [])[1]
        const t = (cm[1].match(/\bt="(\w+)"/) || [])[1]
        const inner = cm[2] || ''
        const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1]
        let val = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? texts(inner) : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : unxml(v ?? '')
        cells[ref ? colIndex(ref) : cells.length] = val
      }
      rows[r] = Array.from(cells, c => c ?? '')
    }
    const dense = Array.from(rows, r => r || [])
    if (!dense.some(r => r.some(c => String(c).trim()))) continue
    const width = Math.max(...dense.map(r => r.length))
    out.push({ name: s.name, rows: dense.map(x => { const y = x.slice(); while (y.length < width) y.push(''); return y }), of: sheets.length })
  }
  return out
}
function xlsx(store, name, sha, data, origin = {}) {
  const out = []
  for (const s of readXlsx(data)) {
    const r = table(store, name, sha, data, s.rows, s.name, origin)
    r.workbook_sheets = s.of
    r.dates_as_numbers = true
    out.push(r)
  }
  if (!out.length) return [{ file: name, result: 'failed', why: 'The workbook has no sheet with rows in it.' }]
  return out
}

// ---- the report, in plain words, written by code
export function summarize(details) {
  const added = details.filter(d => d.result === 'added')
  const pdfs = added.filter(d => d.kind === 'pdf'), tables = added.filter(d => d.kind === 'table'), webs = added.filter(d => d.kind === 'web')
  const parts = []
  const what = []
  if (webs.length) what.push(plural(webs.length, 'web page'))
  if (pdfs.length) what.push(`${plural(pdfs.length, 'PDF')} (${plural(pdfs.reduce((n, d) => n + d.pages, 0), 'page')})`)
  if (tables.length) what.push(`${plural(tables.length, 'spreadsheet')} (${plural(tables.reduce((n, d) => n + d.rows, 0), 'row')})`)
  parts.push(what.length ? `Added ${what.join(' and ')}.` : 'Nothing was added.')
  const dups = details.filter(d => d.result === 'duplicate')
  if (dups.length) parts.push(`${plural(dups.length, 'file was', 'files were')} already in the library and ${dups.length === 1 ? 'was' : 'were'} skipped: ${dups.map(d => d.file).join(', ')}.`)
  const noText = pdfs.filter(d => d.status === 'no_text')
  if (noText.length) parts.push(`${plural(noText.length, 'PDF has', 'PDFs have')} no readable text, probably scans: ${noText.map(d => d.file).join(', ')}. Search cannot find anything in ${noText.length === 1 ? 'it' : 'them'}.`)
  const partly = pdfs.filter(d => d.status === 'partly')
  if (partly.length) parts.push(`Some pages have no readable text in ${partly.map(d => `${d.file} (${d.empty_pages} of ${d.pages})`).join(', ')}.`)
  for (const t of tables) {
    const label = t.sheet ? `${t.file}, sheet ${t.sheet}` : t.file
    const issues = []
    if (t.duplicate_count) issues.push(`${plural(t.duplicate_count, 'row repeats', 'rows repeat')} another row exactly (row ${t.duplicate_rows.slice(0, 5).map(([a, b]) => `${a} = ${b}`).join(', ')})`)
    if (t.duplicate_id_count) issues.push(`${plural(t.duplicate_id_count, 'row has', 'rows have')} the same ${t.id_column} as another row (row ${t.duplicate_ids.slice(0, 5).map(([a, b]) => `${a} and ${b}`).join(', ')})`)
    if (t.ragged_count) issues.push(`${plural(t.ragged_count, 'row has', 'rows have')} a different number of cells from the header (row ${t.ragged_rows.slice(0, 8).join(', ')}), so ${t.ragged_count === 1 ? 'its' : 'their'} columns may have slipped`)
    if (t.sparse_count) issues.push(`${plural(t.sparse_count, 'row is', 'rows are')} nearly empty (row ${t.sparse_rows.slice(0, 8).join(', ')})`)
    if (t.blank_rows) issues.push(`${plural(t.blank_rows, 'empty row was', 'empty rows were')} left out`)
    if (issues.length) parts.push(`In ${label}: ${issues.join('; ')}.`)
    if (t.dates_as_numbers && t === tables.find(x => x.dates_as_numbers)) parts.push('Dates in an XLSX file come in as numbers (Excel counts days from 1900); save the sheet as CSV to keep them as written.')
  }
  const failed = details.filter(d => d.result === 'failed' || d.result === 'not_taken')
  if (failed.length) parts.push(`Could not add ${failed.map(d => `${d.file} (${d.why.replace(/\.$/, '')})`).join(', ')}.`)
  return parts.join(' ')
}
