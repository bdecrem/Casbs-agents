// A design's logo. Bart, Dec 16: four concepts, each "with a custom name and logo". The designer draws the logo as SVG;
// SVG does not show in email, and SVG a model wrote must never reach a browser as markup, so the server:
//   1. checks it strictly (checkSvg): only shapes, paths, text and fills, a size limit, nothing that points outside it;
//   2. rebuilds it from what it allows, never passing the model's text on;
//   3. turns it into a PNG at twice its shown size with the system's `sips` (macOS; the server and the Macs it is
//      developed on are macOS 27), and checks the PNG it gets back;
//   4. keeps the PNG in the project's file (table logos), served at /logo/<project id>.<token>.png with no sign-in,
//      because email programs fetch it. The token is 32 random characters; nothing else is behind that route.
// A logo that fails any step is refused with the reason; there is no substitute.
import { execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ORIGIN } from '../config.mjs'

export const SVG_MAX = 12_000                  // characters of SVG
export const WIDTH = [40, 560], HEIGHT = [24, 200]   // the size it is shown at, in pixels
// A design may have up to three pictures (Bart, Dec 17: "fun and sparkly but sophisticated"): its logo, a masthead
// picture (art) up to the email's full width, and a small ornament repeated as a divider or a story marker. All three
// go through the same check, the same PNG and the same address; only their sizes and lengths differ.
export const KINDS = {
  logo: { width: WIDTH, height: HEIGHT, max: SVG_MAX, what: 'the logo' },
  art: { width: [120, 600], height: [40, 340], max: 30_000, what: 'the masthead picture' },
  ornament: { width: [8, 600], height: [4, 80], max: 6_000, what: 'the ornament' },
}
const PNG_MAX = 3 * 1024 * 1024
const NS = 'http://www.w3.org/2000/svg'

