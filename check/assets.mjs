// Makes the image files under public/ that are drawn from a source, with Playwright (see check/shots.mjs for where it
// comes from):
//   public/og.png       1200x630, the share image, from public/og/og.html and og.css (concept B's, House look)
//   public/favicon.ico  the 32 px PNG (public/favicon-32.png) inside an ICO, for browsers that ask for /favicon.ico
// The icons themselves (favicon.svg, favicon-32.png, apple-touch-icon.png, icons/icon-*.png) come from the design.
// Run after changing the share image or the icon:  node check/assets.mjs
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC = path.join(ROOT, 'public')
const PW_HOME = process.env.PLAYWRIGHT || path.join(ROOT, '..', 'hilma')
const { chromium } = createRequire(path.join(PW_HOME, 'package.json'))('playwright')

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
  await page.goto(pathToFileURL(path.join(PUBLIC, 'og', 'og.html')).href)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: path.join(PUBLIC, 'og.png'), clip: { x: 0, y: 0, width: 1200, height: 630 } })

  const png = fs.readFileSync(path.join(PUBLIC, 'favicon-32.png'))
  // ICO: 6-byte header, one 16-byte entry, then the PNG as it is
  const head = Buffer.alloc(22)
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4)
  head.writeUInt8(32, 6); head.writeUInt8(32, 7); head.writeUInt8(0, 8); head.writeUInt8(0, 9)
  head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18)
  fs.writeFileSync(path.join(PUBLIC, 'favicon.ico'), Buffer.concat([head, png]))
  console.log('wrote public/og.png, public/favicon.ico')
} finally {
  await browser.close()
}
