// Charts drawn by the server as SVG from the rows a query returned: no chart library, no script in the page. The
// model gives a spec (kind, which columns, title, axis labels); every number drawn comes from the rows. Colours and
// text inks come from the site's stylesheet (--chart-1 ... in public/site.css), read once at start.
// Form follows the dataviz guidance: thin bars (at most 24 px) with a 4 px rounded data end and a square baseline,
// 2 px lines, dots of radius 4 with a 2 px ring in the surface colour, a 2 px gap between stacked segments, hairline
// grid, one axis, a legend for two series or more, text in the text inks only, a title on every mark for hovering.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const CSS = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'site.css'), 'utf8')
const cssVar = name => (CSS.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{3,8})`)) || [])[1]
export const SERIES = [1, 2, 3, 4, 5, 6].map(i => cssVar(`chart-${i}`)).filter(Boolean)
const INK = cssVar('chart-ink'), MUTED = cssVar('chart-soft'), RULE = cssVar('chart-rule'), SURFACE = cssVar('chart-surface')

export const KINDS = ['bar', 'stacked_bar', 'line', 'scatter', 'histogram']
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const num = v => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)
const fmt = v => {
  if (v === null || !Number.isFinite(v)) return ''
  const a = Math.abs(v)
  if (a >= 1e9) return `${+(v / 1e9).toFixed(1)}B`
  if (a >= 1e6) return `${+(v / 1e6).toFixed(1)}M`
  if (a >= 1e4) return `${+(v / 1e3).toFixed(1)}K`
  return Number.isInteger(v) ? v.toLocaleString('en-US') : (+v.toPrecision(3)).toLocaleString('en-US')
}
const textWidth = (s, size = 13) => String(s).length * size * 0.56

function niceTicks(min, max, count = 5, whole = false) {
  if (min === max) { max = min + 1 }
  const span = max - min
  const step0 = span / count
  const mag = 10 ** Math.floor(Math.log10(step0))
  let step = [1, 2, 5, 10].map(m => m * mag).find(s => span / s <= count) || 10 * mag
  if (whole && step < 1) step = 1                         // counts are not drawn with half steps
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step
  const ticks = []
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10))
  return ticks
}

// ---- the data a spec asks for, from the rows: { categories, series: [{ name, values }] } or points
export function shape(spec, columns, rows) {
  const col = name => {
    if (!name) return -1
    const i = columns.findIndex(c => c === name) >= 0 ? columns.findIndex(c => c === name) : columns.findIndex(c => c.toLowerCase() === String(name).toLowerCase())
    if (i < 0) throw new Error(`the query has no column "${name}" (it has ${columns.join(', ')})`)
    return i
  }
  if (!rows.length) throw new Error('the query returned no rows')
  const ys = (Array.isArray(spec.y) ? spec.y : spec.y ? [spec.y] : []).map(String)
  if (spec.kind === 'histogram') {
    const xi = col(spec.x)
    const vals = rows.map(r => num(r[xi])).filter(v => v !== null)
    if (!vals.length) throw new Error(`"${spec.x}" has no numbers`)
    const min = Math.min(...vals), max = Math.max(...vals)
    const nb = Math.max(1, Math.min(30, Number(spec.bins) || Math.ceil(Math.log2(vals.length) + 1)))
    const w = (max - min) / nb || 1
    const counts = Array(nb).fill(0)
    for (const v of vals) counts[Math.min(nb - 1, Math.floor((v - min) / w))]++
    return { histogram: true, edges: Array.from({ length: nb + 1 }, (_, k) => min + k * w), series: [{ name: spec.y_label || 'Count', values: counts }], n: vals.length }
  }
  if (spec.kind === 'scatter') {
    const xi = col(spec.x), yi = col(ys[0]), si = spec.series ? col(spec.series) : -1
    const groups = new Map()
    for (const r of rows) {
      const x = num(r[xi]), y = num(r[yi])
      if (x === null || y === null) continue
      const g = si >= 0 ? String(r[si] ?? '') : ys[0]
      if (!groups.has(g)) groups.set(g, [])
      groups.get(g).push({ x, y, label: columns.length > 2 ? String(r.find((v, k) => k !== xi && k !== yi && typeof v === 'string') ?? '') : '' })
    }
    if (!groups.size) throw new Error('no rows have numbers in both columns')
    if (groups.size > SERIES.length) throw new Error(`more than ${SERIES.length} groups: fold the rest into "Other" in the query`)
    return { scatter: true, series: [...groups].map(([name, points]) => ({ name, points })) }
  }
  const xi = col(spec.x)
  const categories = []
  const index = new Map()
  for (const r of rows) { const k = String(r[xi] ?? ''); if (!index.has(k)) { index.set(k, categories.length); categories.push(k) } }
  if (categories.length > 60) throw new Error(`${categories.length} categories is too many to draw: group or limit them in the query (at most 60)`)
  let series
  if (spec.series) {
    const si = col(spec.series), yi = col(ys[0])
    const names = []
    const byName = new Map()
    for (const r of rows) {
      const s = String(r[si] ?? '')
      if (!byName.has(s)) { byName.set(s, Array(categories.length).fill(null)); names.push(s) }
      const v = num(r[yi])
      const at = index.get(String(r[xi] ?? ''))
      byName.get(s)[at] = (byName.get(s)[at] ?? 0) + (v ?? 0)
    }
    series = names.map(n => ({ name: n, values: byName.get(n) }))
  } else {
    if (!ys.length) throw new Error('say which column holds the values (y)')
    series = ys.map(y => {
      const yi = col(y)
      const values = Array(categories.length).fill(null)
      for (const r of rows) { const at = index.get(String(r[xi] ?? '')); const v = num(r[yi]); if (v !== null) values[at] = (values[at] ?? 0) + v }
      return { name: y, values }
    })
  }
  if (series.length > SERIES.length) throw new Error(`more than ${SERIES.length} series: fold the rest into "Other" in the query`)
  if (series.every(s => s.values.every(v => v === null))) throw new Error('the value column has no numbers')
  return { categories, series }
}

// ---- drawing
// Two sizes: 720 wide, and 360 for a phone (`narrow`), where the text keeps its size and the drawing is rearranged to
// fit, so a chart never has to be slid sideways. The page holds both; public/site.css shows the one that fits.
const WIDE = { W: 720, PAD: { top: 16, right: 24, bottom: 48, left: 56 } }
const NARROW = { W: 360, PAD: { top: 12, right: 14, bottom: 48, left: 44 } }
const cut = (s, width, size = 13) => { const n = Math.max(4, Math.floor(width / (size * 0.56))); return String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s) }
// words on as many lines as they need
function wrap(s, width, size = 13) {
  const lines = ['']
  for (const w of String(s).split(/\s+/)) {
    const at = lines.length - 1, next = lines[at] ? `${lines[at]} ${w}` : w
    if (lines[at] && textWidth(next, size) > width) lines.push(w); else lines[at] = next
  }
  return lines
}
const textLines = (lines, x, y, anchor) => lines.map((l, i) => `<text x="${x}" y="${y + i * 17}" text-anchor="${anchor}" fill="${MUTED}" font-size="13">${esc(l)}</text>`).join('')
function legend(series, y, { W, PAD }) {
  const from = W < 720 ? 0 : PAD.left
  if (series.length < 2) return { svg: '', h: 0 }
  let x = from, row = 0
  const parts = []
  for (const [k, s] of series.entries()) {
    const name = cut(s.name, W - from - PAD.right - 18), w = 18 + textWidth(name, 13) + 20
    if (x + w > W - PAD.right && x > from) { x = from; row++ }
    parts.push(`<rect x="${x}" y="${y + row * 22}" width="12" height="12" rx="2" fill="${SERIES[k]}"/><text x="${x + 18}" y="${y + row * 22 + 10}" fill="${INK}" font-size="13">${esc(name)}</text>`)
    x += w
  }
  return { svg: `<g class="chart-legend">${parts.join('')}</g>`, h: (row + 1) * 22 + 8 }
}
const roundedEnd = (x, y, w, h, horizontal) => {
  // a bar with a 4 px rounded data end and a square baseline; negative sizes are flipped by the caller
  const r = Math.min(4, (horizontal ? h : w) / 2, horizontal ? w : h)
  if (horizontal) return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

export function drawChart(spec, data, { narrow = false } = {}) {
  const size = narrow ? NARROW : WIDE, { W } = size, PAD = { ...size.PAD }
  const title = ''
  const whole = vs => vs.every(v => v === null || Number.isInteger(v))
  const label = spec.title ? ` aria-label="${esc(spec.title)}"` : ''
  const desc = spec.note ? `<desc>${esc(spec.note)}</desc>` : ''
  const lg = legend(data.series, 0, size)
  const xLabel = spec.x_label || spec.x || ''
  const yLabel = spec.y_label || (data.histogram ? 'Count' : data.series.length === 1 ? data.series[0].name : '')
  let body = '', H
  // bars lie down when their names do not fit side by side
  const horizontal = !data.histogram && !data.scatter && spec.kind !== 'line' && (data.categories.length > 12 || data.categories.some(c => c.length > 10)
    || (narrow && Math.max(...data.categories.map(c => textWidth(c, 12))) + 8 > (W - PAD.left - PAD.right) / data.categories.length))
  // an axis title longer than its place goes on more lines; the last one sits 8 above the bottom edge
  const below = horizontal ? yLabel : xLabel
  const belowLines = below ? wrap(below, W - PAD.right - 16) : []
  PAD.bottom += Math.max(0, belowLines.length - 1) * 17
  const aboveLines = !horizontal && yLabel ? wrap(yLabel, W - PAD.right - 8) : []
  let top = PAD.top + lg.h + (aboveLines.length ? 20 + (aboveLines.length - 1) * 17 : 0)   // the value axis title sits above the top tick
  if (horizontal) {
    // horizontal bars: categories down the side, values along the bottom
    // (in the narrow drawing, long names go on a line of their own above their bars)
    const longest = Math.max(...data.categories.map(c => textWidth(c))), onTop = narrow && longest > 110 ? 20 : 0
    const left = onTop ? 5 : Math.max(PAD.left, Math.min(220, longest + 12) + 8)
    const groups = spec.kind === 'stacked_bar' ? 1 : data.series.length
    const inner = Math.max(groups * 14 + 12, 28), band = inner + onTop
    H = top + data.categories.length * band + PAD.bottom
    const totals = data.categories.map((_, i) => spec.kind === 'stacked_bar' ? data.series.reduce((s, x) => s + Math.max(0, x.values[i] ?? 0), 0) : Math.max(0, ...data.series.map(x => x.values[i] ?? 0)))
    const ticks = niceTicks(0, Math.max(...totals, 0), narrow ? 4 : 5, data.series.every(x => whole(x.values)))
    const max = ticks[ticks.length - 1] || 1
    if (groups === 1) PAD.right = Math.max(PAD.right, Math.max(...totals.map(t => textWidth(fmt(t), 12))) + 10)   // the number after the longest bar
    const sx = v => left + (v / max) * (W - PAD.right - left)
    body += ticks.map(t => `<line x1="${sx(t)}" x2="${sx(t)}" y1="${top}" y2="${H - PAD.bottom}" stroke="${RULE}" stroke-width="1"/><text x="${sx(t)}" y="${H - PAD.bottom + 18}" text-anchor="middle" fill="${MUTED}" font-size="12">${fmt(t)}</text>`).join('')
    data.categories.forEach((c, i) => {
      const y0 = top + i * band + onTop
      const shown = cut(c, onTop ? W - 8 : left - 8)
      body += `<text x="${onTop ? left : left - 8}" y="${onTop ? y0 - 2 : y0 + inner / 2 + 4}" text-anchor="${onTop ? 'start' : 'end'}" fill="${INK}" font-size="13"><title>${esc(c)}</title>${esc(shown)}</text>`
      if (spec.kind === 'stacked_bar') {
        let at = 0
        const th = Math.min(24, inner - 8)
        data.series.forEach((s, k) => {
          const v = Math.max(0, s.values[i] ?? 0); if (!v) return
          const x = sx(at) + (at ? 2 : 0), w = Math.max(0, sx(at + v) - sx(at) - (at ? 2 : 0))
          const last = data.series.slice(k + 1).every(o => !(o.values[i] > 0))
          body += `<path d="${last ? roundedEnd(x, y0 + (inner - th) / 2, w, th, true) : `M${x},${y0 + (inner - th) / 2}h${w}v${th}h${-w}Z`}" fill="${SERIES[k]}"><title>${esc(c)}, ${esc(s.name)}: ${fmt(s.values[i])}</title></path>`
          at += v
        })
        body += `<text x="${sx(totals[i]) + 6}" y="${y0 + inner / 2 + 4}" fill="${MUTED}" font-size="12">${fmt(totals[i])}</text>`
      } else {
        const th = Math.min(24, (inner - 8) / groups - 2)
        data.series.forEach((s, k) => {
          const v = s.values[i]; if (v === null) return
          const y = y0 + (inner - groups * (th + 2)) / 2 + k * (th + 2)
          body += `<path d="${roundedEnd(sx(0), y, Math.max(0, sx(Math.max(0, v)) - sx(0)), th, true)}" fill="${SERIES[k]}"><title>${esc(c)}${groups > 1 ? `, ${esc(s.name)}` : ''}: ${fmt(v)}</title></path>`
          if (groups === 1) body += `<text x="${sx(Math.max(0, v)) + 6}" y="${y + th / 2 + 4}" fill="${MUTED}" font-size="12">${fmt(v)}</text>`
        })
      }
    })
    body += `<line x1="${left}" x2="${left}" y1="${top}" y2="${H - PAD.bottom}" stroke="${MUTED}" stroke-width="1"/>`
    body += textLines(belowLines, onTop ? W / 2 : (left + W - PAD.right) / 2, H - 8 - (belowLines.length - 1) * 17, 'middle')
  } else if (data.scatter) {
    H = top + 360 + PAD.bottom
    const all = data.series.flatMap(s => s.points)
    const xt = niceTicks(Math.min(...all.map(p => p.x)), Math.max(...all.map(p => p.x)))
    const yt = niceTicks(Math.min(0, ...all.map(p => p.y)), Math.max(...all.map(p => p.y)), 5, whole(all.map(p => p.y)))
    const sx = v => PAD.left + (v - xt[0]) / (xt[xt.length - 1] - xt[0] || 1) * (W - PAD.right - PAD.left)
    const sy = v => H - PAD.bottom - (v - yt[0]) / (yt[yt.length - 1] - yt[0] || 1) * (H - PAD.bottom - top)
    body += yt.map(t => `<line x1="${PAD.left}" x2="${W - PAD.right}" y1="${sy(t)}" y2="${sy(t)}" stroke="${RULE}" stroke-width="1"/><text x="${PAD.left - 8}" y="${sy(t) + 4}" text-anchor="end" fill="${MUTED}" font-size="12">${fmt(t)}</text>`).join('')
    body += xt.map(t => `<text x="${sx(t)}" y="${H - PAD.bottom + 18}" text-anchor="middle" fill="${MUTED}" font-size="12">${fmt(t)}</text>`).join('')
    data.series.forEach((s, k) => { for (const p of s.points) body += `<circle cx="${sx(p.x)}" cy="${sy(p.y)}" r="4" fill="${SERIES[k]}" stroke="${SURFACE}" stroke-width="2"><title>${esc(p.label ? `${p.label}: ` : '')}${fmt(p.x)}, ${fmt(p.y)}</title></circle>` })
    body += axisTitles(belowLines, aboveLines, H, top, size)
  } else {
    H = top + 300 + PAD.bottom
    const cats = data.histogram ? data.series[0].values.map((_, i) => `${fmt(data.edges[i])}–${fmt(data.edges[i + 1])}`) : data.categories
    const stacked = spec.kind === 'stacked_bar'
    const vals = data.series.flatMap(s => s.values.filter(v => v !== null))
    const totals = cats.map((_, i) => data.series.reduce((s, x) => s + Math.max(0, x.values[i] ?? 0), 0))
    const yt = niceTicks(Math.min(0, ...vals), stacked ? Math.max(...totals) : Math.max(...vals, 0), 5, whole(vals))
    const sy = v => H - PAD.bottom - (v - yt[0]) / (yt[yt.length - 1] - yt[0] || 1) * (H - PAD.bottom - top)
    const band = (W - PAD.right - PAD.left) / cats.length
    const cx = i => PAD.left + band * (i + 0.5)
    body += yt.map(t => `<line x1="${PAD.left}" x2="${W - PAD.right}" y1="${sy(t)}" y2="${sy(t)}" stroke="${RULE}" stroke-width="1"/><text x="${PAD.left - 8}" y="${sy(t) + 4}" text-anchor="end" fill="${MUTED}" font-size="12">${fmt(t)}</text>`).join('')
    // category labels: every one if they fit, else every n-th
    const every = Math.max(1, Math.ceil(Math.max(...cats.map(c => textWidth(c, 12))) / Math.max(1, band - 6)))
    body += cats.map((c, i) => i % every ? '' : `<text x="${data.histogram ? PAD.left + band * i : cx(i)}" y="${H - PAD.bottom + 18}" text-anchor="${data.histogram ? 'start' : 'middle'}" fill="${MUTED}" font-size="12">${esc(data.histogram ? fmt(data.edges[i]) : c)}</text>`).join('')
    if (data.histogram) body += `<text x="${W - PAD.right}" y="${H - PAD.bottom + 18}" text-anchor="end" fill="${MUTED}" font-size="12">${fmt(data.edges[data.edges.length - 1])}</text>`
    if (spec.kind === 'line') {
      data.series.forEach((s, k) => {
        let d = '', pen = false
        s.values.forEach((v, i) => { if (v === null) { pen = false; return } d += `${pen ? 'L' : 'M'}${cx(i)},${sy(v)}`; pen = true })
        body += `<path d="${d}" fill="none" stroke="${SERIES[k]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
        s.values.forEach((v, i) => { if (v !== null) body += `<circle cx="${cx(i)}" cy="${sy(v)}" r="${cats.length <= 24 || i === s.values.length - 1 ? 4 : 0}" fill="${SERIES[k]}" stroke="${SURFACE}" stroke-width="2"><title>${esc(cats[i])}${data.series.length > 1 ? `, ${esc(s.name)}` : ''}: ${fmt(v)}</title></circle>` })
        const lastI = s.values.map((v, i) => v === null ? -1 : i).filter(i => i >= 0).pop()
        if (data.series.length === 1 && lastI !== undefined) body += `<text x="${cx(lastI)}" y="${sy(s.values[lastI]) - 10}" text-anchor="middle" fill="${INK}" font-size="12">${fmt(s.values[lastI])}</text>`
      })
    } else {
      const groups = stacked || data.histogram ? 1 : data.series.length
      const bw = data.histogram ? band - 2 : Math.min(24, (band * 0.7) / groups)
      cats.forEach((c, i) => {
        if (stacked) {
          let at = 0
          data.series.forEach((s, k) => {
            const v = Math.max(0, s.values[i] ?? 0); if (!v) return
            const y1 = sy(at) - (at ? 2 : 0), y2 = sy(at + v)
            const last = data.series.slice(k + 1).every(o => !(o.values[i] > 0))
            const x = cx(i) - bw / 2, h = Math.max(0, y1 - y2)
            body += `<path d="${last ? roundedEnd(x, y2, bw, h, false) : `M${x},${y2}h${bw}v${h}h${-bw}Z`}" fill="${SERIES[k]}"><title>${esc(c)}, ${esc(s.name)}: ${fmt(s.values[i])}</title></path>`
            at += v
          })
        } else {
          data.series.forEach((s, k) => {
            const v = s.values[i]; if (v === null) return
            const x = data.histogram ? PAD.left + band * i + 1 : cx(i) - (groups * (bw + 2)) / 2 + k * (bw + 2)
            const yv = sy(Math.max(0, v)), y0 = sy(Math.min(0, v))
            body += `<path d="${roundedEnd(x, yv, bw, Math.max(0, y0 - yv), false)}" fill="${SERIES[k]}"><title>${esc(c)}${groups > 1 ? `, ${esc(s.name)}` : ''}: ${fmt(v)}</title></path>`
            if (groups === 1 && cats.length <= 16 && !data.histogram) body += `<text x="${x + bw / 2}" y="${yv - 6}" text-anchor="middle" fill="${MUTED}" font-size="12">${fmt(v)}</text>`
          })
        }
      })
    }
    body += `<line x1="${PAD.left}" x2="${W - PAD.right}" y1="${sy(Math.max(0, yt[0]))}" y2="${sy(Math.max(0, yt[0]))}" stroke="${MUTED}" stroke-width="1"/>`
    body += axisTitles(belowLines, aboveLines, H, top, size)
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img"${label} font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" class="chart-svg${narrow ? ' narrow' : ''}">${title}${desc}<rect width="${W}" height="${H}" fill="${SURFACE}"/>${lg.svg}${body}</svg>`
}
function axisTitles(below, above, H, top, { W, PAD }) {
  return textLines(below, (PAD.left + W - PAD.right) / 2, H - 8 - (below.length - 1) * 17, 'middle')
    + textLines(above, above.length > 1 || PAD.left < 56 ? 4 : PAD.left - 8, top - 18 - (above.length - 1) * 17, 'start')
}
