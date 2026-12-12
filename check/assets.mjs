// Makes the image files under public/ from the site itself, with Playwright (see check/shots.mjs for where it comes from):
//   public/og.png               1200x630, the landing page's opening at that size
//   public/apple-touch-icon.png 180x180, from public/favicon.svg
//   public/favicon.ico          32x32 PNG inside an ICO, from public/favicon.svg
// Run after changing the landing page or the icon:  node check/assets.mjs
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC = path.join(ROOT, 'public')
const PW_HOME = process.env.PLAYWRIGHT || path.join(ROOT, '..', 'hilma')
const { chromium } = createRequire(path.join(PW_HOME, 'package.json'))('playwright')

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'casbs-agents-assets-'))
const port = await new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)) }) })
const ORIGIN = `http://localhost:${port}`
const server = spawn(process.execPath, ['--no-warnings', 'server.mjs'], { cwd: ROOT, stdio: 'ignore',
  env: { ...process.env, PORT: String(port), CASBS_AGENTS_DATA: DATA, CASBS_AGENTS_ORIGIN: ORIGIN } })
for (let i = 0; i < 50; i++) { try { if ((await fetch(`${ORIGIN}/health`)).ok) break } catch {} await new Promise(r => setTimeout(r, 100)) }

const browser = await chromium.launch()
try {
  // the share image: the landing page at 1200 wide, its heading, words and buttons, with the footer band shortened to
  // 48 px and the rest of the page left out. Space for the text: 630 - 72 header - 48 band = 510; the text block is
  // about 282 tall, so 114 above it centres it.
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, bypassCSP: true })
  await page.goto(ORIGIN + '/')
  await page.evaluate(() => document.fonts.ready)
  await page.addStyleTag({ content: '.nav{visibility:hidden} .apps,.aside-note{display:none} body{min-height:630px;height:630px}' +
    ' main{padding-top:114px;padding-bottom:0} .site-footer{padding:0;height:48px} .site-footer p{display:none}' })
  await page.screenshot({ path: path.join(PUBLIC, 'og.png'), clip: { x: 0, y: 0, width: 1200, height: 630 } })

  // the icons, from the SVG
  const svg = fs.readFileSync(path.join(PUBLIC, 'favicon.svg'), 'utf8')
  const icon = async size => {
    const p = await browser.newPage({ viewport: { width: size, height: size } })
    await p.setContent(`<style>html,body{margin:0;background:transparent}</style>${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}`)
    const png = await p.screenshot({ omitBackground: true })
    await p.close()
    return png
  }
  fs.writeFileSync(path.join(PUBLIC, 'apple-touch-icon.png'), await icon(180))
  const png = await icon(32)
  // ICO: 6-byte header, one 16-byte entry, then the PNG as it is
  const head = Buffer.alloc(22)
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4)
  head.writeUInt8(32, 6); head.writeUInt8(32, 7); head.writeUInt8(0, 8); head.writeUInt8(0, 9)
  head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18)
  fs.writeFileSync(path.join(PUBLIC, 'favicon.ico'), Buffer.concat([head, png]))
  console.log('wrote public/og.png, public/apple-touch-icon.png, public/favicon.ico')
} finally {
  await browser.close()
  server.kill()
  fs.rmSync(DATA, { recursive: true, force: true })
}
