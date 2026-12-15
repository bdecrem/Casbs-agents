// The little the pages need from JavaScript; every form also works without it.
// - a form with data-confirm asks before it is sent
// - a button with data-copy="<input id>" copies that input's text
document.addEventListener('submit', e => {
  const msg = e.target.getAttribute && e.target.getAttribute('data-confirm')
  if (msg && !window.confirm(msg)) e.preventDefault()
})
document.addEventListener('DOMContentLoaded', () => {
  for (const b of document.querySelectorAll('[data-copy]')) {
    const input = document.getElementById(b.getAttribute('data-copy'))
    if (!input || !navigator.clipboard) continue
    b.hidden = false
    const label = b.textContent
    b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(input.value); b.textContent = 'Copied' }
      catch { input.select(); b.textContent = 'Press Cmd+C or Ctrl+C' }
      setTimeout(() => { b.textContent = label }, 2500)
    })
    input.addEventListener('focus', () => input.select())
  }
})

// - a form with data-stream (the conversation and its upload) is sent with fetch, and the assistant's words are shown
//   as they arrive; when the turn is over the page reloads to show the answer as saved. Without fetch streaming the
//   form is sent as usual and the page reloads when the answer is complete.
document.addEventListener('DOMContentLoaded', () => {
  const msgs = document.getElementById('msgs')
  if (msgs && msgs.lastElementChild) msgs.lastElementChild.scrollIntoView({ block: 'start' })
  if (!window.fetch || !window.ReadableStream || !window.TextDecoder) return
  const text = document.querySelector('textarea[name="text"]')
  if (text) text.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); text.form.requestSubmit() }
  })
  for (const form of document.querySelectorAll('form[data-stream]')) {
    form.addEventListener('submit', async e => {
      if (e.defaultPrevented) return
      const isUpload = form.enctype === 'multipart/form-data'
      const data = new FormData(form)
      if (isUpload ? !form.querySelector('input[type=file]').files.length : !String(data.get('text') || '').trim()) return
      e.preventDefault()
      for (const b of document.querySelectorAll('form[data-stream] button')) b.disabled = true
      const el = (tag, cls, t) => { const x = document.createElement(tag); if (cls) x.className = cls; if (t) x.textContent = t; return x }
      const mine = el('div', 'msg msg-person')
      mine.append(el('p', 'msg-who', 'You'), el('div', 'msg-body'))
      mine.lastChild.append(el('p', '', isUpload ? `Adding ${form.querySelector('input[type=file]').files.length} file(s) to the library.` : data.get('text')))
      const agent = el('div', 'msg msg-agent')
      const steps = el('ul', 'msg-steps')
      const live = el('div', 'answer live')
      live.setAttribute('aria-live', 'polite')
      const wait = el('p', 'muted', isUpload ? 'Reading the files…' : 'Thinking…')
      agent.append(steps, live, wait)
      msgs.append(mine, agent)
      agent.scrollIntoView({ block: 'end' })
      let back = location.pathname
      try {
        const res = await fetch(form.action, { method: 'POST', body: isUpload ? data : new URLSearchParams(data),
          headers: { Accept: 'application/x-ndjson' }, credentials: 'same-origin' })
        if (!res.ok || !(res.headers.get('content-type') || '').includes('ndjson')) { location.href = res.url || back; return }
        const reader = res.body.getReader(), dec = new TextDecoder()
        let buf = '', para = null
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buf += dec.decode(value, { stream: true })
          let i
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i); buf = buf.slice(i + 1)
            if (!line) continue
            const ev = JSON.parse(line)
            if (ev.t === 'text') { wait.textContent = ''; if (!para) { para = el('p'); live.append(para) } para.textContent += ev.d }
            else if (ev.t === 'step') { para = null; steps.append(el('li', '', ev.d)); wait.textContent = 'Working…' }
            else if (ev.t === 'error') { wait.remove(); agent.append(el('p', 'msg-error', ev.d)) }
            else if (ev.t === 'done') back = ev.url
          }
        }
      } catch { /* the page reload shows what was saved */ }
      location.href = back + '#msgs'
      if (location.pathname === back) location.reload()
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

// a job that is still running: reload its page every few seconds, unless the person is reading further down
document.addEventListener('DOMContentLoaded', () => {
  const r = document.querySelector('[data-reload]')
  if (!r) return
  setTimeout(() => { if (window.scrollY < 400 && !document.hidden) location.reload(); else setTimeout(() => location.reload(), 30000) }, Number(r.dataset.reload) * 1000)
})
