// Writes an Excel workbook (.xlsx) with no dependency: an XLSX file is a zip of XML parts, deflated by Node's zlib.
// Each tab is { name, columns, rows } (rows of arrays, as a query returns them) and opens with a bold, grey, wrapped
// header row that stays in place, a filter on it, column widths from what the column holds, numbers as numbers, full
// dates (2026-01-12) as dates, web addresses as links, and long text wrapped. A tab with `lines` instead is a notes
// tab: one wide column of paragraphs, the first in bold. Strings are always strings in the file (never formulas).
// lib/research/ingest.mjs reads the same format back; check/flow.mjs proves a round trip.
import zlib from 'node:zlib'

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
export const CELL_MAX = 32000                    // Excel's limit is 32,767 characters a cell
const WIDE = 60, LONG = 60, MAX_LINES = 4        // the widest column; text longer than this wraps; at most this many lines a row

// ---- names Excel accepts for a tab: no []:*?/\, at most 31 characters, unique (case ignored), not "History"
export function tabNames(names) {
  const used = new Set(), out = []
  for (const n of names) {
    let base = String(n ?? '').replace(/[[\]:*?/\\\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '').slice(0, 31).trim() || 'Sheet'
    if (base.toLowerCase() === 'history') base = 'History 1'
    let name = base, k = 2
    while (used.has(name.toLowerCase())) { const tail = ` ${k++}`; name = base.slice(0, 31 - tail.length).trim() + tail }
    used.add(name.toLowerCase()); out.push(name)
  }
  return out
}

// ---- values
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/
export function dateSerial(s) {
  const m = ISO_DAY.exec(s)
  if (!m) return null
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3])
  const d = new Date(t)
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3] || +m[1] < 1900) return null
  return t / 86400000 + 25569                      // days since 1899-12-30, Excel's count
}
const NUMERIC = /^-?(0|[1-9]\d{0,14})(\.\d+)?$/   // no leading zeros (an id like 090059 stays text), at most 15 digits
const isUrl = v => typeof v === 'string' && v.length <= 2000 && /^https?:\/\/[^\s"<>]+$/i.test(v)
const xmlText = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const xmlAttr = s => xmlText(s).replace(/"/g, '&quot;')
const colName = i => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s }
const shown = v => v === null || v === undefined ? '' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : String(v)

// ---- the parts
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><u/><sz val="11"/><color rgb="FF0B4F8A"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF0F2F4"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`
const S = { header: 1, date: 2, link: 3, wrap: 4, bold: 5 }

class Strings {
  constructor() { this.list = []; this.at = new Map() }
  index(s) {
    let i = this.at.get(s)
    if (i === undefined) { i = this.list.length; this.list.push(s); this.at.set(s, i) }
    return i
  }
  xml() {
    const items = this.list.map(s => `<si><t${/^\s|\s$|\n/.test(s) ? ' xml:space="preserve"' : ''}>${xmlText(s)}</t></si>`).join('')
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${this.list.length}" uniqueCount="${this.list.length}">${items}</sst>`
  }
}

// one tab of rows: what each column is (numbers, long text) decides its width and style
function rowsSheet(tab, strings) {
  const { columns } = tab, rows = tab.rows
  const n = columns.length
  const numCol = columns.map((_, k) => {
    let seen = false
    for (const r of rows) {
      const v = r[k]
      if (v === null || v === undefined || v === '') continue
      if (typeof v === 'number') { seen = true; continue }
      if (typeof v === 'string' && NUMERIC.test(v.trim())) { seen = true; continue }
      return false
    }
    return seen
  })
  const widths = columns.map((h, k) => {
    const lens = rows.slice(0, 2000).map(r => shown(r[k]).length).filter(x => x).sort((a, b) => a - b)
    const p90 = lens.length ? lens[Math.min(lens.length - 1, Math.floor(lens.length * 0.9))] : 0
    const head = Math.min(String(h ?? '').length, 24)
    return Math.max(7, Math.min(WIDE, Math.max(head, p90) + 2))
  })
  const wrapCol = columns.map((_, k) => rows.some(r => typeof r[k] === 'string' && r[k].length > LONG && !isUrl(r[k])))
  const links = []                                  // [ref, url]
  const linkFrom = tab.linkFrom || {}               // column index -> index of the column holding its address
  const out = []
  const head = columns.map((h, k) => `<c r="${colName(k)}1" s="${S.header}" t="s"><v>${strings.index(String(h ?? ''))}</v></c>`).join('')
  out.push(`<row r="1">${head}</row>`)
  rows.forEach((r, i) => {
    const rn = i + 2
    let lines = 1
    const cells = []
    for (let k = 0; k < n; k++) {
      let v = r[k]
      const ref = `${colName(k)}${rn}`
      if (v === null || v === undefined || v === '') continue
      if (typeof v === 'bigint') v = Number(v)
      if (typeof v === 'number' && Number.isFinite(v)) { cells.push(`<c r="${ref}"><v>${v}</v></c>`); continue }
      v = String(v)
      if (numCol[k] && NUMERIC.test(v.trim())) { cells.push(`<c r="${ref}"><v>${Number(v.trim())}</v></c>`); continue }
      const serial = dateSerial(v)
      if (serial !== null) { cells.push(`<c r="${ref}" s="${S.date}"><v>${serial}</v></c>`); continue }
      if (v.length > CELL_MAX) v = v.slice(0, CELL_MAX)
      const url = k in linkFrom ? r[linkFrom[k]] : v
      const link = isUrl(url) ? url : null
      if (link) links.push([ref, link])
      if (wrapCol[k]) lines = Math.max(lines, Math.ceil(v.length / (widths[k] * 1.1)), v.split('\n').length)
      cells.push(`<c r="${ref}"${link ? ` s="${S.link}"` : wrapCol[k] ? ` s="${S.wrap}"` : ''} t="s"><v>${strings.index(v)}</v></c>`)
    }
    out.push(`<row r="${rn}"${lines > MAX_LINES ? ` ht="${MAX_LINES * 15}" customHeight="1"` : ''}>${cells.join('')}</row>`)
  })
  const last = `${colName(Math.max(0, n - 1))}${rows.length + 1}`
  const freezeCols = Math.max(0, Math.min(tab.freezeColumns || 0, n - 1))
  const top = `${colName(freezeCols)}2`
  const pane = freezeCols
    ? `<pane xSplit="${freezeCols}" ySplit="1" topLeftCell="${top}" activePane="bottomRight" state="frozen"/><selection pane="topRight"/><selection pane="bottomLeft"/><selection pane="bottomRight" activeCell="${top}" sqref="${top}"/>`
    : `<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>`
  const cols = widths.map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"${wrapCol[k] ? ` style="${S.wrap}"` : ''}/>`).join('')
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<dimension ref="A1:${last}"/><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>
${n ? `<cols>${cols}</cols>` : ''}<sheetData>${out.join('')}</sheetData>${n && rows.length ? `<autoFilter ref="A1:${last}"/>` : ''}${links.length ? `<hyperlinks>${links.map(([ref], i) => `<hyperlink ref="${ref}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks>` : ''}<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>
</worksheet>`
  return { sheet, links: links.map(l => l[1]), filter: n && rows.length ? `A1:${last}` : null }
}

// a notes tab: one wide column, a paragraph a row, the first in bold
function linesSheet(tab, strings) {
  const rows = tab.lines.map((l, i) => `<row r="${i + 1}"><c r="A${i + 1}" s="${i ? S.wrap : S.bold}" t="s"><v>${strings.index(String(l).slice(0, CELL_MAX))}</v></c></row>`).join('')
  return { sheet: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<dimension ref="A1:A${Math.max(1, tab.lines.length)}"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>
<cols><col min="1" max="1" width="120" customWidth="1" style="${S.wrap}"/></cols><sheetData>${rows}</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>
</worksheet>`, links: [], filter: null }
}

// tabs: [{ name, columns, rows, linkFrom: { colIndex: urlColIndex }, freezeColumns } | { name, lines: [...] }] -> Buffer
export function writeXlsx(tabs, { title = '' } = {}) {
  if (!tabs.length) throw new Error('a workbook needs at least one tab')
  const names = tabNames(tabs.map(t => t.name))
  const strings = new Strings()
  const sheets = tabs.map(t => t.lines ? linesSheet(t, strings) : rowsSheet(t, strings))
  const files = []
  const add = (name, text) => files.push({ name, data: Buffer.from(text, 'utf8') })
  add('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`)
  add('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`)
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  add('docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlText(title)}</dc:title><dc:creator>The Workshop</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`)
  add('docProps/app.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>The Workshop</Application></Properties>`)
  add('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${names.map((n, i) => `<sheet name="${xmlAttr(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${sheets.some(s => s.filter) ? `<definedNames>${sheets.map((s, i) => s.filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xmlText(names[i].replace(/'/g, "''"))}'!$${s.filter.replace(':', ':$').replace(/([A-Z]+)(\d+)/g, '$1$$$2')}</definedName>` : '').join('')}</definedNames>` : ''}</workbook>`)
  add('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${sheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>`)
  add('xl/styles.xml', STYLES)
  sheets.forEach((s, i) => {
    add(`xl/worksheets/sheet${i + 1}.xml`, s.sheet)
    if (s.links.length) add(`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${s.links.map((u, k) => `<Relationship Id="rId${k + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlAttr(u)}" TargetMode="External"/>`).join('')}</Relationships>`)
  })
  add('xl/sharedStrings.xml', strings.xml())
  return zip(files)
}

// ---- a zip file (deflate, no encryption, no zip64: what is zipped here stays far under 4 GB), of [{ name, data, exec }];
// also for a Builder project's downloads (lib/builder/downloads.mjs). exec marks a file that can be run (Unix)
export function zip(files) {
  const parts = [], central = []
  let offset = 0
  const d = new Date()
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2)
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8')
    const packed = zlib.deflateRawSync(f.data, { level: 6 })
    const crc = zlib.crc32(f.data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8)
    local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12); local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(f.data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28)
    parts.push(local, name, packed)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(f.exec === undefined ? 20 : 0x0314, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10)
    c.writeUInt16LE(time, 12); c.writeUInt16LE(date, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(f.data.length, 24)
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42)
    if (f.exec !== undefined) c.writeUInt32LE(((f.exec ? 0o100755 : 0o100644) << 16) >>> 0, 38)
    central.push(c, name)
    offset += 30 + name.length + packed.length
  }
  const size = central.reduce((s, b) => s + b.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, ...central, end])
}
