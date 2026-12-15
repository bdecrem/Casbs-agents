// A real browser on the server, for the institution's access in a paper search (lib/research/papers.mjs): it opens
// an article's page from the university network, then the article's own PDF link, and hands back the file.
// Chrome or Chromium (CASBS_AGENTS_BROWSER), driven over the DevTools protocol with Node's own WebSocket; no
// dependency. Its window is hidden unless CASBS_AGENTS_BROWSER_VISIBLE=1.
//
// What it never does: change how it looks to a site (its own user agent, no altered fingerprint, nothing that hides
// that it is automated), fill in a form or a sign-in page, or answer, solve or go round a check for robots. The caller
// stops work on a site the moment one shows (looksLikeCheck).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { DATA } from '../config.mjs'

const sleep = ms => new Promise(r => setTimeout(r, ms))
const CALL_MS = 60_000         // the longest one DevTools call may take
const LOAD_MS = 45_000         // the longest a page may take to load
const SETTLE_MS = 2500         // after the load, time for the page's scripts to put in their links

class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = new Set()
    ws.addEventListener('message', e => {
      const m = JSON.parse(typeof e.data === 'string' ? e.data : Buffer.from(e.data).toString('utf8'))
      if (m.id && this.pending.has(m.id)) {
        const { ok, no, timer } = this.pending.get(m.id)
        this.pending.delete(m.id); clearTimeout(timer)
        if (m.error) no(new Error(m.error.message)); else ok(m.result)
      } else for (const h of this.handlers) h(m)
    })
    ws.addEventListener('close', () => { for (const { no, timer } of this.pending.values()) { clearTimeout(timer); no(new Error('the browser closed')) } this.pending.clear() })
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id
    return new Promise((ok, no) => {
      const timer = setTimeout(() => { this.pending.delete(id); no(new Error(`the browser did not answer (${method})`)) }, CALL_MS)
      this.pending.set(id, { ok, no, timer })
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    })
  }
}

