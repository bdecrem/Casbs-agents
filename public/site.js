// The little the pages need from JavaScript; every form also works without it.
// - a form with data-confirm asks before it is sent. The iPhone and Mac apps' web view shows no window.confirm and answers
//   no by itself, so for them (data-app) the question is a <dialog> in the page
document.addEventListener('submit', e => {
  const form = e.target, msg = form.getAttribute && form.getAttribute('data-confirm')
  if (msg && !asked.has(form)) {
    if (!document.documentElement.hasAttribute('data-app')) { if (!window.confirm(msg)) e.preventDefault() }
    else { e.preventDefault(); askInPage(form, msg, e.submitter); return }
  }
  for (const i of e.target.querySelectorAll ? e.target.querySelectorAll('input[data-tz]') : []) { try { i.value = i.value || Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch {} }
})
const asked = new WeakSet()     // the form whose question was just answered with yes
function askInPage(form, msg, button) {
  const box = el('dialog', 'ask'), row = el('div', 'actions')
  const no = el('button', 'button secondary', 'Cancel'), yes = el('button', 'button', button?.textContent.trim() || 'Continue')
  const words = el('p', '', msg)
  words.id = 'ask-words'
  box.setAttribute('aria-labelledby', words.id)
  row.append(no, yes)
  box.append(words, row)
  box.addEventListener('close', () => box.remove())
  no.addEventListener('click', () => box.close())
  yes.addEventListener('click', () => {
    box.close()
    asked.add(form)
    form.requestSubmit(button)
    asked.delete(form)
  })
  document.body.append(box)
  box.tabIndex = -1
  box.showModal()
  box.focus()     // the question, not Cancel, which would come up ringed
}
document.addEventListener('DOMContentLoaded', () => {
  // a proposed schedule without a time zone of its own takes this browser's
  for (const i of document.querySelectorAll('input[data-tz]')) { try { i.value = Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch {} }
  for (const x of document.querySelectorAll('[data-tz-name]')) { try { x.textContent = ` ${new Intl.DateTimeFormat('en-US', { timeZoneName: 'longGeneric' }).formatToParts(new Date()).find(p => p.type === 'timeZoneName').value}` } catch {} }
})

// - the conversation: a form with data-send is sent with fetch; the server starts the answer and returns at once, and
//   the page then shows the answer as it is written. A [data-live] block (an answer being written, after a send, a
//   reload, or for another member watching) asks the server about once a second for the text so far, with short
//   requests; when the answer is over the page reloads to show it as saved. Without JavaScript the forms are sent as
//   usual and a reload shows the answer.
// - an upload form with data-parts sends each file in parts of about 700 KB (the tunnel in front of the server
//   refuses larger requests), shows how far each file has got, and then asks for the files to be taken in.
const goTo = url => {
  const u = new URL(url, location.href)
  if (u.pathname === location.pathname) {
    // a reload comes back where the page was scrolled, and the answer may be far above: note that it is to be shown
    if (!u.hash) try { sessionStorage.setItem('show-answer', '1') } catch {}
    location.hash = u.hash; location.reload()
  } else location.href = u.href
}
window.addEventListener('load', () => {
  let show = false
  try { show = sessionStorage.getItem('show-answer') === '1'; sessionStorage.removeItem('show-answer') } catch {}
  if (!show) return
  // after the browser has put the scroll back
  setTimeout(() => {
    const said = document.querySelector('#main .notice') || document.querySelector('.notice') || document.querySelector('#main .form-error, #main .has-error')
    if (said) said.scrollIntoView({ block: 'center' }); else window.scrollTo(0, 0)
  }, 50)
})
const el = (tag, cls, t) => { const x = document.createElement(tag); if (cls) x.className = cls; if (t) x.textContent = t; return x }
// what a page says only with or only without the script; also for a pane or a page's part that the script puts in place
const scripted = root => { for (const x of root.querySelectorAll('.js-only')) x.hidden = false; for (const x of root.querySelectorAll('.no-js')) x.hidden = true }
document.addEventListener('DOMContentLoaded', () => {
  scripted(document)
  const live = document.querySelector('[data-live]')
  const thread = document.getElementById('thread')
  // The conversation stays at its end: when the page opens, while an answer is written, and when anything changes size.
  // Scrolling up lets go of the end; scrolling back down takes hold of it again. Two exceptions: an address that names a
  // source opens at that source, and a page that reloads while the person reads further up comes back where they were.
  const place = `place:${location.pathname}`
  let held = true
  if (thread) {
    const end = () => { thread.scrollTop = thread.scrollHeight }
    const gap = () => thread.scrollHeight - thread.clientHeight - thread.scrollTop
    let kept = null, last = 0, opened = false
    try { kept = sessionStorage.getItem(place); sessionStorage.removeItem(place) } catch {}
    const named = location.hash.length > 1 && location.hash !== '#end' && document.getElementById(location.hash.slice(1))
    const start = () => {
      if (kept !== null) { held = false; thread.scrollTop = Number(kept) }
      else if (named && thread.contains(named)) {     // a place inside something folded (a decided table, from the Sources page): open it first
        for (let d = named.closest('details:not([open])'); d; d = d.parentElement?.closest('details:not([open])')) d.open = true
        held = false; named.scrollIntoView({ block: 'start' })
      }
      else end()
      last = thread.scrollTop
    }
    start()
    const ready = () => { if (!opened) { start(); opened = true } }
    if (document.readyState === 'complete') ready(); else window.addEventListener('load', ready)
    thread.addEventListener('scroll', () => {
      const top = thread.scrollTop
      if (gap() < 60) held = true
      else if (opened && top < last - 1) held = false
      last = top
    }, { passive: true })
    for (const kind of ['wheel', 'touchstart']) thread.addEventListener(kind, () => { opened = true }, { passive: true })
    if (window.ResizeObserver) {
      const sizes = new ResizeObserver(() => { if (held) end() })
      sizes.observe(thread)
      for (const x of thread.children) sizes.observe(x)
    }
  }
  const keepPlace = () => { try { sessionStorage.setItem(place, String(Math.round(thread.scrollTop))) } catch {} }
  const reload = () => { if (!held) keepPlace(); if (location.hash) history.replaceState(history.state, '', location.pathname + location.search); location.reload() }
  if (!window.fetch) return
  const text = document.querySelector('textarea[name="text"]')
  if (text) text.addEventListener('keydown', e => {
    // Enter sends and Shift+Enter makes a new line; on a touch keyboard Enter is a new line
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return
    if (!(e.metaKey || e.ctrlKey) && matchMedia('(pointer: coarse)').matches) return
    e.preventDefault()
    if (text.value.trim() && !text.form.querySelector('.send').disabled) text.form.requestSubmit()
  })
  // what is typed while an answer is being written outlives the page's reload
  const draft = `draft:${location.pathname}`
  const keep = v => { try { v ? sessionStorage.setItem(draft, v) : sessionStorage.removeItem(draft) } catch {} }
  if (text) {
    const grow = () => { if (window.CSS && CSS.supports('field-sizing', 'content')) return; text.style.height = 'auto'; text.style.height = `${text.scrollHeight}px` }
    try { if (!text.value) text.value = sessionStorage.getItem(draft) || '' } catch {}
    text.addEventListener('input', () => { keep(text.value); grow() })
    grow()
    text.form.addEventListener('click', e => { if (!e.target.closest('button')) text.focus() })
    if (!text.value && matchMedia('(pointer: fine)').matches) text.focus({ preventScroll: true })
  }
  // "Add files": choosing the files uploads them
  const attach = document.querySelector('[data-attach]'), files = document.getElementById('f-files')
  if (attach && files) {
    attach.addEventListener('click', () => files.click())
    files.addEventListener('change', () => { if (files.files.length) files.form.requestSubmit() })
  }
  const SENDS = 'form[data-send] button, form[data-parts] button, button[data-lock]'
  const lock = () => { for (const b of document.querySelectorAll(SENDS)) b.disabled = true }
  const unlock = () => { for (const b of document.querySelectorAll(SENDS)) b.disabled = false }

  for (const form of document.querySelectorAll('form[data-send]')) {
    form.addEventListener('submit', async e => {
      if (e.defaultPrevented) return
      const data = new FormData(form)
      if (!String(data.get('text') || '').trim()) return
      e.preventDefault()
      lock()
      try {
        const res = await fetch(form.action, { method: 'POST', body: new URLSearchParams(data), headers: { Accept: 'application/json' }, credentials: 'same-origin' })
        const j = await res.json()
        if ('write' in form.dataset) keep('')
        goTo(j.url)
      } catch { unlock(); form.submit() }
    })
  }

  if (live) {
    const flow = live.querySelector('.live-flow'), wait = live.querySelector('.live-wait')
    // while the agent works: three copper blocks hopping like a hammer on a bench, and a verb from the Workshop that
    // changes every ten seconds (Bart, Dec 17: "Writing..." with "no motion AT ALL ... makes the user worried the app
    // broken"). Reduced motion: the blocks breathe instead of hopping (site.css).
    const VERBS = ['Leafing through the stacks', 'Pulling the files', 'Checking the footnotes', 'Sharpening the pencil', 'Measuring twice',
      'Cross-referencing', 'Taking notes in the margin', 'Weighing the evidence', 'Sanding the rough edges', 'Turning the lamp up']
    let v = Math.floor(Math.random() * VERBS.length)
    const verb = el('span', 'verb', VERBS[v])
    const hop = el('span', 'hop'); hop.setAttribute('aria-hidden', 'true'); hop.append(el('i'), el('i'), el('i'))
    wait.className = 'working'
    wait.setAttribute('role', 'status')
    wait.replaceChildren(hop, verb)
    setInterval(() => {
      v = (v + 1 + Math.floor(Math.random() * (VERBS.length - 1))) % VERBS.length
      verb.classList.add('out')
      setTimeout(() => { verb.textContent = VERBS[v]; verb.classList.remove('out') }, 260)
    }, 10000)
    let shown = ''
    const marks = live.querySelectorAll('.live-marks > svg')
    const show = a => {
      const key = JSON.stringify(a.parts)
      if (key === shown) return
      shown = key
      // in the order it happens: a sentence, the steps under it, the next sentence (lib/views/researcher.mjs liveAnswer)
      const blocks = []
      for (const p of a.parts) {
        if (p.t === 'step') {
          if (blocks.at(-1)?.tagName !== 'UL') blocks.push(el('ul', 'msg-steps'))
          // the same mark as the finished answer has (stepLi in lib/views/researcher.mjs); the server says which step failed
          const li = el('li', p.f ? 'failed' : '', p.d), mark = marks[p.f ? 1 : 0]
          if (mark) li.prepend(mark.cloneNode(true))
          blocks.at(-1).append(li)
        } else if (p.t === 'text' && p.d.trim()) {
          const b = el('div', 'answer live')
          b.append(...p.d.split(/\n{2,}/).filter(t => t.trim()).map(t => el('p', '', t)))
          blocks.push(b)
        }
      }
      flow.replaceChildren(...blocks)
      const err = a.parts.filter(p => p.t === 'error').pop()
      let e = live.querySelector('.msg-error')
      if (err && !e) { e = el('p', 'msg-error'); wait.before(e) }
      if (e) e.textContent = err ? err.d : ''
    }
    const poll = async () => {
      try {
        const res = await fetch(live.dataset.live, { headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' })
        if (res.ok) {
          const a = await res.json()
          if (!a.answering) { reload(); return }
          show(a)
        }
      } catch { /* try again */ }
      setTimeout(poll, 1000)
    }
    lock()
    setTimeout(poll, 300)
  }

  // a job is running and will report here when it ends: look every few seconds, and show the report when it comes
  const watch = document.querySelector('[data-watch]')
  if (watch) {
    const words = document.querySelector('[data-working]')
    let quiet = 0
    const look = async () => {
      try {
        const res = await fetch(watch.dataset.watch, { headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' })
        if (res.ok) {
          const a = await res.json()
          if (a.answering || String(a.last) !== watch.dataset.last) { reload(); return }
          if (words && a.working) words.textContent = a.working
          if (words && a.working === '' && ++quiet > 5) { reload(); return }      // it ended and had nothing to report here
        }
      } catch { /* try again */ }
      setTimeout(look, 3000)
    }
    setTimeout(look, 3000)
  }

  {   // on the document, not on each form: a form that comes later (in a pane, in a page put in place) sends in parts too
    document.addEventListener('submit', async e => {
      const form = e.target.closest && e.target.closest('form[data-parts]')
      if (!form || e.defaultPrevented) return
      const input = form.querySelector('input[type=file]')
      const files = [...input.files]
      if (!files.length) return
      e.preventDefault()
      lock()
      const csrf = form.querySelector('input[name=csrf]').value
      const begin = form.dataset.parts
      const list = form.querySelector('.upload-progress')
      list.hidden = false
      list.replaceChildren()
      const mb = n => { const m = n / 1048576; return m < 10 ? m.toFixed(1) : String(Math.round(m)) }
      const post = (url, fields) => fetch(url, { method: 'POST', body: new URLSearchParams({ csrf, ...fields }), headers: { Accept: 'application/json' }, credentials: 'same-origin' })
      const ids = []
      for (const f of files) {
        const li = el('li', '', `${f.name}: waiting`)
        list.append(li)
        f.li = li
      }
      const fail = (li, msg) => { li.textContent = msg; li.className = 'msg-error'; unlock() }
      for (const f of files) {
        const li = f.li
        let r, j
        try { r = await post(begin, { name: f.name, size: f.size }); j = await r.json() } catch { return fail(li, `${f.name}: the server could not be reached. Try again.`) }
        if (!r.ok) return fail(li, j.error || `${f.name} was refused.`)
        const id = j.id
        let off = 0, tries = 0
        const PART = 700 * 1024
        while (off < f.size) {
          li.textContent = `${f.name}: ${mb(off)} of ${mb(f.size)} MB`
          try {
            r = await fetch(`${begin}/${id}/part?offset=${off}`, { method: 'POST', body: f.slice(off, off + PART),
              headers: { 'Content-Type': 'application/octet-stream', 'X-CSRF-Token': csrf, Accept: 'application/json' }, credentials: 'same-origin' })
            j = r.headers.get('content-type')?.includes('json') ? await r.json() : {}
          } catch { r = null; j = {} }
          if (r && r.ok) { off = j.received; tries = 0; continue }
          if (r && r.status === 409 && typeof j.received === 'number') { off = j.received; continue }   // resume where the server is
          if (++tries > 4) return fail(li, `${f.name} stopped at ${mb(off)} of ${mb(f.size)} MB: ${j.error || 'a part was refused'}. Try again.`)
          await new Promise(x => setTimeout(x, 1000 * tries))
          try { const s = await fetch(`${begin}/${id}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } }); if (s.ok) off = (await s.json()).received } catch {}
        }
        li.textContent = `${f.name}: ${mb(f.size)} of ${mb(f.size)} MB`
        ids.push(id)
      }
      const last = el('li', '', 'Taking the files in…')
      list.append(last)
      try {
        const r = await post(form.dataset.done, { ids: ids.join(',') })
        const j = await r.json()
        if (!r.ok) return fail(last, j.error || 'The files could not be taken in.')
        // from a pane (the Library beside the page) the answer goes into the pane: an upload does not close it
        if (form.closest('.side.archive')) {
          const u = new URL(j.url, location.href)
          unlock()
          try { await openPane(`${u.pathname}${u.search}${u.search ? '&' : '?'}pane=1`, false); return } catch {}
        }
        goTo(j.url)
      } catch { fail(last, 'The server could not be reached. Try again.') }
    })
  }
})

// - sign-up: the name in addresses suggested from the name as it is typed (the server makes the same choice when the
//   field is left empty, so this only shows it)
document.addEventListener('DOMContentLoaded', () => {
  const h = document.querySelector('[data-handle-for]')
  const n = h && document.getElementById(h.dataset.handleFor)
  if (!n) return
  const show = () => {
    const w = n.value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/[a-z0-9]+/g) || []
    h.placeholder = w.length ? w[0].slice(0, 30) : ''
  }
  n.addEventListener('input', show); show()
})

// a job that is still running: its page is brought up to date every few seconds. Only the page's own part is fetched and
// put in place, never a reload: a reload closed the pane beside the page (Luke, Dec 27: the pane "dropped after a few
// seconds"), closed the help window and wiped a field being filled in (Claudia's review, the same day). A turn is
// skipped while a field of the page has the cursor or holds something not sent yet.
let turning = false
function keepUpToDate() {      // also called when a button's answer is put into the page and starts a job (the last listener)
  const r = document.querySelector('[data-reload]')
  if (!r || turning) return
  turning = true
  const every = Number(r.dataset.reload) * 1000
  const inUse = main => { const at = document.activeElement
    if (at && main.contains(at) && /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName)) return true
    // a box ticked and not sent counts too: Safari and the apps give a clicked box no cursor (Claudia, Dec 27)
    return [...main.querySelectorAll('input, textarea')].some(f => f.type === 'file' ? f.files.length : /^(checkbox|radio)$/.test(f.type) ? f.checked !== f.defaultChecked : !/^(hidden|submit|button)$/.test(f.type) && f.value !== f.defaultValue) }
  const turn = async () => {
    const now = document.querySelector('[data-reload]'), main = document.getElementById('main')
    if (!now) { turning = false; return }
    if (!main || !main.contains(now) || !window.fetch) { if (!document.hidden) location.reload(); else setTimeout(turn, every); return }
    if (!document.hidden && !inUse(main)) {
      try {
        const res = await fetch(location.href, { credentials: 'same-origin' })
        const next = res.ok && new DOMParser().parseFromString(await res.text(), 'text/html').getElementById('main')
        if (next && document.getElementById('main') === main && !inUse(main)) { main.replaceChildren(...next.childNodes); scripted(main) }
      } catch {}
    }
    setTimeout(turn, every)
  }
  setTimeout(turn, every)
}
document.addEventListener('DOMContentLoaded', keepUpToDate)

// - the two menus in the sidebar (the project switcher, the person's) close on a click elsewhere and on Escape
document.addEventListener('click', e => { for (const m of document.querySelectorAll('.menu[open]')) if (!m.contains(e.target)) m.open = false })
document.addEventListener('keydown', e => {
  const m = e.key === 'Escape' && document.querySelector('.menu[open]')
  if (m) { m.open = false; m.querySelector('summary').focus() }
})

// - the look chooser on the Account page (a tile per look): the look changes at once (a look's own icons are already in
//   the page; CSS shows them), the browser bar takes its colour, and it is saved with fetch. Without the script the form
//   is sent and the page comes back in the new look.
const setBar = c => { const tc = document.querySelector('meta[name="theme-color"]'); if (tc && c) tc.setAttribute('content', c) }
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('form[data-look] button[name="look"]')
  if (!b || !window.fetch) return
  e.preventDefault()
  const v = b.value, form = b.form, was = form.querySelector('button[aria-pressed="true"]')
  if (was === b) return
  document.documentElement.setAttribute('data-theme', v)
  setBar(b.dataset.themeColor)
  for (const x of form.querySelectorAll('button[name="look"]')) x.setAttribute('aria-pressed', String(x === b))
  const data = new URLSearchParams(new FormData(form)); data.set('look', v)
  try { await fetch(form.action, { method: 'POST', body: data, headers: { Accept: 'application/json' }, credentials: 'same-origin' }) } catch {}
})

// - the signed-out pages' sky (Day → Dusk → Night): the drawing turns by CSS, the new look spreads over the page in a
//   circle from the button (View Transitions, where the browser has them), and the choice is saved with fetch. Without
//   the script the form is sent with the next look and the page comes back in it.
const SKY = { light: 'Day', house: 'Dusk', dark: 'Night' }, SKY_NEXT = { light: 'house', house: 'dark', dark: 'light' }
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('form[data-sky] button[name="look"]')
  if (!b || !window.fetch) return
  e.preventDefault()
  const root = document.documentElement, v = b.value
  let colors = {}
  try { colors = JSON.parse(b.form.dataset.themeColors || '{}') } catch {}
  const turn = () => {
    root.setAttribute('data-theme', v)
    b.value = SKY_NEXT[v]
    b.setAttribute('aria-label', `${SKY[v]}. Switch to ${SKY[SKY_NEXT[v]].toLowerCase()}.`)
    setBar(colors[v])
  }
  const still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches
  if (document.startViewTransition && !still) {
    const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2
    root.style.setProperty('--sky-x', `${x}px`); root.style.setProperty('--sky-y', `${y}px`)
    root.style.setProperty('--sky-r', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`)
    root.classList.add('sky-turning')
    document.startViewTransition(turn).finished.finally(() => root.classList.remove('sky-turning'))
  } else turn()
  const data = new URLSearchParams(new FormData(b.form)); data.set('look', v)
  fetch(b.form.action, { method: 'POST', body: data, headers: { Accept: 'application/json' }, credentials: 'same-origin' }).catch(() => {})
})

// - in the conversation, a quote's page or an output opens in the pane beside it (a link with data-pane), and the
//   conversation stays where it is. Without the script the link opens the reader or the output's page.
let paneFrom = null
// An archive page open in the pane stays until its X is pressed (Luke, Dec 27: "any clicking or doing should not make
// panes disappear unless they are explicitly closed"): the open pane is noted for the project in this tab, and a page
// of that project that loads without it (after a button, an upload, a reload) opens it again. Not on a phone, where the
// pane covers the page.
const projectBase = () => { const r = document.querySelector('.rail .p.open'); return r ? r.getAttribute('href') : '' }
const keptPane = { key: () => `casbs-pane:${projectBase()}`,
  get() { try { return projectBase() ? sessionStorage.getItem(this.key()) || '' : '' } catch { return '' } },
  set(url) { try { if (projectBase()) { if (url) sessionStorage.setItem(this.key(), url); else sessionStorage.removeItem(this.key()) } } catch {} } }
const openPane = async (url, push) => {
  const res = await fetch(url, { credentials: 'same-origin' })
  if (!res.ok) throw new Error(String(res.status))
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html')
  const next = doc.querySelector('.desk > .side'), now = document.querySelector('.desk > .side'), desk = document.querySelector('.desk')
  if (!desk) throw new Error('no desk')
  // the page has no pane yet (an archive page opened from the rail): it gets one; the answer has none (closing an
  // archive where the page had none): the pane goes
  const ov = document.querySelector('.rail a[data-overview]')
  if (ov) ov.removeAttribute('aria-current')
  // on a phone the pane covers the page: closing it comes back to where the person was, not to the page's end
  if (!next) { if (now) now.remove(); desk.classList.remove('has-side'); markArchive(''); keptPane.set(''); if (paneFrom !== null) { window.scrollTo(0, paneFrom); paneFrom = null } return }
  if (!now && matchMedia('(max-width: 900px)').matches) paneFrom = window.scrollY
  if (now) now.replaceWith(next); else { desk.append(next); desk.classList.add('has-side') }
  scripted(next)
  markArchive(next.matches('.archive') ? url.replace(/\?.*$/, '') : '')
  keptPane.set(next.matches('.archive') && /[?&]pane=1$/.test(url) ? url : '')
  // the overview came back in the pane, open: its entry in the rail is marked again
  if (ov && next.matches('.info') && desk.classList.contains('panel-open')) ov.setAttribute('aria-current', 'page')
  next.scrollTop = 0
  const mark = next.querySelector('mark')
  if (mark) mark.scrollIntoView({ block: 'center' })
  if (push) history.pushState({ pane: true }, '', url.replace(/[?&]open=none$/, ''))
  if (matchMedia('(max-width: 900px)').matches) next.scrollIntoView({ block: 'start' })
}
// - the overview beside the conversation opens and closes from its entry in the rail (above Library, Bart, Dec 18) and
//   its X; the choice is kept in a cookie so the next page comes that way. The rail's entry is marked while it is open.
//   On a page without the overview (Library as a page, a job) the entry's link goes to the conversation with it open.
document.addEventListener('click', async e => {
  const a = e.target.closest && e.target.closest('a[data-panel]')
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return
  const desk = document.querySelector('.desk')
  if (!desk || !desk.querySelector(':scope > main.convo') || !document.querySelector('.convo-top')) return
  const entry = document.querySelector('.rail a[data-overview]')
  e.preventDefault()
  const other = desk.querySelector(':scope > .side:not(.info)')      // a source, an output or a page is open there: the overview takes its place
  if (other && window.fetch) { try { await openPane(`${location.pathname}?open=none`, true) } catch { location.href = `${location.pathname}?open=info`; return } }
  const open = other ? true : a.matches('.side a') ? false : !desk.classList.contains('panel-open')
  desk.classList.toggle('panel-open', open)
  if (entry) { if (open) entry.setAttribute('aria-current', 'page'); else entry.removeAttribute('aria-current') }
  document.cookie = `casbs_agents_overview=${open ? 'open' : 'closed'}; path=/; max-age=31536000; samesite=lax`
  if (!open && entry && entry.offsetParent) entry.focus({ preventScroll: true })
})
// - the table of proposed sources: a click anywhere on a row ticks it, "Select all" ticks every row still open, and the
//   button says how many it approves
const countPicks = form => {
  const boxes = [...form.querySelectorAll('tbody input[type="checkbox"]')], n = boxes.filter(b => b.checked).length
  const all = form.querySelector('[data-all]'), label = form.querySelector('[data-n]')
  if (all) { all.checked = n > 0 && n === boxes.length; all.indeterminate = n > 0 && n < boxes.length }
  if (label) label.textContent = n ? ` ${n}` : ''
}
document.addEventListener('change', e => {
  const form = e.target.closest && e.target.closest('form[data-sources]')
  if (!form) return
  if (e.target.matches('[data-all]')) for (const b of form.querySelectorAll('tbody input[type="checkbox"]')) b.checked = e.target.checked
  countPicks(form)
})
document.addEventListener('click', e => {
  const row = e.target.closest && e.target.closest('form[data-sources] tr.proposed')
  if (!row || e.target.closest('a, input, details') || String(getSelection())) return
  row.querySelector('input').click()
})
document.addEventListener('DOMContentLoaded', () => { document.documentElement.classList.add('js'); document.querySelectorAll('form[data-sources]').forEach(countPicks) })

document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[data-pane]')
  if (!a || !window.fetch || e.metaKey || e.ctrlKey || e.shiftKey) return
  e.preventDefault()
  // an archive page from the rail opens beside the page and is not put in the history (its address is the pane alone)
  const url = a.getAttribute('data-pane'), archive = /[?&]pane=1$/.test(url)
  openPane(url, !archive).catch(() => { location.href = a.href })
})
// - an archive in the pane: its own links to the project's pages stay in the pane, Close puts back what the page had
//   there (the overview) or takes the pane away; the rail marks the archive that is open
const markArchive = path => document.querySelectorAll('.rail .archives a').forEach(a => {
  if (a.getAttribute('href') === path) a.setAttribute('aria-current', 'page')
  else if (!location.pathname.startsWith(a.getAttribute('href'))) a.removeAttribute('aria-current')
})
document.addEventListener('click', e => {
  const close = e.target.closest && e.target.closest('.side.archive a[data-close-pane]')
  if (close && window.fetch && !e.metaKey && !e.ctrlKey) {
    e.preventDefault()
    return openPane(`${location.pathname}?open=none`, false).catch(() => { document.querySelector('.desk > .side')?.remove(); document.querySelector('.desk')?.classList.remove('has-side'); markArchive(''); keptPane.set('') })
  }
  if (e.target.closest && e.target.closest('.side.archive .archive-bar a:not([data-close-pane])')) keptPane.set('')      // "Open as a page": the pane has become the page
  const a = e.target.closest && e.target.closest('.side.archive .archive-body a[href^="/"]')
  if (!a || !window.fetch || e.metaKey || e.ctrlKey || e.shiftKey || a.hasAttribute('download') || a.target) return
  const rail = document.querySelector('.rail .p.open')
  const base = rail && rail.getAttribute('href')
  const path = a.getAttribute('href')
  if (!base || !path.startsWith(`${base}/`) || /\/file($|\?)|\.(csv|bib|xlsx|zip)(\?|$)|\/chat\//.test(path)) return
  e.preventDefault()
  const bare = path.split('#')[0]
  openPane(bare + (bare.includes('?') ? '&' : '?') + 'pane=1', false).catch(() => { location.href = path })
})
// an output shown in the conversation opens beside it from anywhere on it, not only its title
document.addEventListener('click', e => {
  const made = e.target.closest && e.target.closest('[data-made]')
  if (made && !e.target.closest('a, button') && !String(getSelection())) made.querySelector('h3 a').click()
})
window.addEventListener('popstate', () => { if (document.querySelector('.desk > .side')) openPane(location.href, false).catch(() => location.reload()) })

// - "Talk about this" beside the question and the plan (a link with data-say): puts the words in the message box and the
//   cursor after them, without sending. Text already in the box stays; the words go after it on a new line. Without
//   the script the link reloads the conversation with the box filled in.
const toEnd = t => { t.focus(); t.setSelectionRange(t.value.length, t.value.length) }
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[data-say]')
  const t = document.getElementById('f-text')
  if (!a || !t || e.metaKey || e.ctrlKey || e.shiftKey) return
  e.preventDefault()
  const say = a.getAttribute('data-say')
  const now = t.value.replace(/\s+$/, '')
  if (!now.includes(say)) t.value = now ? `${now}\n\n${say} ` : `${say} `
  t.dispatchEvent(new Event('input', { bubbles: true }))
  // on a phone the overview covers the box: close it
  if (a.closest('.side') && matchMedia('(max-width: 900px)').matches) document.querySelector('.side a[data-panel]').click()
  toEnd(t)
})
document.addEventListener('DOMContentLoaded', () => {
  const t = document.querySelector('#f-text[autofocus]')
  if (t && t.value) { t.value = `${t.value} `; toEnd(t) }
})

// - the line between the page and the pane is a handle (Bart, Dec 17: "width-adjustable ... drag from anywhere on that
//   divider line"). One grip sits over the pane's left edge; dragging it sets the pane's width (--side-w for a pane
//   beside the page, --info-w for the overview), kept in this browser per kind; a double click forgets it; arrow keys
//   move it 24px. The page keeps at least 440px, the pane 300px.
const GRIP_MIN = 300, PAGE_MIN = 440
const paneNow = () => { const s = document.querySelector('.desk > .side'); return s && s.offsetParent !== null && s.getBoundingClientRect().width > 0 ? s : null }
const paneVar = s => s.matches('.info') ? '--info-w' : '--side-w'
const clampW = w => Math.round(Math.max(GRIP_MIN, Math.min(w, innerWidth - 232 - PAGE_MIN)))
const setPaneW = (desk, v, w) => { if (w == null) desk.style.removeProperty(v); else desk.style.setProperty(v, `${clampW(w)}px`) }
let grip
const placeGrip = () => {
  const desk = document.querySelector('.desk'), s = paneNow()
  if (!desk || !s || matchMedia('(max-width: 900px)').matches) { if (grip) grip.hidden = true; return }
  if (!grip) {
    grip = document.createElement('div')
    grip.className = 'grip'
    grip.setAttribute('role', 'separator'); grip.setAttribute('aria-orientation', 'vertical')
    grip.setAttribute('aria-label', 'Width of the pane'); grip.tabIndex = 0
    document.body.append(grip)
    grip.addEventListener('pointerdown', e => {
      const p = paneNow(); if (!p || e.button !== 0) return
      e.preventDefault(); grip.setPointerCapture(e.pointerId)
      const v = paneVar(p), d = document.querySelector('.desk')
      grip.classList.add('dragging'); document.documentElement.classList.add('resizing')
      const move = m => { setPaneW(d, v, innerWidth - m.clientX); placeGrip() }
      const up = () => {
        grip.classList.remove('dragging'); document.documentElement.classList.remove('resizing')
        grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up)
        try { localStorage.setItem(`pane${v}`, String(Math.round(paneNow().getBoundingClientRect().width))) } catch {}
      }
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up)
    })
    grip.addEventListener('dblclick', () => { const p = paneNow(); if (!p) return; const v = paneVar(p); setPaneW(document.querySelector('.desk'), v, null); try { localStorage.removeItem(`pane${v}`) } catch {}; placeGrip() })
    grip.addEventListener('keydown', e => {
      const p = paneNow(); if (!p || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
      e.preventDefault()
      const v = paneVar(p), w = p.getBoundingClientRect().width + (e.key === 'ArrowLeft' ? 24 : -24)
      setPaneW(document.querySelector('.desk'), v, w); placeGrip()
      try { localStorage.setItem(`pane${v}`, String(Math.round(paneNow().getBoundingClientRect().width))) } catch {}
    })
  }
  grip.hidden = false
  grip.style.left = `${s.getBoundingClientRect().left}px`
}
const keptWidths = () => {
  const desk = document.querySelector('.desk'); if (!desk) return
  for (const v of ['--side-w', '--info-w']) { let w = null; try { w = localStorage.getItem(`pane${v}`) } catch {}; if (w && !matchMedia('(max-width: 900px)').matches) setPaneW(desk, v, Number(w)) }
}
document.addEventListener('DOMContentLoaded', () => {
  keptWidths(); placeGrip()
  const desk = document.querySelector('.desk'); if (!desk || !window.MutationObserver) return
  // the pane comes, goes or changes (openPane, the overview's toggle): the grip follows
  new MutationObserver(() => requestAnimationFrame(placeGrip)).observe(desk, { childList: true, attributes: true, attributeFilter: ['class'] })
  if (window.ResizeObserver) new ResizeObserver(() => placeGrip()).observe(desk)
})
addEventListener('resize', () => { keptWidths(); placeGrip() })

// - another project clicked in the rail: the open one's pages fold shut and the clicked one's unfold under it before the
//   next page comes (Bart, Dec 17: "a subtle motion effect when the user clicks on a different project"). The sets of
//   pages are the server's archivesOf(), by kind (data-kind on the project's link).
const ARCHIVES = {
  research: [['?open=info', 'Overview'], ['/library', 'Library'], ['/sources', 'Sources'], ['/outputs', 'Outputs'], ['/decisions', 'Lab Notebook'], ['/settings', 'Settings']],
  builder: [['?open=info', 'Overview'], ['/library', 'Library'], ['/sources', 'Sources'], ['/outputs', 'Outputs'], ['/files', 'Files'], ['/runs', 'Runs'], ['/versions', 'Versions'], ['/downloads', 'Downloads'], ['/decisions', 'Lab Notebook'], ['/settings', 'Settings']],
  reviewer: [['/library', 'Library'], ['/settings', 'Settings']],
  reporter: [['/editions', 'Editions'], ['/stories', 'Stories'], ['/brief', 'Brief'], ['/settings', 'Settings']],
  part: [['?open=info', 'Overview'], ['/library', 'Library'], ['/outputs', 'Outputs'], ['/settings', 'Settings']],
  later: [['/settings', 'Settings']],
}
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('.rail .rail-nav a.p[data-kind]')
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0 || matchMedia('(max-width: 900px)').matches) return
  if (!Element.prototype.animate) return
  e.preventDefault()
  // with reduced motion the pages only fade, nothing slides (Bart's own Mac has it on, so this is what he sees there)
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const T = calm ? 160 : 200, ease = 'cubic-bezier(.2, .7, .2, 1)'
  const old = document.querySelector('.rail .p.open'), oldList = old && old.nextElementSibling
  if (old) { old.classList.remove('open'); old.removeAttribute('aria-current') }
  if (oldList && oldList.matches('.archives')) {
    const h = oldList.getBoundingClientRect().height
    if (calm) oldList.remove()
    else oldList.animate([{ height: `${h}px`, opacity: 1 }, { height: '0px', opacity: 0, marginBottom: '0px', marginTop: '0px' }], { duration: T, easing: ease, fill: 'forwards' })
  }
  const list = document.createElement('div')
  list.className = 'archives'; list.setAttribute('role', 'group')
  const base = a.getAttribute('href')
  for (const [sub, label] of ARCHIVES[a.dataset.kind] || []) { const l = document.createElement('a'); l.className = 'a'; l.href = base + sub; l.textContent = label; list.append(l) }
  if (a.dataset.site) { const l = document.createElement('a'); l.className = 'a'; l.href = a.dataset.site; l.textContent = 'Website'; list.firstElementChild.after(l) }
  a.classList.add('open'); a.setAttribute('aria-current', 'page')
  a.after(list)
  const h = list.getBoundingClientRect().height
  list.animate(calm ? [{ opacity: 0 }, { opacity: 1 }] : [{ height: '0px', opacity: 0 }, { height: `${h}px`, opacity: 1 }], { duration: T, easing: ease })
  setTimeout(() => { location.href = base }, T)
})

// thumbs up and down on a newsletter's stories (lib/reporter/votes.mjs): the page a thumb in an email opens sends its
// form at once; in the frame on an edition's page the frame says which thumb was pressed, and this page saves it
document.querySelector('form[data-send-now]')?.requestSubmit()
addEventListener('message', async e => {
  const v = e.data && e.data.vote
  const frame = v && [...document.querySelectorAll('iframe[data-votes]')].find(f => f.contentWindow === e.source)
  if (!frame || !/^[\w.-]+$/.test(v.ref)) return
  try {
    const res = await fetch(`/vote/${v.ref}`, { method: 'POST', body: new URLSearchParams({ csrf: frame.dataset.votes, vote: v.vote, reason: v.reason }), headers: { Accept: 'application/json' }, credentials: 'same-origin' })
    if (res.ok) e.source.postMessage({ voted: await res.json() }, '*')
  } catch {}
})

// "What is this?" outside the conversation (Luke, Dec 27: "it should pop up a new window that you can then close, so on
// the desktop you can still see the window behind that the ? is explaining"): the help opens in a small window over the
// corner of the page, which stays in view and in use behind it. Close, Escape or the question mark again shuts it.
// In the conversation it opens in the pane (data-pane), and without the script the link opens the help's own page.
document.addEventListener('click', async e => {
  const a = e.target.closest && e.target.closest('a.help-link:not([data-pane]), a.note-link')
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return
  e.preventDefault()
  const old = document.querySelector('dialog.help-pop')
  if (old) { const same = old.dataset.from === a.href; keepNote(old); old.remove(); if (same) return }
  if (helpComing) return          // a second click while the first is still fetching: one window
  helpComing = true
  try {
    const res = await fetch(a.href, { credentials: 'same-origin' })
    if (!res.ok) throw new Error(String(res.status))
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html')
    const text = doc.querySelector('article.help-doc, .note-doc'), title = doc.querySelector('h1.page-title')
    if (!text || !title) throw new Error('no help')
    const pop = document.createElement('dialog')
    pop.className = 'help-pop'
    pop.dataset.from = a.href
    pop.setAttribute('aria-label', a.classList.contains('note-link') ? 'Note for the developers' : 'What is this?')
    const close = document.createElement('button')
    close.type = 'button'; close.className = 'close icon-button'; close.setAttribute('aria-label', 'Close')
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), x = document.createElementNS(NS, 'path')
    svg.setAttribute('viewBox', '0 0 18 18'); svg.setAttribute('aria-hidden', 'true'); x.setAttribute('d', 'M5 5l8 8M13 5l-8 8'); svg.append(x); close.append(svg)
    const head = document.createElement('div'), h = document.createElement('h2')
    head.className = 'help-pop-top'; h.textContent = title.textContent; head.append(h, close)
    pop.append(head, document.importNode(text, true))
    const shut = () => { keepNote(pop); pop.remove(); a.focus() }
    close.addEventListener('click', shut)
    // Escape shuts it, except over something typed and not saved (a note for the developers)
    pop.addEventListener('keydown', k => { if (k.key === 'Escape' && !(k.target.matches && k.target.matches('textarea') && k.target.value.trim())) shut() })
    // a note for the developers (developer mode, lib/notes.mjs) is written and answered in this window: its forms and
    // its "Look again" are sent from here and the answer's .note-doc takes the place of the one shown, so the page
    // the note is about stays as it is.
    const swap = async (url, init) => {
      const r = await fetch(url, { credentials: 'same-origin', ...init })
      const next = new DOMParser().parseFromString(await r.text(), 'text/html').querySelector('.note-doc')
      if (!next) throw new Error('no note')
      pop.querySelector('.note-doc').replaceWith(document.importNode(next, true))
      const first = pop.querySelector('.note-doc textarea')
      if (first) first.focus()
    }
    pop.addEventListener('submit', async s => {
      const form = s.target
      if (!form.closest('.note-doc')) return
      s.preventDefault(); s.stopPropagation()
      const button = form.querySelector('button[type="submit"]')
      if (button) button.disabled = true
      try { await swap(form.action, { method: 'POST', body: new URLSearchParams(new FormData(form)) }) }
      catch {
        // never sent again by itself: the server may have taken it. The words stay, and the person looks and decides.
        const said = document.createElement('p'), list = document.createElement('a')
        said.className = 'form-error'; said.setAttribute('role', 'alert')
        list.href = '/owners/notes'; list.target = '_blank'; list.rel = 'noopener'; list.textContent = 'Notes page'
        said.append('No answer came back. Your words are still here. See on the ', list, ' whether they were saved before you send them again.')
        for (const e of form.parentNode.querySelectorAll('.form-error')) e.remove()
        form.before(said)
        if (button) button.disabled = false
      }
    })
    pop.addEventListener('click', async c => {
      const again = c.target.closest && c.target.closest('a[data-note-again]')
      if (!again) return
      c.preventDefault(); c.stopPropagation()
      try { await swap(again.href) } catch { location.href = again.href }
    })
    document.body.append(pop)
    pop.show()
    const write = pop.querySelector('.note-doc textarea')
    if (write && notesKept.has(a.href)) write.value = notesKept.get(a.href)
    if (write) write.focus(); else close.focus()
  } catch { location.href = a.href } finally { helpComing = false }
})
let helpComing = false
// A note that is closed before it is saved keeps its words, and the next press on the same pencil shows them again,
// for as long as the page is open.
const notesKept = new Map()
function keepNote(pop) {
  const words = pop.querySelector('.note-form textarea[name="words"]')?.value
  if (words && words.trim()) notesKept.set(pop.dataset.from, words); else notesKept.delete(pop.dataset.from)
}

// Forms and the pane (Luke, Dec 27: on Save "the settings page took over the whole window. It should stay in the side
// panel", and "any clicking or doing should not make panes disappear unless they are explicitly closed"):
// - a form sent from an archive page in the pane puts its answer into the pane;
// - a form of the page sent while a pane is open beside it puts its answer into the page's own part.
// The server says where the answer is without spending its message (X-Answer-As, done() in lib/pages.mjs), so an
// answer outside the project's pages (a project deleted or renamed) is opened as a page with its message. A form that
// asks first comes here once the answer is yes. A form that sends its files with it (a sample review in Settings) goes
// the same way, files and all; one that sends them in parts (data-parts) goes on as before, and so does every form
// without the script.
const sendForm = async (form, submitter) => {
  let data
  try { data = new FormData(form, submitter) } catch { data = new FormData(form) }
  const res = await fetch(form.action, { method: 'POST', credentials: 'same-origin', headers: { 'X-Answer-As': 'json' }, body: form.enctype === 'multipart/form-data' ? data : new URLSearchParams(data) })
  if ((res.headers.get('content-type') || '').includes('application/json')) {
    const j = await res.json()
    if (!j || typeof j.url !== 'string') throw new Error('no answer')
    return { at: new URL(j.url, location.href), text: null }
  }
  return { at: new URL(res.url), text: await res.text() }
}
// the answer's page, for a place inside the project; null when it is elsewhere or is a conversation (then it is opened)
const answerDoc = async (a, base) => {
  if (!(a.at.pathname === base || a.at.pathname.startsWith(`${base}/`))) return null
  if (a.text === null) { const res = await fetch(a.at.pathname + a.at.search, { credentials: 'same-origin' }); a.text = await res.text(); a.got = true }
  const doc = new DOMParser().parseFromString(a.text, 'text/html')
  return doc.querySelector('main#main:not(.convo)') ? doc : null
}
// the project's new name, or anything else the answer changed around the page: the tab's title and the rail
const around = doc => {
  if (doc.title) document.title = doc.title
  const rail = document.querySelector('.desk > .rail'), next = doc.querySelector('.desk > .rail')
  if (rail && next) { rail.replaceWith(next); markArchive(keptPane.get().replace(/\?.*$/, '')) }
}
const plainPost = (e, form) => form && !e.defaultPrevented && window.fetch && form.method.toLowerCase() === 'post' && !form.hasAttribute('data-parts') && !form.hasAttribute('data-send') && !form.target
document.addEventListener('submit', async e => {
  const form = e.target.closest && e.target.closest('.side.archive .archive-body form')
  const base = projectBase()
  if (!plainPost(e, form) || !base) return
  e.preventDefault()
  try {
    const a = await sendForm(form, e.submitter), doc = await answerDoc(a, base)
    const page = doc && doc.querySelector('main#main > .page'), body = document.querySelector('.side.archive .archive-body')
    if (!page || !body) { location.href = a.at.pathname + a.at.search; return }
    body.replaceChildren(...page.childNodes)
    scripted(body)
    around(doc)
    body.closest('.side').scrollTop = 0; body.scrollTop = 0
    const wrong = body.querySelector('.notice') ? body.querySelector('.notice.said') : body.querySelector('.form-error, .has-error')
    if (wrong) wrong.scrollIntoView({ block: 'center' })
  } catch { location.reload() }      // the server may have taken it and only the answer failed: show where things stand, never send it again
})
document.addEventListener('submit', async e => {
  const main = document.getElementById('main'), form = e.target.closest && e.target.closest('form')
  const base = projectBase()
  if (!form || !main || !main.contains(form) || main.classList.contains('convo') || !document.querySelector('.desk > .side.archive') || !plainPost(e, form) || !base) return
  e.preventDefault()
  try {
    const a = await sendForm(form, e.submitter), doc = await answerDoc(a, base)
    if (!doc) { location.href = a.at.pathname + a.at.search; return }
    main.replaceChildren(...doc.getElementById('main').childNodes)
    scripted(main)
    around(doc)
    if (a.got) history.replaceState(history.state, '', a.at.pathname + a.at.search)
    keepUpToDate()
    // the answer is where the person looks: its message, the field that was refused, or the top of the page as after any button
    const said = main.querySelector('.notice') || main.querySelector('.form-error, .has-error')      // or what was refused, and why
    if (said) said.scrollIntoView({ block: 'center' }); else { window.scrollTo(0, 0); main.scrollTop = 0 }
  } catch { location.reload() }
})
// the pane noted for this project comes back on a page that loaded without it (see keptPane)
document.addEventListener('DOMContentLoaded', () => {
  const url = keptPane.get(), desk = document.querySelector('.desk')
  if (!url || !desk || desk.querySelector(':scope > .side:not(.info)') || matchMedia('(max-width: 900px)').matches) return
  if (url.replace(/[?&]pane=1$/, '').split('?')[0] === location.pathname) { keptPane.set(''); return }      // the page itself is what the pane held
  openPane(url, false).catch(() => keptPane.set(''))
})
// a page that comes back with a field refused shows that field, not its top with the reason far below; and one whose
// answer stands under the button that was pressed (.notice.said, the Reviewer) shows that answer (Claudia, Dec 27)
document.addEventListener('DOMContentLoaded', () => {
  const main = document.getElementById('main')
  if (!main || location.hash) return
  const at = main.querySelector('.notice') ? main.querySelector('.notice.said') : main.querySelector('.form-error, .has-error')
  if (at && at.getBoundingClientRect().bottom > window.innerHeight) at.scrollIntoView({ block: 'center' })
})
// a button that copies a text of the page (a review's Markdown, lib/views/reviewer.mjs): data-copy names the field
document.addEventListener('click', async e => {
  const b = e.target.closest?.('[data-copy]')
  const from = b && document.getElementById(b.dataset.copy)
  if (!from) return
  const words = b.dataset.words || (b.dataset.words = b.textContent)
  try { await navigator.clipboard.writeText(from.value ?? from.textContent); b.textContent = 'Copied' } catch { b.textContent = 'Copying is not allowed here: use Download' }
  setTimeout(() => { b.textContent = words }, 2500)
})

// A link to a place on the page that sits inside something folded ("Proposed 7 sources." to its table once it is decided)
// opens what it is folded in first, so the jump lands on something to see.
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href^="#"]')
  const t = a && a.getAttribute('href').length > 1 ? document.getElementById(a.getAttribute('href').slice(1)) : null
  for (let d = t?.closest('details:not([open])'); d; d = d.parentElement?.closest('details:not([open])')) d.open = true
})