// element names as SVG spells them (SVG is case-sensitive; the check compares in lower case)
const ELEMENTS = new Map(['svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'tspan', 'defs', 'linearGradient', 'radialGradient', 'stop'].map(n => [n.toLowerCase(), n]))
const GRADIENTS = new Set(['lineargradient', 'radialgradient'])
const NUM = /^-?(\d+\.?\d*|\.\d+)(e-?\d+)?(px|%)?$/i
const ID = /^[A-Za-z][\w-]{0,40}$/
const REF = /^url\(#([A-Za-z][\w-]{0,40})\)$/
const NUMS = /^[-+\d.eE,\s]+$/
const COLOUR = /^(none|currentcolor|#[0-9a-f]{3}|#[0-9a-f]{6}|[a-z]{3,20})$/i
const ATTRS = {
  width: NUM, height: NUM, viewBox: NUMS, x: NUMS, y: NUMS, x1: NUM, y1: NUM, x2: NUM, y2: NUM, cx: NUM, cy: NUM, r: NUM, rx: NUM, ry: NUM,
  dx: NUMS, dy: NUMS, d: /^[MmLlHhVvCcSsQqTtAaZz\d\s.,eE+-]+$/, points: NUMS,
  fill: COLOUR, stroke: COLOUR, 'fill-opacity': NUM, 'stroke-opacity': NUM, opacity: NUM, 'fill-rule': /^(nonzero|evenodd)$/,
  'stroke-width': NUM, 'stroke-linecap': /^(butt|round|square)$/, 'stroke-linejoin': /^(miter|round|bevel)$/, 'stroke-miterlimit': NUM, 'stroke-dasharray': NUMS,
  transform: /^(\s*(translate|rotate|scale|skewX|skewY|matrix)\(\s*[-+\d.eE,\s]+\)\s*,?)+$/,
  'font-family': /^[\w\s,'"-]{1,120}$/, 'font-size': NUM, 'font-weight': /^(normal|bold|bolder|lighter|[1-9]00)$/, 'font-style': /^(normal|italic|oblique)$/,
  'letter-spacing': NUM, 'text-anchor': /^(start|middle|end)$/, 'dominant-baseline': /^(auto|middle|central|hanging|alphabetic|text-before-edge|text-after-edge)$/,
  // gradients: only inside <defs>, named by id, and used as fill="url(#id)" in the same drawing
  id: ID, offset: NUM, 'stop-color': COLOUR, 'stop-opacity': NUM, gradientUnits: /^(userSpaceOnUse|objectBoundingBox)$/,
  gradientTransform: /^(\s*(translate|rotate|scale|skewX|skewY|matrix)\(\s*[-+\d.eE,\s]+\)\s*,?)+$/, fx: NUM, fy: NUM, spreadMethod: /^(pad|reflect|repeat)$/,
}
// where each of the gradient elements may stand
const PARENT = { defs: ['svg'], lineargradient: ['defs'], radialgradient: ['defs'], stop: ['lineargradient', 'radialgradient'] }
const OUTSIDE = /url\s*\(|https?:|data:|javascript:|file:|\/\//i
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
function decode(t) {
  return t.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (m, e) => {
    if (e[0] !== '#') { if (!Object.hasOwn(ENT, e.toLowerCase())) throw new Error(`the logo uses "${m}", which a logo may not; write the character itself`); return ENT[e.toLowerCase()] }
    const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    if (!(c >= 32 && c <= 0x10ffff)) throw new Error(`the logo uses "${m}", which is not a character`)
    return String.fromCodePoint(c)
  })
}
const SPECIAL = {
  script: 'a script', style: 'a <style> block', foreignobject: 'a foreign object', a: 'a link', image: 'a picture', use: 'a <use> that points at something',
  pattern: 'a pattern', filter: 'a filter', mask: 'a mask', clippath: 'a clip path',
  iframe: 'a frame', animate: 'an animation', set: 'an animation', animatetransform: 'an animation', symbol: 'a symbol',
}

// A picture checked and rebuilt: { svg (ours, at its shown size), width, height }. kind: logo, art or ornament (KINDS).
// Throws an Error that says, in plain words, what is wrong (its words say "the logo" for every kind; the caller names it).
export function checkSvg(raw, kind = 'logo') {
  const K = KINDS[kind]
  if (!K) throw new Error(`there is no kind of picture called ${kind}`)
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('there is no logo')
  let src = raw.trim().replace(/^```[a-z]*\n?|```\s*$/g, '').trim().replace(/^<\?xml[^?]*\?>\s*/i, '')
  if (src.length > K.max) throw new Error(`the logo is longer than ${K.max.toLocaleString('en-US')} characters; draw it with fewer, simpler shapes`)
  if (/<!--/.test(src)) throw new Error('the logo has a comment; a logo may only have shapes, paths, text and fills')
  if (/<!|<\?/.test(src)) throw new Error('the logo has a declaration or an instruction (<! or <?); a logo may only have shapes, paths, text and fills')
  const tag = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=/>"']+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/y
  const attrRe = /\s+([^\s=/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  const stack = [], out = [], ids = new Set(), refs = new Set()
  let at = 0, root = null, ended = false
  while (at < src.length) {
    const lt = src.indexOf('<', at)
    const text = src.slice(at, lt < 0 ? src.length : lt)
    if (text.trim()) {
      if (!stack.length || !['text', 'tspan'].includes(stack.at(-1))) throw new Error(`the logo has words outside a <text> ("${text.trim().slice(0, 30)}")`)
      if (/[<>]/.test(text)) throw new Error('the logo has a stray < or >')
      out.push(esc(decode(text)))
    } else if (text && stack.length && ['text', 'tspan'].includes(stack.at(-1))) out.push(text.replace(/\s+/g, ' '))
    if (lt < 0) break
    tag.lastIndex = lt
    const m = tag.exec(src)
    if (!m) throw new Error(`the logo has something that is not a proper tag near "${src.slice(lt, lt + 30)}"`)
    at = tag.lastIndex
    const [, close, nameRaw, attrs, self] = m
    const name = nameRaw.toLowerCase()
    if (!ELEMENTS.has(name)) {
      throw new Error(`the logo has ${SPECIAL[name] || `a <${nameRaw}> element`}; a logo may only have shapes, paths, text, fills and gradients (svg, g, rect, circle, ellipse, line, polyline, polygon, path, text, tspan, defs, linearGradient, radialGradient, stop)`)
    }
    const spelled = ELEMENTS.get(name)
    if (close) {
      if (stack.at(-1) !== name) throw new Error(`the logo closes <${nameRaw}> where it is not open`)
      stack.pop(); out.push(`</${spelled}>`)
      if (!stack.length) ended = true
      continue
    }
    if (ended) throw new Error('the logo has something after its closing </svg>')
    if (!stack.length && name !== 'svg') throw new Error('the logo must start with <svg>')
    if (stack.length && name === 'svg') throw new Error('the logo has an <svg> inside another')
    if (PARENT[name] && !PARENT[name].includes(stack.at(-1))) throw new Error(`the logo has a <${spelled}> where it may not stand: <defs> directly in the <svg>, gradients in <defs>, <stop> in a gradient`)
    if (!PARENT[name] && ['defs', 'lineargradient', 'radialgradient'].includes(stack.at(-1))) throw new Error(`the logo has a <${spelled}> inside ${stack.at(-1) === 'defs' ? '<defs>' : 'a gradient'}; only gradients go in <defs>, only <stop> in a gradient`)
    const kept = []
    const seen = new Set()
    for (const a of attrs.matchAll(attrRe)) {
      const key = a[1], value = decode(a[2] ?? a[3] ?? '').trim()
      if (seen.has(key)) throw new Error(`the logo gives ${key} twice on one <${name}>`)
      seen.add(key)
      if (key === 'xmlns') { if (name !== 'svg' || value !== NS) throw new Error(`the logo's xmlns must be ${NS}, on the <svg>`); continue }
      const ref = (key === 'fill' || key === 'stroke') && REF.exec(value)
      if (ref) { refs.add(ref[1]); kept.push([key, value]); continue }
      if (OUTSIDE.test(value)) throw new Error(`the logo points at something outside itself (${key}="${value.slice(0, 40)}"); it must be drawn whole, and a fill may only point at a gradient in it, as url(#id)`)
      if (key === 'id') {
        if (!GRADIENTS.has(name)) throw new Error('only a gradient may have an id')
        if (ids.has(value)) throw new Error(`the logo gives the id ${value} twice`)
        ids.add(value)
      }
      if (/^on/i.test(key)) throw new Error(`the logo has an event attribute (${key})`)
      if (/href$/i.test(key)) throw new Error(`the logo has a link (${key})`)
      if (key === 'style' || key === 'class') throw new Error(`the logo has a ${key} attribute; give fills, strokes and fonts as attributes of their own`)
      if (!Object.hasOwn(ATTRS, key)) throw new Error(`the logo has the attribute ${key}, which a logo may not have`)
      if (!ATTRS[key].test(value)) throw new Error(`the logo's ${key}="${value.slice(0, 40)}" is not a value it may have`)
      kept.push([key, value])
    }
    if (name === 'svg') root = Object.fromEntries(kept)
    if (GRADIENTS.has(name) && !kept.some(([k]) => k === 'id')) throw new Error('a gradient needs an id, so a fill can use it as url(#id)')
    out.push(`<${spelled}${name === 'svg' ? ` xmlns="${NS}"` : ''}${kept.map(([k, v]) => ` ${k}="${esc(v)}"`).join('')}${self ? '/>' : '>'}`)
    if (!self) stack.push(name)
    else if (!stack.length) ended = true
  }
  if (stack.length) throw new Error(`the logo never closes <${stack.at(-1)}>`)
  if (!root) throw new Error('the logo has no <svg>')
  for (const r of refs) if (!ids.has(r)) throw new Error(`the logo uses url(#${r}), but has no gradient with that id`)
  const width = Number(String(root.width || '').replace(/px$/i, '')), height = Number(String(root.height || '').replace(/px$/i, ''))
  if (!width || !height) throw new Error('the logo\'s <svg> needs a width and a height in pixels: the size it is shown at')
  if (width < K.width[0] || width > K.width[1] || height < K.height[0] || height > K.height[1]) throw new Error(`the logo is ${width} by ${height}; it must be ${K.width[0]} to ${K.width[1]} wide and ${K.height[0]} to ${K.height[1]} high`)
  const w = Math.round(width), h = Math.round(height)
  let svg = out.join('')
  if (!root.viewBox) svg = svg.replace(/^<svg /, `<svg viewBox="0 0 ${w} ${h}" `)
  svg = svg.replace(/^<svg([^>]*?) width="[^"]*"/, `<svg$1 width="${w}"`).replace(/^<svg([^>]*?) height="[^"]*"/, `<svg$1 height="${h}"`)
  return { svg, width: w, height: h }
}

const run = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, { timeout: 30_000 }, (e, stdout, stderr) => e ? reject(Object.assign(e, { stderr })) : resolve(stdout)))

// The PNG of a checked logo, at twice its shown size. Throws an Error with the reason.
export async function toPng({ svg, width, height }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reporter-logo-'))
  try {
    const big = svg.replace(/^<svg([^>]*?) width="\d+"/, `<svg$1 width="${width * 2}"`).replace(/^<svg([^>]*?) height="\d+"/, `<svg$1 height="${height * 2}"`)
    fs.writeFileSync(path.join(dir, 'logo.svg'), big)
    try { await run('sips', ['-s', 'format', 'png', path.join(dir, 'logo.svg'), '--out', path.join(dir, 'logo.png')]) }
    catch (e) { throw new Error(e.code === 'ENOENT' ? 'this server cannot turn a logo into a picture (sips is missing)' : 'the logo could not be turned into a picture') }
    const file = path.join(dir, 'logo.png')
    if (!fs.existsSync(file)) throw new Error('the logo could not be turned into a picture')
    const png = fs.readFileSync(file)
    if (png.length > PNG_MAX) throw new Error('the logo\'s picture is too large')
    const dims = pngSize(png)
    if (!dims || Math.abs(dims.width - width * 2) > 1 || Math.abs(dims.height - height * 2) > 1) throw new Error('the logo\'s picture did not come out at its size')
    return png
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}
// width and height from a PNG's header, or null when it is not a PNG
export function pngSize(b) {
  if (!Buffer.isBuffer(b) || b.length < 24 || b.toString('latin1', 0, 8) !== '\x89PNG\r\n\x1a\n' || b.toString('latin1', 12, 16) !== 'IHDR') return null
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
}

// ---- keeping and serving
export const newToken = () => crypto.randomBytes(24).toString('base64url')       // 32 characters
export const logoUrl = (pid, token) => `${ORIGIN}/logo/${pid}.${token}.png`
export const FILE_RE = /^([\w-]{12})\.([\w-]{32})\.png$/

// check and convert a picture the designer drew (kind: logo, art, ornament): { svg, width, height, png }. Throws an
// Error with the reason.
export async function prepareLogo(raw, kind = 'logo') {
  const checked = checkSvg(raw, kind)
  return { ...checked, png: await toPng(checked) }
}
// keep a prepared logo under the token chosen before it was drawn; returns its row
export function keepLogo(store, token, l) {
  const id = Number(store.db.prepare('INSERT INTO logos (token, svg, png, width, height, created_at) VALUES (?,?,?,?,?,?)')
    .run(token, l.svg, l.png, l.width, l.height, new Date().toISOString()).lastInsertRowid)
  return logoById(store, id)
}
export const logoById = (store, id) => id == null ? null : store.db.prepare('SELECT id, token, width, height FROM logos WHERE id = ?').get(Number(id)) || null
export const logoPng = (store, token) => store.db.prepare('SELECT png FROM logos WHERE token = ?').get(String(token))?.png || null
// what a template must hold to show a logo: the address, its size and the name as its alt text
export const logoImg = (pid, l) => `<img src="${logoUrl(pid, l.token)}" width="${l.width}" height="${l.height}" alt="{{newsletter}}" style="display:block;border:0;outline:none;">`
// null when the template shows the logo properly, or what is wrong
export function logoProblem(template, pid, l) {
  return pictureProblem(template, pid, l, 'the logo', true)
}
// null when the template shows a picture of the design at its own size, or what is wrong. what: its name in the reason;
// nameAlt: its alt text must be the newsletter's name (the logo); else any alt text, empty for pure decoration.
export function pictureProblem(template, pid, l, what, nameAlt = false) {
  const url = logoUrl(pid, l.token)
  const imgs = [...template.matchAll(/<\s*img\b[^>]*>/gi)].map(m => m[0]).filter(t => t.includes(`"${url}"`) || t.includes(`'${url}'`))
  if (!imgs.length) return `${what} does not appear: show it as ${nameAlt ? logoImg(pid, l) : `<img src="${url}" width="${l.width}" height="${l.height}" alt="...">`}`
  for (const t of imgs) {
    const at = k => (t.match(new RegExp(`\\s${k}\\s*=\\s*["']([^"']*)["']`, 'i')) || [])[1]
    if (at('width') !== String(l.width) || at('height') !== String(l.height)) return `${what} must be shown at its own size, width="${l.width}" height="${l.height}"`
    if (nameAlt && at('alt') !== '{{newsletter}}') return 'the logo\'s alt text must be the name: alt="{{newsletter}}"'
    if (!nameAlt && at('alt') == null) return `${what} needs alt text (alt="" when it is only decoration)`
  }
  return null
}