// start the browser with an empty profile of its own; close() ends it and removes the profile
export async function launch({ binary, visible = false, log = () => {} }) {
  const dir = fs.mkdtempSync(path.join(DATA, 'browser-'))
  const args = [`--user-data-dir=${dir}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--disable-sync',
    '--mute-audio', ...(visible ? [] : ['--headless=new']), 'about:blank']
  const proc = spawn(binary, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  const wsUrl = await new Promise((ok, no) => {
    let err = ''
    const timer = setTimeout(() => no(new Error('the browser did not start')), 30_000)
    proc.stderr.on('data', d => { err += d; const m = err.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(timer); ok(m[1]) } })
    proc.on('error', e => { clearTimeout(timer); no(new Error(`the browser could not be started (${e.code || e.message})`)) })
    proc.on('exit', c => { clearTimeout(timer); no(new Error(`the browser stopped at start (${c})`)) })
  })
  proc.stderr.resume()
  const ws = new WebSocket(wsUrl)
  await new Promise((ok, no) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', () => no(new Error('could not reach the browser')), { once: true }) })
  const cdp = new Cdp(ws)
  const version = await cdp.send('Browser.getVersion')
  log('browser', version.product, visible ? 'visible' : 'hidden')
  let closed = false
  return {
    newPage: () => newPage(cdp, log),
    async close() {
      if (closed) return
      closed = true
      try { await cdp.send('Browser.close') } catch {}
      try { ws.close() } catch {}
      for (let i = 0; i < 30 && proc.exitCode === null && proc.signalCode === null; i++) await sleep(100)
      if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL')
      fs.rmSync(dir, { recursive: true, force: true })
    },
  }
}

const header = (list, name) => (list || []).find(h => h.name.toLowerCase() === name)?.value || ''
const isPdfResponse = (url, headers) => {
  const type = header(headers, 'content-type'), disp = header(headers, 'content-disposition')
  return /application\/pdf/i.test(type) || (/octet-stream|force-download|binary/i.test(type) && (/\.pdf\b|\/pdf/i.test(url) || /\.pdf/i.test(disp)))
}

async function newPage(cdp, log) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p) => cdp.send(m, p, sessionId)
  await send('Page.enable')
  // every page and file the tab loads as a document is paused once its headers are in: a PDF is kept, anything
  // else goes on as it came
  await send('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Document', requestStage: 'Response' }] })
  const st = { docs: [], pdf: null, maxBytes: 0, onPdf: null, onLoad: null, frame: null }
  cdp.handlers.add(async m => {
    if (m.sessionId !== sessionId) return
    if (m.method === 'Page.loadEventFired') st.onLoad?.()
    if (m.method !== 'Fetch.requestPaused') return
    const p = m.params
    if (p.responseStatusCode == null) { send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {}); return }
    st.docs.push({ url: p.request.url, status: p.responseStatusCode, frame: p.frameId })
    if (isPdfResponse(p.request.url, p.responseHeaders) && p.responseStatusCode === 200) {
      try {
        const b = await send('Fetch.getResponseBody', { requestId: p.requestId })
        const data = b.base64Encoded ? Buffer.from(b.body, 'base64') : Buffer.from(b.body)
        st.pdf = data.length > st.maxBytes ? { tooBig: true, url: p.request.url } : { data, url: p.request.url }
      } catch (e) { st.pdf = { error: e.message, url: p.request.url } }
      send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'Aborted' }).catch(() => {})
      st.onPdf?.()
      return
    }
    send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {})
  })
  return {
    // open an address; { pdf } when it gave a PDF, else { status, info } for the page it shows
    async go(url, { referrer, maxBytes = 50e6 } = {}) {
      st.docs = []; st.pdf = null; st.maxBytes = maxBytes
      const loaded = new Promise(r => { st.onLoad = r })
      const gotPdf = new Promise(r => { st.onPdf = r })
      log('browser open', url.slice(0, 200))
      const nav = await send('Page.navigate', { url, ...(referrer ? { referrer } : {}) })
      st.frame = nav.frameId
      if (!nav.errorText || st.pdf) await Promise.race([loaded, gotPdf, sleep(LOAD_MS)])
      if (!st.pdf && !nav.errorText) await Promise.race([gotPdf, sleep(SETTLE_MS)])
      if (st.pdf) return { pdf: st.pdf }
      if (nav.errorText && !/ERR_ABORTED/.test(nav.errorText)) return { error: nav.errorText }
      const main = st.docs.filter(d => d.frame === st.frame)
      const status = main.length ? main[main.length - 1].status : null
      let info
      try {
        info = (await send('Runtime.evaluate', { returnByValue: true, expression: `(() => ({
          url: location.href, title: document.title, text: (document.body ? document.body.innerText : '').slice(0, 4000),
          password: !!document.querySelector('input[type=password]'),
          meta: (document.querySelector('meta[name="citation_pdf_url" i]') || {}).content || null,
          links: [...document.querySelectorAll('a[href], iframe[src], embed[src], object[data]')].slice(0, 3000)
            .map(a => ({ href: a.href || a.src || a.data || '', text: ((a.innerText || a.title || a.getAttribute('aria-label') || '') + '').trim().slice(0, 80) })),
        }))()` })).result.value
      } catch { info = { url, title: '', text: '', password: false, meta: null, links: [] } }
      return { status, info }
    },
  }
}

// a page that is a check for robots, a "validate user" page or a refusal, by its words or its status
const CHECK = /captcha|are you a robot|not a robot|verify (that )?you are (a )?human|human verification|validate user|unusual traffic|checking (if the site connection is secure|your browser)|just a moment|press (and|&) hold|bot (check|detection|protection)|access denied|request unsuccessful|security check|enable javascript and cookies to continue/i
export function looksLikeCheck(r) {
  if ([403, 429, 503].includes(r.status)) return `it refused the browser (${r.status})`
  const t = `${r.info?.title || ''}\n${String(r.info?.text || '').slice(0, 1500)}`
  const m = t.match(CHECK)
  return m ? `it showed a check for robots ("${(r.info.title || m[0]).trim().slice(0, 80)}")` : null
}
// a sign-in page (never filled in)
export const looksLikeSignIn = r => /\/(login|signin|sign-in|sso|shibboleth|wayf|idp|authenticate|action\/showlogin)\b/i.test(new URL(r.info?.url || 'about:blank', 'http://x').pathname)
  || (!!r.info?.password && /sign in|log ?in|signin/i.test(r.info.title || ''))

// the page's links to this article's own PDF, best first: the citation_pdf_url the page declares, then links that
// look like a PDF and carry the article's DOI or its own address (a page's first PDF link can be a recommended
// article's). A PDF viewer page (epdf) comes after a direct file.
export function pdfLinksFor(info, doi, skip = new Set()) {
  if (!info) return []
  let art
  try { art = new URL(info.url) } catch { return [] }
  const artPath = art.pathname.replace(/\/+$/, '')
  const last = artPath.split('/').pop() || ''
  const d = String(doi).toLowerCase()
  const own = href => {
    let h = href.toLowerCase()
    try { h = decodeURIComponent(h) } catch {}
    if (h.includes(d)) return true
    try {
      const u = new URL(href)
      if (u.hostname !== art.hostname) return false
      if (artPath.length > 1 && u.pathname.startsWith(`${artPath}/`)) return true
      return last.length >= 6 && /\d/.test(last) && u.pathname.includes(last)
    } catch { return false }
  }
  const pdfish = l => /pdf/i.test(l.href) || /\bpdf\b/i.test(l.text)
  const rank = u => /epdf|\/reader\//i.test(u) ? 2 : /pdfdirect|\.pdf($|\?)|\/pdf\//i.test(u) ? 0 : 1
  const found = (info.links || []).filter(l => /^https?:/i.test(l.href) && pdfish(l) && own(l.href)).map(l => l.href.split('#')[0])
  let meta = null
  try { if (info.meta) meta = new URL(info.meta, info.url).href } catch {}
  const list = [...new Set([...(meta && /^https?:/i.test(meta) ? [meta] : []), ...found.sort((a, b) => rank(a) - rank(b))])]
  return list.filter(u => !skip.has(u))
}
